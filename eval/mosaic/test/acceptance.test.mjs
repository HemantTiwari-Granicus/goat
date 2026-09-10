/**
 * Unit tests for the two things that must be checkable with no live browser,
 * no git, no pnpm and no Storybook: CLI arg validation and the FAIL/PASS ->
 * exit-code mapping. `runArm`/`runAcceptance` are exercised too, but only
 * against fakes injected at the `deps` seam — never a real process.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { withSpecId } from '@wcag-bot/assertion-spec';
import { compileFromKey } from '@wcag-bot/gate0';
import {
  EXIT_CODES,
  SpecRefusalError,
  UsageError,
  beginActiveRun,
  canonicalIframeUrl,
  decideOutcome,
  decideRegression,
  parseCliArgs,
  performEmergencyCleanup,
  resetActiveResources,
  resolveSpec,
  runAcceptance,
  runArm,
  setActiveServer,
  trackTempWorktree,
  withReadinessSetup,
} from '../lib.mjs';

const dirs = [];
function tmp() {
  const d = mkdtempSync(join(tmpdir(), 'wcag-mosaic-test-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
});

const BASE_ARGS = () => {
  const repo = tmp();
  return [
    '--target-repo', repo,
    '--story', 'components-button--playground',
    '--key', 'act:97a4e1',
    '--baseline-ref', 'develop',
  ];
};

describe('parseCliArgs', () => {
  it('accepts the minimal valid contract and defaults --port to 10021', () => {
    const opts = parseCliArgs(BASE_ARGS());
    expect(opts.port).toBe(10021);
    expect(opts.key).toBe('act:97a4e1');
    expect(opts.specPath).toBeUndefined();
    expect(opts.fixRef).toBeUndefined();
    expect(opts.args).toBeUndefined();
  });

  it('accepts --spec in place of --key, and an explicit --port/--args/--fix-ref', () => {
    const repo = tmp();
    const specPath = join(tmp(), 'spec.json');
    writeFileSync(specPath, '{}', 'utf8');
    const opts = parseCliArgs([
      '--target-repo', repo,
      '--story', 'components-button--playground',
      '--spec', specPath,
      '--baseline-ref', 'develop',
      '--fix-ref', 'MOS-1-fix',
      '--port', '10099',
      '--args', 'tooltip:string',
    ]);
    expect(opts.specPath).toBe(specPath);
    expect(opts.key).toBeUndefined();
    expect(opts.fixRef).toBe('MOS-1-fix');
    expect(opts.port).toBe(10099);
    expect(opts.args).toBe('tooltip:string');
  });

  it('supports --flag=value form', () => {
    const repo = tmp();
    const opts = parseCliArgs([
      `--target-repo=${repo}`,
      '--story=components-button--playground',
      '--key=act:97a4e1',
      '--baseline-ref=develop',
    ]);
    expect(opts.story).toBe('components-button--playground');
  });

  for (const missing of ['target-repo', 'story', 'baseline-ref']) {
    it(`refuses when required --${missing} is absent`, () => {
      const args = BASE_ARGS().filter((_, i, arr) => arr[i - 1] !== `--${missing}` && arr[i] !== `--${missing}`);
      expect(() => parseCliArgs(args)).toThrow(UsageError);
      expect(() => parseCliArgs(args)).toThrow(new RegExp(`--${missing}`));
    });
  }

  it('refuses when neither --key nor --spec is supplied', () => {
    const args = BASE_ARGS().filter((_, i, arr) => arr[i - 1] !== '--key' && arr[i] !== '--key');
    expect(() => parseCliArgs(args)).toThrow(/missing required --key or --spec/);
  });

  it('refuses when both --key and --spec are supplied', () => {
    const repo = tmp();
    const specPath = join(tmp(), 'spec.json');
    writeFileSync(specPath, '{}', 'utf8');
    expect(() =>
      parseCliArgs([
        '--target-repo', repo,
        '--story', 's',
        '--key', 'act:97a4e1',
        '--spec', specPath,
        '--baseline-ref', 'develop',
      ]),
    ).toThrow(/exactly one of --key or --spec/);
  });

  it('treats an explicitly empty --target-repo as a usage error, not "absent"', () => {
    expect(() => parseCliArgs(['--target-repo', '', '--story', 's', '--key', 'k', '--baseline-ref', 'r'])).toThrow(
      /--target-repo must not be empty/,
    );
  });

  it('treats an explicitly empty --fix-ref as a usage error', () => {
    const args = [...BASE_ARGS(), '--fix-ref', ''];
    expect(() => parseCliArgs(args)).toThrow(/--fix-ref must not be empty/);
  });

  it('treats an explicitly empty --args as a usage error', () => {
    const args = [...BASE_ARGS(), '--args', ''];
    expect(() => parseCliArgs(args)).toThrow(/--args must not be empty/);
  });

  it('treats an explicitly empty --port as a usage error rather than falling back to the default', () => {
    const args = [...BASE_ARGS(), '--port', ''];
    expect(() => parseCliArgs(args)).toThrow(/--port must not be empty/);
  });

  for (const bad of ['0', '-1', '65536', 'abc', '10021.5']) {
    it(`refuses --port ${JSON.stringify(bad)}`, () => {
      const args = [...BASE_ARGS(), '--port', bad];
      expect(() => parseCliArgs(args)).toThrow(UsageError);
    });
  }

  it('refuses an unknown flag', () => {
    const args = [...BASE_ARGS(), '--nonesuch', 'x'];
    expect(() => parseCliArgs(args)).toThrow(/unknown flag/);
  });

  it('refuses a bare positional argument', () => {
    const args = [...BASE_ARGS(), 'positional'];
    expect(() => parseCliArgs(args)).toThrow(/positional argument/);
  });

  it('refuses a flag with no following value', () => {
    const repo = tmp();
    expect(() => parseCliArgs(['--target-repo', repo, '--story'])).toThrow(/--story requires a value/);
  });

  it('refuses a --target-repo that does not exist', () => {
    const args = BASE_ARGS();
    args[1] = join(args[1], 'does-not-exist');
    expect(() => parseCliArgs(args)).toThrow(/does not exist/);
  });

  it('refuses a --spec file that does not exist', () => {
    const repo = tmp();
    expect(() =>
      parseCliArgs([
        '--target-repo', repo,
        '--story', 's',
        '--spec', join(repo, 'missing.json'),
        '--baseline-ref', 'develop',
      ]),
    ).toThrow(/--spec file does not exist/);
  });

  it('never infers --target-repo from the working directory when absent', () => {
    const args = BASE_ARGS().filter((_, i, arr) => arr[i - 1] !== '--target-repo' && arr[i] !== '--target-repo');
    expect(() => parseCliArgs(args)).toThrow(/missing required --target-repo/);
  });
});

describe('canonicalIframeUrl', () => {
  it('builds the literal form from TARGET REPO FACTS when --args is given', () => {
    const url = canonicalIframeUrl({ port: 10021, story: 'components-button--playground', args: 'tooltip:string' });
    expect(url).toBe('http://localhost:10021/iframe.html?id=components-button--playground&viewMode=story&args=tooltip:string');
  });

  it('omits &args when none is given', () => {
    const url = canonicalIframeUrl({ port: 10021, story: 'components-button--playground' });
    expect(url).not.toMatch(/args=/);
  });

  it('percent-encodes an unsafe story id', () => {
    const url = canonicalIframeUrl({ port: 10021, story: 'a b' });
    expect(url).toContain('id=a%20b');
  });
});

describe('decideOutcome', () => {
  const PASS = { ok: true, verdict: 'PASS', evidence: 'e' };
  const FAIL = { ok: true, verdict: 'FAIL', evidence: 'e' };
  const INCONCLUSIVE = { ok: true, verdict: 'INCONCLUSIVE', evidence: 'e' };
  const ERROR = { ok: false, error: 'boom' };

  it('SUCCESS(0): baseline FAIL, fix PASS', () => {
    expect(decideOutcome({ baseline: FAIL, fix: PASS }).code).toBe(EXIT_CODES.SUCCESS);
  });

  it('BASELINE_VACUOUS(3): baseline PASS regardless of the fix arm', () => {
    expect(decideOutcome({ baseline: PASS, fix: PASS }).code).toBe(EXIT_CODES.BASELINE_VACUOUS);
    expect(decideOutcome({ baseline: PASS, fix: FAIL }).code).toBe(EXIT_CODES.BASELINE_VACUOUS);
  });

  it('FIX_STILL_FAILS(4): baseline FAIL, fix FAIL', () => {
    expect(decideOutcome({ baseline: FAIL, fix: FAIL }).code).toBe(EXIT_CODES.FIX_STILL_FAILS);
  });

  it('INCONCLUSIVE(5): baseline abstains', () => {
    expect(decideOutcome({ baseline: INCONCLUSIVE, fix: PASS }).code).toBe(EXIT_CODES.INCONCLUSIVE);
  });

  it('INCONCLUSIVE(5): fix abstains', () => {
    expect(decideOutcome({ baseline: FAIL, fix: INCONCLUSIVE }).code).toBe(EXIT_CODES.INCONCLUSIVE);
  });

  it('INCONCLUSIVE(5): baseline arm harness error', () => {
    const r = decideOutcome({ baseline: ERROR, fix: PASS });
    expect(r.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(r.message).toMatch(/baseline arm errored/);
  });

  it('INCONCLUSIVE(5): fix arm harness error', () => {
    const r = decideOutcome({ baseline: FAIL, fix: ERROR });
    expect(r.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(r.message).toMatch(/fix arm errored/);
  });

  it('INCONCLUSIVE(5): baseline arm returns an unrecognized verdict', () => {
    const r = decideOutcome({ baseline: { ok: true, verdict: 'UNKNOWN', evidence: 'e' }, fix: PASS });
    expect(r.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(r.message).toMatch(/unrecognized verdict/);
  });

  it('INCONCLUSIVE(5): fix arm returns an unrecognized verdict', () => {
    const r = decideOutcome({ baseline: FAIL, fix: { ok: true, verdict: 'MAYBE', evidence: 'e' } });
    expect(r.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(r.message).toMatch(/unrecognized verdict/);
  });

  it('CLEANUP_FAILED(6): teardown failure on an otherwise-successful run', () => {
    const r = decideOutcome({
      baseline: FAIL,
      fix: { ...PASS, teardownFailures: ['failed to remove temp worktree /tmp/x'] },
    });
    expect(r.code).toBe(EXIT_CODES.CLEANUP_FAILED);
    expect(r.message).toMatch(/CLEANUP-FAILED/);
    expect(r.message).toMatch(/failed to remove temp worktree/);
  });

  it('CLEANUP_FAILED(6): teardown failure overrides a vacuous baseline', () => {
    const r = decideOutcome({
      baseline: { ...PASS, teardownFailures: ['port 10021 did not become free'] },
      fix: PASS,
    });
    expect(r.code).toBe(EXIT_CODES.CLEANUP_FAILED);
  });

  it('an abstain never counts as a PASS even when the other arm looks perfect', () => {
    // The named failure mode, stated as a property: no combination containing
    // INCONCLUSIVE or ok:false may produce EXIT_CODES.SUCCESS.
    const arms = [PASS, FAIL, INCONCLUSIVE, ERROR];
    for (const baseline of arms) {
      for (const fix of arms) {
        if (baseline === INCONCLUSIVE || fix === INCONCLUSIVE || !baseline.ok || !fix.ok) {
          expect(decideOutcome({ baseline, fix }).code).not.toBe(EXIT_CODES.SUCCESS);
        }
      }
    }
  });
});

describe('withReadinessSetup', () => {
  const specBase = {
    specVersion: 1,
    ticket: { key: 'k', url: 'about:blank', title: 't', body: '' },
    criterion: { wcagSc: '1.4.13', level: 'AA' },
    target: { selector: '#storybook-root button' },
    assertions: [{ kind: 'behavior', id: 'tooltip', scenario: 'focus-exposes-description', params: { actions: '#storybook-root button' } }],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  };

  it('adds a waitFor setup step when the substrate has none', () => {
    const spec = withSpecId({
      ...specBase,
      substrate: { kind: 'component', harnessUrl: 'http://localhost:10021/iframe.html', component: 's', fixture: 'default' },
    });
    const out = withReadinessSetup(spec);
    expect(out.substrate.setup).toEqual([{ do: 'waitFor', selector: '#storybook-root button' }]);
  });

  it('leaves an existing setup untouched', () => {
    const spec = withSpecId({
      ...specBase,
      substrate: {
        kind: 'component',
        harnessUrl: 'http://localhost:10021/iframe.html',
        component: 's',
        fixture: 'default',
        setup: [{ do: 'click', selector: '#open' }],
      },
    });
    const out = withReadinessSetup(spec);
    expect(out).toBe(spec);
  });

  it('leaves a page substrate untouched', () => {
    const spec = withSpecId({ ...specBase, substrate: { kind: 'page', url: 'http://localhost:10021/' } });
    expect(withReadinessSetup(spec)).toBe(spec);
  });
});

describe('resolveSpec', () => {
  const opts = { port: 10021, story: 'components-button--playground', args: undefined };

  it('compiles a --key with no required params (an act: rule) and injects readiness setup', () => {
    const spec = resolveSpec({ ...opts, key: 'act:97a4e1' });
    expect(spec.substrate.harnessUrl).toBe(canonicalIframeUrl(opts));
    expect(spec.substrate.setup).toEqual([{ do: 'waitFor', selector: spec.target.selector }]);
  });

  it('refuses a pattern key that needs params the CLI has no flag for, naming compile-spec.mjs', () => {
    expect(() => resolveSpec({ ...opts, key: 'pattern:keyboard-focus-exposes-tooltip' })).toThrow(SpecRefusalError);
    try {
      resolveSpec({ ...opts, key: 'pattern:keyboard-focus-exposes-tooltip' });
      expect.unreachable();
    } catch (err) {
      expect(err.message).toMatch(/compile-spec\.mjs/);
      expect(err.message).toMatch(/actions/);
    }
  });

  it('accepts a --spec file whose harnessUrl matches --port/--story/--args exactly', () => {
    const harnessUrl = canonicalIframeUrl(opts);
    const compiled = compileFromKey({
      key: 'act:97a4e1',
      params: {},
      ticket: { key: 'k', url: 'about:blank', title: 't', body: '' },
      substrate: { kind: 'component', harnessUrl, component: opts.story, fixture: 'default' },
    });
    expect(compiled.ok).toBe(true);
    const dir = tmp();
    const specPath = join(dir, 'spec.json');
    writeFileSync(specPath, JSON.stringify(compiled.spec), 'utf8');
    const spec = resolveSpec({ ...opts, specPath });
    // Readiness is added on THIS path too, so the id is recomputed rather than
    // carried over. It used to be added only on the --key path, and --spec is
    // the only path `wcag drive` uses — see the comment in `resolveSpec`.
    expect(spec.substrate.setup).toEqual([{ do: 'waitFor', selector: spec.target.selector }]);
    expect(spec.specId).not.toBe(compiled.spec.specId);
    expect(spec.substrate.harnessUrl).toBe(compiled.spec.substrate.harnessUrl);
    expect(spec.assertions).toEqual(compiled.spec.assertions);
  });

  it('leaves a --spec file that already carries a readiness step exactly as it is', () => {
    const harnessUrl = canonicalIframeUrl(opts);
    const compiled = compileFromKey({
      key: 'act:97a4e1',
      params: {},
      ticket: { key: 'k', url: 'about:blank', title: 't', body: '' },
      substrate: { kind: 'component', harnessUrl, component: opts.story, fixture: 'default' },
    });
    const ready = withReadinessSetup(compiled.spec);
    const dir = tmp();
    const specPath = join(dir, 'spec.json');
    writeFileSync(specPath, JSON.stringify(ready), 'utf8');
    // Idempotent: a spec compiled by `compile-spec.mjs` must survive unchanged,
    // id included, or the evidence directory would name a spec nobody ran.
    expect(resolveSpec({ ...opts, specPath }).specId).toBe(ready.specId);
  });

  it('refuses a --spec whose harnessUrl does not match --port/--story/--args, rather than silently retargeting', () => {
    const compiled = compileFromKey({
      key: 'act:97a4e1',
      params: {},
      ticket: { key: 'k', url: 'about:blank', title: 't', body: '' },
      substrate: {
        kind: 'component',
        harnessUrl: canonicalIframeUrl({ port: 9999, story: 'other--story' }),
        component: 'other--story',
        fixture: 'default',
      },
    });
    const dir = tmp();
    const specPath = join(dir, 'spec.json');
    writeFileSync(specPath, JSON.stringify(compiled.spec), 'utf8');
    expect(() => resolveSpec({ ...opts, specPath })).toThrow(/does not match the URL computed/);
  });

  it('refuses a --spec with a page substrate', () => {
    const spec = withSpecId({
      specVersion: 1,
      ticket: { key: 'k', url: 'about:blank', title: 't', body: '' },
      criterion: { wcagSc: '1.4.13', level: 'AA' },
      substrate: { kind: 'page', url: 'http://localhost:10021/' },
      target: { selector: 'body' },
      assertions: [{ kind: 'ax-node', id: 'x', selector: 'body', expect: { role: 'main' } }],
      scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
    });
    const dir = tmp();
    const specPath = join(dir, 'spec.json');
    writeFileSync(specPath, JSON.stringify(spec), 'utf8');
    expect(() => resolveSpec({ ...opts, specPath })).toThrow(/substrate.kind must be "component"/);
  });

  it('refuses a --spec file that has been hand-tampered (specId no longer matches content)', () => {
    const harnessUrl = canonicalIframeUrl(opts);
    const compiled = compileFromKey({
      key: 'act:97a4e1',
      params: {},
      ticket: { key: 'k', url: 'about:blank', title: 't', body: '' },
      substrate: { kind: 'component', harnessUrl, component: opts.story, fixture: 'default' },
    });
    const tampered = { ...compiled.spec, target: { ...compiled.spec.target, selector: 'button.evil' } };
    const dir = tmp();
    const specPath = join(dir, 'spec.json');
    writeFileSync(specPath, JSON.stringify(tampered), 'utf8');
    expect(() => resolveSpec({ ...opts, specPath })).toThrow(UsageError);
  });
});

/** A minimal fake `deps` — every call recorded, nothing touches a real process. */
function fakeDeps(overrides = {}) {
  const calls = [];
  const stopped = [];
  const base = {
    log: () => {},
    async mkTempWorktreeDir(label) {
      calls.push(['mkTempWorktreeDir', label]);
      return `/tmp/fake-${label}`;
    },
    async gitWorktreeAdd(targetRepo, dir, ref) {
      calls.push(['gitWorktreeAdd', targetRepo, dir, ref]);
    },
    async gitWorktreeRemove(targetRepo, dir) {
      calls.push(['gitWorktreeRemove', targetRepo, dir]);
    },
    async installDeps(cwd) {
      calls.push(['installDeps', cwd]);
    },
    async buildEsm(cwd) {
      calls.push(['buildEsm', cwd]);
    },
    async startStorybook(cwd, port, { onSpawned } = {}) {
      calls.push(['startStorybook', cwd, port]);
      const handle = { async stop() { stopped.push(port); } };
      onSpawned?.(handle);
      return handle;
    },
    async waitForHttp200(url) {
      calls.push(['waitForHttp200', url]);
    },
    async waitForPortFree(port) {
      calls.push(['waitForPortFree', port]);
    },
    async runGate() {
      calls.push(['runGate']);
      return { verdict: 'FAIL', evidence: 'fake evidence' };
    },
  };
  return { deps: { ...base, ...overrides }, calls, stopped };
}

describe('runArm (fakes at the deps seam — no real process anywhere)', () => {
  const opts = { targetRepo: '/repo', port: 10021, story: 's', args: undefined };
  const spec = { substrate: { kind: 'component' } };

  it('the baseline arm creates and removes a temp worktree around a successful run', async () => {
    const { deps, calls } = fakeDeps();
    const result = await runArm({ armName: 'baseline', ref: 'develop', opts, spec, deps });
    expect(result).toEqual({ ok: true, verdict: 'FAIL', evidence: 'fake evidence', teardownFailures: [] });
    expect(calls[0]).toEqual(['mkTempWorktreeDir', 'baseline']);
    expect(calls).toContainEqual(['gitWorktreeAdd', '/repo', '/tmp/fake-baseline', 'develop']);
    expect(calls).toContainEqual(['installDeps', '/tmp/fake-baseline']);
    expect(calls.at(-1)).toEqual(['gitWorktreeRemove', '/repo', '/tmp/fake-baseline']);
  });

  it('the fix arm with no ref builds the working tree in place — never calls git worktree add', async () => {
    const { deps, calls } = fakeDeps();
    await runArm({ armName: 'fix', ref: undefined, opts, spec, deps });
    expect(calls.some((c) => c[0] === 'gitWorktreeAdd')).toBe(false);
    expect(calls.some((c) => c[0] === 'gitWorktreeRemove')).toBe(false);
    expect(calls).toContainEqual(['installDeps', '/repo']);
  });

  it('a gitWorktreeAdd failure funnels into ok:false and still removes the temp worktree', async () => {
    const { deps, calls } = fakeDeps({
      async gitWorktreeAdd() {
        throw new Error('ref does not exist');
      },
    });
    const result = await runArm({ armName: 'baseline', ref: 'no-such-ref', opts, spec, deps });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/ref does not exist/);
    expect(calls.some((c) => c[0] === 'gitWorktreeRemove')).toBe(true);
    // installDeps/buildEsm must never run against a worktree that was never created.
    expect(calls.some((c) => c[0] === 'installDeps')).toBe(false);
  });

  it('a build failure stops storybook and frees the port even though it never started', async () => {
    const { deps, calls, stopped } = fakeDeps({
      async buildEsm() {
        throw new Error('tsc failed');
      },
    });
    const result = await runArm({ armName: 'fix', ref: undefined, opts, spec, deps });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/tsc failed/);
    expect(calls.some((c) => c[0] === 'startStorybook')).toBe(false);
    expect(stopped).toEqual([]);
  });

  it('an HTTP-timeout failure still stops storybook and frees the port', async () => {
    const { deps, calls, stopped } = fakeDeps({
      async waitForHttp200() {
        throw new Error('timed out waiting for HTTP 200');
      },
    });
    const result = await runArm({ armName: 'fix', ref: undefined, opts, spec, deps });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/timed out/);
    expect(stopped).toEqual([10021]);
    expect(calls.some((c) => c[0] === 'waitForPortFree')).toBe(true);
  });

  it('a storybook.stop() failure is recorded as a teardown failure', async () => {
    const { deps } = fakeDeps({
      async startStorybook() {
        return {
          async stop() {
            throw new Error('SIGTERM ignored');
          },
        };
      },
    });
    const result = await runArm({ armName: 'baseline', ref: undefined, opts, spec, deps });
    expect(result.ok).toBe(true);
    expect(result.teardownFailures).toEqual([expect.stringMatching(/failed to stop storybook cleanly/)]);
  });

  it('a worktree-removal failure is a teardown failure, not a thrown error', async () => {
    const { deps } = fakeDeps({
      async gitWorktreeRemove() {
        throw new Error('worktree has modifications');
      },
    });
    const result = await runArm({ armName: 'baseline', ref: 'develop', opts, spec, deps });
    expect(result.ok).toBe(true);
    expect(result.teardownFailures).toEqual([expect.stringMatching(/failed to remove temp worktree/)]);
  });
});

describe('runAcceptance (end-to-end over fakes)', () => {
  it('SUCCESS: baseline FAIL, fix PASS, using the same spec for both arms', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const verdicts = { baseline: 'FAIL', fix: 'PASS' };
    let n = 0;
    const armSeen = [];
    // A clean regression scan on both arms, mirroring what the real `runGate`
    // (`runGateReal`) now always returns. Without it a legitimate would-be PASS
    // is correctly withheld as unmeasured — that is the whole point of the
    // cross-arm check — so a fake that omits it no longer models a real SUCCESS.
    const cleanScan = {
      engine: {
        name: 'axe-core',
        version: '4.13.0',
        sourceSha256: 'a'.repeat(64),
      },
      findings: [],
      incomplete: [],
      scanError: null,
      allIdentifiable: true,
      intendedScope: '#storybook-root button',
      coversDocument: false,
      scopeMatched: 1,
      outsideElements: 5,
      totalElements: 6,
    };
    const { deps } = fakeDeps({
      async runGate(spec) {
        armSeen.push(spec);
        const which = n === 0 ? 'baseline' : 'fix';
        n++;
        return { verdict: verdicts[which], evidence: `${which} evidence`, regressionScan: cleanScan };
      },
    });
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.SUCCESS);
    expect(result.baseline.verdict).toBe('FAIL');
    expect(result.fix.verdict).toBe('PASS');
    // Both arms verified the exact same compiled spec.
    expect(armSeen[0].specId).toBe(armSeen[1].specId);
  });

  it('CLEANUP_FAILED(6): teardown failure on one arm prevents exit 0', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    let n = 0;
    const { deps } = fakeDeps({
      async runGate() {
        const which = n === 0 ? 'FAIL' : 'PASS';
        n++;
        return { verdict: which, evidence: `${which} evidence` };
      },
      async gitWorktreeRemove() {
        throw new Error('worktree has modifications');
      },
    });
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.CLEANUP_FAILED);
    expect(result.message).toMatch(/CLEANUP-FAILED/);
  });
});

describe('performEmergencyCleanup (signal-path seam)', () => {
  const opts = { targetRepo: '/repo', port: 10021, story: 's', args: undefined };

  afterEach(() => {
    resetActiveResources();
  });

  it('stops the active storybook, removes tracked worktrees, and verifies the port', async () => {
    const calls = [];
    const stopped = [];
    const deps = {
      async gitWorktreeRemove(targetRepo, dir) {
        calls.push(['gitWorktreeRemove', targetRepo, dir]);
      },
      async waitForPortFree(port) {
        calls.push(['waitForPortFree', port]);
      },
    };
    beginActiveRun(opts, deps);
    trackTempWorktree('/repo', '/tmp/fake-baseline');
    setActiveServer({
      pid: 4242,
      async stop() {
        stopped.push(true);
      },
    });

    const { failures } = await performEmergencyCleanup({ deps });
    expect(failures).toEqual([]);
    expect(stopped).toEqual([true]);
    expect(calls).toContainEqual(['gitWorktreeRemove', '/repo', '/tmp/fake-baseline']);
    expect(calls).toContainEqual(['waitForPortFree', 10021]);
  });

  it('records failures when storybook.stop or worktree removal fails', async () => {
    const deps = {
      async gitWorktreeRemove() {
        throw new Error('worktree has modifications');
      },
      async waitForPortFree() {},
    };
    beginActiveRun(opts, deps);
    trackTempWorktree('/repo', '/tmp/leaked');
    setActiveServer({
      async stop() {
        throw new Error('SIGTERM ignored');
      },
    });

    const { failures } = await performEmergencyCleanup({ deps });
    expect(failures.some((f) => f.includes('failed to stop storybook'))).toBe(true);
    expect(failures.some((f) => f.includes('failed to remove temp worktree'))).toBe(true);
  });

  it('is idempotent — a second call after a successful first call finds nothing to clean', async () => {
    const deps = {
      async gitWorktreeRemove() {},
      async waitForPortFree() {},
    };
    beginActiveRun(opts, deps);
    const first = await performEmergencyCleanup({ deps });
    expect(first.failures).toEqual([]);
    const second = await performEmergencyCleanup({ deps });
    expect(second.failures).toEqual([]);
  });

  it('stops storybook registered at spawn before the ready-await completes', async () => {
    const stopped = [];
    let releaseReady;
    let atReadyAwait;
    const readyGate = new Promise((resolve) => {
      releaseReady = resolve;
    });
    const reachedReadyAwait = new Promise((resolve) => {
      atReadyAwait = resolve;
    });
    const deps = {
      log: () => {},
      async gitWorktreeRemove() {},
      async waitForPortFree() {},
      async mkTempWorktreeDir() {
        return '/tmp/fake';
      },
      async gitWorktreeAdd() {},
      async installDeps() {},
      async buildEsm() {},
      async waitForHttp200() {},
      async runGate() {
        return { verdict: 'FAIL', evidence: 'fake' };
      },
      async startStorybook(_cwd, _port, { onSpawned } = {}) {
        const server = {
          pid: 4242,
          async stop() {
            stopped.push(true);
          },
        };
        onSpawned?.(server);
        atReadyAwait();
        await readyGate;
        return server;
      },
    };
    beginActiveRun(opts, deps);
    const armPromise = runArm({
      armName: 'fix',
      ref: undefined,
      opts,
      spec: { substrate: { kind: 'component' } },
      deps,
    });

    await reachedReadyAwait;
    const { failures } = await performEmergencyCleanup({ deps });
    expect(failures).toEqual([]);
    expect(stopped).toEqual([true]);

    releaseReady();
    await armPromise;
  });
});

/**
 * A true subprocess SIGINT test (spawn acceptance.mjs, interrupt mid-run, assert
 * cleanup) is not practical in this vitest suite — it would need a long-running
 * real Storybook boot. The `performEmergencyCleanup` tests above exercise the
 * trap's cleanup routine directly, including the spawn-to-tracked window via a
 * fake `startStorybook` that mirrors the ready-await; see REPORT.md §6.
 */

describe('cross-arm accessibility regression', () => {
  const scan = (outside, incomplete = []) => ({
    engine: {
      name: 'axe-core',
      version: '4.13.0',
      sourceSha256: 'a'.repeat(64),
    },
    findings: outside,
    incomplete,
    scanError: null,
    allIdentifiable: outside.every((f) => f.identity.nodeIdentifiable),
    intendedScope: '#storybook-root button',
    coversDocument: false,
    scopeMatched: 1,
    outsideElements: 5 + outside.length,
    totalElements: 6 + outside.length,
  });
  const finding = (ruleId, key, descriptor) => ({
    ruleId,
    identity: { key, nodeIdentifiable: true, descriptor },
    inTargetScope: false,
  });
  const incomplete = (ruleId, key, descriptor, inTargetScope = false) => ({
    ...finding(ruleId, key, descriptor),
    inTargetScope,
    reason: ruleId === 'frame-tested' ? 'coverage-gap' : 'axe-incomplete',
  });

  // The armSeq runs runGate baseline-first, fix-second, returning the given
  // arm shapes (verdict + regressionScan).
  const armSeqDeps = (arms) => {
    let n = 0;
    return fakeDeps({
      async runGate() {
        const arm = arms[n];
        n++;
        return arm;
      },
    });
  };

  it('a fix arm that introduces an outside-scope violation must NOT reach PASS', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([]) },
      {
        verdict: 'PASS',
        evidence: 'fix evidence',
        regressionScan: scan([finding('image-alt', 'k-new-img', 'img (image-alt)')]),
      },
    ]);
    const result = await runAcceptance(opts, deps);
    // Both arms' own oracle verdicts look perfect — this is exactly the case
    // the two-arm harness declared SUCCESS on before the cross-arm check.
    expect(result.baseline.verdict).toBe('FAIL');
    expect(result.fix.verdict).toBe('PASS');
    // The bug it closes: without a cross-arm regression check this returned
    // SUCCESS (0). It must now be the dedicated regression escalation.
    expect(result.code).not.toBe(EXIT_CODES.SUCCESS);
    expect(result.code).toBe(EXIT_CODES.REGRESSED);
    expect(result.regression.regressed).toBe(true);
    expect(result.message).toMatch(/img \(image-alt\)/);
    expect(result.message).toMatch(/not a PASS/);
  });

  it('a clean fix arm still PASSes', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([]) },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: scan([]) },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.SUCCESS);
    expect(result.regression.measured).toBe(true);
    expect(result.regression.regressed).toBe(false);
  });

  it('a violation that already existed on the baseline arm is not a regression', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const preExisting = finding('link-name', 'k-link', 'a[href=/x] (link-name)');
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([preExisting]) },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: scan([preExisting]) },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.SUCCESS);
    expect(result.regression.regressed).toBe(false);
  });

  it('a new violation inside the target subtree is still a regression', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const insideTarget = {
      ...finding('button-name', 'k-btn', 'button (button-name)'),
      inTargetScope: true,
    };
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([]) },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: scan([insideTarget]) },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.REGRESSED);
    expect(result.regression.regressed).toBe(true);
  });

  it('falls back to rule-level counting when a finding is not node-identifiable', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const unnamed = (ruleId, key) => ({
      ruleId,
      identity: { key, nodeIdentifiable: false, descriptor: `${ruleId} (unnamed)` },
      inTargetScope: false,
    });
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([]) },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: scan([unnamed('color-contrast', 'k1')]) },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.REGRESSED);
    expect(result.regression.granularity).toBe('rule');
    expect(result.message).toMatch(/color-contrast/);
  });

  it('fails closed to INCONCLUSIVE when a scan errored — an unmeasured regression never PASSes', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([]) },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: { scanError: 'axe threw' } },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(result.regression.measured).toBe(false);
    expect(result.message).toMatch(/scan failed: axe threw/);
    expect(result.message).not.toMatch(/axe engine identity/);
  });

  it('blocks a newly introduced incomplete result through runAcceptance', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([]) },
      {
        verdict: 'PASS',
        evidence: 'fix evidence',
        regressionScan: scan([], [incomplete('color-contrast', 'gradient', 'p (color-contrast)')]),
      },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(result.regression.newIncomplete.join(' ')).toMatch(/color-contrast/);
    expect(result.message).toMatch(/incomplete\/coverage/);
  });

  it('keeps unchanged outside incomplete as a visible baseline limitation', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const known = incomplete('color-contrast', 'gradient', 'p (color-contrast)');
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([], [known]) },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: scan([], [known]) },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.SUCCESS);
    expect(result.regression.baselineLimitations.join(' ')).toMatch(/color-contrast/);
    expect(result.message).toMatch(/baseline limitation/);
  });

  it('labels unchanged required-surface incomplete as persistent uncertainty, not a new result', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const required = incomplete(
      'color-contrast',
      'same-result',
      'input[id=email-input][type=text] (color-contrast)',
      true,
    );
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([], [required]) },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: scan([], [required]) },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(result.regression.newOrChangedIncomplete).toHaveLength(0);
    expect(result.regression.persistentRequiredUncertainty.join(' ')).toMatch(/email-input/);
    expect(result.message).toMatch(/persistent required-scope uncertainty/);
    expect(result.message).not.toMatch(/new or changed incomplete/);
  });

  it('treats a same-key incomplete-kind change as new uncertainty', async () => {
    const existing = incomplete('color-contrast', 'same-result', 'p (color-contrast)');
    const changed = { ...existing, reason: 'coverage-gap' };
    const decision = await decideRegression({
      baseline: { regressionScan: scan([], [existing]) },
      fix: { regressionScan: scan([], [changed]) },
    });
    expect(decision.measured).toBe(true);
    expect(decision.newIncomplete.join(' ')).toMatch(/coverage-gap/);
    expect(decision.baselineLimitations).toHaveLength(0);
  });

  it('keeps baseline required-surface uncertainty blocking after it moves outside', async () => {
    const required = incomplete('color-contrast', 'same-result', 'p (color-contrast)', true);
    const moved = { ...required, inTargetScope: false };
    const decision = await decideRegression({
      baseline: { regressionScan: scan([], [required]) },
      fix: { regressionScan: scan([], [moved]) },
    });
    expect(decision.newIncomplete.join(' ')).toMatch(/color-contrast/);
    expect(decision.baselineLimitations).toHaveLength(0);
  });

  it('rejects non-finite scan metadata with explicit unresolved evidence', async () => {
    const invalid = { ...scan([]), totalElements: Number.NaN };
    const decision = await decideRegression({
      baseline: { regressionScan: invalid },
      fix: { regressionScan: scan([]) },
    });
    expect(decision.measured).toBe(false);
    expect(decision.newIncomplete.join(' ')).toMatch(/scan-invalid.*scan-completion/);
  });

  it('does not let unchanged incomplete discharge coverage in the changed target', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const known = incomplete('frame-tested', 'frame', 'iframe[src=x] (frame-tested)', true);
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([], [known]) },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: scan([], [known]) },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(result.regression.newIncomplete.join(' ')).toMatch(/coverage-gap.*frame-tested/);
  });

  it('reports an unchanged ambiguous same-count result as a limitation', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const ambiguous = {
      ruleId: 'region',
      identity: { key: 'same-shape', nodeIdentifiable: false, descriptor: 'main (region)' },
      inTargetScope: false,
    };
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: scan([ambiguous]) },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: scan([ambiguous]) },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.SUCCESS);
    expect(result.regression.baselineLimitations.join(' ')).toMatch(/identity-ambiguous/);
    expect(result.message).toMatch(/baseline limitation/);
  });

  it('compares a target subtree that covers the whole document', async () => {
    const opts = parseCliArgs(BASE_ARGS());
    const covers = { ...scan([]), coversDocument: true };
    const { deps } = armSeqDeps([
      { verdict: 'FAIL', evidence: 'baseline evidence', regressionScan: covers },
      { verdict: 'PASS', evidence: 'fix evidence', regressionScan: covers },
    ]);
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.SUCCESS);
    expect(result.regression.measured).toBe(true);
  });

  it('decideRegression is a pure function of the two arms\' scans', async () => {
    const clean = { baseline: { regressionScan: scan([]) }, fix: { regressionScan: scan([]) } };
    expect(await decideRegression(clean)).toMatchObject({ measured: true, regressed: false });
    const dirty = {
      baseline: { regressionScan: scan([]) },
      fix: { regressionScan: scan([finding('image-alt', 'k', 'img (image-alt)')]) },
    };
    expect(await decideRegression(dirty)).toMatchObject({ measured: true, regressed: true });
  });
});

describe('cross-arm regression scans from a real browser', () => {
  let substrate;
  let session;
  const compiled = compileFromKey({
    key: 'act:97a4e1',
    ticket: {
      key: 'M0', url: 'https://example.test/M0', title: 'M0', body: '',
    },
    substrate: {
      kind: 'component',
      harnessUrl: 'about:blank',
      component: 'M0',
      fixture: 'default',
    },
    targetSelector: '#target',
  });

  beforeAll(async () => {
    const { PlaywrightSubstrate } = await import('@wcag-bot/a11y-verify');
    if (!compiled.ok) throw new Error(compiled.reason);
    substrate = new PlaywrightSubstrate();
    session = await substrate.open(compiled.spec);
  }, 60_000);

  afterAll(async () => {
    await session?.close();
    await substrate?.dispose();
  });

  const html = (content) =>
    `<!doctype html><html lang="en"><head><title>M0</title></head>` +
    `<body><h1>M0</h1><main>${content}</main></body></html>`;

  async function scan(content, scope = '#target') {
    const { scanForRegression } = await import('@wcag-bot/a11y-verify');
    await session.page.setContent(html(content));
    return scanForRegression(session, scope);
  }

  it('rejects the recorded name-fix plus same-target contrast regression', async () => {
    const baseline = await scan('<button id="target"><span aria-hidden="true">+</span></button>');
    const fix = await scan(
      '<button id="target" aria-label="Add" style="color:#ccc;background:#fff">Add</button>',
    );
    const decision = await decideRegression({
      baseline: { regressionScan: baseline },
      fix: { regressionScan: fix },
    });
    expect(decision).toMatchObject({ measured: true, regressed: true });
    expect(decision.newFindings.join(' ')).toMatch(/color-contrast/);
  });

  it('does not turn a newly introduced gradient incomplete into measured-clean', async () => {
    const baseline = await scan('<button id="target"><span aria-hidden="true">+</span></button>');
    const fix = await scan(
      '<button id="target" aria-label="Add">Add</button>' +
        '<p style="color:#ccc;background:linear-gradient(white,white)">Unreadable</p>',
    );
    const decision = await decideRegression({
      baseline: { regressionScan: baseline },
      fix: { regressionScan: fix },
    });
    expect(decision.measured).toBe(true);
    expect(decision.regressed).toBe(false);
    expect(decision.newIncomplete.join(' ')).toMatch(/color-contrast/);
  });

  it('treats a legacy untyped scan with no incomplete channel as unmeasured', async () => {
    const current = await scan('<button id="target" aria-label="Add">Add</button>');
    const { incomplete: _dropped, ...legacy } = current;
    const decision = await decideRegression({
      baseline: { regressionScan: legacy },
      fix: { regressionScan: current },
    });
    expect(decision.measured).toBe(false);
    expect(decision.reason).toMatch(/incomplete|coverage/i);
  });
});
