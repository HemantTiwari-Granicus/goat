/**
 * The seam with `@wcag-bot/runner` — Track A's contract, implemented.
 *
 * Track A froze `Fixer`, `PatchApplier` and `TestHookScanner` as *functions* and
 * kept its `Patch` deliberately narrow: `files` (exactly what `checkScope`
 * consumes), `changes`, and an optional `patchedSubstrateUrl`. This package's
 * own `Patch` is a superset of that, so it satisfies the contract structurally
 * and the runner sees the three fields it knows about while the applier and the
 * scanner — also from here — read the rest off the same object.
 *
 * The types are imported rather than restated, so this conformance is checked by
 * the compiler on every build instead of by a comment. `@wcag-bot/runner` is a
 * **devDependency**: types only, no runtime import, and no cycle — the runner
 * does not depend on this package, which is what lets Track B be replaced
 * without touching a line of it.
 *
 * ### The one thing the contract cannot carry, and where it goes instead
 *
 * A codemod needs a repo root, a candidate file set and a transform name. The
 * runner models none of that on purpose — `fixHint` is *"passed to the `Fixer`
 * untouched; the runner never reads it"* — so `CodemodFixHint` is what goes in
 * there. Naming those fields in the runner's contract would freeze one fixer's
 * private vocabulary into the spine.
 */

import { pathToFileURL } from 'node:url';
import { resolve as resolvePath } from 'node:path';
import type {
  ApplyOutcome,
  AttemptTelemetry,
  PatchReverter,
  RevertOutcome,
  FixOutcome as RunnerFixOutcome,
  FixRequest as RunnerFixRequest,
  Fixer as RunnerFixer,
  Patch as RunnerPatch,
  PatchApplier,
  TestHookReference,
  TestHookScanner,
} from '@wcag-bot/runner';
import { createCodemodFixer, type CodemodFixerOptions } from './fixer.js';
import { applyPatch, revertPatch } from './patch.js';
import type { Patch } from './types.js';

/**
 * What a codemod needs and the runner does not model. Goes in `fixHint`.
 */
export interface CodemodFixHint {
  /** Which transform. `CODEMOD_NAMES` lists them. */
  readonly codemod: string;
  /** Absolute path to the checked-out repository under repair. */
  readonly repoRoot: string;
  /** Repo-relative candidate sources the transform may read and edit. */
  readonly files: readonly string[];
  /** Repo-relative files to measure house style over. Defaults to `files`. */
  readonly styleFiles?: readonly string[];
  /** Repo-relative test files. Defaults to a bounded walk of `repoRoot`. */
  readonly testFiles?: readonly string[];
  /**
   * Codemod params the runner's resolver cannot supply.
   *
   * Merged **over** the resolved ones. Gate 0's slot names and a transform's
   * param names are different vocabularies — `bypass-block-skip-link` resolves
   * `link` and `bypasses`, while `insert-skip-link` needs `nav` and `main` — and
   * inventing a mapping between them is the kind of guess PHASE5 §2 forbids.
   */
  readonly params?: Readonly<Record<string, string>>;
  /**
   * Repo-relative path of the file the substrate is served from, when patching
   * it moves the URL. The applier returns it as `patchedSubstrateUrl`.
   */
  readonly substratePath?: string;
}

/**
 * **This package calls no model, and it says so rather than staying silent.**
 *
 * The runner cannot tell "a deterministic transform ran and spent nothing" from
 * "a provider ran and published nothing" — both arrive as a missing field, and
 * reading a missing field as zero is precisely how an unmeasured run reported
 * `costUsd: {status:'measured', value:0}`. `invocations: 0` is the claim only a
 * transform that knows its own nature can make, so it makes it.
 *
 * Declared as a literal rather than imported at runtime: `@wcag-bot/runner` is a
 * **devDependency** here (types only, no runtime import, no cycle — see this
 * file's header), and `satisfies` still makes the compiler check the shape.
 */
const NO_MODEL_CALLS = {
  model: 'codemod',
  invocations: 0,
  calls: [],
  rawTokens: {
    status: 'measured',
    value: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  },
  costUsd: { status: 'measured', value: 0 },
} as const satisfies AttemptTelemetry;

/** A `Patch` this package produced, as opposed to one the runner got elsewhere. */
export function isCodemodPatch(patch: RunnerPatch): patch is Patch {
  const p = patch as Partial<Patch>;
  return typeof p.codemod === 'string' && typeof p.specId === 'string' && Array.isArray(p.attributeChanges);
}

/**
 * The injected fixer, in the runner's shape.
 *
 * `defaults` lets a caller fix the repo root and file set once — the eval and a
 * CLI both know them up front — while a per-ticket `fixHint` names the transform.
 *
 * **Stamps `patch.provenance = 'codemod:<transform>'` itself, additively.**
 * `@wcag-bot/fix-agent`'s `stampCodemodProvenance` does the same thing one
 * layer up, for the composed `createFallbackFixer(codemod, model)` path — but
 * that layer only runs when something composes through it. A caller that
 * points `--fixer`/`WCAG_BOT_FIXER` straight at this package (exactly what
 * `createFixer`'s own doc comment below invites) used to get an unstamped
 * patch, which `PatchProvenance`'s own contract reads as *unknown author,
 * treat as model-authored* — the safe reading, but the wrong one for a patch
 * that unambiguously came from a named transform. Stamping here means both
 * paths agree without one having to know the other ran.
 */
export function createRunnerFixer(
  defaults: Partial<CodemodFixHint> = {},
  options: CodemodFixerOptions = {},
): RunnerFixer {
  const fixer = createCodemodFixer(options);

  return async (request: RunnerFixRequest): Promise<RunnerFixOutcome> => {
    const hint = mergeHint(defaults, request.hint);
    if (!hint.ok) return { ok: false, reason: hint.reason, telemetry: NO_MODEL_CALLS };

    const outcome = await fixer.fix({
      spec: request.spec,
      codemod: hint.value.codemod,
      params: { ...selectorsToIds(request.params), ...(hint.value.params ?? {}) },
      repoRoot: hint.value.repoRoot,
      files: hint.value.files,
      ...(hint.value.styleFiles ? { styleFiles: hint.value.styleFiles } : {}),
      ...(hint.value.testFiles ? { testFiles: hint.value.testFiles } : {}),
    });

    if (!outcome.ok) {
      // `cause` carries `outcome.kind` structurally — the runner's
      // `refusalDispositionFromOutcome` reads this directly and prefers it
      // over parsing the bracket below. The bracket stays: it is what a
      // human reads, and what any caller that predates the structured field
      // still parses via `dispositionOfRenderedRefusal`.
      const evidence = outcome.evidence.length ? `\n  ${outcome.evidence.join('\n  ')}` : '';
      return {
        ok: false,
        cause: outcome.kind,
        reason: `[${outcome.kind}] ${outcome.reason}${evidence}`,
        telemetry: NO_MODEL_CALLS,
      };
    }
    return {
      ok: true,
      patch: stampProvenance(outcome.patch, hint.value.codemod),
      telemetry: NO_MODEL_CALLS,
    };
  };
}

/**
 * `codemod:<transform>` — additive, never overwriting a provenance the patch
 * already carries.
 *
 * The name comes from the patch's own account of itself (`patch.codemod`,
 * which `buildPatch` always sets from the transform that produced it) first,
 * falling back to `fixHint.codemod` — the value that SELECTED the transform
 * for this call — only if that were ever absent. That is the same two-step
 * `stampCodemodProvenance`'s own `nameFor` fallback uses, kept identical
 * deliberately: for this function the two routes can never disagree (the
 * patch just above was built from `hint.value.codemod` two lines up), but a
 * fallback that only fires when the primary is silent, rather than one that
 * is trusted first, is the discipline this field exists to enforce — a name
 * that did not decide what ran must never be allowed to overrule one that did.
 */
function stampProvenance(patch: Patch, hintCodemod: string): RunnerPatch {
  if ((patch as { readonly provenance?: unknown }).provenance !== undefined) return patch;
  const name = patch.codemod.trim() !== '' ? patch.codemod : hintCodemod;
  if (name.trim() === '') return patch;
  return { ...patch, provenance: `codemod:${name}` };
}

/**
 * The name Track C's auto-discovery looks for first.
 *
 * `packages/mcp-server`'s `resolveFixer` refuses to default to this package, and
 * says why: *"@wcag-bot/codemod's Fixer is an object {name, codemods, fix} while
 * packages/runner's is a plain function, and their FixRequest shapes differ —
 * reconciling those two is a contract between Tracks A and B, and this server
 * will not guess at it."* That reconciliation is `createRunnerFixer`, and this
 * alias is what makes the **correct** shape the one discovery finds: its probe
 * order is `createFixer` before `createCodemodFixer`, so pointing
 * `WCAG_BOT_FIXER` at this package now yields the runner-shaped function rather
 * than the object whose `fix` takes a different request entirely.
 */
export const createFixer = createRunnerFixer;

/**
 * The applier, in the runner's shape. **Called only after `checkScope` passes**
 * — and it re-checks anyway, because a boundary that trusts its caller is a
 * comment.
 */
export function createRunnerPatchApplier(defaults: Partial<CodemodFixHint> = {}): PatchApplier {
  return async (patch: RunnerPatch, request: RunnerFixRequest): Promise<ApplyOutcome> => {
    if (!isCodemodPatch(patch)) {
      return {
        ok: false,
        kind: 'foreign-patch',
        reason:
          `this applier can only land a patch produced by @wcag-bot/codemod — it needs the before/after text ` +
          `to verify the files on disk have not moved since the transform read them.`,
      };
    }
    const hint = mergeHint(defaults, request.hint);
    if (!hint.ok) return { ok: false, kind: 'missing-hint', reason: hint.reason };

    const applied = await applyPatch(patch, { repoRoot: hint.value.repoRoot, scope: request.spec.scope });
    if (!applied.ok) return { ok: false, kind: applied.kind, reason: applied.reason };

    const substratePath = hint.value.substratePath;
    return {
      ok: true,
      written: applied.written,
      ...(substratePath
        ? { patchedSubstrateUrl: pathToFileURL(resolvePath(hint.value.repoRoot, substratePath)).href }
        : {}),
    };
  };
}

/**
 * The reverter, in the runner's shape — **the other half of D9's vacuity guard.**
 *
 * Pass this to `deps.revertPatch` alongside `createRunnerPatchApplier` whenever
 * the substrate has one instance, which is any live app whose source is mounted
 * and hot-reloads. Without it the runner still refuses rather than shipping, but
 * it refuses with a `VACUOUS-PASS` that cannot tell "the fixer wrote into the
 * baseline" from "there is only one Apex" — and this is what settles that by
 * measurement instead of leaving the reader to guess.
 *
 * It refuses a foreign patch for the same reason the applier does, and it is a
 * sharper requirement here: reverting *needs* the before/after text. A patch from
 * anywhere else carries no record of what the file held, so there is nothing to
 * put back.
 */
export function createRunnerPatchReverter(defaults: Partial<CodemodFixHint> = {}): PatchReverter {
  return async (patch: RunnerPatch, request: RunnerFixRequest): Promise<RevertOutcome> => {
    if (!isCodemodPatch(patch)) {
      return {
        ok: false,
        reason:
          'this reverter can only take back a patch produced by @wcag-bot/codemod — reverting is ' +
          'writing `before`, and a foreign patch carries no record of what the file held.',
      };
    }
    const hint = mergeHint(defaults, request.hint);
    if (!hint.ok) return { ok: false, reason: hint.reason };

    const reverted = await revertPatch(patch, {
      repoRoot: hint.value.repoRoot,
      scope: request.spec.scope,
    });
    if (!reverted.ok) return { ok: false, reason: `[${reverted.kind}] ${reverted.reason}` };
    return { ok: true, restored: reverted.restored };
  };
}

/**
 * The test-hook scanner, in the runner's shape.
 *
 * A projection of a scan the fixer already ran — the detection has to happen
 * while the attribute-level changes are still in hand, and by the time the
 * runner asks, the patch is the only record of them.
 *
 * **It throws on a foreign patch rather than returning `[]`.** The runner's own
 * comment is the reason: it *"never records 'no references found', because
 * nobody looked"*, and an empty array here would be exactly that lie, laundered
 * through a scanner that reported success.
 */
export function createRunnerTestHookScanner(): TestHookScanner {
  return (patch: RunnerPatch): readonly TestHookReference[] => {
    if (!isCodemodPatch(patch)) {
      throw new Error(
        '@wcag-bot/codemod\'s test-hook scanner was given a patch it did not produce. Returning no references ' +
          'would report "nothing depends on this change" from a scan that never ran.',
      );
    }
    return patch.testHookUsages.map((u) => ({
      file: u.path,
      line: u.line,
      hook: `${u.attribute}="${u.value}"`,
      detail: `${u.impact === 'breaks-selector' ? 'breaks this selector' : 'may make this selector ambiguous'} — ${u.shape}: ${u.text}`,
    }));
  };
}

/* ------------------------------------------------------------------------- */

function mergeHint(
  defaults: Partial<CodemodFixHint>,
  hint: unknown,
): { ok: true; value: CodemodFixHint } | { ok: false; reason: string } {
  const given = (typeof hint === 'object' && hint !== null ? hint : {}) as Partial<CodemodFixHint>;
  const merged = { ...defaults, ...given };
  if (typeof merged.codemod !== 'string' || merged.codemod === '') {
    return { ok: false, reason: 'no codemod named — set `fixHint.codemod` on the run input, or a default on the fixer' };
  }
  if (typeof merged.repoRoot !== 'string' || merged.repoRoot === '') {
    return { ok: false, reason: `no repoRoot for ${merged.codemod} — set \`fixHint.repoRoot\`, or a default on the fixer` };
  }
  if (!Array.isArray(merged.files) || merged.files.length === 0) {
    return {
      ok: false,
      reason:
        `no candidate files for ${merged.codemod}. A codemod that searched the whole repo would be free to ` +
        `change anything the write boundary happens to admit; the caller names the surface.`,
    };
  }
  return { ok: true, value: merged as CodemodFixHint };
}

/**
 * `ResolvedParams` to transform params.
 *
 * The runner resolves prose to a **CSS selector**; the transforms address
 * elements by **id**, because that is what a text rewrite can find without
 * running a browser. A bare `#id` selector converts exactly; anything richer
 * does not, and is passed through unchanged so the transform refuses on it
 * rather than being handed a string that means something else.
 */
export function selectorsToIds(
  params: RunnerFixRequest['params'],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [slot, resolved] of Object.entries(params)) {
    const value = String(resolved.value);
    const bareId = /^#([A-Za-z][\w:.-]*)$/.exec(value);
    out[slot] = bareId ? (bareId[1] as string) : value;
  }
  return out;
}
