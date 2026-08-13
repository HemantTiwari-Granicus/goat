/**
 * A/B measurement toggle for skill injection.
 *
 * Skill loading by rule key is the default product path. This flag exists so
 * the same tickets can be compared with skills on vs off (LEARNING.md §4 / §6).
 * Live model deltas are pending; the harness entry point is `eval/skills/ab.mjs`.
 */
export type SkillsMode = 'on' | 'off';

export const SKILLS_MODE_ENV = 'WCAG_BOT_SKILLS';

/**
 * Resolve the mode. Explicit argument wins; else `$WCAG_BOT_SKILLS`; else `on`.
 * Unrecognised env values are `on` (fail toward loading, not silence).
 */
export function resolveSkillsMode(explicit?: SkillsMode | boolean): SkillsMode {
  if (explicit === false || explicit === 'off') return 'off';
  if (explicit === true || explicit === 'on') return 'on';
  const env = process.env[SKILLS_MODE_ENV]?.trim().toLowerCase();
  if (env === 'off' || env === '0' || env === 'false') return 'off';
  return 'on';
}
