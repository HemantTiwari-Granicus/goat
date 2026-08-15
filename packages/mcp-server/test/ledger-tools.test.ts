/**
 * F3 / F7 — the MCP `wcag_run_ticket` tool must never launder a ledger
 * problem into a false "ledger: on", and a ledger CONFIGURATION error must
 * never block the run it was never allowed to gate (LEARNING.md §0).
 */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTools } from '../src/tools.js';
import { SessionStore } from '../src/sessions.js';
import type { ToolCallResult, ToolDefinition } from '../src/jsonrpc.js';

const stub = (name: string): string => new URL(`./${name}`, import.meta.url).href;

function findTool(tools: readonly ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((t) => t.name === name);
  if (!found) throw new Error(`tool not registered: ${name}`);
  return found;
}

function textOf(result: ToolCallResult): string {
  return result.content.map((c) => c.text).join('\n');
}

function jsonOf(result: ToolCallResult): Record<string, unknown> {
  const last = result.content[result.content.length - 1]!.text;
  return JSON.parse(last) as Record<string, unknown>;
}

const baseArgs = {
  ticket: { key: 'T-LEDGER-1', url: 'https://example.test/T-LEDGER-1', title: 't', body: 'b' },
  substrate: { kind: 'page', url: 'https://example.test/' },
  intendedScope: null,
  classification: { key: 'act:97a4e1', params: {} },
  // The stub runner in this suite never calls deps.fix, so a fixer that
  // always refuses is enough to get past resolveFixer and reach it.
  fixerModule: stub('stub-fixer.mjs'),
};

describe('F3 — a ledger write failure must never read as "ledger: on"', () => {
  let previousRunner: string | undefined;

  beforeEach(() => {
    previousRunner = process.env['WCAG_BOT_RUNNER'];
    process.env['WCAG_BOT_RUNNER'] = stub('stub-runner-ledger.mjs');
  });
  afterEach(() => {
    if (previousRunner === undefined) delete process.env['WCAG_BOT_RUNNER'];
    else process.env['WCAG_BOT_RUNNER'] = previousRunner;
  });

  it('an absolute componentPath makes every record write fail — text omits "ledger: on", JSON tally reports failed:1', async () => {
    const tools = createTools(new SessionStore());
    const tool = findTool(tools, 'wcag_run_ticket');
    const ledgerDir = await mkdtemp(join(tmpdir(), 'wcag-mcp-ledger-'));

    const result = await tool.handle({
      ...baseArgs,
      // Natural for a host to pass — the schema at the reported line is a
      // bare `{type:'string'}` with no description saying it must be
      // repo-relative.
      componentPath: '/abs/not/repo/relative.tsx',
      ledgerDir,
      targetRepo: 'apex',
    });

    const text = textOf(result);
    expect(text).not.toContain('ledger: on');
    expect(text).toMatch(/ledger: FAILED/);
    expect(text).toMatch(/absolute/i);

    const payload = jsonOf(result);
    expect(payload['ledgerWrites']).toMatchObject({ written: 0, failed: 1 });
  });

  it('the happy path (repo-relative componentPath) still prints "ledger: on" and carries written:1', async () => {
    const tools = createTools(new SessionStore());
    const tool = findTool(tools, 'wcag_run_ticket');
    const ledgerDir = await mkdtemp(join(tmpdir(), 'wcag-mcp-ledger-'));

    const result = await tool.handle({
      ...baseArgs,
      componentPath: 'containers/react/src/Stub.tsx',
      ledgerDir,
      targetRepo: 'apex',
    });

    const text = textOf(result);
    expect(text).toMatch(/^ledger: on/);
    const payload = jsonOf(result);
    expect(payload['ledgerWrites']).toMatchObject({ written: 1, failed: 0 });
  });
});

describe('F7 — a ledger CONFIGURATION error must never block verification', () => {
  let previousRunner: string | undefined;
  let previousTarget: string | undefined;

  beforeEach(() => {
    previousRunner = process.env['WCAG_BOT_RUNNER'];
    previousTarget = process.env['WCAG_BOT_TARGET_REPO'];
    process.env['WCAG_BOT_RUNNER'] = stub('stub-runner-ledger.mjs');
    delete process.env['WCAG_BOT_TARGET_REPO'];
  });
  afterEach(() => {
    if (previousRunner === undefined) delete process.env['WCAG_BOT_RUNNER'];
    else process.env['WCAG_BOT_RUNNER'] = previousRunner;
    if (previousTarget === undefined) delete process.env['WCAG_BOT_TARGET_REPO'];
    else process.env['WCAG_BOT_TARGET_REPO'] = previousTarget;
  });

  it('WCAG_BOT_LEDGER with no target repo runs the ticket anyway, off, with the misconfiguration named', async () => {
    const previousLedgerEnv = process.env['WCAG_BOT_LEDGER'];
    process.env['WCAG_BOT_LEDGER'] = '/tmp/stray-ledger-from-env';
    try {
      const tools = createTools(new SessionStore());
      const tool = findTool(tools, 'wcag_run_ticket');
      const result = await tool.handle({ ...baseArgs });

      // The pipeline actually ran — the stub runner's output is present.
      const payload = jsonOf(result);
      expect(payload['status']).toBe('ran');
      const text = textOf(result);
      expect(text).toMatch(/ledger: off \(misconfigured:.*target repo/i);
    } finally {
      if (previousLedgerEnv === undefined) delete process.env['WCAG_BOT_LEDGER'];
      else process.env['WCAG_BOT_LEDGER'] = previousLedgerEnv;
    }
  });
});
