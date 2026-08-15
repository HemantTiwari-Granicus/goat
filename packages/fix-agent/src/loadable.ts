/**
 * The fixer module `wcag run --fixer <module>` loads — codemod first, model
 * second, behind one `deps.fix`.
 *
 * **No CLI change was needed and none was made.** `packages/cli` already takes
 * `--fixer <module>` (or `WCAG_BOT_FIXER`) and `packages/mcp-server`'s
 * `resolveFixer` already adapts the callable shape: it probes a module-level
 * `fix` function first and then carries `applyPatch` and `findTestReferences`
 * *only when the module actually provides them*. This file is exactly that
 * module. The seam existed; this is a second thing plugged into it.
 *
 * Usage — a file URL, because a bare specifier resolves against the loader's own
 * package and a bare Windows path is not a valid ESM specifier:
 *
 * ```bash
 * wcag run --input ./run.json --fixer "file:///abs/path/packages/fix-agent/dist/loadable.js"
 * ```
 *
 * Both providers read the same `fixHint` — `{ codemod, repoRoot, files, params,
 * substratePath }` — because that hint is `@wcag-bot/codemod`'s existing
 * vocabulary and the runner passes it through untouched. When no codemod is
 * named, or the named one refuses, the model sees the identical request.
 *
 * ## What this module is careful about
 *
 * `applyPatch` is the codemod package's applier, unchanged, for **both**
 * providers: a model-authored patch is built with `buildPatch`, so it carries
 * the same before/after text and gets the same staleness check and the same
 * scope re-check. There is one write path in the system and adding a model did
 * not add a second.
 *
 * `findTestReferences` deliberately **throws** on a model-authored patch. The
 * codemod scanner reports the attribute-level changes a transform recorded while
 * it worked; a whole-file replacement has no such record, so the honest answer
 * is "not checked". Returning `[]` would make the runner print *"no test locates
 * an element by a string this patch changes"* from a scan that never ran — the
 * exact lie `@wcag-bot/codemod`'s own scanner refuses to tell for a foreign
 * patch. The runner catches the throw and records `checked: false` with the
 * reason, which is the truth.
 */
import {
  createRunnerFixer,
  createRunnerPatchApplier,
  createRunnerPatchReverter,
  createRunnerTestHookScanner,
} from '@wcag-bot/codemod';
import type { Fixer, Patch, PatchApplier, PatchReverter, TestHookScanner } from '@wcag-bot/runner';
import { createFallbackFixer, stampCodemodProvenance } from './fallback.js';
import { createCursorFixProvider } from './provider.js';
import { selectProvider } from './provider-select.js';
import { sourcesFromHint } from './sources.js';
import { DEFAULT_MODEL_TIMEOUT_MS } from './types.js';

/** Host override for the model budget, in milliseconds. Malformed values throw. */
export const TIMEOUT_ENV = 'WCAG_BOT_CURSOR_TIMEOUT_MS';

/**
 * Read the timeout from the environment, or take the documented constant.
 *
 * A **malformed** value throws rather than falling back. Round 10's rule: a
 * botched declaration must not be downgraded into silence — someone who wrote
 * `WCAG_BOT_CURSOR_TIMEOUT_MS=5m` meant to change the budget, and silently
 * running with 300 s would be the wrong answer delivered confidently.
 */
export function resolveTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[TIMEOUT_ENV]?.trim();
  if (raw === undefined || raw === '') return DEFAULT_MODEL_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    throw new Error(
      `${TIMEOUT_ENV}=${JSON.stringify(raw)} is not a positive integer number of milliseconds. ` +
        `Unset it to use the documented default of ${DEFAULT_MODEL_TIMEOUT_MS} ms.`,
    );
  }
  return value;
}

const isModelPatch = (patch: Patch): boolean => (patch.provenance ?? '').startsWith('model:');

/**
 * The composed fixer. `codemod:*` when a bounded transform covers the ticket,
 * `model:cursor-agent` when one refuses.
 */
export const fix: Fixer = createFallbackFixer(
  // Stamped here, not in `@wcag-bot/codemod`: that package predates the field
  // and this is the layer that knows which provider a patch came from.
  stampCodemodProvenance(createRunnerFixer()),
  createCursorFixProvider({ sources: sourcesFromHint, timeoutMs: resolveTimeoutMs() }),
  // The attempt chain names the provider that was actually *selected*.
  // `names.secondary` has no default at all (D1 round 2, finding 3): a
  // caller must say what its secondary is, rather than `createFallbackFixer`
  // guessing a literal that can silently disagree with reality. With nothing
  // configured this is `model:cursor-agent`, byte-identical to the previous
  // behaviour, but a report that says `model:cursor-agent` while
  // `WCAG_BOT_PROVIDER` names something else is a label disagreeing with the
  // thing it labels, and this package already refuses to guess in that
  // direction elsewhere.
  //
  // RESOLVED (was a NOTE for the second provider): `Patch.provenance` — what
  // `scm-adapter`'s classifier actually reads to decide what may auto-merge —
  // now follows the same selection, computed inside `createCursorFixProvider`
  // itself (`provider.ts`) rather than the `MODEL_PROVENANCE` literal that
  // used to be stamped unconditionally. `types.ts` no longer exports
  // `MODEL_PROVENANCE` at all: it had no remaining role once the stamp was
  // computed from the resolved provider id, and a constant nothing reads is
  // the same defect class as the NOTE this replaces. A patch authored under
  // `WCAG_BOT_PROVIDER=bedrock` is stamped `model:bedrock`, never
  // `model:cursor-agent` — see `provider.test.ts`'s
  // "stamps the resolved, non-default provider" case.
  { secondary: `model:${selectProvider().id}` },
);

/** One write path, for both providers. Called only after step 8's `checkScope`. */
export const applyPatch: PatchApplier = createRunnerPatchApplier();

/** D9's other half, for a single-instance substrate. Also shape-agnostic. */
export const revertPatch: PatchReverter = createRunnerPatchReverter();

const scanCodemodPatch = createRunnerTestHookScanner();

export const findTestReferences: TestHookScanner = (patch, req) => {
  if (isModelPatch(patch)) {
    throw new Error(
      `${patch.provenance} authored this patch as whole-file replacements, so there is no ` +
        `attribute-level record to scan test files against. Reporting zero references would say ` +
        `"nothing depends on this change" from a scan that never ran — and 5 of 10 real fixes had ` +
        `to update a Playwright selector in lockstep. Review the diff for changed \`aria-label\`, ` +
        `\`data-testid\` and accessible-name strings by hand.`,
    );
  }
  return scanCodemodPatch(patch, req);
};
