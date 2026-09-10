import type { AxeResults, Result, NodeResult, RunOptions } from 'axe-core';
import { assertionsOfKind, type AssertionSpec } from '@wcag-bot/assertion-spec';
import type { Gate, GateContext, GateResult, AssertionOutcome, Violation } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import {
  AXE_ENGINE,
  assertPinnedAxeResult,
  createPinnedAxeBuilder,
  type AxeEngineIdentity,
} from '../axe-engine.js';

export interface AxeScan {
  readonly violations: readonly Violation[];
  readonly incomplete: readonly Violation[];
  readonly passes: readonly string[];
  readonly engine: AxeEngineIdentity;
}

/**
 * Stable identity for a finding, for before/after comparison.
 *
 * Uses the ancestry chain rather than axe's `target` selector. axe's own
 * maintainers flag `target` as unstable under generated ids and classes and have
 * a rework in flight — an unstable key would make every rerender look like a new
 * violation and every real regression look like noise.
 */
export function fingerprint(rule: Result, node: NodeResult): string {
  // axe returns `ancestry` as a flat string[] for same-document nodes and a
  // nested string[][] once frames are involved. Both shapes appear in practice,
  // so normalise rather than assume — assuming cost a full gate outage.
  const ancestry = (node as NodeResult & { ancestry?: (string | string[])[] }).ancestry;
  const path = (ancestry ?? (Array.isArray(node.target) ? node.target : [String(node.target)]))
    .map((frame) => (Array.isArray(frame) ? frame.join(' > ') : String(frame)))
    .join(' >>> ');
  return `${rule.id}@${path}`;
}

function toViolations(results: readonly Result[]): Violation[] {
  return results.flatMap((rule) =>
    rule.nodes.map((node) => ({
      engine: 'axe' as const,
      ruleId: rule.id,
      fingerprint: fingerprint(rule, node),
      ...(rule.impact ? { impact: rule.impact } : {}),
      ...(node.html ? { html: node.html } : {}),
    })),
  );
}

/** Run axe over the spec's target subtree. Shared by G1 and the regression gate. */
export async function scanWithAxe(session: PageSession, spec: AssertionSpec): Promise<AxeScan> {
  // The pointer reset (UNIQUE-CASES §1.1 / learning.md §4: a leftover :hover from
  // a prior Playwright interaction makes axe grade the hover state, e.g.
  // link-in-text-block) used to live here as `session.page.mouse.move(0, 0)`. It
  // has moved to `applySetup` in the substrate, and deliberately so: G1 declares
  // `mutatesPage: false`, and `verify()` runs every read-only gate FIRST, so a
  // `mouse.move` here was the first thing to touch the page — and its effect (a
  // fired `mouseover` handler at the corner) was visible to G2a, G2b, G7 and G8,
  // a "read-only" gate mutating the very page those gates then read. The reset is
  // now a property of the substrate's ready-to-be-read state (run once before the
  // read-only/mutating partition, and again inside every `reset()` closure), so
  // the resting styles are still what get measured. `scanWithAxe` only reads.
  const builder = createPinnedAxeBuilder(session.page)
    // Adds the full ancestor chain to each node, which is what makes findings
    // comparable across runs.
    .options({ ancestry: true } as RunOptions);

  const scoped =
    spec.target.selector && spec.target.selector.trim() !== ''
      ? builder.include(spec.target.selector)
      : builder;

  const results: AxeResults = await scoped.analyze();
  assertPinnedAxeResult(results);
  return {
    violations: toViolations(results.violations),
    incomplete: toViolations(results.incomplete),
    passes: results.passes.map((p) => p.id),
    engine: AXE_ENGINE,
  };
}

/**
 * G1 — rule engines.
 *
 * A floor, never the gate: automated rules catch roughly 57% of the issues found
 * in a first-time audit. Its job here is to decide explicit `rule` assertions and
 * to produce the scan the regression gate diffs against.
 */
export function createRulesGate(session: PageSession): Gate {
  return {
    id: 'G1',
    // axe injects its own script and evaluates the DOM; it issues no click, key
    // press, focus move or navigation, and it writes no attribute the other
    // gates read. `analyze()` is a scan.
    mutatesPage: false,

    appliesTo(spec: AssertionSpec) {
      return assertionsOfKind(spec, 'rule').length > 0;
    },

    async run(ctx: GateContext): Promise<GateResult> {
      const started = Date.now();
      const scan = await scanWithAxe(session, ctx.spec);
      const outcomes: AssertionOutcome[] = [];

      for (const assertion of assertionsOfKind(ctx.spec, 'rule')) {
        if (assertion.engine !== 'axe') {
          outcomes.push({
            assertionId: assertion.id,
            status: 'inconclusive',
            reason: `engine ${assertion.engine} is not wired up yet`,
          });
          continue;
        }

        const hits = scan.violations.filter((v) => v.ruleId === assertion.ruleId);
        if (hits.length > 0) {
          outcomes.push({
            assertionId: assertion.id,
            status: 'fail',
            expected: `no ${assertion.ruleId} violations`,
            actual: `${hits.length} violation(s)`,
            nodes: hits.map((h) => ({ selector: h.fingerprint })),
          });
          continue;
        }

        // Coverage failures are reported under their OWN rule id, not under the
        // rule you asked about.
        //
        // `frame-tested` means axe could not enter a frame — a sandboxed
        // iframe, a cross-origin one, a frame whose script never loaded. Every
        // asserted rule that passed on at least one node in the parent document
        // then returned PASS while its real violations sat unexamined inside
        // that frame. Measured: an alt-less `<img>` and a nameless `<button>`
        // inside a sandboxed frame, with `image-alt` reporting PASS and the
        // gate's own detail recording `incomplete: 1`.
        //
        // The intended second line of defence does not exist:
        // `regression.unresolvedIncomplete` is populated nowhere in production
        // code (only a default and a hand-built test fixture), and G5 — which
        // would fill it — is blocked. On a real run this filter is the only
        // incomplete gate there is.
        const COVERAGE_RULES = new Set(['frame-tested']);
        const uncovered = scan.incomplete.filter((v) => COVERAGE_RULES.has(v.ruleId));
        if (uncovered.length > 0) {
          outcomes.push({
            assertionId: assertion.id,
            status: 'inconclusive',
            expected: `no ${assertion.ruleId} violations`,
            actual: `axe could not scan ${uncovered.length} frame(s)`,
            reason:
              `axe reported ${[...new Set(uncovered.map((u) => u.ruleId))].join(', ')} — part of ` +
              `the page was never scanned, so "no ${assertion.ruleId} violations" covers only ` +
              `the part it could reach`,
            nodes: uncovered.map((h) => ({ selector: h.fingerprint })),
          });
          continue;
        }

        // A rule that could neither pass nor fail is not a pass. Gradient and
        // background-image contrast lands here, so treating incomplete as clean
        // would ship contrast fixes that were never actually checked.
        const unresolved = scan.incomplete.filter((v) => v.ruleId === assertion.ruleId);
        if (unresolved.length > 0) {
          outcomes.push({
            assertionId: assertion.id,
            status: 'inconclusive',
            expected: `no ${assertion.ruleId} violations`,
            actual: `${unresolved.length} incomplete result(s)`,
            reason: 'axe could not determine this — resolve or waive explicitly',
            nodes: unresolved.map((h) => ({ selector: h.fingerprint })),
          });
          continue;
        }

        // The rule must actually have run. If axe never evaluated it, "no
        // violations" is the absence of evidence, not evidence of absence.
        if (!scan.passes.includes(assertion.ruleId)) {
          outcomes.push({
            assertionId: assertion.id,
            status: 'inapplicable',
            reason: `axe did not evaluate ${assertion.ruleId} on this subtree`,
          });
          continue;
        }

        outcomes.push({
          assertionId: assertion.id,
          status: 'pass',
          expected: `no ${assertion.ruleId} violations`,
          actual: 'none',
        });
      }

      return {
        gate: 'G1',
        status: outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass',
        assertions: outcomes,
        detail: {
          violations: scan.violations.length,
          incomplete: scan.incomplete.length,
          axeEngine: scan.engine,
        },
        durationMs: Date.now() - started,
      };
    },
  };
}
