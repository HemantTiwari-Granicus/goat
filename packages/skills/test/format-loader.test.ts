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
  skillsForEscalation,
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
      }),
    ).toThrow(/ceiling is/);
  });
});

describe('rule-key loader', () => {
  it('loads dialog skill for 4584 and 5192 keys', () => {
    const catalog = loadSkillCatalog(defaultSkillsDir());
    expect(skillIdsForRuleKey('pattern:dialog-focus-management', catalog)).toEqual([
      'dialog-modal-focus',
    ]);
    // S1: composite skill overlaps dialog on composite-arrow keys (both apply).
    expect(skillIdsForRuleKey('pattern:composite-arrow-boundary', catalog)).toEqual([
      'composite-widget-keyboard',
      'dialog-modal-focus',
    ]);
  });

  it('loads all four S1/S0 skills and keeps multi-skill order deterministic', () => {
    const catalog = loadSkillCatalog(defaultSkillsDir());
    expect(catalog.skills.map((s) => s.id).sort()).toEqual([
      'composite-widget-keyboard',
      'dialog-modal-focus',
      'event-timing-teardown',
      'live-regions-announcements',
    ]);
    expect(skillIdsForRuleKey('pattern:pointer-activation-reaches-target', catalog)).toEqual([
      'event-timing-teardown',
    ]);
    expect(skillIdsForRuleKey('sc-4.1.3-status-messages', catalog)).toEqual([
      'live-regions-announcements',
    ]);
    const a = skillIdsForRuleKey('pattern:composite-arrow-traversal', catalog);
    const b = skillIdsForRuleKey('pattern:composite-arrow-traversal', catalog);
    expect(a).toEqual(b);
    expect(a).toEqual(['composite-widget-keyboard', 'dialog-modal-focus']);
  });

  it('multi-skill render stays under budget and is byte-reproducible', () => {
    const catalog = loadSkillCatalog(defaultSkillsDir());
    const skills = skillsForRuleKey('pattern:composite-arrow-boundary', catalog);
    expect(skills.map((s) => s.id)).toEqual([
      'composite-widget-keyboard',
      'dialog-modal-focus',
    ]);
    const rendered = renderSkillsSection(skills, 120_000);
    expect(rendered.includedIds).toEqual([
      'composite-widget-keyboard',
      'dialog-modal-focus',
    ]);
    expect(rendered.truncated).toBe(false);
    expect(rendered.bytes).toBeGreaterThan(0);
    const again = renderSkillsSection(skills, 120_000);
    expect(again.section).toBe(rendered.section);
    // Guidance alone still ≤8 KB each; combined section reports total impact.
    for (const s of skills) {
      expect(Buffer.byteLength(s.guidance, 'utf8')).toBeLessThanOrEqual(8 * 1024);
    }
  });

  it('skillsForEscalation matches compileKey and near-miss substrings', () => {
    const catalog = loadSkillCatalog(defaultSkillsDir());
    const byKey = skillsForEscalation(
      { compileKey: 'pattern:pointer-activation-reaches-target' },
      catalog,
    );
    expect(byKey.map((s) => s.id)).toEqual(['event-timing-teardown']);
    const byText = skillsForEscalation(
      { texts: ['abstained: sc-4.1.3-status-messages toast'] },
      catalog,
    );
    expect(byText.map((s) => s.id)).toEqual(['live-regions-announcements']);
    const overlap = skillsForEscalation(
      { compileKey: 'pattern:composite-arrow-boundary' },
      catalog,
    );
    expect(overlap.map((s) => s.id)).toEqual([
      'composite-widget-keyboard',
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
