import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import type { Gate, GateContext, GateResult, AssertionOutcome, Regression } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
// Named import, not default — see the note in rules.ts.
import { AxeBuilder } from '@axe-core/playwright';
import type { RunOptions } from 'axe-core';
import {
  identifyFinding,
  newFindings,
  rulesThatGrew,
  type FindingIdentity,
} from '../ax/identity.js';

/**
 * G5 — non-regression.
 *
 * Answers one question: **did this patch introduce an accessibility violation
 * that was not there before?** Research puts ~30% of model-authored patches at
 * introducing new violations, and this session measured the local version of
 * the same thing — 2 of 10 human fixes regressed something, one of them a pure
 * partial revert, and a deterministic transform of mine silently edited an
 * unrelated file while every other gate stayed green.
 *
 * Unblocked by ADR 0002 on 2026-08-12. That ADR refused to let this gate be
 * written on positional identity, and the refusal was right: measured against
 * a sibling-insertion attack, axe's ancestry gives three different keys for one
 * unchanged element and xpath gives two. `ax/identity.ts` carries the
 * replacement and the measurement.
 *
 * **This gate reports at the coarsest honest granularity, never finer.** Where
 * every finding involved carries a stable attribute or an accessible name, it
 * names the node. Where any does not, it falls back to per-rule counts and says
 * so — claiming "this node regressed" from a key that cannot tell two nodes
 * apart is exactly the manufactured precision ADR 0002 forbids.
 */

export interface RegressionGateOptions {
  /**
   * Scan of the page BEFORE the patch. Without it this gate cannot answer its
   * question, and it abstains rather than treating "no baseline" as "clean" —
   * the fail-open this codebase refuses everywhere else.
   */
  readonly baseline?: RegressionScan | undefined;
  /** Findings inside this selector are the intended change, not a regression. */
  readonly intendedScope?: string | undefined;
}

export interface ScannedFinding {
  readonly ruleId: string;
  readonly identity: FindingIdentity;
  readonly inTargetScope: boolean;
}

export interface RegressionScan {
  readonly findings: readonly ScannedFinding[];
  /** False when any finding lacked a stable attribute AND an accessible name. */
  readonly allIdentifiable: boolean;
}

/**
 * Scan the page into a form that can be diffed later.
 *
 * Exported because the runner takes this before applying a patch and passes it
 * back as `baseline`; the gate never scans "before" itself, since by the time a
 * gate runs the patch is already applied.
 */
export async function scanForRegression(
  session: PageSession,
  intendedScope?: string,
): Promise<RegressionScan> {
  // Mark the intended change BEFORE scanning, so each finding can be attributed
  // without a second DOM round-trip. Resolved through the locator so it pierces
  // shadow roots, consistent with every other gate after round 7.
  if (intendedScope) {
    // Mark the scope root AND its descendants. Attribution reads the element's
    // own opening tag, so marking only the root leaves every element inside the
    // intended change looking like collateral.
    await session.page
      .locator(intendedScope)
      .evaluateAll((els) =>
        els.forEach((el) => {
          el.setAttribute('data-g5-scope', '1');
          el.querySelectorAll('*').forEach((d) => d.setAttribute('data-g5-scope', '1'));
        }),
      )
      .catch(() => undefined);
  }

  // Run axe directly rather than through `scanWithAxe`, which discards each
  // node's `html`. That snippet is the element's own opening tag as axe saw it,
  // which is exactly the stable, author-controlled evidence identity needs —
  // and reading it avoids re-querying the DOM by a fingerprint that is an
  // ancestry path, not a selector.
  const results = await new AxeBuilder({ page: session.page })
    .options({ ancestry: true } as RunOptions)
    .analyze();

  const findings: ScannedFinding[] = [];
  let allIdentifiable = true;

  for (const rule of results.violations) {
    for (const node of rule.nodes) {
      const html = String(node.html ?? '');
      const info = parseOpeningTag(html);
      // Author-controlled labelling only — never the element's text.
      //
      // `identity.ts` says text content must be excluded because a fix
      // legitimately changes it, and passing it here contradicted that: a
      // page-level finding on `<html>` took the whole document's text as its
      // "name", so ANY content change moved its key and manufactured a new
      // violation. Measured as a spurious `html-has-lang: 0 -> 1` between two
      // near-identical pages.
      const identity = identifyFinding({
        ruleId: rule.id,
        tag: info.tag,
        role: info.attrs['role'] ?? undefined,
        accessibleName: info.attrs['aria-label'] ?? info.attrs['alt'] ?? info.attrs['title'],
        attrs: info.attrs,
      });
      if (!identity.nodeIdentifiable) allIdentifiable = false;
      findings.push({
        ruleId: rule.id,
        identity,
        // The element's OWN opening tag, not its subtree. Testing the whole
        // outerHTML marked every ANCESTOR of the scope as inside it — `<html>`
        // contains `#edit`, so every page-level finding was attributed to the
        // ticket and silently excluded from the regression check.
        inTargetScope: info.attrs['data-g5-scope'] !== undefined,
      });
    }
  }

  return { findings, allIdentifiable };
}

/**
 * Pull tag, attributes and text out of the outerHTML snippet axe reports.
 *
 * Deliberately not a DOM query: the finding's `fingerprint` is an ancestry
 * path (`rule@html > body > div > button`), not a selector that survives a
 * round-trip, and re-resolving it would reintroduce the positional coupling
 * this whole module exists to remove.
 */
function parseOpeningTag(html: string): {
  tag: string;
  attrs: Record<string, string>;
  text: string | undefined;
} {
  const open = /^<\s*([a-zA-Z][\w-]*)([^>]*)>/.exec(html.trim());
  if (!open) return { tag: 'unknown', attrs: {}, text: undefined };
  const attrs: Record<string, string> = {};
  for (const m of (open[2] ?? '').matchAll(/([a-zA-Z_:][-\w:.]*)\s*=\s*"([^"]*)"/g)) {
    if (m[1]) attrs[m[1].toLowerCase()] = m[2] ?? '';
  }
  const inner = /^<[^>]*>([\s\S]*?)<\/[^>]+>\s*$/.exec(html.trim());
  const text = inner?.[1]?.replace(/<[^>]*>/g, '').trim();
  return { tag: open[1] ?? 'unknown', attrs, text: text || undefined };
}

export function createRegressionGate(
  session: PageSession,
  opts: RegressionGateOptions = {},
): Gate {
  return {
    id: 'G5',
    // Marking the intended scope writes a `data-g5-scope` attribute, so this
    // must not run before a read-only gate observes the page.
    mutatesPage: true,

    appliesTo(_spec: AssertionSpec) {
      // Regression is asked of every run, not of a particular assertion kind.
      return true;
    },

    async run(ctx: GateContext): Promise<GateResult> {
      const started = Date.now();

      if (!opts.baseline) {
        // No before-scan means the question cannot be answered. Reporting a
        // gate-level `inconclusive` escalates, which is right: "we did not
        // measure whether this patch broke anything" must never read as
        // "this patch broke nothing".
        return {
          gate: 'G5',
          status: 'inconclusive',
          assertions: [],
          durationMs: Date.now() - started,
          detail: {
            error:
              'no baseline scan supplied — a regression gate with nothing to compare against ' +
              'cannot distinguish a clean patch from an unmeasured one',
          },
        };
      }

      const after = await scanForRegression(session, opts.intendedScope ?? ctx.spec.target.selector);
      const before = opts.baseline;

      // Findings inside the intended change are the ticket's own subject: the
      // target assertions decide those. G5 asks only about collateral.
      const outsideBefore = before.findings.filter((f) => !f.inTargetScope);
      const outsideAfter = after.findings.filter((f) => !f.inTargetScope);

      const identifiable = before.allIdentifiable && after.allIdentifiable;
      const outcomes: AssertionOutcome[] = [];

      if (identifiable) {
        const added = newFindings(outsideBefore, outsideAfter);
        outcomes.push(
          added.length === 0
            ? {
                assertionId: 'g5-no-new-violations',
                status: 'pass',
                actual: `no new violations outside ${ctx.spec.target.selector} (${outsideAfter.length} pre-existing, unchanged)`,
              }
            : {
                assertionId: 'g5-no-new-violations',
                status: 'fail',
                expected: 'no new accessibility violations outside the intended change',
                actual: `${added.length} introduced: ${added
                  .map((f) => f.identity.descriptor)
                  .slice(0, 5)
                  .join(', ')}`,
                nodes: added.map((f) => ({ selector: f.identity.descriptor })),
              },
        );
      } else {
        // At least one finding could not be told apart from a sibling of the
        // same shape, so node-level diffing would be guesswork. Per-rule counts
        // cannot say WHICH node regressed and cannot be fooled by renumbering
        // either — ADR 0002's option 4, used exactly where option 1 runs out.
        const grew = rulesThatGrew(outsideBefore, outsideAfter);
        outcomes.push(
          grew.length === 0
            ? {
                assertionId: 'g5-no-rule-grew',
                status: 'pass',
                actual:
                  `no rule's violation count increased outside the intended change ` +
                  `(node-level identity unavailable: some findings carry no stable attribute ` +
                  `or accessible name, so this is a rule-level result)`,
              }
            : {
                assertionId: 'g5-no-rule-grew',
                status: 'fail',
                expected: 'no rule increases its violation count outside the intended change',
                actual: grew
                  .map((g) => `${g.ruleId}: ${g.before} → ${g.after}`)
                  .join(', '),
              },
        );
      }

      return {
        gate: 'G5',
        status: outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass',
        assertions: outcomes,
        durationMs: Date.now() - started,
        detail: {
          granularity: identifiable ? 'node' : 'rule',
          before: outsideBefore.length,
          after: outsideAfter.length,
        },
      };
    },
  };
}

/** Shape G5's findings into the `Regression` the verdict path already consumes. */
export function toRegression(result: GateResult): Regression {
  const failed = result.assertions.filter((a) => a.status === 'fail');
  return {
    newViolations: failed.flatMap((a) =>
      (a.nodes ?? []).map((n) => ({ engine: 'axe' as const, ruleId: 'g5', fingerprint: n.selector })),
    ),
    axTreeDiff: [],
    visualDiff: [],
    unresolvedIncomplete: [],
    unitTests: 'skipped' as const,
  };
}
