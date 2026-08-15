/**
 * `createCursorInvoker`, against real processes — the one file in this package
 * that leaves the process, and the one that had no test at all.
 *
 * **Still no `cursor-agent`.** The binaries here are shell scripts this file
 * writes into a temp directory, so what is measured is the spawn, the capture
 * and the kill — the part that has to be right whatever the CLI does.
 *
 * The defect these exist for: the promise settled only from `close`, and
 * `close` waits for stdio EOF. A launcher that backgrounds a helper — the
 * ordinary shape of an agent CLI wrapper — leaves that helper holding the
 * inherited stdout, so `close` never fires **even after SIGTERM and SIGKILL
 * killed the child.** Measured before the fix, on the script below: `exit` at
 * t+2005 ms, `close` never, the promise still pending at t+12 s, and the helper
 * still alive. End to end that was `wcag run` printing nothing until a watchdog
 * killed it at 75 s, with a zombie pair reparented to init.
 *
 * POSIX only, deliberately and not by accident: the scripts need `/bin/sh` and
 * the process-group kill needs process groups. Windows is supported through
 * WSL2, where these run; on native win32 the suite skips rather than failing,
 * and `cursor.ts` documents the same split.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FixOutcome, FixRequest } from '@wcag-bot/runner';
import { createCursorInvoker } from '../src/cursor.js';
import { unavailableInvocationTelemetry } from '../src/types.js';
import { SOURCE_REL, SOURCE_TEXT, makeRequest } from './fixture.js';

const posixOnly = describe.skipIf(process.platform === 'win32');

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fix-agent-spawn-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A fake binary. `sh` rather than node, so the backgrounding is the real thing. */
function script(name: string, lines: readonly string[]): string {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\n${lines.join('\n')}\n`, 'utf8');
  chmodSync(path, 0o755);
  return path;
}

/** ESRCH is the answer that means "gone"; anything else means it is still there. */
function isDead(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

/** A reaped descendant does not disappear the same millisecond its killer returns. */
async function waitForDeath(pid: number, budgetMs = 8_000): Promise<boolean> {
  const until = Date.now() + budgetMs;
  while (Date.now() < until) {
    if (isDead(pid)) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return isDead(pid);
}

async function readPidFile(path: string, budgetMs = 8_000): Promise<number> {
  const until = Date.now() + budgetMs;
  while (Date.now() < until) {
    if (existsSync(path)) {
      const raw = readFileSync(path, 'utf8').trim();
      if (raw !== '') return Number(raw);
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`${path} was never written: the fake helper never started`);
}

/**
 * Background a `sleep` — it inherits stdout, which is the pipe — and have the
 * **launcher itself** record its pid from `$!` on the very next statement.
 *
 * The first version had the helper record its own `$$` from inside a second
 * shell, which raced the invoker's budget: on a loaded box the helper could
 * still be starting when the group kill arrived, so the pid file was never
 * written and the test failed on the *fixture*, three seconds later, saying
 * nothing about the code. Recording from `$!` moves the write into the
 * launcher's own sequential flow, immediately after the fork it is reporting.
 */
const helperHoldingStdout = (pidFile: string, seconds: number): readonly string[] => [
  `sleep ${seconds} &`,
  `echo $! > ${JSON.stringify(pidFile)}`,
];

/* ------------------------------------------------------------------------- *
 * (a) the launcher that backgrounds a helper and never answers
 * ------------------------------------------------------------------------- */

posixOnly('a launcher that never answers', () => {
  /**
   * One test, both halves, deliberately. Split in two, the "is the helper
   * dead?" half went green before the fix — for the wrong reason: it waited out
   * the pending promise, by which time the helper had simply finished
   * sleeping. Asserting the bound and the death together makes that impossible,
   * and the helper outlives every budget in the test so it cannot die on its
   * own.
   */
  it('settles at the configured budget and kills the helper it backgrounded', async () => {
    const pidFile = join(dir, 'helper.pid');
    const binary = script('hang.sh', [...helperHoldingStdout(pidFile, 60), 'sleep 30']);
    const invoke = createCursorInvoker({ binary, killGraceMs: 300 });

    const started = Date.now();
    const result = await invoke({ prompt: 'fix it', cwd: dir, timeoutMs: 1_000 });
    const elapsed = Date.now() - started;

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('timeout');
    // The budget is a bound, so it has to be one. Before the fix this promise
    // was still pending long after every process in it was dead.
    expect(elapsed).toBeGreaterThanOrEqual(1_000);
    expect(elapsed).toBeLessThan(8_000);

    // The leak the finding names: one orphan per ticket, reparented to init,
    // holding a pipe nobody reads.
    const helper = await readPidFile(pidFile);
    expect(await waitForDeath(helper)).toBe(true);
    // Longer than the bound this test asserts, so a slow box fails on the
    // assertion — which names the defect — rather than on vitest's own 5 s
    // default, which would read as "the test is flaky".
  }, 20_000);
});

/* ------------------------------------------------------------------------- *
 * (c) the launcher that answers, exits, and leaves something behind
 * ------------------------------------------------------------------------- */

posixOnly('a launcher that answers and exits while a descendant holds the pipe', () => {
  it('settles promptly on exit, with what it said', async () => {
    const binary = script('fast.sh', ['echo "the reply"', 'sleep 5 &', 'exit 0']);
    const invoke = createCursorInvoker({ binary });

    const started = Date.now();
    const result = await invoke({ prompt: 'fix it', cwd: dir, timeoutMs: 5_000 });
    const elapsed = Date.now() - started;

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stdout).toContain('the reply');
    // It answered immediately and exited 0; waiting for EOF turned that into a
    // full-budget timeout on a run that had already succeeded.
    expect(elapsed).toBeLessThan(2_000);
  });
});

/* ------------------------------------------------------------------------- *
 * (b) the well-behaved binary, unchanged
 * ------------------------------------------------------------------------- */

posixOnly('a binary that behaves', () => {
  it('returns its stdout and stderr on exit 0', async () => {
    const binary = script('ok.sh', ['echo "the reply"', 'echo "a warning" >&2', 'exit 0']);
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 5_000 });
    // **Exact shape, not `toMatchObject`.** This assertion was loosened when the
    // telemetry fields were added, and a loosened one stops pinning what is NOT
    // there: an unwanted field, a `reply` silently diverging from `stdout`, or a
    // telemetry block claiming usage was measured on a path where the output was
    // never JSON. This is that path — "cursor did not emit JSON" — so the
    // unavailable record with its reason is part of the contract, not decoration.
    expect(result).toEqual({
      ok: true,
      stdout: 'the reply\n',
      stderr: 'a warning\n',
      reply: 'the reply\n',
      telemetry: unavailableInvocationTelemetry(
        'cursor-agent stdout was not JSON; usage telemetry unavailable',
      ),
    });
    // Said again, structurally, so the pin survives a rewording of the reason:
    // a plain-text reply must never come back typed `measured`.
    expect(result.ok && result.telemetry?.rawTokens.status).toBe('unavailable');
    expect(result.ok && result.telemetry?.costUsd.status).toBe('unavailable');
  });

  it('extracts usage from cursor-agent JSON output when present', async () => {
    const line =
      '{"type":"result","result":"ok","usage":{"inputTokens":2,"outputTokens":4,"cacheReadTokens":8,"cacheWriteTokens":1}}';
    const binary = script('json-ok.sh', [`echo '${line}'`, 'exit 0']);
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 5_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reply).toBe('ok');
    expect(result.telemetry?.rawTokens).toEqual({
      status: 'measured',
      value: { inputTokens: 2, outputTokens: 4, cacheReadTokens: 8, cacheWriteTokens: 1 },
    });
  });

  /**
   * SERIOUS 6 — the envelope was selected by POSITION ("the last line that
   * parses"), which is right only for a CLI emitting exactly one line. Anything
   * appended, and `reply` became the wrong object, `parseModelReply` failed, and
   * the run refused `model-output-unparseable` — blaming the model for a
   * harness unwrap failure.
   */
  it('selects the type:"result" envelope even when another JSON line follows it', async () => {
    const envelope =
      '{"type":"result","result":"ok","usage":{"inputTokens":2,"outputTokens":4,"cacheReadTokens":8,"cacheWriteTokens":1}}';
    const binary = script('json-trailing.sh', [
      `echo '${envelope}'`,
      `echo '{"type":"telemetry","note":"appended after the envelope"}'`,
      'exit 0',
    ]);
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 5_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reply).toBe('ok');
    expect(result.telemetry?.rawTokens).toMatchObject({ status: 'measured' });
  });

  it('reads a pretty-printed envelope, which no line scanner could ever see', async () => {
    const binary = script('json-pretty.sh', [
      `printf '%s\\n' '{'`,
      `printf '%s\\n' '  "type": "result",'`,
      `printf '%s\\n' '  "result": "ok",'`,
      `printf '%s\\n' '  "usage": { "inputTokens": 2, "outputTokens": 4, "cacheReadTokens": 8, "cacheWriteTokens": 1 }'`,
      `printf '%s\\n' '}'`,
      'exit 0',
    ]);
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 5_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reply).toBe('ok');
    expect(result.telemetry?.rawTokens).toMatchObject({
      status: 'measured',
      value: { inputTokens: 2 },
    });
  });

  it('fails CLOSED and names the harness when JSON arrived with no result envelope', async () => {
    // Exit 0, JSON on stdout, no `type:"result"`. `reply` must NOT fall back to
    // raw stdout: that handed a JSON blob on as the model's prose.
    const binary = script('json-no-envelope.sh', [
      `echo '{"type":"assistant","message":"thinking out loud"}'`,
      'exit 0',
    ]);
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 5_000 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('output-unwrappable');
    if (result.kind !== 'output-unwrappable') return;
    expect(result.detail).toContain('This harness could not unwrap the reply');
    expect(result.telemetry?.rawTokens.status).toBe('unavailable');
  });

  it('does not mistake a JSON ARRAY for an envelope', async () => {
    // `isRecord` admitted arrays; one read `result`/`usage` off it, got
    // `undefined` for both, and reported "no usage" for output that may have
    // carried some.
    const binary = script('json-array.sh', [`echo '[{"type":"result","result":"ok"}]'`, 'exit 0']);
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 5_000 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('output-unwrappable');
  });

  it('does not treat an ARRAY `usage` as a usage record', async () => {
    // `isRecord` admitting arrays is invisible at the envelope (an array has no
    // `type` key either way) and visible HERE: an array `usage` read as a record
    // reports "missing one or more token fields", i.e. that a usage object was
    // present and incomplete. It was not present at all, and the two reasons
    // send a reader to different places.
    const binary = script('json-array-usage.sh', [
      `echo '{"type":"result","result":"ok","usage":[1,2,3]}'`,
      'exit 0',
    ]);
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 5_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.telemetry?.rawTokens.status).toBe('unavailable');
    if (result.telemetry?.rawTokens.status !== 'unavailable') return;
    expect(result.telemetry.rawTokens.reasons.join(' ')).toContain('omitted usage');
    expect(result.telemetry.rawTokens.reasons.join(' ')).not.toContain('missing one or more');
  });

  it('fails closed when the envelope is there but its `result` is not a string', async () => {
    const binary = script('json-badresult.sh', [
      `echo '{"type":"result","result":{"nested":"object"}}'`,
      'exit 0',
    ]);
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 5_000 });
    expect(result.ok).toBe(false);
    if (result.ok || result.kind !== 'output-unwrappable') return;
    expect(result.detail).toContain('no string `result` field');
  });

  it('reports a non-zero exit with both streams as evidence', async () => {
    const binary = script('fail.sh', ['echo "partial"', 'echo "not logged in" >&2', 'exit 3']);
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 5_000 });
    expect(result).toMatchObject({ ok: false, kind: 'nonzero-exit', code: 3, stderr: 'not logged in\n' });
  });

  it('does not truncate a reply larger than one pipe buffer', async () => {
    // The drain grace only has to cover what is still in flight at `exit`;
    // `close` short-circuits it whenever stdio actually reaches EOF, which is
    // every well-behaved binary. This proves the fast path stayed the fast one.
    const binary = script('big.sh', ["awk 'BEGIN { for (i = 0; i < 20000; i++) print \"line\", i }'"]);
    const started = Date.now();
    const result = await createCursorInvoker({ binary })({ prompt: 'p', cwd: dir, timeoutMs: 20_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stdout.split('\n')).toHaveLength(20_001);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('reports a binary that is not there as spawn-failed, naming the override', async () => {
    const result = await createCursorInvoker({ binary: join(dir, 'not-installed') })({
      prompt: 'p',
      cwd: dir,
      timeoutMs: 5_000,
    });
    expect(result).toMatchObject({ ok: false, kind: 'spawn-failed' });
    if (result.ok || result.kind !== 'spawn-failed') return;
    expect(result.detail).toContain('WCAG_BOT_CURSOR_BIN');
  });

  it('passes the prompt as ONE argv element, in the cwd it was given', async () => {
    // `shell: false` and an args array: a prompt holds quotes, backticks, `$`
    // and newlines, and through a shell that is an injection surface.
    const argsFile = join(dir, 'args.txt');
    const binary = script('args.sh', [`printf '%s\\n' "$@" > ${JSON.stringify(argsFile)}`, 'pwd', 'exit 0']);
    const prompt = 'a `backtick` and $HOME and "quotes"\nand a second line';
    const result = await createCursorInvoker({ binary })({ prompt, cwd: dir, timeoutMs: 5_000 });

    expect(result.ok).toBe(true);
    expect(readFileSync(argsFile, 'utf8')).toBe(
      ['-p', prompt, '--output-format', 'json', '--trust', '--mode', 'ask', ''].join('\n'),
    );
    if (!result.ok) return;
    expect(result.stdout.trim()).toContain(dir.replace(/^\/private/, ''));
  });
});

/* ------------------------------------------------------------------------- *
 * The round-15 end-to-end shape, through the module a host actually loads
 * ------------------------------------------------------------------------- */

posixOnly('WCAG_BOT_CURSOR_BIN pointed at a launcher that hangs', () => {
  /**
   * The reported failure was not "the invoker's promise is pending" — it was
   * `wcag run` printing nothing and being watchdog-killed at 75 s. So this
   * drives `dist/loadable.js`, the module `--fixer` loads, with the two
   * environment variables a host sets, and requires the ticket to come back as
   * a refusal the runner turns into `FIX-REFUSED`.
   *
   * Imported with a cache-busting query because that module reads the
   * environment **once, at load**, when it constructs the provider.
   */
  it('escalates as a refusal at the configured budget instead of hanging', async () => {
    const repoRoot = join(dir, 'repo');
    mkdirSync(join(repoRoot, dirname(SOURCE_REL)), { recursive: true });
    writeFileSync(join(repoRoot, SOURCE_REL), SOURCE_TEXT, 'utf8');
    const binary = script('hang.sh', [...helperHoldingStdout(join(dir, 'e2e.pid'), 60), 'sleep 60']);

    const saved = { bin: process.env.WCAG_BOT_CURSOR_BIN, ms: process.env.WCAG_BOT_CURSOR_TIMEOUT_MS };
    process.env.WCAG_BOT_CURSOR_BIN = binary;
    process.env.WCAG_BOT_CURSOR_TIMEOUT_MS = '3000';
    try {
      const url = new URL('../dist/loadable.js', import.meta.url).href;
      const { fix } = (await import(/* @vite-ignore */ `${url}?e2e=${Date.now()}`)) as {
        fix: (req: FixRequest) => Promise<FixOutcome>;
      };
      // No `codemod` in the hint, so the deterministic provider refuses first
      // and the model provider sees the identical request — the fallback shape
      // this package exists to add.
      const req = makeRequest({ hint: { repoRoot, files: [SOURCE_REL] } } as Partial<FixRequest>);

      const started = Date.now();
      const outcome = await fix(req);
      const elapsed = Date.now() - started;

      expect(outcome.ok).toBe(false);
      if (outcome.ok) return;
      expect(outcome.reason).toContain('model-timeout');
      expect(outcome.reason).toContain('3000 ms');
      expect(outcome.attempted?.map((a) => a.outcome)).toEqual(['refused', 'refused']);
      // ~3 s, not 75 s. The upper bound is the stated worst case with room for a
      // loaded CI box: timeoutMs + KILL_GRACE_MS + DRAIN_GRACE_MS.
      expect(elapsed).toBeGreaterThanOrEqual(3_000);
      expect(elapsed).toBeLessThan(12_000);

      // And the helper the launcher backgrounded went with it.
      expect(await waitForDeath(await readPidFile(join(dir, 'e2e.pid')))).toBe(true);
    } finally {
      if (saved.bin === undefined) delete process.env.WCAG_BOT_CURSOR_BIN;
      else process.env.WCAG_BOT_CURSOR_BIN = saved.bin;
      if (saved.ms === undefined) delete process.env.WCAG_BOT_CURSOR_TIMEOUT_MS;
      else process.env.WCAG_BOT_CURSOR_TIMEOUT_MS = saved.ms;
    }
    // Above the 12 s this test asserts, for the reason given on the test before
    // it: the assertion is the diagnosis, vitest's default is not.
  }, 20_000);
});
