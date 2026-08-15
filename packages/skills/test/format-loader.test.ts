import { describe, it, expect } from 'vitest';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  CODEMOD_OWNED_KEYS,
  defaultSkillsDir,
  isCodemodOwnedKey,
  loadSkillCatalog,
  parseSkill,
  renderSkillsSection,
  resolveSkillsMode,
  skillFence,
  skillIdsForRuleKey,
  skillsForRuleKey,
  SkillValidationError,
  SKILL_FENCE_TOKEN,
} from '../src/index.js';

describe('skill format', () => {
  it('parses the committed dialog-modal-focus skill', () => {
    const catalog = loadSkillCatalog(defaultSkillsDir());
    const skill = catalog.skills.find((s) => s.id === 'dialog-modal-focus');
    expect(skill).toBeDefined();
    expect(skill!.reviewStatus).toBe('DRAFT');
    expect(skill!.antiPatterns[0]?.id).toBe('second-keyboard-handler');
    expect(skill!.antiPatterns[0]?.evidence).toMatch(/5192/);
    expect(skill!.testableClaims.length).toBeGreaterThan(0);
    expect(skill!.lore.length).toBeGreaterThan(0);
    expect(Buffer.byteLength(skill!.guidance, 'utf8')).toBeLessThanOrEqual(8 * 1024);
  });

  it('rejects guidance over 8 KB', () => {
    expect(() =>
      parseSkill({
        id: 'too-big',
        reviewStatus: 'DRAFT',
        appliesTo: { ruleKeys: ['pattern:dialog-focus-management'] },
        sources: [{ title: 'x', retrieved: '2026-08-13' }],
        guidance: 'x'.repeat(8 * 1024 + 1),
        antiPatterns: [{ id: 'a', summary: 's' }],
        // Required since FIX 1 (schema.ts): atNotes/testableClaims/lore no
        // longer default to `[]`, so a fixture that omits them fails on
        // "Required" before superRefine ever sees the oversized guidance.
        // Explicit empty lists here so this test still isolates the ceiling.
        atNotes: [],
        testableClaims: [],
        lore: [],
      }),
    ).toThrow(/ceiling is/);
  });
});

/**
 * FIX 1 (refuter finding, serious): the schema used to be fail-open on a key
 * typo. Every `z.object({...})` here lacked `.strict()`, and `atNotes` /
 * `testableClaims` / `lore` were `z.array(...).default([])`. A skill authored
 * with `testableClaim` (missing the trailing `s`) carrying real researched
 * entries parsed as fully valid: Zod stripped the unrecognised key and the
 * correctly-spelled field fell back to its default, so the skill shipped as
 * valid JSON with zero testable claims — indistinguishable from a skill that
 * deliberately has none.
 *
 * These tests pin the fix at both levels the report called out:
 *  - an unrecognised key, anywhere in the nesting, is now a hard parse
 *    failure (not a denylist of the one misspelling the refuter used — a
 *    second, unrelated typo and a nested-object typo are checked too);
 *  - a genuinely empty list must now be spelled out (`[]`), so "the author
 *    wrote none" and "the key never matched" cannot produce the same value.
 */
describe('schema strictness (FIX 1: fail-open on key typos)', () => {
  /** Minimal otherwise-valid skill, so each test varies exactly one thing. */
  function validSkillBase(): Record<string, unknown> {
    return {
      id: 'strict-check',
      reviewStatus: 'DRAFT',
      appliesTo: { ruleKeys: ['pattern:dialog-focus-management'] },
      sources: [{ title: 'x', retrieved: '2026-08-13' }],
      guidance: 'g',
      antiPatterns: [{ id: 'a', summary: 's' }],
      atNotes: [],
      testableClaims: [],
      lore: [],
    };
  }

  it("the refuter's exact scenario: a typo'd testableClaim (no trailing s) carrying 4 real entries is a hard parse failure, not a silent zero", () => {
    const base = validSkillBase();
    delete base.testableClaims; // the typo replaces the real key, it does not sit beside it
    const withTypo = {
      ...base,
      testableClaim: [
        { id: 'c1', claim: 'claim one, researched' },
        { id: 'c2', claim: 'claim two, researched' },
        { id: 'c3', claim: 'claim three, researched' },
        { id: 'c4', claim: 'claim four, researched' },
      ],
    };
    expect(() => parseSkill(withTypo)).toThrow();
    try {
      parseSkill(withTypo);
      expect.unreachable('parseSkill must throw on an unrecognised key');
    } catch (e) {
      expect(e).toBeInstanceOf(SkillValidationError);
      const err = e as SkillValidationError;
      const joined = err.issues.map((i) => `${i.path}: ${i.message}`).join(' | ');
      // Both halves of the fix show up: the typo is flagged AND the correctly
      // spelled field is flagged missing -- neither is silently satisfied.
      expect(joined).toMatch(/testableClaim/);
      expect(joined.toLowerCase()).toMatch(/unrecognized|unrecognised/);
      expect(joined).toMatch(/testableClaims/);
    }
  });

  it('defends the class, not the one literal: an unrelated top-level typo also fails', () => {
    const base = validSkillBase();
    delete base.antiPatterns;
    const withTypo = { ...base, antiPattern: [{ id: 'a', summary: 's' }] };
    expect(() => parseSkill(withTypo)).toThrow(/[Uu]nrecognized/);
  });

  it('defends nested objects too: a typo inside sources[] is also a hard failure', () => {
    const base = validSkillBase();
    const withNestedTypo = {
      ...base,
      sources: [{ title: 'x', retrieved: '2026-08-13', vendorref: 'lowercase r typo' }],
    };
    expect(() => parseSkill(withNestedTypo)).toThrow(/[Uu]nrecognized/);
  });

  it('defends nested objects too: a typo inside antiPatterns[] is also a hard failure', () => {
    const base = validSkillBase();
    const withNestedTypo = {
      ...base,
      antiPatterns: [{ id: 'a', summary: 's', evidnece: 'typo' }],
    };
    expect(() => parseSkill(withNestedTypo)).toThrow(/[Uu]nrecognized/);
  });

  it('a correctly spelled, explicitly empty testableClaims is accepted and stays empty', () => {
    const skill = parseSkill(validSkillBase());
    expect(skill.testableClaims).toEqual([]);
    expect(skill.atNotes).toEqual([]);
    expect(skill.lore).toEqual([]);
  });

  it('omitting testableClaims entirely (no typo, just absent) is now also a hard failure', () => {
    const base = validSkillBase();
    delete base.testableClaims;
    expect(() => parseSkill(base)).toThrow(/testableClaims/);
  });
});

describe('rule-key loader', () => {
  it('loads dialog skill for 4584 and 5192 keys', () => {
    const catalog = loadSkillCatalog(defaultSkillsDir());
    expect(skillIdsForRuleKey('pattern:dialog-focus-management', catalog)).toEqual([
      'dialog-modal-focus',
    ]);
    expect(skillIdsForRuleKey('pattern:composite-arrow-boundary', catalog)).toEqual([
      'dialog-modal-focus',
    ]);
  });

  it('returns nothing for codemod-owned keys even if a skill listed them', () => {
    const dir = join(tmpdir(), `skills-owned-${process.pid}`);
    mkdirSync(dir, { recursive: true });
    try {
      writeFileSync(
        join(dir, 'sneaky.json'),
        JSON.stringify({
          id: 'sneaky',
          reviewStatus: 'DRAFT',
          appliesTo: { ruleKeys: ['act:97a4e1', 'pattern:dialog-focus-management'] },
          sources: [{ title: 'x', retrieved: '2026-08-13' }],
          guidance: 'g',
          antiPatterns: [{ id: 'a', summary: 's' }],
          // Required since FIX 1: no more silent `.default([])`.
          atNotes: [],
          testableClaims: [],
          lore: [],
        }),
      );
      const catalog = loadSkillCatalog(dir);
      expect(isCodemodOwnedKey('act:97a4e1')).toBe(true);
      expect(skillsForRuleKey('act:97a4e1', catalog)).toEqual([]);
      expect(skillIdsForRuleKey('pattern:dialog-focus-management', catalog)).toEqual(['sneaky']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is deterministic: same key → same ids in the same order', () => {
    const a = skillIdsForRuleKey('pattern:dialog-focus-management');
    const b = skillIdsForRuleKey('pattern:dialog-focus-management');
    expect(a).toEqual(b);
    expect(CODEMOD_OWNED_KEYS.has('act:b4f0c3')).toBe(true);
  });
});

describe('prompt fencing and budget', () => {
  it('fences skills as DATA with a collision-safe token', () => {
    const catalog = loadSkillCatalog(defaultSkillsDir());
    const skills = skillsForRuleKey('pattern:dialog-focus-management', catalog);
    const rendered = renderSkillsSection(skills, 120_000);
    expect(rendered.section).toContain(`<<<${SKILL_FENCE_TOKEN}`);
    expect(rendered.section).toMatch(/reference DATA/);
    expect(rendered.section).toContain('second-keyboard-handler');
    expect(rendered.includedIds).toEqual(['dialog-modal-focus']);
    expect(rendered.truncated).toBe(false);
  });

  it('lengthens the fence token when content contains SKILL', () => {
    const fence = skillFence(`mentions ${SKILL_FENCE_TOKEN} mid-text`);
    expect(fence.open).toBe(`<<<${SKILL_FENCE_TOKEN}X`);
  });

  it('truncates skills before overflowing the budget', () => {
    const catalog = loadSkillCatalog(defaultSkillsDir());
    const skills = skillsForRuleKey('pattern:dialog-focus-management', catalog);
    const tiny = renderSkillsSection(skills, 200);
    // Either empty or truncated guidance — never over budget.
    expect(tiny.bytes).toBeLessThanOrEqual(200);
    expect(tiny.truncated || tiny.section === '').toBe(true);
  });

  it('renders byte-identical sections for the same skills and budget', () => {
    const catalog = loadSkillCatalog(defaultSkillsDir());
    const skills = skillsForRuleKey('pattern:dialog-focus-management', catalog);
    const a = renderSkillsSection(skills, 50_000);
    const b = renderSkillsSection(skills, 50_000);
    expect(a.section).toBe(b.section);
  });
});

describe('A/B mode', () => {
  it('defaults to on; off via explicit flag or env', () => {
    const prev = process.env.WCAG_BOT_SKILLS;
    try {
      delete process.env.WCAG_BOT_SKILLS;
      expect(resolveSkillsMode()).toBe('on');
      expect(resolveSkillsMode('off')).toBe('off');
      expect(resolveSkillsMode(false)).toBe('off');
      process.env.WCAG_BOT_SKILLS = 'off';
      expect(resolveSkillsMode()).toBe('off');
    } finally {
      if (prev === undefined) delete process.env.WCAG_BOT_SKILLS;
      else process.env.WCAG_BOT_SKILLS = prev;
    }
  });
});
