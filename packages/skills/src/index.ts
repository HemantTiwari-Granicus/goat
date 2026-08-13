/**
 * `@wcag-bot/skills` — prepared knowledge for hard interactive a11y classes.
 *
 * Loaded into the **fix prompt** by rule key under `MAX_PROMPT_BYTES`.
 * Verification (`a11y-verify`, `gate0`, runner control flow) must never import
 * this package. Provenance helpers for skill ids live on `PatchProvenance` in
 * `@wcag-bot/assertion-spec` so the SCM path can read them without taking a
 * skills dependency.
 */
export {
  MAX_GUIDANCE_BYTES,
  SkillSchema,
  SkillReviewStatusSchema,
  SkillSourceSchema,
  SkillClaimSchema,
  SkillAntiPatternSchema,
  SkillAppliesToSchema,
  SkillValidationError,
  parseSkill,
  type Skill,
  type SkillReviewStatus,
  type SkillSource,
  type SkillClaim,
  type SkillAntiPattern,
  type SkillAppliesTo,
} from './schema.js';
export { CODEMOD_OWNED_KEYS, isCodemodOwnedKey } from './owned.js';
export {
  defaultSkillsDir,
  loadSkillCatalog,
  skillsForRuleKey,
  skillIdsForRuleKey,
  type SkillCatalog,
} from './load.js';
export {
  SKILL_FENCE_TOKEN,
  skillFence,
  renderSkillBody,
  renderSkillsSection,
  type RenderSkillsResult,
} from './render.js';
export { resolveSkillsMode, SKILLS_MODE_ENV, type SkillsMode } from './mode.js';
export {
  skillsForEscalation,
  type EscalationSkillMatchInput,
} from './escalation.js';
