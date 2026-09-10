import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { KNOWN_ENGINE_GAPS, listTemplates } from '@wcag-bot/gate0';
import {
  AXE_ENGINE,
  assertPinnedAxeResult,
  createPinnedAxeBuilder,
} from '../src/axe-engine.js';

/**
 * Every `engineRule` template credits an axe rule with deciding an ACT rule, and
 * nothing else in the codebase checks that the credit is deserved. Two templates
 * were found delegating to rules axe only partially implements (false-PASSes,
 * calibration run 5) and four more to rules axe never runs at all — the second
 * kind is invisible in the headline number because it abstains rather than lies.
 *
 * These tests are the standing guard. They interrogate the same exact axe
 * source G1 and G5 inject through the shared builder seam. Letting this audit
 * use the wrapper's implicit nested engine would calibrate a different rule set
 * than production.
 */

/** Parsed out of the template registry so this cannot drift from what Gate 0 emits. */
function engineRuleTemplates(): { actRuleId: string; axeRuleId: string }[] {
  return listTemplates().flatMap((t) => {
    const assertions = t.build(t.applicability);
    return assertions
      .filter((a): a is Extract<typeof a, { kind: 'rule' }> => a.kind === 'rule')
      .filter((a) => a.engine === 'axe')
      .map((a) => ({ actRuleId: t.actRuleId, axeRuleId: a.ruleId }));
  });
}

interface AxeRuleState {
  readonly id: string;
  readonly enabled: boolean;
}

describe('engineRule templates delegate to rules axe will actually run', () => {
  let browser: Browser;
  let page: Page;
  let registry: Map<string, AxeRuleState>;
  let injectedVersion: string;

  beforeAll(async () => {
    browser = await chromium.launch();
    const context = await browser.newContext();
    page = await context.newPage();
    await page.setContent('<html lang="en"><head><title>t</title></head><body></body></html>');
    // Running axe is what injects it; there is no lighter way to reach the audit.
    const results = await createPinnedAxeBuilder(page).analyze();
    assertPinnedAxeResult(results);
    injectedVersion = results.testEngine.version;
    const rules = await page.evaluate(() => {
      const a = (window as unknown as { axe: { _audit?: { rules: { id: string; enabled?: boolean }[] } } }).axe;
      return (a._audit?.rules ?? []).map((r) => ({ id: r.id, enabled: r.enabled !== false }));
    });
    registry = new Map(rules.map((r) => [r.id, r]));
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  });

  it('injects the same pinned axe source as G1 and G5', () => {
    expect(injectedVersion).toBe(AXE_ENGINE.version);
    expect(AXE_ENGINE).toMatchObject({
      name: 'axe-core',
      version: '4.13.0',
      sourceSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it.each(engineRuleTemplates())(
    'ACT $actRuleId delegates to $axeRuleId, which is present and enabled',
    ({ actRuleId, axeRuleId }) => {
      const rule = registry.get(axeRuleId);
      expect(rule, `ACT ${actRuleId} names axe rule '${axeRuleId}', which does not exist`).toBeDefined();
      // Presence is not enough, and this is the exact hole that shipped:
      // `axe.getRules()` lists `duplicate-id` among 105 rules, but the audit
      // carries `enabled: false`, so it produces no result in any bucket. Two
      // templates delegated to it and could never fail.
      expect(
        rule?.enabled,
        `ACT ${actRuleId} delegates to '${axeRuleId}', which axe ships DISABLED — ` +
          `it returns no result in any bucket, so the template can never fail. ` +
          `Give the rule a bespoke check or move ${actRuleId} to KNOWN_ENGINE_GAPS.`,
      ).toBe(true);
    },
  );

  it('pins the set of rules axe disables by default', () => {
    const disabled = [...registry.values()].filter((r) => !r.enabled).map((r) => r.id).sort();
    // A move here is a finding, not a test to relax: a rule leaving this list
    // may make a KNOWN_ENGINE_GAPS entry buildable again, and a rule joining it
    // silently guts whichever template delegates to it.
    expect(disabled).toEqual([
      'aria-roledescription',
      'audio-caption',
      'color-contrast-enhanced',
      'duplicate-id',
      'duplicate-id-active',
      'identical-links-same-purpose',
      'landmark-complementary-is-top-level',
      'meta-refresh-no-exceptions',
      'target-size',
    ]);
  });

  it('keeps every retired rule out of the template registry', () => {
    const templated = new Set(listTemplates().map((t) => t.actRuleId));
    for (const gap of KNOWN_ENGINE_GAPS) {
      expect(templated.has(gap), `${gap} is in KNOWN_ENGINE_GAPS but still has a template`).toBe(false);
    }
  });

  it('has 13 surviving engineRule templates', () => {
    // 17 before the discrimination audit; 4 retired for never firing.
    expect(engineRuleTemplates()).toHaveLength(13);
  });
});
