import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import type {
  Gate,
  GateContext,
  GateResult,
  AssertionOutcome,
  Regression,
  Violation,
} from '../types.js';
import { UNMEASURED_REGRESSION } from '../types.js';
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
  /**
   * The subtree the patch was allowed to change. Findings inside it are the
   * ticket's own subject and belong to the target assertions; G5 asks only about
   * what happened *outside* it.
   *
   * **No default.** It used to fall back to `spec.target.selector`, which
   * silently turned "the caller did not say what was edited" into "assume the
   * edit is the target" — and that guess is wrong in both directions. Too broad
   * (a `page` substrate whose target is `body`, which is schema-valid and
   * ordinary) marks the entire document as intended, leaves nothing outside, and
   * returns a PASS from a diff that compared nothing. Too narrow blames the fix
   * for its own intended change. Omitting it now abstains.
   *
   * Pass `null` to say *"nothing is exempt — every new violation anywhere counts"*.
   * That is a different statement from "I did not say", and the gate treats it
   * as one: `null` is an answer, `undefined` is a missing answer.
   */
  readonly intendedScope?: string | null | undefined;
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
  /**
   * The exemption this scan was taken under, recorded so the gate can refuse to
   * diff two scans that partitioned the page differently. A baseline taken with
   * no exemption against an after-scan that exempts `#edit` makes everything in
   * `#edit` look "removed" and hides anything new there.
   */
  readonly intendedScope: string | null;
  /**
   * True when the resolved scope contains the whole scanned document — it is
   * `body`, `html`, `:root`, an ancestor of `body`, or a set of elements that
   * between them cover every element in the document.
   *
   * This is the structural test for *"is there an outside at all?"*, and it is
   * structural on purpose. A count-based rule ("too few findings outside") would
   * reject the legitimate case this gate exists to confirm: a genuinely clean
   * page with zero findings outside the change is a real PASS.
   */
  readonly coversDocument: boolean;
  /** How many elements the scope selector resolved to. 0 means it matched nothing. */
  readonly scopeMatched: number;
  /**
   * How many elements of the document lie OUTSIDE the intended scope — the size
   * of the region this gate is actually watching. Reported in `detail` so a
   * reader can judge whether the comparison was meaningful rather than taking
   * "no new violations" on trust.
   */
  readonly outsideElements: number;
  /** Total elements in the scanned document, for context on `outsideElements`. */
  readonly totalElements: number;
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
  /**
   * Required, and `null` is a real value meaning "nothing is exempt". An
   * optional parameter here is how the caller's silence became an assumption.
   */
  intendedScope: string | null,
): Promise<RegressionScan> {
  // Clear marks from any earlier scan of this same live DOM first. Otherwise a
  // second scan under a narrower scope inherits the first one's exemptions, and
  // an exemption that outlives its scan is a regression this gate cannot see.
  await session.page
    .evaluate(() =>
      document
        .querySelectorAll('[data-g5-scope]')
        .forEach((el) => el.removeAttribute('data-g5-scope')),
    )
    .catch(() => undefined);

  // Mark the intended change BEFORE scanning, so each finding can be attributed
  // without a second DOM round-trip. Resolved through the locator so it pierces
  // shadow roots, consistent with every other gate after round 7.
  let scopeMatched = 0;
  let containsBody = false;
  if (intendedScope !== null) {
    // Mark the scope root AND its descendants. Attribution reads the element's
    // own opening tag, so marking only the root leaves every element inside the
    // intended change looking like collateral.
    const marked = await session.page
      .locator(intendedScope)
      .evaluateAll((els) => {
        let covers = false;
        for (const el of els) {
          // `contains` is reflexive, so this is true for `body` itself, for
          // `html`/`:root`, and for any ancestor of body. That is exactly the
          // set of scopes with no outside.
          if (document.body && el.contains(document.body)) covers = true;
          el.setAttribute('data-g5-scope', '1');
          el.querySelectorAll('*').forEach((d) => d.setAttribute('data-g5-scope', '1'));
        }
        return { matched: els.length, containsBody: covers };
      })
      .catch(() => ({ matched: 0, containsBody: false }));
    scopeMatched = marked.matched;
    containsBody = marked.containsBody;
  }

  // Measure the partition, not the findings. `outsideElements === 0` catches the
  // scopes `contains(body)` misses — `html > *`, or a selector list that happens
  // to name every element — and it is still a structural fact about the DOM,
  // never a threshold on how many violations turned up.
  const partition = await session.page
    .evaluate(() => ({
      total: document.querySelectorAll('*').length,
      marked: document.querySelectorAll('[data-g5-scope]').length,
    }))
    .catch(() => ({ total: 0, marked: 0 }));
  const outsideElements = Math.max(0, partition.total - partition.marked);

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

  return {
    findings,
    allIdentifiable,
    intendedScope,
    coversDocument:
      intendedScope !== null && (containsBody || (partition.total > 0 && outsideElements === 0)),
    scopeMatched,
    outsideElements,
    totalElements: partition.total,
  };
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

    async run(_ctx: GateContext): Promise<GateResult> {
      const started = Date.now();

      // Every abstention below is "I could not look", which this codebase never
      // launders into a pass. `toRegression` maps an inconclusive G5 to an
      // *unmeasured* regression, so an abstention here cannot reach the verdict
      // as clean evidence either.
      const abstain = (error: string, extra: Record<string, unknown> = {}): GateResult => ({
        gate: 'G5',
        status: 'inconclusive',
        assertions: [],
        durationMs: Date.now() - started,
        detail: { error, ...extra },
      });

      if (!opts.baseline) {
        // No before-scan means the question cannot be answered. Reporting a
        // gate-level `inconclusive` escalates, which is right: "we did not
        // measure whether this patch broke anything" must never read as
        // "this patch broke nothing".
        return abstain(
          'no baseline scan supplied — a regression gate with nothing to compare against ' +
            'cannot distinguish a clean patch from an unmeasured one',
        );
      }

      // The caller has to say what the patch was allowed to change. Guessing
      // `spec.target.selector` is what produced the executed vacuous PASS: on a
      // `page` substrate the target is routinely `body`, every finding then
      // counts as the intended change, and the gate reported "no new violations
      // outside body" having compared two empty sets.
      if (opts.intendedScope === undefined) {
        return abstain(
          'no intendedScope supplied — G5 reports on what changed OUTSIDE the patch, so it ' +
            'cannot run until the caller says which subtree the patch was allowed to touch. ' +
            'Pass the edited selector, or null to declare that nothing is exempt.',
        );
      }

      const after = await scanForRegression(session, opts.intendedScope);
      const before = opts.baseline;

      // Two scans that partitioned the page differently are not comparable: with
      // a wider exemption after than before, everything newly exempt reads as
      // "removed" and anything genuinely new inside it is invisible.
      if (before.intendedScope !== after.intendedScope) {
        return abstain(
          `the baseline was scanned with intendedScope ${JSON.stringify(before.intendedScope)} ` +
            `but this scan used ${JSON.stringify(after.intendedScope)} — the two scans partition ` +
            `the page differently, so their difference is not a regression`,
        );
      }

      // THE DEFECT THIS GATE SHIPPED WITH. A scope covering the whole document
      // leaves no outside, so `outsideBefore` and `outsideAfter` are both empty
      // and every diff is trivially clean. Executed: with `target: 'body'` and
      // no `intendedScope`, a patch that adds an alt-less `<img>` outside the
      // edit returned "no new violations outside body (0 pre-existing,
      // unchanged)". Structural test, not a count of findings — a clean page
      // with a real outside and zero findings in it is a legitimate PASS.
      if (after.coversDocument || before.coversDocument) {
        return abstain(
          `the intended scope ${JSON.stringify(after.intendedScope)} contains the entire scanned ` +
            `document (${after.totalElements} element(s), ${after.outsideElements} outside it), so ` +
            `there is no "outside" left to compare and a PASS here would mean nothing. Scope the ` +
            `intended change to the subtree the patch edited.`,
          { coversDocument: true, outsideElements: after.outsideElements, totalElements: after.totalElements },
        );
      }

      // A selector that resolves to nothing marks nothing, so the patch's own
      // edit lands in the "outside" and the gate blames the fix for the change
      // it was asked to make — the false-FAIL twin of the vacuous PASS.
      if (after.intendedScope !== null && (after.scopeMatched === 0 || before.scopeMatched === 0)) {
        return abstain(
          `the intended scope ${JSON.stringify(after.intendedScope)} matched no element ` +
            `(baseline ${before.scopeMatched}, after ${after.scopeMatched}) — with nothing marked as ` +
            `the intended change, the patch's own edit would be reported as collateral`,
        );
      }

      // Findings inside the intended change are the ticket's own subject: the
      // target assertions decide those. G5 asks only about collateral.
      const outsideBefore = before.findings.filter((f) => !f.inTargetScope);
      const outsideAfter = after.findings.filter((f) => !f.inTargetScope);

      const identifiable = before.allIdentifiable && after.allIdentifiable;
      const outcomes: AssertionOutcome[] = [];
      // The structured evidence `toRegression` turns into `Regression`. Built
      // here, where the rule ids and identity keys still exist — the old shim
      // reconstructed violations from the assertion's `nodes`, which the
      // rule-level branch does not populate, so a rule-level FAIL produced an
      // EMPTY regression: a measured, dirty page reported as measured and clean.
      const violations: Violation[] = [];
      const scopeLabel = after.intendedScope === null ? 'the whole page (nothing exempt)' : after.intendedScope;

      if (identifiable) {
        const added = newFindings(outsideBefore, outsideAfter);
        for (const f of added) {
          violations.push({ engine: 'axe', ruleId: f.ruleId, fingerprint: f.identity.descriptor });
        }
        outcomes.push(
          added.length === 0
            ? {
                assertionId: 'g5-no-new-violations',
                status: 'pass',
                actual: `no new violations outside ${scopeLabel} (${outsideAfter.length} pre-existing, unchanged; ${after.outsideElements} of ${after.totalElements} element(s) were outside the intended change)`,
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
        for (const g of grew) {
          // No node can be named, so the fingerprint says so rather than
          // inventing a selector. Claiming a node from a key that cannot tell
          // two of them apart is the manufactured precision ADR 0002 refuses.
          violations.push({
            engine: 'axe',
            ruleId: g.ruleId,
            fingerprint: `rule-level count outside ${scopeLabel}: ${g.before} → ${g.after}`,
          });
        }
        outcomes.push(
          grew.length === 0
            ? {
                assertionId: 'g5-no-rule-grew',
                status: 'pass',
                actual:
                  `no rule's violation count increased outside the intended change ` +
                  `(${after.outsideElements} of ${after.totalElements} element(s) were outside it; ` +
                  `node-level identity unavailable: some findings carry no stable attribute ` +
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
          intendedScope: after.intendedScope,
          before: outsideBefore.length,
          after: outsideAfter.length,
          // How big the watched region was. Without this a reader cannot tell a
          // meaningful "no new violations" from a comparison over nothing, which
          // is precisely the failure this gate shipped with.
          outsideElements: after.outsideElements,
          totalElements: after.totalElements,
          findingsBefore: before.findings.length,
          findingsAfter: after.findings.length,
          [G5_VIOLATIONS]: violations,
        },
      };
    },
  };
}

/**
 * The key G5 publishes its structured evidence under.
 *
 * `GateResult.detail` is an untyped display bag, so this is validated on the way
 * out rather than trusted — but it is the only channel a `Gate` has, and the
 * alternative (reconstructing violations from the assertion text) is what left
 * the rule-level branch producing no violations at all.
 */
export const G5_VIOLATIONS = 'g5Violations';

/**
 * Shape G5's result into the `Regression` the verdict path consumes.
 *
 * **This is called by `verify()`.** It previously had zero callers repo-wide,
 * which is worse than not existing: a shim shaped exactly like the missing
 * wiring reads as done, so the missing wiring never got noticed. `verify()` now
 * invokes it whenever a G5 result is present.
 *
 * The three states are preserved on the way through:
 *   - gate `inconclusive`/`skipped` → **not measured**. G5 abstaining must not
 *     become "measured and clean" one layer up, which is the same laundering
 *     the gate itself refuses.
 *   - gate `pass` → measured, no violations.
 *   - gate `fail` → measured, with violations — and never zero of them.
 */
export function toRegression(result: GateResult): Regression {
  if (result.status === 'inconclusive' || result.status === 'skipped') {
    return UNMEASURED_REGRESSION;
  }

  const newViolations = readPublishedViolations(result.detail);

  // Fall back to per-node evidence for a foreign or older G5 result, then to a
  // synthetic entry. A failing gate that yields an empty `newViolations` is the
  // exact "measured clean" lie this whole change exists to remove, so the
  // failure survives even when the evidence channel does not.
  if (result.status === 'fail' && newViolations.length === 0) {
    const failed = result.assertions.filter((a) => a.status === 'fail');
    for (const a of failed) {
      for (const n of a.nodes ?? []) {
        newViolations.push({ engine: 'axe', ruleId: 'g5', fingerprint: n.selector });
      }
    }
    if (newViolations.length === 0) {
      newViolations.push({
        engine: 'axe',
        ruleId: 'g5-regression',
        fingerprint:
          failed.map((a) => String(a.actual ?? a.reason ?? '')).join('; ') ||
          'G5 reported a regression without per-node evidence',
      });
    }
  }

  return {
    measured: true,
    newViolations,
    axTreeDiff: [],
    visualDiff: [],
    unresolvedIncomplete: [],
    unitTests: 'skipped' as const,
  };
}

/** Read back what the gate published, checking the shape rather than casting it. */
function readPublishedViolations(
  detail: Readonly<Record<string, unknown>> | undefined,
): Violation[] {
  const raw = detail?.[G5_VIOLATIONS];
  if (!Array.isArray(raw)) return [];
  const out: Violation[] = [];
  for (const v of raw) {
    if (v === null || typeof v !== 'object') continue;
    const { ruleId, fingerprint } = v as { ruleId?: unknown; fingerprint?: unknown };
    if (typeof ruleId === 'string' && typeof fingerprint === 'string') {
      out.push({ engine: 'axe', ruleId, fingerprint });
    }
  }
  return out;
}
