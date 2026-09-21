/**
 * The server as a host actually runs it: a child process, stdio, no imports.
 *
 * A server that compiles is not a server that runs. Everything else in this
 * package exercises the protocol in-process, where `process.stdout` is a stub
 * and the module graph is already loaded — neither of which is true when Claude
 * Code or Cursor spawns `node dist/server.js`. This is the only test that would
 * catch a stray write to stdout, a bad shebang, or an entry point that does not
 * start.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SERVER = fileURLToPath(new URL('../dist/server.js', import.meta.url));

interface Frame {
  id?: number;
  result?: unknown;
  error?: { code: number; message: string };
}

/** Send every message, then read every response line. Resolves when the process exits. */
async function session(messages: readonly unknown[]): Promise<{ frames: Frame[]; stderr: string; code: number | null }> {
  const child = spawn(process.execPath, [SERVER], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (d: string) => (out += d));
  child.stderr.on('data', (d: string) => (err += d));
  for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`);
  child.stdin.end();
  const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
  const frames = out
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as Frame);
  return { frames, stderr: err, code };
}

describe('the built server, spawned', () => {
  it('is built — tests run against dist, so build before test', () => {
    expect(existsSync(SERVER), `${SERVER} is missing: run pnpm build first`).toBe(true);
  });

  it('completes a full session: initialize → tools/list → classify → abstain accepted', async () => {
    const { frames, stderr, code } = await session([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'vitest', version: '0' } } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'wcag_classify_ticket', arguments: { ticketKey: 'DMSMVR-5192', ticketText: 'Gradient background fails contrast.' } } },
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'wcag_submit_classification',
          arguments: {
            ticketKey: 'DMSMVR-5192',
            key: 'abstain:no-key',
            params: {},
            requirements: [], abstained: true,
            reason: 'contrast against a gradient is not statable by any key in this catalogue',
          },
        },
      },
    ]);

    expect(code).toBe(0);
    // Four requests, one notification: exactly four frames, in order.
    expect(frames.map((f) => f.id)).toEqual([1, 2, 3, 4]);
    expect(frames.every((f) => f.error === undefined)).toBe(true);

    const tools = (frames[1]?.result as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(tools).toEqual([
      'wcag_accept_task',
      'wcag_classify_ticket',
      'wcag_submit_classification',
      'wcag_compile_spec',
      'wcag_verify_spec',
      'wcag_run_ticket',
    ]);

    const accepted = JSON.parse(
      (frames[3]?.result as { content: { text: string }[] }).content.at(-1)!.text,
    ) as Record<string, unknown>;
    expect(accepted['status']).toBe('accepted');
    expect(accepted['abstainKey']).toBe('abstain:no-key');

    // Diagnostics belong on stderr. Anything on stdout that is not a frame
    // corrupts the stream, and a host reports that as an unexplained failure to
    // connect.
    expect(stderr).toContain('no API key');
  }, 60_000);

  it('survives garbage on stdin without taking the connection down', async () => {
    const { frames, code } = await session([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', id: 2, method: 'nonexistent/method' },
      { jsonrpc: '2.0', id: 3, method: 'ping' },
    ]);
    expect(code).toBe(0);
    expect(frames[1]?.error?.code).toBe(-32601);
    expect(frames[2]?.result).toEqual({});
  }, 60_000);
});
