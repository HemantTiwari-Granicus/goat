/**
 * Shared logic for `acceptance.mjs` and `compile-spec.mjs`.
 *
 * Split out for exactly one reason: the pure parts (arg validation, the
 * FAIL/PASS -> exit-code mapping, the canonical iframe URL) must be unit
 * testable with no browser, no git, no pnpm and no Storybook — see
 * `test/acceptance.test.mjs`. Everything that touches a process, a port or a
 * page lives behind the `deps` object `runArm`/`runAcceptance` take, so a test
 * can inject fakes at that seam instead of spawning real ones.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseSpecStrict, withReadinessSetup } from '@wcag-bot/assertion-spec';
import { compileFromKey } from '@wcag-bot/gate0';
import { prepareScenarios, runScenarios, scenarioArmVerdict, scenarioAcceptance } from './scenarios.mjs';

export class UsageError extends Error {}

/** Exact nonzero codes named in the CLI contract — never reuse one for two meanings. */
export const EXIT_CODES = Object.freeze({
  SUCCESS: 0,
  USAGE: 2,
  BASELINE_VACUOUS: 3,
  FIX_STILL_FAILS: 4,
  INCONCLUSIVE: 5,
  CLEANUP_FAILED: 6,
  // 7 is deliberately skipped: `scripts/fix-oracle.mjs` passes this harness's
  // exit code through unchanged and reserves 7 for its own CAP_SPENT, so reusing
  // it would make "the fix regressed" indistinguishable from "the run cap is
  // spent" to the seat that reads the wrapper.
  REGRESSED: 8,
});

const KNOWN_VERDICTS = new Set(['PASS', 'FAIL', 'INCONCLUSIVE']);

/**
 * Resources created during a run, tracked globally so a signal handler can tear
 * them down at any lifecycle point. Reset at the start of each `runAcceptance`.
 */
const activeResources = {
  deps: null,
  port: null,
  server: null,
  /** @type {{ targetRepo: string, dir: string }[]} */
  tempWorktrees: [],
  cleaning: false,
};

export function resetActiveResources() {
  activeResources.deps = null;
  activeResources.port = null;
  activeResources.server = null;
  activeResources.tempWorktrees = [];
  activeResources.cleaning = false;
}

export function beginActiveRun(opts, deps) {
  resetActiveResources();
  activeResources.deps = deps;
  activeResources.port = opts.port;
}

export function trackTempWorktree(targetRepo, dir) {
  activeResources.tempWorktrees.push({ targetRepo, dir });
}

export function untrackTempWorktree(targetRepo, dir) {
  activeResources.tempWorktrees = activeResources.tempWorktrees.filter(
    (w) => !(w.targetRepo === targetRepo && w.dir === dir),
  );
}

export function setActiveServer(server) {
  activeResources.server = server;
}

export function clearActiveServer() {
  activeResources.server = null;
}

/**
 * Idempotent emergency teardown — kills the active Storybook process group,
 * removes every temp worktree registered this run, and verifies the port is
 * free. Safe to call from a signal handler, from `runArm`'s `finally`, or twice
 * in a row.
 */
export async function performEmergencyCleanup({ log = () => {}, deps: depsOverride } = {}) {
  if (activeResources.cleaning) {
    return { failures: ['cleanup already in progress'] };
  }
  activeResources.cleaning = true;
  const failures = [];
  try {
    const deps = depsOverride ?? activeResources.deps;
    const port = activeResources.port;

    const server = activeResources.server;
    if (server) {
      try {
        await server.stop();
      } catch (err) {
        failures.push(
          `failed to stop storybook (pid ${server.pid ?? 'unknown'}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      clearActiveServer();
    }

    if (port != null && deps?.waitForPortFree) {
      try {
        await deps.waitForPortFree(port, 10_000);
      } catch (err) {
        failures.push(
          `port ${port} did not become free: ${err instanceof Error ? err.message : String(err)} — ` +
            `check with "lsof -i :${port}" and kill any leftover process`,
        );
      }
    }

    const worktrees = [...activeResources.tempWorktrees];
    for (const { targetRepo, dir } of worktrees) {
      if (!deps?.gitWorktreeRemove) {
        failures.push(
          `temp worktree ${dir} was not removed (no gitWorktreeRemove) — remove by hand with ` +
            `"git -C ${targetRepo} worktree remove --force ${dir}"`,
        );
        continue;
      }
      try {
        await deps.gitWorktreeRemove(targetRepo, dir);
        untrackTempWorktree(targetRepo, dir);
      } catch (err) {
        failures.push(
          `failed to remove temp worktree ${dir}: ${err instanceof Error ? err.message : String(err)} — ` +
            `remove by hand with "git -C ${targetRepo} worktree remove --force ${dir}"`,
        );
      }
    }

    if (failures.length > 0) {
      for (const f of failures) log(`CLEANUP-FAILED: ${f}`);
    }

    return { failures };
  } finally {
    activeResources.cleaning = false;
  }
}

const KNOWN_FLAGS = new Set([
  'target-repo',
  'story',
  'key',
  'spec',
  'baseline-ref',
  'fix-ref',
  'port',
  'args',
]);

/**
 * Hand-rolled rather than `node:util`'s `parseArgs`: that function throws a
 * single generic "argument is ambiguous" message for both a missing value and
 * a mistyped flag, and this harness needs to name which flag and why —
 * distinctly, per the input rule below.
 */
function tokenizeArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      throw new UsageError(`unexpected positional argument "${arg}" — every input is a --flag`);
    }
    const eq = arg.indexOf('=');
    if (eq > 0) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const name = arg.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new UsageError(`--${name} requires a value`);
    }
    flags[name] = next;
    i++;
  }
  return flags;
}

/**
 * Parse and validate the CLI contract, verbatim:
 *
 * "A flag explicitly passed with an empty value is a usage error. A required
 * input that is absent is a usage error. Nothing is inferred from the
 * environment, the working directory, or repo state."
 *
 * `--port`'s default of 10021 is not an exception to that: it is a stated
 * default IN the contract, not a value read from the environment or guessed
 * from repo state.
 */
export function parseCliArgs(argv, { existsSyncFn = existsSync, statSyncFn = statSync } = {}) {
  const flags = tokenizeArgs(argv);

  const unknown = Object.keys(flags).filter((k) => !KNOWN_FLAGS.has(k));
  if (unknown.length > 0) {
    throw new UsageError(`unknown flag(s): ${unknown.map((f) => `--${f}`).join(', ')}`);
  }

  const requireNonEmpty = (name) => {
    if (!(name in flags)) throw new UsageError(`missing required --${name}`);
    if (flags[name].trim() === '') throw new UsageError(`--${name} must not be empty`);
    return flags[name];
  };

  const requireNonEmptyIfPresent = (name) => {
    if (!(name in flags)) return undefined;
    if (flags[name].trim() === '') {
      throw new UsageError(`--${name} must not be empty when supplied`);
    }
    return flags[name];
  };

  const targetRepoRaw = requireNonEmpty('target-repo');
  const story = requireNonEmpty('story');
  const baselineRef = requireNonEmpty('baseline-ref');

  const key = requireNonEmptyIfPresent('key');
  const specRaw = requireNonEmptyIfPresent('spec');
  if (key !== undefined && specRaw !== undefined) {
    throw new UsageError('pass exactly one of --key or --spec, not both');
  }
  if (key === undefined && specRaw === undefined) {
    throw new UsageError('missing required --key or --spec (exactly one)');
  }

  const fixRef = requireNonEmptyIfPresent('fix-ref');
  const storybookArgs = requireNonEmptyIfPresent('args');

  let port = 10021;
  const portRaw = requireNonEmptyIfPresent('port');
  if (portRaw !== undefined) {
    if (!/^\d+$/.test(portRaw.trim())) {
      throw new UsageError(`--port must be a positive integer, not "${portRaw}"`);
    }
    port = Number(portRaw);
    if (port < 1 || port > 65535) {
      throw new UsageError(`--port must be between 1 and 65535, not ${port}`);
    }
  }

  const targetRepo = resolve(targetRepoRaw);
  if (!existsSyncFn(targetRepo) || !statSyncFn(targetRepo).isDirectory()) {
    throw new UsageError(`--target-repo does not exist or is not a directory: ${targetRepo}`);
  }

  let specPath;
  if (specRaw !== undefined) {
    specPath = resolve(specRaw);
    if (!existsSyncFn(specPath)) {
      throw new UsageError(`--spec file does not exist: ${specPath}`);
    }
  }

  return {
    targetRepo,
    story,
    key,
    specPath,
    baselineRef,
    fixRef,
    port,
    args: storybookArgs,
  };
}

/**
 * The one iframe URL both arms are measured against. Built by hand rather than
 * `URLSearchParams` — that encodes `:` as `%3A`, which changes nothing
 * functionally (Storybook decodes it) but stops the URL from matching the
 * literal form TARGET REPO FACTS gives, which is what `--spec`'s
 * `substrate.harnessUrl` is checked against below.
 */
export function canonicalIframeUrl({ port, story, args }) {
  let href = `http://localhost:${port}/iframe.html?id=${encodeURIComponent(story)}&viewMode=story`;
  if (args) href += `&args=${args}`;
  return href;
}

// `withReadinessSetup` used to live here. It now lives in
// `@wcag-bot/assertion-spec` beside `withSpecId`, and is re-exported so this
// module's own tests and `compile-spec.mjs` keep importing it from one place.
export { withReadinessSetup };

export class SpecRefusalError extends Error {}

/**
 * Resolve `--key` or `--spec` into one `AssertionSpec`, always pointed at the
 * SAME iframe URL both arms will actually serve.
 *
 * `--spec`'s `substrate.harnessUrl` is checked for an EXACT match rather than
 * silently overwritten to fit `--port`/`--story`/`--args`. Overwriting it would
 * be exactly the "silently retargets" defect shape this repo's own history
 * (CLAUDE.md's round 9) names repeatedly — a spec's substrate is content the
 * caller controls, and disagreeing with it is a caller error to report, not a
 * caller intent to guess.
 */
export function resolveSpec(opts) {
  const harnessUrl = canonicalIframeUrl(opts);

  if (opts.key) {
    const substrate = { kind: 'component', harnessUrl, component: opts.story, fixture: 'default' };
    const ticket = {
      key: 'mosaic-acceptance',
      url: 'about:blank',
      title: `acceptance: ${opts.story}`,
      body: opts.key,
    };
    const result = compileFromKey({ key: opts.key, params: {}, ticket, substrate });
    if (!result.ok) {
      throw new SpecRefusalError(
        `--key ${opts.key} did not compile to a standalone spec with no params ` +
          `(params: {} — this CLI has no --param flag): ${result.reason}\n` +
          `Produce a spec with the repo's own tooling instead: ` +
          `node eval/mosaic/compile-spec.mjs --key ${opts.key} --port ${opts.port} --story ${opts.story}` +
          `${opts.args ? ` --args ${opts.args}` : ''} --param <name>=<value> ... --out <path>, ` +
          `then re-run with --spec <path> in place of --key.`,
      );
    }
    return withReadinessSetup(result.spec);
  }

  const raw = JSON.parse(readFileSync(opts.specPath, 'utf8'));
  let spec;
  try {
    spec = parseSpecStrict(raw);
  } catch (err) {
    throw new UsageError(
      `--spec ${opts.specPath} is not a valid, unmodified AssertionSpec: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (spec.substrate.kind !== 'component') {
    throw new UsageError(`--spec substrate.kind must be "component", got "${spec.substrate.kind}"`);
  }
  if (spec.substrate.harnessUrl !== harnessUrl) {
    throw new UsageError(
      `--spec substrate.harnessUrl (${spec.substrate.harnessUrl}) does not match the URL computed ` +
        `from --port/--story/--args (${harnessUrl}) — recompile the spec against these exact flags ` +
        `(eval/mosaic/compile-spec.mjs takes the same --port/--story/--args), or change the flags to match.`,
    );
  }
  // Readiness is a property of RUNNING a component spec, not of the spec's
  // content, so it is decided here — once, for every path into this harness —
  // rather than left to whichever tool compiled the file.
  //
  // It was applied to `--key` and not to `--spec`, and `--spec` is the only
  // path `wcag drive` uses: `MosaicOracleRunner.#runAcceptance` always writes
  // the spec to a file and passes `specPath`. So the driver ran with none of
  // the protection this function exists to give, and on 2026-09-08 it escalated
  // `baseline-inconclusive` on a target that was merely late to mount.
  //
  // This is not the "silently retargets" shape the harnessUrl check above
  // guards: a readiness step changes neither what is asserted nor where, and
  // `withSpecId` recomputes the id rather than leaving a stale one in place.
  return withReadinessSetup(spec);
}

/** One line per target assertion, verbatim from the gate — never truncated to a count. */
export function formatEvidence(result) {
  if (!result.target || result.target.length === 0) {
    return `${result.verdict}: ${result.reasons.join('; ')}`;
  }
  return result.target
    .map((a) => `${a.assertionId}[${a.status}]: ${String(a.actual ?? a.reason ?? '(no detail)')}`)
    .join(' | ');
}

/**
 * The CLI contract's exit-code table, as a pure function of the two arms'
 * outcomes. No I/O, so this is the cheapest thing in the file to test
 * exhaustively.
 *
 * `arm` is `{ ok: true, verdict, evidence } | { ok: false, error }` — `ok:
 * false` covers a harness error (worktree/build/storybook/timeout failure);
 * `verdict === 'INCONCLUSIVE'` covers an oracle abstention (an unresolved
 * selector, a story that never rendered the target, or anything else the gate
 * itself refused to decide). Both read as the SAME exit code: the named
 * failure mode is "abstain / unresolved selector / harness error", one class,
 * not three.
 */
function collectTeardownFailures(baseline, fix) {
  const failures = [];
  for (const [name, arm] of [
    ['baseline', baseline],
    ['fix', fix],
  ]) {
    for (const f of arm.teardownFailures ?? []) {
      failures.push(`${name}: ${f}`);
    }
  }
  return failures;
}

function unrecognizedVerdictOutcome(arm, armName) {
  if (!arm.ok) return null;
  if (KNOWN_VERDICTS.has(arm.verdict)) return null;
  return {
    code: EXIT_CODES.INCONCLUSIVE,
    message:
      `INCONCLUSIVE — ${armName} arm returned unrecognized verdict ` +
      `"${arm.verdict}" (expected PASS, FAIL, or INCONCLUSIVE)`,
  };
}

export function decideOutcome({ baseline, fix }) {
  const teardownFailures = collectTeardownFailures(baseline, fix);
  if (teardownFailures.length > 0) {
    return {
      code: EXIT_CODES.CLEANUP_FAILED,
      message:
        'CLEANUP-FAILED — teardown left resources behind:\n' +
        teardownFailures.map((f) => `  ${f}`).join('\n'),
    };
  }

  if (!baseline.ok) {
    return {
      code: EXIT_CODES.INCONCLUSIVE,
      message: `INCONCLUSIVE — baseline arm errored before a verdict was reached: ${baseline.error}`,
    };
  }
  if (!fix.ok) {
    return {
      code: EXIT_CODES.INCONCLUSIVE,
      message: `INCONCLUSIVE — fix arm errored before a verdict was reached: ${fix.error}`,
    };
  }

  const baselineVerdict = unrecognizedVerdictOutcome(baseline, 'baseline');
  if (baselineVerdict) return baselineVerdict;
  const fixVerdict = unrecognizedVerdictOutcome(fix, 'fix');
  if (fixVerdict) return fixVerdict;

  if (baseline.verdict === 'INCONCLUSIVE') {
    return {
      code: EXIT_CODES.INCONCLUSIVE,
      message: `INCONCLUSIVE — the oracle abstained on the baseline arm: ${baseline.evidence}`,
    };
  }
  if (fix.verdict === 'INCONCLUSIVE') {
    return {
      code: EXIT_CODES.INCONCLUSIVE,
      message: `INCONCLUSIVE — the oracle abstained on the fix arm: ${fix.evidence}`,
    };
  }
  if (baseline.verdict === 'PASS') {
    return {
      code: EXIT_CODES.BASELINE_VACUOUS,
      message: 'BASELINE-VACUOUS-PASS — the defect does not reproduce on --baseline-ref; this run proves nothing',
    };
  }
  // baseline.verdict === 'FAIL' from here.
  if (fix.verdict === 'FAIL') {
    return {
      code: EXIT_CODES.FIX_STILL_FAILS,
      message: 'FIX-STILL-FAILS — baseline FAILed as expected, but the fix arm FAILs too',
    };
  }
  return {
    code: EXIT_CODES.SUCCESS,
    message: 'PASS — baseline FAILed and the fix arm PASSed',
  };
}

/**
 * Cross-arm accessibility regression: did the FIX arm introduce a violation or
 * unresolved coverage result anywhere on the evaluated page?
 *
 * This is the acceptance-harness analogue of G5. G5 compares a before-scan and
 * an after-scan of ONE page across a patch; here the "before" and "after" are
 * two separate git checkouts — the baseline arm and the fix arm — each scanned
 * by `runGateReal` with `scanForRegression`, which keys every finding by content
 * via `identifyFinding` (ADR 0002) and marks whether it lies inside the changed
 * surface. The mark attributes uncertainty; it never exempts a finding.
 *
 * The diff itself reuses G5's own `newFindings` / `rulesThatGrew` — imported
 * dynamically so the browser-free parts of this module (arg parsing, the
 * exit-code mapping) do not pull the oracle package into their import graph, the
 * same reason `runGateReal` imports it dynamically.
 *
 * Returns one of, and never a bare boolean — "we did not look" must be its own
 * state, distinct from "we looked and it was clean":
 *   - { measured: false, regressed: false, reason }  — the two arms could not be
 *     compared (a scan errored, the typed coverage channel is absent, the scopes
 *     differ, or the target matched nothing). Fail closed: the caller must NOT
 *     turn this into a PASS.
 *   - { measured: true, regressed: false, ... }      — measured and clean.
 *   - { measured: true, regressed: true, granularity, newFindings } — regression.
 */
export async function decideRegression({ baseline, fix }) {
  const before = baseline?.regressionScan;
  const after = fix?.regressionScan;
  const { compareRegressionScans } = await import('@wcag-bot/a11y-verify');
  const comparison = compareRegressionScans(before, after);
  return {
    ...comparison,
    newFindings: comparison.newFindings.map((f) => f.identity.descriptor),
    newOrChangedIncomplete: comparison.newOrChangedIncomplete.map(
      (f) => `${f.reason}: ${f.ruleId} at ${f.fingerprint}`,
    ),
    persistentRequiredUncertainty: comparison.persistentRequiredUncertainty.map(
      (f) => `${f.reason}: ${f.ruleId} at ${f.fingerprint}`,
    ),
    ambiguousPersistentUncertainty: comparison.ambiguousPersistentUncertainty.map(
      (f) => `${f.reason}: ${f.ruleId} at ${f.fingerprint}`,
    ),
    newIncomplete: comparison.newIncomplete.map(
      (f) => `${f.reason}: ${f.ruleId} at ${f.fingerprint}`,
    ),
    baselineLimitations: comparison.baselineLimitations.map(
      (f) => `${f.reason}: ${f.ruleId} at ${f.fingerprint}`,
    ),
  };
}

// ---- process / network plumbing (the fakeable seam) -----------------------

function runCommand(cmd, args, { cwd, log, timeoutMs } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const cap = (chunk, isErr) => {
      const s = chunk.toString('utf8');
      if (isErr) err += s;
      else out += s;
      if (log) log(s.trimEnd());
    };
    child.stdout.on('data', (c) => cap(c, false));
    child.stderr.on('data', (c) => cap(c, true));
    let timer;
    if (timeoutMs) {
      timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error(`${cmd} ${args.join(' ')} timed out after ${timeoutMs}ms in ${cwd ?? process.cwd()}`));
      }, timeoutMs);
    }
    child.once('error', (e) => {
      if (timer) clearTimeout(timer);
      reject(e);
    });
    child.once('exit', (code, signal) => {
      if (timer) clearTimeout(timer);
      if (code === 0) return resolvePromise({ stdout: out, stderr: err });
      reject(
        new Error(
          `${cmd} ${args.join(' ')} exited ${code}${signal ? ` (signal ${signal})` : ''} in ${cwd ?? process.cwd()}\n` +
            `${err.split('\n').slice(-40).join('\n')}`,
        ),
      );
    });
  });
}

/**
 * Spawned directly rather than via the package's `start` script, which
 * hard-codes `-p 10001` (TARGET REPO FACTS) — appending a second `-p` after it
 * is not a documented override, whereas `exec storybook dev` takes our own
 * flags as the only ones. `detached: true` makes the child its own process
 * group leader, so `stop()` below can kill the whole tree (pnpm's exec wrapper
 * plus whatever Vite spawns) with one signal to `-pid` rather than hoping each
 * layer forwards SIGTERM.
 */
async function startStorybookProcess(cwd, port, { log, onSpawned, serve } = {}) {
  if (serve && !serve.includes('${port}')) throw new Error('profile.ui.serve must include ${port}');
  const child = spawn(
    serve ? '/bin/sh' : 'pnpm',
    serve ? ['-lc', serve.replaceAll('${port}', String(port))] : [
      '--filter',
      '@simpleview/sv-mosaic-storybook',
      'exec',
      'storybook',
      'dev',
      '-p',
      String(port),
      '--ci',
      '--no-open',
      '--disable-telemetry',
      '--exact-port',
      '--quiet',
    ],
    { cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );

  let tail = '';
  const onData = (chunk) => {
    const s = chunk.toString('utf8');
    tail = (tail + s).slice(-8000);
    if (log) log(s.trimEnd());
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  let exited = false;
  let exitInfo = null;
  child.once('exit', (code, signal) => {
    exited = true;
    exitInfo = { code, signal };
  });
  child.once('error', (err) => {
    exited = true;
    exitInfo = { error: err.message };
  });

  const server = {
    async stop() {
      if (exited || child.exitCode !== null || child.killed) return;
      await new Promise((res) => {
        child.once('exit', res);
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch {
          try {
            child.kill('SIGTERM');
          } catch {
            /* already gone */
          }
        }
        setTimeout(() => {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            try {
              child.kill('SIGKILL');
            } catch {
              /* already gone */
            }
          }
        }, 5000);
        setTimeout(res, 8000);
      });
    },
    tail: () => tail,
    pid: child.pid,
  };

  // Invariant: no await may sit between spawn() and cleanup registration — a
  // signal in that window must still group-kill the detached storybook tree.
  if (onSpawned) onSpawned(server);
  else setActiveServer(server);

  // Long enough to surface an immediate spawn failure (bad cwd, missing
  // binary) without pretending to confirm full startup — that is the HTTP
  // poll's job, run by the caller against the exact URL it is about to verify.
  await delay(500);
  if (exited) {
    clearActiveServer();
    throw new Error(
      `storybook process for port ${port} in ${cwd} exited immediately (${JSON.stringify(exitInfo)}):\n${tail}`,
    );
  }

  return server;
}

async function waitForHttp200(url, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'no attempt completed';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(Math.min(5000, timeoutMs)) });
      if (res.status === 200) return;
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await delay(intervalMs);
  }
  throw new Error(`timed out after ${timeoutMs}ms waiting for HTTP 200 at ${url} (last: ${lastError})`);
}

function isPortFree(port) {
  return new Promise((resolvePromise) => {
    const sock = net.createConnection({ port, host: '127.0.0.1' });
    sock.once('connect', () => {
      sock.destroy();
      resolvePromise(false);
    });
    sock.once('error', () => resolvePromise(true));
  });
}

async function waitForPortFree(port, timeoutMs = 10_000, intervalMs = 300) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortFree(port)) return;
    await delay(intervalMs);
  }
  throw new Error(`port ${port} did not become free within ${timeoutMs}ms after stopping storybook`);
}

async function runGateReal(spec) {
  const { PlaywrightSubstrate, createStandardGates, verify, substrateUrl, applySetup, scanForRegression } =
    await import('@wcag-bot/a11y-verify');
  const substrate = new PlaywrightSubstrate();
  try {
    const session = await substrate.open(spec);
    try {
      // Reload AND replay `substrate.setup` — a reload alone leaves the
      // component in Storybook's just-mounted state, not the state under
      // test, and later assertions in the same run would depend on the order
      // the spec happened to list them in. Mirrors `packages/runner/src/run.ts`'s
      // `goto`, the product path's own reset closure.
      const reset = async () => {
        await session.page.goto(substrateUrl(spec), { waitUntil: 'load' });
        await applySetup(session.page, spec.substrate.setup);
      };
      const result = await verify({ spec, run: 'unpatched', gates: createStandardGates(session, { reset }) });

      // Cross-arm accessibility-regression scan.
      //
      // `verify()` above is a SINGLE-STATE oracle: within one arm's own git
      // checkout there is no before/after, which is exactly why `run:
      // 'unpatched'` is honest here and why G5 (the delta gate) is not in
      // `createStandardGates`. But the regression THIS harness must catch is a
      // cross-CHECKOUT one — a fix that clears the target FAIL yet adds a new
      // violation somewhere else on the page. No single arm's verdict can see
      // it. So each arm scans its own rendered page the way G5 does
      // (`scanForRegression` keys every finding by content via `identifyFinding`
      // — ADR 0002 — and marks whether it lies inside the target subtree), and
      // `decideRegression` in `runAcceptance` diffs the two arms' scans.
      //
      // Reset first: the mutating gates above (G3/G6) leave the page driven, so
      // an unreset scan would compare the two arms in different post-gate states
      // and manufacture a difference that is the verifier's own doing.
      let regressionScan;
      try {
        await reset();
        regressionScan = await scanForRegression(session, spec.target.selector);
      } catch (err) {
        // A scan that could not run is "we did not look", never "clean". It
        // travels as a `scanError` so `decideRegression` fails closed rather
        // than letting an unmeasured arm reach a PASS.
        regressionScan = { scanError: err instanceof Error ? err.message : String(err) };
      }

      return { verdict: result.verdict, evidence: formatEvidence(result), raw: result, regressionScan };
    } finally {
      await session.close();
    }
  } finally {
    await substrate.dispose();
  }
}

/** Real implementations of everything `runArm` needs. Overridden wholesale in tests. */
export function createDefaultDeps({ log = () => {}, profile } = {}) {
  return {
    log,
    async mkTempWorktreeDir(label) {
      return mkdtempSync(join(tmpdir(), `wcag-mosaic-${label}-`));
    },
    async gitWorktreeAdd(targetRepo, dir, ref) {
      await runCommand('git', ['-C', targetRepo, 'worktree', 'add', '--detach', dir, ref], { log });
    },
    async gitWorktreeRemove(targetRepo, dir) {
      await runCommand('git', ['-C', targetRepo, 'worktree', 'remove', '--force', dir], { log });
    },
    async installDeps(cwd) {
      await runCommand(profile ? '/bin/sh' : 'pnpm', profile ? ['-lc', profile.commands.install]
        : ['install', '--frozen-lockfile'], { cwd, log, timeoutMs: 5 * 60_000 });
    },
    async buildEsm(cwd) {
      await runCommand(profile ? '/bin/sh' : 'pnpm', profile
        ? ['-lc', profile.ui.substrate.rebuild ?? profile.commands.build]
        : ['--filter', '@simpleview/sv-mosaic', 'build:esm'], {
        cwd,
        log,
        timeoutMs: 5 * 60_000,
      });
    },
    async startStorybook(cwd, port, hooks = {}) {
      return startStorybookProcess(cwd, port, { log, serve: profile?.ui.serve, ...hooks });
    },
    async waitForHttp200(url, timeoutMs) {
      await waitForHttp200(url, timeoutMs);
    },
    async waitForPortFree(port, timeoutMs) {
      await waitForPortFree(port, timeoutMs);
    },
    async runGate(spec) {
      return runGateReal(spec);
    },
    async readCandidateIdentity(cwd) {
      const revision = await runCommand('git', ['rev-parse', 'HEAD'], { cwd });
      const status = await runCommand('git', ['status', '--porcelain'], { cwd });
      if (status.stdout.trim()) throw new Error('acceptance requires a clean committed candidate');
      const { readVerifierVersion } = await import('@wcag-bot/a11y-verify');
      const { readAcceptanceHarnessIdentity } = await import('@wcag-bot/assertion-spec');
      return { candidateCommit: revision.stdout.trim(), verifierVersion: readVerifierVersion(), acceptancePolicyHash: readAcceptanceHarnessIdentity(undefined, profile) };
    },
    async runProjectChecks(cwd, requiredIds) {
      const checks = [];
      for (const id of requiredIds) {
        const command = id === 'test' ? profile?.commands.test : undefined;
        if (!command) {
          checks.push({ id, verdict: 'UNSUPPORTED', evidence: `no profile command for required check ${id}` });
          continue;
        }
        try {
          await runCommand('/bin/sh', ['-lc', command], { cwd, log, timeoutMs: 5 * 60_000 });
          checks.push({ id, verdict: 'PASS', evidence: `${command} exited 0` });
        } catch (error) {
          const operational = /timed out|ENOENT|exited 12[67]\b/.test(String(error));
          checks.push({ id, verdict: operational ? 'INCONCLUSIVE' : 'FAIL', evidence: `${command}: ${error instanceof Error ? error.message : error}` });
        }
      }
      return checks;
    },
  };
}

// ---- orchestration ----------------------------------------------------------

/**
 * Run one arm: baseline always gets a `ref` (a temporary, detached worktree —
 * `--detach` because `git worktree add <dir> <ref>` refuses a branch already
 * checked out in the main tree, which `develop` always is here); the fix arm
 * gets `ref: undefined` when the caller passed no `--fix-ref`, meaning "build
 * and serve the working tree in place."
 *
 * Every failure funnels into `{ ok: false, error }` rather than throwing, so
 * one arm's harness error can never take down the other arm's teardown or the
 * process that would otherwise leave Storybook running and a worktree behind.
 */
export async function runArm({ armName, ref, opts, spec, deps }) {
  const log = (msg) => deps.log(`[${armName}] ${msg}`);
  let workDir = opts.targetRepo;
  let tempDir = null;
  const teardownFailures = [];

  // One try/catch around the ENTIRE body, not just the install-onward part:
  // `gitWorktreeAdd` failing (a real case — a ref that does not exist) used to
  // sit outside the catch below and propagate uncaught, breaking the "every
  // failure funnels into `{ ok: false }`" promise this function makes. Caught
  // by `test/acceptance.test.mjs`'s "gitWorktreeAdd failure still funnels into
  // ok:false" case before it shipped.
  try {
    let server;
    try {
      if (ref !== undefined) {
        tempDir = await deps.mkTempWorktreeDir(armName);
        trackTempWorktree(opts.targetRepo, tempDir);
        log(`git -C ${opts.targetRepo} worktree add --detach ${tempDir} ${ref}`);
        await deps.gitWorktreeAdd(opts.targetRepo, tempDir, ref);
        workDir = tempDir;
      } else {
        log(`no --fix-ref — building and serving the working tree in place: ${workDir}`);
      }

      const candidateIdentity = opts.preparedScenarios && deps.readCandidateIdentity
        ? await deps.readCandidateIdentity(workDir) : undefined;

      log(opts.profile?.commands.install ?? 'pnpm install --frozen-lockfile');
      await deps.installDeps(workDir);

      log(opts.profile ? (opts.profile.ui.substrate.rebuild ?? opts.profile.commands.build) : 'pnpm --filter @simpleview/sv-mosaic build:esm');
      await deps.buildEsm(workDir);

      log(`starting storybook on port ${opts.port}`);
      server = await deps.startStorybook(workDir, opts.port, { onSpawned: setActiveServer });

      const iframeUrl = canonicalIframeUrl(opts);
      log(`waiting for HTTP 200 at ${iframeUrl}`);
      await deps.waitForHttp200(iframeUrl, opts.startupTimeoutMs ?? 120_000);

      log('running the oracle gate');
      if (candidateIdentity) {
        const built = await deps.readCandidateIdentity(workDir);
        if (built.candidateCommit !== candidateIdentity.candidateCommit || built.verifierVersion !== candidateIdentity.verifierVersion || built.acceptancePolicyHash !== candidateIdentity.acceptancePolicyHash)
          throw new Error('candidate source or verifier changed while building');
      }
      const result = await deps.runGate(spec);
      const scenarios = await runScenarios(opts.preparedScenarios, deps, {
        timeoutMs: opts.startupTimeoutMs ?? 120_000,
      });
      const projectChecks = opts.preparedScenarios && deps.runProjectChecks
        ? await deps.runProjectChecks(workDir, opts.preparedScenarios.manifest.requiredProjectChecks) : [];
      if (candidateIdentity) {
        const after = await deps.readCandidateIdentity(workDir);
        if (after.candidateCommit !== candidateIdentity.candidateCommit || after.verifierVersion !== candidateIdentity.verifierVersion || after.acceptancePolicyHash !== candidateIdentity.acceptancePolicyHash)
          throw new Error('candidate source or verifier changed during acceptance');
      }
      return {
        ok: true,
        verdict: result.verdict,
        evidence: result.evidence,
        ...(opts.preparedScenarios ? { scenarios, projectChecks, candidateIdentity } : {}),
        ...(('raw' in result && result.raw !== undefined) ? { raw: result.raw } : {}),
        // Carried the same way `raw` is — only when present — so an arm run
        // against a fake `runGate` that reports no scan stays byte-identical to
        // its old shape, while the real `runGateReal` always supplies one and
        // `decideRegression` gets both arms' evidence.
        ...(('regressionScan' in result && result.regressionScan !== undefined)
          ? { regressionScan: result.regressionScan }
          : {}),
        teardownFailures,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), teardownFailures };
    } finally {
      if (server) {
        log('stopping storybook');
        try {
          await server.stop();
          clearActiveServer();
        } catch (err) {
          teardownFailures.push(
            `failed to stop storybook cleanly: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
        try {
          await deps.waitForPortFree(opts.port, 10_000);
        } catch (err) {
          teardownFailures.push(err instanceof Error ? err.message : String(err));
        }
      }
    }
  } finally {
    if (tempDir) {
      log(`removing temp worktree ${tempDir}`);
      try {
        await deps.gitWorktreeRemove(opts.targetRepo, tempDir);
        untrackTempWorktree(opts.targetRepo, tempDir);
      } catch (err) {
        teardownFailures.push(
          `failed to remove temp worktree ${tempDir}: ${err instanceof Error ? err.message : String(err)} — ` +
            `it may be left behind; remove it by hand with "git -C ${opts.targetRepo} worktree remove --force ${tempDir}"`,
        );
      }
    }
  }
}

/** Resolve the spec once (both arms verify the SAME spec) and drive both arms in sequence. */
export async function runAcceptance(opts, deps) {
  let prepared;
  try { prepared = prepareScenarios(opts); }
  catch (error) { throw new UsageError(`invalid acceptance contract: ${error instanceof Error ? error.message : error}`); }
  opts = { ...opts, preparedScenarios: prepared };
  if (prepared && !opts.fixRef) throw new UsageError('complete acceptance requires --fix-ref for an isolated committed candidate');
  beginActiveRun(opts, deps);
  try {
    const spec = resolveSpec(opts);
    const baseline = scenarioArmVerdict(await runArm({ armName: 'baseline', ref: opts.baselineRef, opts, spec, deps }), prepared);
    const fix = scenarioArmVerdict(await runArm({ armName: 'fix', ref: opts.fixRef, opts, spec, deps }), prepared);
    let { code, message } = decideOutcome({ baseline, fix });
    let regression;

    // The acceptance oracle reaches SUCCESS only when the baseline FAILed and
    // the fix arm PASSed — exactly the moment a fix could ship, and exactly
    // where ~30% of LLM patches introduce a NEW violation elsewhere on the page
    // that neither arm's own verdict can see (packages/a11y-verify/src/types.ts).
    // So a would-be PASS is not final until the cross-arm regression check runs.
    // Every other outcome is already not-a-PASS, so it needs no overlay.
    if (code === EXIT_CODES.SUCCESS) {
      regression = await decideRegression({ baseline, fix });
      if (regression.regressed) {
        code = EXIT_CODES.REGRESSED;
        message =
          `REGRESSION — baseline FAILed and the fix arm PASSed, but the fix introduced ` +
          `${regression.newFindings.length} new accessibility violation(s) on the evaluated ` +
          `page (${regression.granularity}-level): ${regression.newFindings.join('; ')}. ` +
          `The intended target does not exempt other properties of that subtree; this is not a PASS.`;
      } else if (regression.newIncomplete.length > 0) {
        code = EXIT_CODES.INCONCLUSIVE;
        const uncertaintyKinds = [
          regression.newOrChangedIncomplete.length > 0
            ? `${regression.newOrChangedIncomplete.length} new or changed incomplete/coverage result(s)`
            : null,
          regression.persistentRequiredUncertainty.length > 0
            ? `${regression.persistentRequiredUncertainty.length} persistent required-scope uncertainty result(s)`
            : null,
          regression.ambiguousPersistentUncertainty.length > 0
            ? `${regression.ambiguousPersistentUncertainty.length} persistent result(s) with ambiguous identity`
            : null,
        ].filter(Boolean).join(' and ');
        message =
          `INCONCLUSIVE — baseline FAILed and the fix arm PASSed, but ${uncertaintyKinds} remain: ` +
          regression.newIncomplete.join('; ');
      } else if (!regression.measured) {
        // An unmeasured regression can never accompany a PASS — the same rule
        // `verdict.ts` enforces for a single `verify()`. Abstain, do not ship.
        code = EXIT_CODES.INCONCLUSIVE;
        message =
          `INCONCLUSIVE — baseline FAILed and the fix arm PASSed, but the cross-arm regression ` +
          `check could not run, so "no new violations" is unmeasured, not clean: ${regression.reason}`;
      } else {
        message =
          'PASS — baseline FAILed, the fix arm PASSed, and the cross-arm regression check found ' +
          'no new accessibility violations or unresolved coverage anywhere on the evaluated page' +
          (regression.baselineLimitations.length > 0
            ? `; ${regression.baselineLimitations.length} unchanged baseline limitation(s) remain: ` +
              regression.baselineLimitations.join('; ')
            : '');
      }
    }

    const task = await scenarioAcceptance(prepared, baseline, fix, regression, decideRegression);
    if (prepared && !task.acceptance.ready && code === EXIT_CODES.SUCCESS) {
      code = task.acceptance.disposition === 'BLOCKED' ? EXIT_CODES.FIX_STILL_FAILS : EXIT_CODES.INCONCLUSIVE;
      message = `${task.acceptance.disposition} — ${task.acceptance.reasons.join('; ')}`;
    }
    if (prepared && !task.acceptance.ready && code !== EXIT_CODES.SUCCESS && !message.includes(task.acceptance.reasons.join('; ')))
      message += `; task acceptance ${task.acceptance.disposition}: ${task.acceptance.reasons.join('; ')}`;
    // Narrow-spec success remains an instrument result, never whole-ticket readiness.
    return { spec, baseline, fix, code, message, regression, ...task };
  } finally {
    activeResources.deps = null;
    activeResources.port = null;
    activeResources.cleaning = false;
  }
}
