import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WRAPPER_EXIT, main, parseArgs, readConfig, readSpent } from '../../../scripts/fix-oracle.mjs';

let runDir;

beforeEach(() => {
  runDir = mkdtempSync(join(tmpdir(), 'wcag-fix-oracle-'));
});
afterEach(() => {
  rmSync(runDir, { recursive: true, force: true });
});

const env = (over = {}) => ({
  WCAG_FIX_GOAT_REPO: '/goat',
  WCAG_FIX_TARGET_REPO: '/target',
  WCAG_FIX_BASELINE_REF: '5a5bad07',
  WCAG_FIX_KEY: 'act:e086e5',
  WCAG_FIX_RUN_DIR: runDir,
  ...over,
});

/** A stand-in for the acceptance harness. Records what it was asked to run. */
const fakeRun = (status, calls = []) => (cmd, args, opts) => {
  calls.push({ cmd, args, opts });
  return { status, stdout: `oracle said ${status}\n`, stderr: '' };
};

describe('parseArgs', () => {
  it('takes a story', () => {
    expect(parseArgs(['--story', 'components-checkbox--playground'])).toEqual({
      story: 'components-checkbox--playground',
    });
  });

  it('takes args alongside the story', () => {
    expect(parseArgs(['--story', 'a--b', '--args', 'label:'])).toEqual({ story: 'a--b', args: 'label:' });
  });

  it('refuses a missing story — it is the whole question', () => {
    expect(() => parseArgs([])).toThrow(/--story is required/);
  });

  it('refuses a flag the seat should not be setting per run', () => {
    // Baseline ref, key and target repo are per-ticket constants. Letting the
    // seat pass one per run is a chance per run to grade against the wrong tree.
    expect(() => parseArgs(['--baseline-ref', 'main'])).toThrow(/unknown flag/);
  });
});

describe('readConfig', () => {
  it('reads a complete environment', () => {
    const c = readConfig(env());
    expect(c.ok).toBe(true);
    expect(c.maxRuns).toBe(4);
    expect(c.port).toBe(10021);
  });

  it('names every missing variable at once', () => {
    const c = readConfig({ WCAG_FIX_GOAT_REPO: '/goat' });
    expect(c.ok).toBe(false);
    expect(c.missing).toHaveLength(4);
  });

  it('treats a blank variable as missing, not as a value', () => {
    expect(readConfig(env({ WCAG_FIX_BASELINE_REF: '  ' })).missing).toEqual(['WCAG_FIX_BASELINE_REF']);
  });

  it('refuses a non-integer cap rather than falling back to the default', () => {
    // Falling back would silently restore an unbounded-feeling budget after a
    // typo, which is the "safe-looking default" shape.
    expect(readConfig(env({ WCAG_FIX_MAX_ORACLE_RUNS: 'lots' })).ok).toBe(false);
  });

  it('refuses a zero cap', () => {
    expect(readConfig(env({ WCAG_FIX_MAX_ORACLE_RUNS: '0' })).ok).toBe(false);
  });
});

describe('main — the cap', () => {
  it('runs the harness and passes the exit code through', () => {
    const calls = [];
    const code = main(['--story', 'components-checkbox--playground'], env(), {
      run: fakeRun(4, calls),
      log: () => {},
    });
    expect(code).toBe(4);
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toContain('--baseline-ref');
    expect(calls[0].args).toContain('5a5bad07');
    expect(calls[0].args).toContain('act:e086e5');
  });

  it('passes --args through only when given', () => {
    const withArgs = [];
    main(['--story', 'a--b', '--args', 'label:'], env(), { run: fakeRun(0, withArgs), log: () => {} });
    expect(withArgs[0].args).toContain('--args');

    const without = [];
    main(['--story', 'a--b'], env(), { run: fakeRun(0, without), log: () => {} });
    expect(without[0].args).not.toContain('--args');
  });

  it('refuses the run after the cap is spent, and says so as a refusal', () => {
    const calls = [];
    const e = env({ WCAG_FIX_MAX_ORACLE_RUNS: '2' });
    expect(main(['--story', 'a--b'], e, { run: fakeRun(4, calls), log: () => {} })).toBe(4);
    expect(main(['--story', 'a--b'], e, { run: fakeRun(4, calls), log: () => {} })).toBe(4);

    let message = '';
    const code = main(['--story', 'a--b'], e, {
      run: fakeRun(4, calls),
      log: (m) => { message += m; },
    });
    expect(code).toBe(WRAPPER_EXIT.CAP_SPENT);
    expect(calls).toHaveLength(2); // the third never reached the harness
    expect(message).toMatch(/cap spent/);
    expect(message).toMatch(/refusal, not a failure of your fix/);
  });

  it('counts a run before it starts, so a killed run still spends its budget', () => {
    // A run that dies mid-flight has already consumed its 60-95 seconds and its
    // disk. Counting only on success would let a repeatedly-timing-out loop
    // spend the budget forever.
    main(['--story', 'a--b'], env(), {
      run: () => { throw new Error('killed'); },
      log: () => {},
    });
    expect(readSpent(runDir)).toBe(1);
  });

  it('survives a corrupt counter by treating it as zero spent', () => {
    writeFileSync(join(runDir, 'oracle-runs.count'), 'not a number\n');
    expect(readSpent(runDir)).toBe(0);
  });

  it('writes a transcript naming the story, the args and the exit code', () => {
    main(['--story', 'components-checkbox--playground', '--args', 'label:'], env(), {
      run: fakeRun(4),
      log: () => {},
    });
    const transcript = readFileSync(join(runDir, 'oracle-01.log'), 'utf8');
    expect(transcript).toMatch(/story: components-checkbox--playground/);
    expect(transcript).toMatch(/args: label:/);
    expect(transcript).toMatch(/exit: 4/);
    expect(transcript).toMatch(/oracle said 4/);
  });

  it('appends one jsonl row per run, so runs are countable in the ledger', () => {
    const e = env();
    main(['--story', 'a--b'], e, { run: fakeRun(4), log: () => {} });
    main(['--story', 'c--d'], e, { run: fakeRun(0), log: () => {} });
    const rows = readFileSync(join(runDir, 'oracle-runs.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ attempt: 1, story: 'a--b', exit: 4 });
    expect(rows[1]).toMatchObject({ attempt: 2, story: 'c--d', exit: 0 });
  });

  it('refuses with a usage exit when the harness never configured it', () => {
    let message = '';
    const code = main(['--story', 'a--b'], {}, { run: fakeRun(0), log: (m) => { message += m; } });
    expect(code).toBe(WRAPPER_EXIT.USAGE);
    expect(message).toMatch(/Nothing is inferred/);
  });

  it('treats a harness that reports no status as inconclusive, never as a pass', () => {
    const code = main(['--story', 'a--b'], env(), {
      run: () => ({ status: null, stdout: '', stderr: 'spawn failed' }),
      log: () => {},
    });
    expect(code).toBe(5);
  });
});

/**
 * **The seat's oracle must be able to reach a verdict at all.**
 *
 * Measured on the first live `wcag drive` run, 2026-09-02, MOS-1914. The seat
 * ran this wrapper exactly as its brief instructed and got a usage error rather
 * than a verdict: the wrapper passed `--key`, `acceptance.mjs` has no `--param`
 * flag by design, and every `pattern:` key declares required params. So the
 * tool built to close "the seat cannot run the verifier that judges it" could
 * not reach a verdict for the class of keys it will mostly face — and it spent
 * one run from the cap to say so.
 */
describe('a compiled spec reaches the harness instead of a bare key', () => {
  it('passes --spec when WCAG_FIX_SPEC_PATH is set, and never --key beside it', () => {
    const calls = [];
    main(['--story', 'a--b'], env({ WCAG_FIX_SPEC_PATH: '/tmp/spec.json' }), {
      log: () => {},
      run: fakeRun(0, calls),
    });
    const args = calls[0].args;
    expect(args).toContain('--spec');
    expect(args[args.indexOf('--spec') + 1]).toBe('/tmp/spec.json');
    expect(args).not.toContain('--key');
  });

  it('still passes --key when no spec was compiled', () => {
    const calls = [];
    main(['--story', 'a--b'], env(), { log: () => {}, run: fakeRun(0, calls) });
    const args = calls[0].args;
    expect(args).toContain('--key');
    expect(args).not.toContain('--spec');
  });

  it('treats a blank spec path as absent rather than as an empty path', () => {
    const calls = [];
    main(['--story', 'a--b'], env({ WCAG_FIX_SPEC_PATH: '   ' }), {
      log: () => {},
      run: fakeRun(0, calls),
    });
    expect(calls[0].args).toContain('--key');
  });

  it('records which one it used in the transcript', () => {
    main(['--story', 'a--b'], env({ WCAG_FIX_SPEC_PATH: '/tmp/spec.json' }), {
      log: () => {},
      run: fakeRun(0, []),
    });
    const written = readFileSync(join(runDir, 'oracle-01.log'), 'utf8');
    expect(written).toContain('spec: /tmp/spec.json');
    expect(written).not.toMatch(/^key:/m);
  });
});

/**
 * **The seat must not have to guess the args its spec was compiled against.**
 *
 * Measured on the first successful live run, 2026-09-02, MOS-1914. The driver
 * compiled the spec with `--args`, so `substrate.harnessUrl` carried them. The
 * seat called this wrapper without `--args`; the computed URL had none; the
 * harness refused the mismatch — correctly, since grading a spec against a
 * different page is a wrong verdict rather than a missing one. One run of four
 * spent on a value the harness already knew.
 */
describe('the args the spec was compiled with reach the harness', () => {
  it('uses WCAG_FIX_ARGS when the seat named none', () => {
    const calls = [];
    main(['--story', 'a--b'], env({ WCAG_FIX_ARGS: 'instructionText:Pick one' }), {
      log: () => {},
      run: fakeRun(0, calls),
    });
    const args = calls[0].args;
    expect(args[args.indexOf('--args') + 1]).toBe('instructionText:Pick one');
  });

  it('lets the seat override them, because a probe is allowed a different case', () => {
    const calls = [];
    main(['--story', 'a--b', '--args', 'label:'], env({ WCAG_FIX_ARGS: 'instructionText:Pick one' }), {
      log: () => {},
      run: fakeRun(0, calls),
    });
    const args = calls[0].args;
    expect(args[args.indexOf('--args') + 1]).toBe('label:');
  });

  it('passes no --args at all when neither side supplies any', () => {
    const calls = [];
    main(['--story', 'a--b'], env(), { log: () => {}, run: fakeRun(0, calls) });
    expect(calls[0].args).not.toContain('--args');
  });

  it('records the args it actually used, not the ones the seat typed', () => {
    main(['--story', 'a--b'], env({ WCAG_FIX_ARGS: 'instructionText:Pick one' }), {
      log: () => {},
      run: fakeRun(0, []),
    });
    expect(readFileSync(join(runDir, 'oracle-01.log'), 'utf8')).toContain('args: instructionText:Pick one');
  });
});
