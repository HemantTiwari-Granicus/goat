/**
 * `@wcag-bot/fix-agent` — the model-authored fix path, as a second provider
 * behind the runner's step-7 seam.
 *
 * ```
 *  step 7   deps.fix ──▶ codemod ──refuses──▶ cursor-agent ──▶ patch (data)
 *  step 8   checkScope, then the ONE applier
 *  steps 9-12  verify · vacuity · G5 · outcome     ← unchanged, and unaware
 * ```
 *
 * Read `types.ts` first: the provider never writes, a missing requirement is
 * never defaulted, and an unavailable model is a refusal rather than a crash.
 *
 * The loadable module for `wcag run --fixer` is a separate entry point,
 * `@wcag-bot/fix-agent/fallback`, so importing the library does not construct a
 * provider or read the environment.
 */
export * from './types.js';
export {
  sourcesFromHint,
  fixedSources,
  readSources,
  detectEol,
  reconcileEol,
  type ReadSourcesResult,
} from './sources.js';
export {
  renderFixPrompt,
  renderRetryPrompt,
  stableJson,
  ticketFence,
  OUTPUT_CONTRACT,
  PATCH_FENCE,
  TICKET_FENCE_TOKEN,
  type PromptInput,
} from './prompt.js';
export {
  parseModelReply,
  type ModelPatchDocument,
  type ModelPatchFile,
  type ParseResult,
} from './parse.js';
export { createCursorInvoker, resolveCursorBinary, CURSOR_ARGS, type SpawnOptions } from './cursor.js';
export {
  createCursorFixProvider,
  buildPromptWithSkills,
  renderRefusal,
  SCRATCH_PREFIX,
  type ModelFixOutcome,
} from './provider.js';
export { createFallbackFixer, stampCodemodProvenance, type FallbackNames } from './fallback.js';
export {
  createReplayFixer,
  createRefusalPrecedentFixer,
  composeL2Fixers,
  type ReplayMaterial,
} from './l2.js';
export { wireL2Fixer, readRepoRelativeFromHint, type L2WireInput } from './l2-wire.js';
