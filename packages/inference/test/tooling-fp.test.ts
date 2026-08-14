/**
 * tooling-fp abstain family — UNIQUE-CASES §1 shapes.
 *
 * Each case pairs:
 *   1. a fixture HTML that documents / reproduces the scanner FP shape
 *   2. ticket prose with the *positive* FP signature → routes to tooling-fp:*
 *   3. a false-negative companion: genuine defect with a similar surface →
 *      still routes to its real fix key (this matters more than the feature)
 *
 * Uncertainty alone ("axe might be wrong") must never select tooling-fp.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { decide, createKeywordBaseline } from '../src/baseline.js';
import { TOOLING_FP_KEYS, getEntry } from '../src/catalogue.js';
import { validateAnswer } from '../src/validate.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, 'fixtures/tooling-fp');

const FIXTURES: Record<string, string> = {
  'tooling-fp:hover-contaminated-scan': 'hover-contaminated-scan.html',
  'tooling-fp:scrollable-region-activedescendant': 'scrollable-region-activedescendant.html',
  'tooling-fp:framework-focus-sentinel': 'framework-focus-sentinel.html',
  'tooling-fp:p-as-heading-explicit-role': 'p-as-heading-explicit-role.html',
  'tooling-fp:menu-toolbar-listitem': 'menu-toolbar-listitem.html',
};

/** Ticket prose that carries the positive FP shape for each modelled key. */
const FP_TICKETS: Record<(typeof TOOLING_FP_KEYS)[number], string> = {
  'tooling-fp:hover-contaminated-scan':
    'After a Playwright journey click, axe reports link-in-text-block on page B. ' +
    'Isolated loads are clean. The failure only appears when the leftover hover state ' +
    'from the prior interaction contaminates the scan; default styles still underline links.',
  'tooling-fp:scrollable-region-activedescendant':
    'axe scrollable-region-focusable fails the combobox listbox. The list scrolls under ' +
    'aria-activedescendant on the focused composite root (APG active-descendant pattern). ' +
    'Children are not tab stops by design.',
  'tooling-fp:framework-focus-sentinel':
    'axe aria-hidden-focus floods the report on Fluent v9 surfaces. The focusable nodes ' +
    'are data-tabster-dummy Tabster focus sentinels under aria-hidden, not author content.',
  'tooling-fp:p-as-heading-explicit-role':
    'axe p-as-heading fires on a paragraph that already has role="heading" and aria-level="2". ' +
    'The element exposes an explicit heading role.',
  'tooling-fp:menu-toolbar-listitem':
    'axe fails list-item parent role on <li> children inside <menu role="toolbar">. ' +
    'The toolbar menu markup is intentional.',
};

describe('fixtures exist for every modelled UNIQUE-CASES §1 shape', () => {
  it.each(Object.entries(FIXTURES))('%s → %s', (key, file) => {
    expect(TOOLING_FP_KEYS).toContain(key);
    const path = join(fixtures, file);
    expect(existsSync(path), path).toBe(true);
    const html = readFileSync(path, 'utf8');
    expect(html.length).toBeGreaterThan(80);
  });
});

describe('classifier routes each FP shape to tooling-fp (not a fix key)', () => {
  it.each(Object.entries(FP_TICKETS) as [string, string][])('%s', (expected, text) => {
    const d = decide(text);
    expect(d.answer.key).toBe(expected);
    expect(d.answer.abstained).toBe(true);
    expect(d.answer.reason).toBeTruthy();
    // Must not silently become a compilable fix.
    expect(d.answer.key.startsWith('act:') || d.answer.key.startsWith('pattern:')).toBe(false);

    const validated = validateAnswer(d.answer);
    expect(validated.ok, validated.ok ? '' : validated.reason).toBe(true);
    if (validated.ok) {
      expect(validated.prediction.abstained).toBe(true);
      expect(validated.prediction.abstainKey).toBe(expected);
      expect(validated.prediction.key).toBeNull();
    }
  });

  it('baseline client never refuses a tooling-fp answer', async () => {
    const client = createKeywordBaseline();
    const text = FP_TICKETS['tooling-fp:scrollable-region-activedescendant'];
    const prediction = await client.classify({ ticketKey: 'FP-1', text });
    expect(prediction.abstained).toBe(true);
    expect(prediction.abstainKey).toBe('tooling-fp:scrollable-region-activedescendant');
  });
});

describe('false-negative guards: genuine defects still reach their fix keys', () => {
  it('author aria-hidden over a real focusable control → act:6cfa84, not framework sentinel', () => {
    const text =
      'The custom overlay sets aria-hidden on the background and a focusable button ' +
      'inside it is still tabbable. This is author-hidden content, not a framework sentinel.';
    const d = decide(text);
    expect(d.answer.key).toBe('act:6cfa84');
    expect(d.answer.abstained).toBe(false);
    expect(d.scores.find((s) => s.key === 'tooling-fp:framework-focus-sentinel')?.eliminatedBy).toBeTruthy();
  });

  it('empty heading name → act:ffd0e9, not p-as-heading FP', () => {
    const text = 'The h2 heading in the sidebar is empty and has no accessible name.';
    expect(decide(text).answer.key).toBe('act:ffd0e9');
  });

  it('wrong owned children on a listbox → act:bc4a75, not menu-toolbar FP', () => {
    const text =
      'The role="listbox" container has wrong children: a direct child div instead of ' +
      'role="option" elements. It must contain the required owned elements.';
    expect(decide(text).answer.key).toBe('act:bc4a75');
  });

  it('keyboard trap in a non-modal widget → act:80af7b, not scrollable-region FP', () => {
    const text =
      'Once you tab into the date picker you are stuck; the tab key never leaves it. ' +
      'There is no aria-activedescendant on this widget.';
    expect(decide(text).answer.key).toBe('act:80af7b');
  });

  it('resting text contrast failure → act:afw4f7, not hover-contaminated FP', () => {
    const text =
      'The helper text is light grey on white and fails the contrast ratio. ' +
      'It fails on a fresh load with no prior click and fails without hovering.';
    expect(decide(text).answer.key).toBe('act:afw4f7');
  });
});

describe('uncertainty alone never routes to tooling-fp', () => {
  it.each([
    'Axe might be wrong on this page; please check.',
    'This feels like a false positive from the scanner.',
    'Maybe the accessibility tool is mistaken about the menu.',
    'I distrust automated scans in general.',
  ])('%s', (text) => {
    const d = decide(text);
    expect(d.answer.key.startsWith('tooling-fp:'), d.answer.key).toBe(false);
    expect(getEntry(d.answer.key)?.family === 'tooling-fp').toBe(false);
  });

  it('validateAnswer refuses a tooling-fp key whose reason lacks the FP signature', () => {
    const r = validateAnswer({
      key: 'tooling-fp:scrollable-region-activedescendant',
      params: {},
      abstained: true,
      reason: 'axe might be wrong here somehow',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.refusal.kind).toBe('missing-reason');
      expect(r.reason).toMatch(/evidence-gated|positive false-positive shape/i);
    }
  });
});
