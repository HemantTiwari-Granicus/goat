/**
 * `@wcag-bot/dossier` — component dossiers: discovery turned into a durable,
 * SHA-stamped asset for authoring briefs. See `types.ts` for the design
 * rationale and citations (TICKET-CALIBRATION.md §9 lever 2,
 * SESSION-REPORT-cost-critique.md Lever 2, LEARNING.md §0).
 *
 * Feeds authoring only, never the verifier — mechanically enforced by
 * `test/authoring-only-guard.test.ts`, not by convention.
 */
export type {
  ComponentDossier,
  FreshnessResult,
  HarnessAddress,
  PropChainEntry,
  Researched,
  UndeterminableReason,
} from './types.js';

export { checkFreshness, checkDossierFreshness, type CheckFreshnessOptions } from './freshness.js';

export { parseDossier, type DossierValidationIssue, type ParseDossierResult } from './parse.js';

export {
  renderDossierForBrief,
  truncateToUtf8ByteBudget,
  type RenderDossierOptions,
  type RenderedDossier,
} from './render.js';

export { isPlausibleSha } from './sha.js';

export { toPosixGitPath } from './paths.js';

export { realRunProcess, type ProcessResult, type RunProcess } from './process.js';
