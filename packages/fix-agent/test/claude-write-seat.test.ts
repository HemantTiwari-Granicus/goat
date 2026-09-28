/**
 * **Does the write-enabled seat actually write?**
 *
 * Until 2026-09-01 nothing asked. `packages/cli/src/drive.ts` had 850 lines
 * whose whole purpose was to let a model edit a worktree, no test asserted a
 * byte changed on disk, and no live `wcag drive` run had ever happened. The
 * seat carried no `--permission-mode` at all.
 *
 * That gap is expensive rather than merely missing, because the reply and the
 * edit are two separate events. A seat with no write grant still returns a
 * well-formed reply naming the files it "wrote"; the driver reads the claim,
 * the diff is empty, and a fix that never happened is recorded as one. So every
 * assertion here is on the **file's bytes**, never on what the reply said.
 *
 * ## Why a stub binary rather than the real `claude`
 *
 * These tests cost zero model spend and run on a host with no login. What is
 * under test is this repository's half of the contract — the argument vector,
 * where the prompt travels, and whether an edit made by the child is visible
 * afterwards. A real `claude` call would test Anthropic's half too, and would
 * make the suite depend on a credential, a network and a price.
 *
 * The stub is a node script behind a `/bin/sh` wrapper — the same idiom as
 * `cursor-spawn.test.ts` next door, and POSIX-only for the same reason. From
 * this process's point of view it has the shape a real seat's `Edit` tool call
 * has: a child that changed the disk and printed a JSON envelope.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClaudeWriteInvoker, resolveWritePermissionMode } from '../src/claude.js';

const posixOnly = describe.skipIf(process.platform === 'win32');

let scratch: string;
let repo: string;
let goatRepo: string;
let binary: string;
/** Where the stub records the argv and stdin it was handed. */
let capture: string;

/**
 * A fake `claude`. It records what it was given, edits a file when the prompt
 * tells it to, and prints a success envelope with credible `modelUsage` so
 * `observeClaudeStdout` accepts it rather than failing closed.
 */
const STUB_JS = `
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { stdin += c; });
process.stdin.on('end', () => {
  writeFileSync(
    process.env.STUB_CAPTURE,
    JSON.stringify({ argv: process.argv.slice(2), stdin, cwd: process.cwd() }, null, 2),
  );
  // The prompt carries the instruction, exactly as a real seat's would.
  if (stdin.includes('APPEND-THIS-LINE')) {
    const file = join(process.cwd(), 'target.txt');
    writeFileSync(file, readFileSync(file, 'utf8') + 'APPEND-THIS-LINE\\n');
  }
  process.stdout.write(JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: 'REPORT\\nfiles: target.txt\\nEND REPORT',
    total_cost_usd: 0.0123,
    usage: { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    modelUsage: {
      'claude-haiku-4-5-20251001': {
        inputTokens: 4001,
        outputTokens: 37,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        costUSD: 0.0123,
      },
    },
  }));
});
`;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'wcag-write-seat-'));
  repo = join(scratch, 'repo');
  goatRepo = join(scratch, 'goat');
  execFileSync('git', ['init', '--quiet', repo]);
  execFileSync('git', ['init', '--quiet', goatRepo]);
  writeFileSync(join(repo, 'target.txt'), 'original\n');

  const stubJs = join(scratch, 'stub.js');
  writeFileSync(stubJs, STUB_JS, 'utf8');
  // `exec` so the wrapper is replaced rather than becoming a parent: the
  // invoker's stdin pipe has to reach the process that reads it.
  binary = join(scratch, 'stub-claude');
  writeFileSync(binary, `#!/bin/sh\nexec "${process.execPath}" "${stubJs}" "$@"\n`, 'utf8');
  chmodSync(binary, 0o755);

  capture = join(scratch, 'capture.json');
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

function seat(overrides: Record<string, unknown> = {}) {
  return createClaudeWriteInvoker({
    binary,
    model: 'claude-haiku-4-5-20251001',
    permissionMode: 'bypassPermissions',
    env: { ...process.env, STUB_CAPTURE: capture },
    killGraceMs: 500,
    drainGraceMs: 50,
    ...overrides,
  } as Parameters<typeof createClaudeWriteInvoker>[0]);
}

function captured(): { argv: string[]; stdin: string; cwd: string } {
  return JSON.parse(readFileSync(capture, 'utf8')) as { argv: string[]; stdin: string; cwd: string };
}

const EDIT_PROMPT = 'Edit target.txt so it ends with APPEND-THIS-LINE.';

posixOnly('the write-enabled seat edits files on disk', () => {
  it('changes the target file’s bytes — and the assertion is on the bytes', async () => {
    const before = readFileSync(join(repo, 'target.txt'), 'utf8');

    const result = await seat()({ prompt: EDIT_PROMPT, worktreeCwd: repo, timeoutMs: 20_000 });
    if (!result.telemetry) throw new Error('fixture did not return telemetry');

    expect(result.ok).toBe(true);
    const after = readFileSync(join(repo, 'target.txt'), 'utf8');
    expect(after).not.toBe(before);
    expect(after).toBe('original\nAPPEND-THIS-LINE\n');
  });

  it('runs inside the worktree it was pointed at, not this process’s cwd', async () => {
    await seat()({ prompt: EDIT_PROMPT, worktreeCwd: repo, timeoutMs: 20_000 });
    // realpath both sides: macOS hands `mkdtemp` a `/var/...` path whose real
    // location is `/private/var/...`, and the child reports the resolved one.
    expect(realpathSync(captured().cwd)).toBe(realpathSync(repo));
    expect(realpathSync(captured().cwd)).not.toBe(realpathSync(process.cwd()));
  });

  it('reports the seat’s own spend rather than a zero', async () => {
    const result = await seat()({ prompt: EDIT_PROMPT, worktreeCwd: repo, timeoutMs: 20_000 });
    if (!result.telemetry) throw new Error('fixture did not return telemetry');
    expect(result.telemetry.rawTokens.status).toBe('measured');
    expect(result.telemetry.costUsd.status).toBe('measured');
  });
});

posixOnly('the prompt is never the final argv element', () => {
  it('is absent from argv entirely, and argv ends with a directory', async () => {
    await seat({ addDirs: [goatRepo] })({
      prompt: EDIT_PROMPT,
      worktreeCwd: repo,
      timeoutMs: 20_000,
    });
    const seen = captured();

    // Finding 6, asserted directly.
    expect(seen.argv[seen.argv.length - 1]).not.toBe(EDIT_PROMPT);
    expect(seen.argv).not.toContain(EDIT_PROMPT);
    // The prompt did arrive. Asserting only its absence from argv would also
    // pass on a seat that was handed nothing at all.
    expect(seen.stdin).toBe(EDIT_PROMPT);
    // `--add-dir` is the variadic flag that would have eaten a trailing
    // prompt. It is last, and the element after it is the directory.
    expect(seen.argv[seen.argv.length - 2]).toBe('--add-dir');
    expect(seen.argv[seen.argv.length - 1]).toBe(goatRepo);
  });

  it('passes the permission mode it was given', async () => {
    await seat({ permissionMode: 'acceptEdits' })({
      prompt: 'hello',
      worktreeCwd: repo,
      timeoutMs: 20_000,
    });
    const seen = captured();
    const at = seen.argv.indexOf('--permission-mode');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(seen.argv[at + 1]).toBe('acceptEdits');
  });

  it('keeps every --add-dir value adjacent to its flag', async () => {
    const second = join(scratch, 'second');
    execFileSync('git', ['init', '--quiet', second]);
    await seat({ addDirs: [goatRepo, second, goatRepo] })({
      prompt: 'hello',
      worktreeCwd: repo,
      timeoutMs: 20_000,
    });
    const seen = captured();
    const at = seen.argv.indexOf('--add-dir');
    // Repeats collapse: `--add-dir` is variadic, so the same directory twice is
    // two chances for a reader to think two directories were granted.
    expect(seen.argv.slice(at)).toEqual(['--add-dir', goatRepo, second]);
  });
});

describe('the permission mode has no default', () => {
  it('refuses a mode this CLI does not have', () => {
    expect(() => resolveWritePermissionMode('yolo')).toThrow(/explicit --permission-mode/);
  });

  it('refuses an absent mode, which is the case that mattered', () => {
    expect(() => resolveWritePermissionMode(undefined)).toThrow(/no default/);
  });

  it('accepts every mode the CLI documents', () => {
    for (const mode of ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan']) {
      expect(resolveWritePermissionMode(mode)).toBe(mode);
    }
  });
});

describe('--add-dir refuses a relative path', () => {
  it('throws rather than resolving it against whatever cwd the seat happens to have', () => {
    expect(() =>
      createClaudeWriteInvoker({
        binary: 'claude',
        model: 'claude-haiku-4-5-20251001',
        permissionMode: 'bypassPermissions',
        addDirs: ['scripts'],
      }),
    ).toThrow(/absolute path/);
  });
});
