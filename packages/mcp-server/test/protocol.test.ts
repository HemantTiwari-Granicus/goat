/**
 * The protocol layer: the part a host talks to before it ever reaches a tool.
 *
 * These are the failures that present as "the server does not work" with no
 * further explanation — a reply to a notification, a version the host did not
 * offer, a stray line on stdout — so each one is pinned here rather than left to
 * be discovered by an editor that says nothing useful when it breaks.
 */
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  LATEST_PROTOCOL_VERSION,
  McpProtocol,
  SUPPORTED_PROTOCOL_VERSIONS,
  serveStdio,
  type JsonRpcResponse,
} from '../src/jsonrpc.js';
import { createProtocol } from '../src/server.js';

function initialize(version = '2025-06-18') {
  return {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'test', version: '0' } },
  };
}

describe('the handshake', () => {
  it('echoes a protocol version it supports', async () => {
    for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
      const response = await createProtocol().handle(initialize(version));
      expect((response?.result as { protocolVersion: string }).protocolVersion).toBe(version);
    }
  });

  it('answers an unknown version with the latest it speaks, rather than failing', async () => {
    const response = await createProtocol().handle(initialize('1999-01-01'));
    expect((response?.result as { protocolVersion: string }).protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
  });

  it('advertises tools, and states the host-as-classifier wiring in its instructions', async () => {
    const result = (await createProtocol().handle(initialize()))?.result as {
      capabilities: Record<string, unknown>;
      serverInfo: { name: string };
      instructions: string;
    };
    expect(result.capabilities['tools']).toBeDefined();
    expect(result.serverInfo.name).toBe('wcag-bot');
    expect(result.instructions).toContain('YOUR model');
    expect(result.instructions).toContain('abstain');
  });

  it('never answers a notification', async () => {
    const protocol = createProtocol();
    expect(await protocol.handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(protocol.initialized).toBe(true);
    expect(await protocol.handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: {} })).toBeNull();
    // Including one it does not implement: a notification has no id to answer.
    expect(await protocol.handle({ jsonrpc: '2.0', method: 'notifications/whatever' })).toBeNull();
  });

  it('reports an unknown method as method-not-found, and an unknown tool as invalid params', async () => {
    const protocol = createProtocol();
    const unknownMethod = await protocol.handle({ jsonrpc: '2.0', id: 7, method: 'resources/list' });
    expect(unknownMethod?.error?.code).toBe(-32601);

    const unknownTool = await protocol.handle({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'wcag_do_the_fix', arguments: {} },
    });
    expect(unknownTool?.error?.code).toBe(-32602);
    expect((unknownTool?.error?.data as { available: string[] }).available).toContain('wcag_classify_ticket');
  });

  it('answers ping, which is how a host checks the connection is alive', async () => {
    const response = await createProtocol().handle({ jsonrpc: '2.0', id: 9, method: 'ping' });
    expect(response?.result).toEqual({});
    expect(response?.error).toBeUndefined();
  });
});

describe('tools/list', () => {
  it('returns every tool with a name, a description and a schema', async () => {
    const response = await createProtocol().handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const tools = (response?.result as { tools: { name: string; description: string; inputSchema: unknown }[] }).tools;
    expect(tools).toHaveLength(6);
    for (const tool of tools) {
      expect(tool.name).toMatch(/^wcag_/);
      expect(tool.description.trim().length).toBeGreaterThan(0);
      expect(tool.inputSchema).toBeTruthy();
    }
  });

  it('refuses to register two tools under one name', () => {
    const protocol = new McpProtocol({ name: 'x', version: '0' });
    const tool = { name: 'dup', description: 'd', inputSchema: {}, handle: () => ({ content: [] }) };
    protocol.register(tool);
    expect(() => protocol.register(tool)).toThrow(/duplicate tool name/);
  });
});

describe('tools/call', () => {
  it('runs the classifier tool and returns the prompt as text content', async () => {
    const response = await createProtocol().handle({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'wcag_classify_ticket', arguments: { ticketKey: 'T-1', ticketText: 'no label' } },
    });
    const result = response?.result as { content: { type: string; text: string }[]; isError?: boolean };
    expect(result.isError).toBeUndefined();
    expect(result.content[0]?.type).toBe('text');
    expect(result.content[0]?.text).toContain('Classify one accessibility ticket');
  });

  it('reports a missing required argument as a call error, not as a refusal', async () => {
    const response = await createProtocol().handle({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'wcag_classify_ticket', arguments: {} },
    });
    const result = response?.result as { isError?: boolean };
    // The distinction matters: a malformed CALL should be retried with better
    // arguments; a refused ANSWER must not be retried at all.
    expect(result.isError).toBe(true);
  });

  it('turns a thrown tool into a visible tool error rather than a dead connection', async () => {
    const protocol = new McpProtocol({ name: 'x', version: '0' }, [
      {
        name: 'boom',
        description: 'throws',
        inputSchema: { type: 'object' },
        handle() {
          throw new Error('kaboom');
        },
      },
    ]);
    const response = await protocol.handle({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'boom', arguments: {} },
    });
    expect(response?.error).toBeUndefined();
    const result = response?.result as { isError?: boolean; content: { text: string }[] };
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('kaboom');
  });
});

describe('stdio framing', () => {
  async function drive(chunks: readonly string[]): Promise<JsonRpcResponse[]> {
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: string[] = [];
    output.on('data', (d: Buffer) => lines.push(d.toString('utf8')));
    const served = serveStdio(createProtocol(), { input, output, log: () => {} });
    for (const chunk of chunks) input.write(chunk);
    input.end();
    await served;
    return lines
      .join('')
      .split('\n')
      .filter((l) => l.trim() !== '')
      .map((l) => JSON.parse(l) as JsonRpcResponse);
  }

  it('handles two messages arriving in one chunk', async () => {
    const responses = await drive([
      `${JSON.stringify(initialize())}\n${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`,
    ]);
    expect(responses.map((r) => r.id)).toEqual([1, 2]);
  });

  it('handles one message split across chunks, and a last line with no newline', async () => {
    const message = JSON.stringify(initialize());
    const responses = await drive([message.slice(0, 20), message.slice(20)]);
    expect(responses).toHaveLength(1);
    expect(responses[0]?.id).toBe(1);
  });

  it('writes nothing at all for a notification', async () => {
    const responses = await drive([`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`]);
    expect(responses).toEqual([]);
  });

  it('answers unparseable input with a JSON-RPC parse error instead of dying', async () => {
    const responses = await drive([`{not json\n${JSON.stringify(initialize())}\n`]);
    expect(responses[0]?.error?.code).toBe(-32700);
    expect(responses[1]?.id).toBe(1);
  });

  it('answers a batch, for hosts still on the revision that required them', async () => {
    const responses = await drive([
      `${JSON.stringify([initialize(), { jsonrpc: '2.0', id: 2, method: 'ping' }])}\n`,
    ]);
    // One line containing a JSON array of two responses.
    expect(Array.isArray(responses[0])).toBe(true);
    expect((responses[0] as unknown as JsonRpcResponse[]).map((r) => r.id)).toEqual([1, 2]);
  });

  it('keeps calls in arrival order rather than interleaving them', async () => {
    // Two tool calls that share one session store must not race: the second
    // deciding the first one's budget is exactly the bypass sessions.ts exists
    // to prevent.
    const calls = [
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'wcag_classify_ticket', arguments: { ticketKey: 'T' } } },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'wcag_submit_classification', arguments: { ticketKey: 'T', key: 'act:deadbeef', requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false } },
      },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'wcag_submit_classification', arguments: { ticketKey: 'T', key: 'act:97a4e1', requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false } },
      },
    ];
    const responses = await drive([`${calls.map((c) => JSON.stringify(c)).join('\n')}\n`]);
    expect(responses.map((r) => r.id)).toEqual([1, 2, 3]);
    const third = JSON.parse(
      (responses[2]?.result as { content: { text: string }[] }).content.at(-1)!.text,
    ) as Record<string, unknown>;
    expect((third['refusal'] as { kind: string }).kind).toBe('retry-budget-exhausted');
  });
});
