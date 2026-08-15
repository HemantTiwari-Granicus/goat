/**
 * Deterministic rule-key loader for skill files under `skills/`.
 *
 * No timestamps, no randomness: given the same directory and the same rule key,
 * the same skill ids come back in the same order. Skills for classes the
 * codemods own are never returned.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCodemodOwnedKey } from './owned.js';
import { parseSkill, type Skill } from './schema.js';

/** Repo-root `skills/` relative to this package's compiled `dist/`. */
export function defaultSkillsDir(): string {
  // packages/skills/dist → ../../skills
  return join(dirname(fileURLToPath(import.meta.url)), '../../..', 'skills');
}

export interface SkillCatalog {
  readonly dir: string;
  readonly skills: readonly Skill[];
}

/**
 * Load every `*.json` skill at the skills root (not `research/`).
 * Sorted by `id` so catalogue order never depends on readdir order.
 */
export function loadSkillCatalog(dir: string = defaultSkillsDir()): SkillCatalog {
  const names = readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort();
  const skills: Skill[] = [];
  for (const name of names) {
    const raw = JSON.parse(readFileSync(join(dir, name), 'utf8')) as unknown;
    const skill = parseSkill(raw);
    if (skill.id + '.json' !== name) {
      throw new Error(
        `skill file ${name} declares id ${JSON.stringify(skill.id)}; rename so they match`,
      );
    }
    skills.push(skill);
  }
  return { dir, skills };
}

/**
 * Skills whose `appliesTo.ruleKeys` include this key, excluding codemod-owned
 * keys. Stable order by skill id.
 */
export function skillsForRuleKey(
  ruleKey: string,
  catalog: SkillCatalog = loadSkillCatalog(),
): readonly Skill[] {
  if (isCodemodOwnedKey(ruleKey)) return [];
  return catalog.skills
    .filter((s) => s.appliesTo.ruleKeys.includes(ruleKey))
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Ids only — what provenance stamps. */
export function skillIdsForRuleKey(
  ruleKey: string,
  catalog: SkillCatalog = loadSkillCatalog(),
): readonly string[] {
  return skillsForRuleKey(ruleKey, catalog).map((s) => s.id);
}
