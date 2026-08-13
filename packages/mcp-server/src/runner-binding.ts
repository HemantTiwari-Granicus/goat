/**
 * The binding to Track A's runner and to whatever fixer it is given.
 *
 * PHASE5 §1 splits the work three ways: A owns `packages/runner`, B owns
 * `packages/codemod`, and this track owns the MCP server and the CLI and must
 * not reach into either. Two consequences shape this file.
 *
 * **1. The binding is resolved at call time, not at build time.** No `import`,
 * no `workspace:*` dependency, no project reference. Track A's package did not
 * exist when this was written and both packages are being built in parallel, so
 * a static edge would mean this package's build breaks whenever theirs does —
 * and a front end that cannot build is a worse failure than a tool that reports
 * the pipeline as unavailable. When the runner is there, it is used; when it is
 * not, that is a reported outcome, never an escalation this server invented.
 *
 * **2. The fixer is not ours to choose.** `runTicket(input, deps)` takes the
 * fixer as an injected dependency because Track B replaces it without the runner
 * changing. This server therefore does not pick one: it takes a module
 * specifier from the caller (or `WCAG_BOT_FIXER`) and adapts only the *callable
 * shape* — a bare function, or an object with a `fix` method. It does not
 * translate request or result shapes between the two tracks. That translation is
 * a contract between A and B, and a guess at it here would be a third,
 * unowned definition of the same interface.
 */

/** Track A's entry point. Two arguments: the ticket input and the injected deps. */
export interface TrackARunner {
  runTicket(input: unknown, deps: unknown): unknown | Promise<unknown>;
  /** Present in Track A's exports; used only to report what was bound. */
  readonly PIPELINE_STEPS?: readonly string[];
}

export type FixerFn = (request: unknown) => unknown | Promise<unknown>;

/**
 * The fixer-side dependencies, as the runner injects them.
 *
 * `fix` is required; the other two are optional and are forwarded **only when
 * the resolved module provides them**, because the runner has its own behaviour
 * for their absence and substituting a stand-in would replace that behaviour
 * with a guess. The ordering they exist for is the runner's: `fix` returns data,
 * `checkScope` runs on it, and `applyPatch` is the only call that touches disk —
 * so an out-of-scope patch is refused before anything is written.
 */
export interface FixerDeps {
  readonly fix: FixerFn;
  readonly applyPatch?: (patch: unknown, request: unknown) => unknown | Promise<unknown>;
  readonly findTestReferences?: (patch: unknown, request: unknown) => unknown | Promise<unknown>;
}

export type RunnerResolution =
  | { readonly available: true; readonly specifier: string; readonly runner: TrackARunner }
  | { readonly available: false; readonly tried: readonly string[]; readonly reason: string };

export type FixerResolution =
  | {
      readonly available: true;
      readonly specifier: string;
      readonly deps: FixerDeps;
      readonly shape: 'function' | 'object';
      /** Which of the three the module supplied. Reported, so a run says what it had. */
      readonly provides: readonly string[];
    }
  | { readonly available: false; readonly tried: readonly string[]; readonly reason: string };

/**
 * Where the runner might be, in the order tried.
 *
 * `WCAG_BOT_RUNNER` first so a host config can point at a build that is not yet
 * a workspace dependency of this package — which is deliberately the case here.
 */
export function runnerCandidates(env: NodeJS.ProcessEnv = process.env): readonly string[] {
  const candidates: string[] = [];
  const override = env['WCAG_BOT_RUNNER']?.trim();
  if (override) candidates.push(override);
  candidates.push('@wcag-bot/runner');
  candidates.push(new URL('../../runner/dist/index.js', import.meta.url).href);
  return candidates;
}

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
}

async function tryImport(specifier: string): Promise<{ ok: true; mod: Record<string, unknown> } | { ok: false; why: string }> {
  try {
    const mod = (await import(/* @vite-ignore */ specifier)) as Record<string, unknown>;
    return { ok: true, mod };
  } catch (err) {
    return { ok: false, why: `${specifier}: ${firstLine(err)}` };
  }
}

export async function resolveRunner(env: NodeJS.ProcessEnv = process.env): Promise<RunnerResolution> {
  const tried = runnerCandidates(env);
  const failures: string[] = [];
  for (const specifier of tried) {
    const imported = await tryImport(specifier);
    if (!imported.ok) {
      failures.push(imported.why);
      continue;
    }
    if (typeof imported.mod['runTicket'] === 'function') {
      return { available: true, specifier, runner: imported.mod as unknown as TrackARunner };
    }
    // Resolving to a module that is not the runner is worse than not resolving:
    // something answers to the name and does not do the job.
    failures.push(`${specifier}: resolved, but exports no runTicket function`);
  }
  return {
    available: false,
    tried,
    reason:
      `Track A's runner is not available to this server. Tried, in order: ${failures.join(' | ')}. ` +
      `The 12-step pipeline (PHASE5 §0) lives in packages/runner, which this track does not own ` +
      `and must not keep a second copy of. Set WCAG_BOT_RUNNER to a built module exporting ` +
      `runTicket, or install @wcag-bot/runner, and this tool starts working with no change here.`,
  };
}

/**
 * Resolve the fixer the runner will be given.
 *
 * There is no default, and that is the point. `deps.fix` is required by
 * `runTicket`, and the only thing this server could default to is Track B's
 * codemod — whose `Fixer` is `{name, codemods, fix(request)}` against Track A's
 * `(request) => FixOutcome`, over two different `FixRequest` shapes. Picking one
 * silently would put a translation nobody owns on the fix path, and a wrong
 * translation there produces a confident patch. So it is configured explicitly
 * or the pipeline says why it cannot run.
 */
export async function resolveFixer(
  specifier: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): Promise<FixerResolution> {
  const tried = [specifier?.trim(), env['WCAG_BOT_FIXER']?.trim()].filter(
    (s): s is string => typeof s === 'string' && s !== '',
  );
  if (tried.length === 0) {
    return {
      available: false,
      tried,
      reason:
        `no fixer configured. packages/runner takes the fixer as an injected dependency ` +
        `(deps.fix) precisely so the transform layer can be replaced without touching the ` +
        `pipeline, so this server does not choose one for you. Pass fixerModule (a module ` +
        `exporting a fixer) or set WCAG_BOT_FIXER. Note that @wcag-bot/codemod's Fixer is an ` +
        `object {name, codemods, fix} while packages/runner's is a plain function, and their ` +
        `FixRequest shapes differ — reconciling those two is a contract between Tracks A and B, ` +
        `and this server will not guess at it.`,
    };
  }

  const failures: string[] = [];
  for (const candidate of tried) {
    const imported = await tryImport(candidate);
    if (!imported.ok) {
      failures.push(imported.why);
      continue;
    }
    const mod = imported.mod;

    // Only the CALLABLE SHAPE is adapted — a bare function, or an object with a
    // `fix` method. Nothing about the request or the result is touched: those
    // belong to Tracks A and B, and a translation invented here would be a
    // third, unowned definition of the same interface.
    //
    // `createFixer` is probed before `createCodemodFixer` deliberately.
    // `@wcag-bot/codemod` exports both, and only the first is in the runner's
    // shape; taking the other would inject a `fix` that expects an entirely
    // different request.
    const direct = pickFunction(mod, ['fix', 'default', 'fixer']);
    if (direct) {
      return {
        available: true,
        specifier: candidate,
        deps: withOptional({ fix: direct }, mod),
        shape: 'function',
        provides: provided(withOptional({ fix: direct }, mod)),
      };
    }

    const factory = pickFunction(mod, ['createFixer', 'createRunnerFixer', 'createCodemodFixer']);
    const built = factory ? factory(undefined) : (mod['fixer'] ?? mod['default']);
    if (built && typeof (built as { fix?: unknown }).fix === 'function') {
      const obj = built as Record<string, unknown> & { fix: FixerFn };
      const deps = withOptional({ fix: (req: unknown) => obj.fix(req) }, obj);
      return { available: true, specifier: candidate, deps, shape: 'object', provides: provided(deps) };
    }
    if (typeof built === 'function') {
      const deps = withOptional({ fix: built as FixerFn }, factoryProvidedExtras(mod));
      return { available: true, specifier: candidate, deps, shape: 'function', provides: provided(deps) };
    }
    failures.push(`${candidate}: resolved, but exports nothing callable as a fixer`);
  }

  return {
    available: false,
    tried,
    reason: `no usable fixer: ${failures.join(' | ')}`,
  };
}

function pickFunction(mod: Record<string, unknown>, names: readonly string[]): FixerFn | undefined {
  for (const name of names) {
    const value = mod[name];
    if (typeof value === 'function') return value as FixerFn;
  }
  return undefined;
}

/**
 * The one thing the bare-function branch above may trust for `applyPatch` /
 * `findTestReferences`: OTHER FACTORIES on the same module, called the same
 * way the `fix` factory just was. **Never the module's own top-level
 * `applyPatch` / `findTestReferences` properties** — those names are not
 * reserved, and `@wcag-bot/codemod` is the proof.
 *
 * That package's module-level `applyPatch` is `patch.ts`'s raw, low-level
 * `applyPatch(patch, { repoRoot, scope })` — re-exported at the package root
 * for direct callers (`eval/phase2/run.mjs`, `eval/phase5/fixer.mjs`,
 * `eval/fix-agent/phase5-fallback.mjs` all import and call it in exactly that
 * two-argument `ApplyOptions` shape), not the runner-shaped
 * `(patch, request) => ApplyOutcome` this server's `FixerDeps.applyPatch`
 * needs. Those three call sites are why the raw export cannot simply be
 * renamed to the runner-shaped one: it already means something, to code this
 * track does not own.
 *
 * Before this function existed, the bare-function branch fell back to
 * `withOptional({fix: built}, mod)` — the whole module namespace — and found
 * `mod['applyPatch']` there by coincidence of naming, not by any contract.
 * Pointing `--fixer` at `@wcag-bot/codemod`'s built `dist/index.js` (which its
 * own `createFixer` doc comment invites) wired that raw applier in and
 * crashed step 8 with PATCH-NOT-APPLIED — confidently wrong, because
 * something *did* answer to the name.
 *
 * `createRunnerPatchApplier` / `createRunnerTestHookScanner` are
 * `@wcag-bot/codemod`'s own names for the correctly-shaped factories —
 * siblings of `createRunnerFixer` in `runner-adapter.ts`, written for exactly
 * this seam (its own doc comment says as much). Probed by name, the same way
 * `createFixer` already is a few lines up, and called the same way —
 * `factory(undefined)` — so a module with no `defaults` to apply gets `{}`
 * and relies on `request.hint` per call, precisely how the `fix` factory
 * above already behaves when accessed through this resolver.
 */
function factoryProvidedExtras(mod: Record<string, unknown>): Record<string, unknown> {
  const extras: Record<string, unknown> = {};

  const applierFactory = pickFunction(mod, ['createRunnerPatchApplier']);
  const applier = applierFactory?.(undefined);
  if (typeof applier === 'function') extras['applyPatch'] = applier;

  const scannerFactory = pickFunction(mod, ['createRunnerTestHookScanner']);
  const scanner = scannerFactory?.(undefined);
  if (typeof scanner === 'function') extras['findTestReferences'] = scanner;

  return extras;
}

/** Carry `applyPatch` / `findTestReferences` only when the source actually has them. */
function withOptional(deps: FixerDeps, source: Record<string, unknown>): FixerDeps {
  const apply = source['applyPatch'];
  const scan = source['findTestReferences'];
  return {
    ...deps,
    ...(typeof apply === 'function'
      ? { applyPatch: (patch: unknown, request: unknown) => (apply as (a: unknown, b: unknown) => unknown).call(source, patch, request) }
      : {}),
    ...(typeof scan === 'function'
      ? { findTestReferences: (patch: unknown, request: unknown) => (scan as (a: unknown, b: unknown) => unknown).call(source, patch, request) }
      : {}),
  };
}

function provided(deps: FixerDeps): readonly string[] {
  return (['fix', 'applyPatch', 'findTestReferences'] as const).filter(
    (k) => typeof deps[k] === 'function',
  );
}
