/**
 * Match skills to an escalation so a human inheriting a refusal also gets
 * the distilled guidance (LEARNING.md §4).
 *
 * Keys come from an explicit compileKey plus any skill `appliesTo.ruleKeys`
 * substring found in free-text fields (so near-miss labels like
 * `sc-4.1.3-status-messages` on a NO-KEY reason still resolve).
 */
import type { Skill } from './schema.js';
import { loadSkillCatalog, type SkillCatalog } from './load.js';
import { isCodemodOwnedKey } from './owned.js';

export interface EscalationSkillMatchInput {
  readonly compileKey?: string | null;
  /** Free-text fields scanned for rule-key / near-miss label substrings. */
  readonly texts?: readonly (string | null | undefined)[];
}

/**
 * Stable, id-sorted skills that apply to this escalation. Codemod-owned keys
 * never contribute (same rule as the fix-prompt loader).
 */
export function skillsForEscalation(
  input: EscalationSkillMatchInput,
  catalog: SkillCatalog = loadSkillCatalog(),
): readonly Skill[] {
  const matched = new Set<string>();
  if (input.compileKey && !isCodemodOwnedKey(input.compileKey)) {
    matched.add(input.compileKey);
  }
  const blob = (input.texts ?? []).filter((t): t is string => typeof t === 'string' && t.length > 0).join('\n');
  for (const skill of catalog.skills) {
    for (const rk of skill.appliesTo.ruleKeys) {
      if (isCodemodOwnedKey(rk)) continue;
      if (matched.has(rk) || (blob.length > 0 && blob.includes(rk))) {
        matched.add(rk);
      }
    }
  }
  if (matched.size === 0) return [];
  return catalog.skills
    .filter((s) => s.appliesTo.ruleKeys.some((rk) => matched.has(rk)))
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
