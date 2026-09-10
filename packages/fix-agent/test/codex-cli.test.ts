import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createCodexInvoker,
  createCodexWriteInvoker,
  CODEX_SKIP_GIT_REPO_CHECK_ARGS,
  observeCodexStdout,
} from '../src/codex.js';

const posixOnly = describe.skipIf(process.platform === 'win32');
let scratch: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'wcag-codex-cli-'));
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

function executable(name: string, body: string): string {
  const path = join(scratch, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`, 'utf8');
  chmodSync(path, 0o755);
  return path;
}

function jsonl(message = 'REPORT\nfiles: target.txt\nEND REPORT'): string {
  return [
    JSON.stringify({ type: 'thread.started', thread_id: 'thread-1' }),
    JSON.stringify({ type: 'turn.started' }),
    JSON.stringify({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: message } }),
    JSON.stringify({
      type: 'turn.completed',
      usage: { input_tokens: 80, cached_input_tokens: 30, output_tokens: 20, reasoning_output_tokens: 5 },
    }),
  ].join('\n');
}

describe('Codex JSONL', () => {
  it('unwraps the final agent message and reports additive tokens while dollars stay unknown', () => {
    const result = observeCodexStdout(jsonl('done'));
    expect(result.fault).toBeUndefined();
    expect(result.reply).toBe('done');
    expect(result.telemetry.rawTokens).toEqual({
      status: 'measured',
      value: { inputTokens: 50, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 0 },
    });
    expect(result.telemetry.costUsd.status).toBe('unavailable');
    expect(result.telemetry.costUsd).toMatchObject({ value: 'unmeasured', unmeasuredSegments: 1 });
  });

  it('fails closed on malformed JSONL and on a failed turn', () => {
    expect(observeCodexStdout('{bad').fault).toMatch(/not JSON/);
    const failed = `${jsonl('partial')}\n${JSON.stringify({ type: 'turn.failed', error: { message: 'boom' } })}`;
    expect(observeCodexStdout(failed).fault).toMatch(/failed turn/);
  });

  it('does not accept an agent message without terminal usage as a completed call', () => {
    const stream = JSON.stringify({
      type: 'item.completed',
      item: { type: 'agent_message', text: 'premature' },
    });
    const result = observeCodexStdout(stream);
    expect(result.fault).toMatch(/no completed turn/);
    expect(result.telemetry.rawTokens.status).toBe('unavailable');
  });
});

posixOnly('Codex write seat', () => {
  it('uses stdin, explicit model/cwd/sandbox, ephemeral sessions, and no extra writable directory', async () => {
    const repo = join(scratch, 'repo');
    execFileSync('git', ['init', '--quiet', repo]);
    writeFileSync(join(repo, 'target.txt'), 'before\n');
    const capture = join(scratch, 'capture.json');
    const stub = join(scratch, 'stub.mjs');
    writeFileSync(
      stub,
      `import { readFileSync, writeFileSync } from 'node:fs';\n` +
        `import { join } from 'node:path';\n` +
        `let input=''; process.stdin.setEncoding('utf8');\n` +
        `process.stdin.on('data', c => input += c);\n` +
        `process.stdin.on('end', () => {\n` +
        ` writeFileSync(process.env.CAPTURE, JSON.stringify({argv:process.argv.slice(2),stdin:input,cwd:process.cwd()}));\n` +
        ` writeFileSync(join(process.cwd(),'target.txt'), readFileSync(join(process.cwd(),'target.txt'),'utf8') + 'after\\n');\n` +
        ` process.stdout.write(process.env.JSONL);\n` +
        `});\n`,
      'utf8',
    );
    const binary = executable('codex-stub', `exec "${process.execPath}" "${stub}" "$@"`);
    const invoke = createCodexWriteInvoker({
      binary,
      model: 'gpt-test-codex',
      env: { ...process.env, CAPTURE: capture, JSONL: jsonl() },
      drainGraceMs: 50,
      killGraceMs: 200,
    });
    const result = await invoke({ prompt: 'quotes ` $HOME\nand newline', worktreeCwd: repo, timeoutMs: 5_000 });
    expect(result.ok).toBe(true);
    expect(readFileSync(join(repo, 'target.txt'), 'utf8')).toBe('before\nafter\n');
    const seen = JSON.parse(readFileSync(capture, 'utf8')) as { argv: string[]; stdin: string; cwd: string };
    expect(seen.stdin).toBe('quotes ` $HOME\nand newline');
    expect(seen.argv).toContain('--ephemeral');
    expect(seen.argv).toContain('--ignore-user-config');
    expect(seen.argv).toContain('--ignore-rules');
    expect(seen.argv).toContain('workspace-write');
    expect(seen.argv).toContain('gpt-test-codex');
    expect(seen.argv).toContain(repo);
    expect(seen.argv).not.toContain('--add-dir');
    expect(seen.argv.at(-1)).toBe('-');
  });

  it('grants only explicit oracle evidence roots and network when the write seat requests them', async () => {
    const repo = join(scratch, 'repo-scoped');
    const evidence = join(scratch, 'round-01');
    execFileSync('git', ['init', '--quiet', repo]);
    execFileSync('mkdir', ['-p', evidence]);
    const capture = join(scratch, 'scope-capture.json');
    const binary = executable(
      'codex-scope-stub',
      `cat >/dev/null; printf '%s' "$@" > "${capture}"; printf '%s' '${jsonl('done')}'`,
    );
    const invoke = createCodexWriteInvoker({
      binary,
      model: 'gpt-test-codex',
      writableDirs: [evidence],
      networkAccess: true,
    });

    const result = await invoke({ prompt: 'run oracle', worktreeCwd: repo, timeoutMs: 5_000 });

    expect(result.ok).toBe(true);
    const args = readFileSync(capture, 'utf8');
    expect(args).toContain(`--add-dir${evidence}`);
    expect(args).toContain('--configsandbox_workspace_write.network_access=true');
    expect(args).not.toContain(`${scratch}/unrelated`);
  });

  it('cancels the spawned process group before the wall-clock timeout', async () => {
    const binary = executable('codex-hang', 'sleep 30');
    const controller = new AbortController();
    const invoke = createCodexInvoker({
      binary,
      model: 'gpt-test-codex',
      killGraceMs: 200,
      drainGraceMs: 50,
    });
    const started = Date.now();
    const pending = invoke({ prompt: 'p', cwd: scratch, timeoutMs: 20_000, signal: controller.signal });
    setTimeout(() => controller.abort(), 100);
    const result = await pending;
    expect(result).toMatchObject({ ok: false, kind: 'cancelled' });
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it.each([
    ['non-Git classifier scratch', false],
    ['Git checkout', true],
  ])('adds the non-Git guard for read-only %s while retaining the sandbox', async (_label, makeRepo) => {
    const cwd = join(scratch, makeRepo ? 'repo' : 'scratch');
    if (makeRepo) execFileSync('git', ['init', '--quiet', cwd]);
    else {
      mkdirSync(cwd);
      writeFileSync(join(cwd, 'marker.txt'), 'fixture\n');
    }
    const capture = join(scratch, makeRepo ? 'repo-args' : 'scratch-args');
    const binary = executable(
      makeRepo ? 'codex-readonly-repo' : 'codex-readonly-scratch',
      `cat >/dev/null; printf '%s' "$@" > "${capture}"; printf '%s' '${jsonl('done')}'`,
    );
    const invoke = createCodexInvoker({
      binary,
      model: 'gpt-test-codex',
    });

    const result = await invoke({ prompt: 'read-only probe', cwd, timeoutMs: 5_000 });

    expect(result.ok).toBe(true);
    const args = readFileSync(capture, 'utf8');
    expect(args).toContain('--sandboxread-only');
    expect(args).toContain(CODEX_SKIP_GIT_REPO_CHECK_ARGS[0]);
    expect(args).toContain('--ephemeral');
    expect(args).toContain('--ask-for-approvalnever');
    expect(args).toContain('gpt-test-codex');
  });
});

describe('Codex model selection', () => {
  it('requires a named model instead of inheriting a host default', () => {
    expect(() => createCodexInvoker({ env: {} })).toThrow(/model is required/);
  });
});
