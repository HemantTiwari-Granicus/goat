import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import type {
  Gate,
  GateContext,
  GateResult,
  AssertionOutcome,
  Regression,
  RegressionUncertainty,
  Violation,
} from '../types.js';
import { UNMEASURED_REGRESSION } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import type { RunOptions } from 'axe-core';
import type { AxeEngineIdentity } from '../axe-engine.js';
import { AXE_ENGINE, assertPinnedAxeResult, createPinnedAxeBuilder } from '../axe-engine.js';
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
   * The subtree the patch was allowed to change. This is attribution metadata,
   * never an exemption: target assertions cover specific requirements, so G5
   * compares new violations and uncertainty both inside and outside this scope.
   *
   * **No default.** It used to fall back to `spec.target.selector`, which
   * silently turned "the caller did not say what was edited" into "assume the
   * edit is the target" — and that guess is wrong in both directions. Too broad
   * (a `page` substrate whose target is `body`, which is schema-valid and
   * ordinary) marks the entire document as intended, leaves nothing outside, and
   * returns a PASS from a diff that compared nothing. Too narrow blames the fix
   * for its own intended change. Omitting it now abstains.
   *
   * Pass `null` when no narrower changed surface is known. `null` is an answer;
   * `undefined` is a missing answer. Both non-null and null scans still compare
   * every finding on the evaluated page.
   */
  readonly intendedScope?: string | null | undefined;
}

export interface ScannedFinding {
  readonly ruleId: string;
  readonly identity: FindingIdentity;
  readonly inTargetScope: boolean;
}

export interface ScannedIncomplete extends ScannedFinding {
  readonly reason: 'axe-incomplete' | 'coverage-gap';
}

export interface RegressionScan {
  /** Exact injected engine bytes. Required for a comparable before/after scan. */
  readonly engine: AxeEngineIdentity;
  readonly findings: readonly ScannedFinding[];
  /** Every axe result that could not be decided, including frame coverage. */
  readonly incomplete: readonly ScannedIncomplete[];
  /** `null` proves the scan completed. A string means it did not. */
  readonly scanError: string | null;
  /** False when any finding lacked a stable attribute AND an accessible name. */
  readonly allIdentifiable: boolean;
  /**
   * Changed-surface attribution used for both scans. It must remain equal so an
   * unresolved result cannot move between "changed surface" and "baseline
   * limitation" merely because the selector changed between arms.
   */
  readonly intendedScope: string | null;
  /**
   * True when the resolved scope contains the whole scanned document — it is
   * `body`, `html`, `:root`, an ancestor of `body`, or a set of elements that
   * between them cover every element in the document.
   *
   * Retained as evidence about the changed surface. It does not make comparison
   * vacuous because R1 compares all findings rather than filtering to outside.
   */
  readonly coversDocument: boolean;
  /** How many elements the scope selector resolved to. 0 means it matched nothing. */
  readonly scopeMatched: number;
  /**
   * How many elements lie outside the intended scope. Attribution evidence only;
   * the watched region is the whole evaluated page.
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
   * Required, and `null` is a real value meaning "no narrower changed surface". An
   * optional parameter here is how the caller's silence became an assumption.
   */
  intendedScope: string | null,
): Promise<RegressionScan> {
  // Clear marks from any earlier scan of this same live DOM first. Otherwise a
  // second scan under a narrower scope inherits the first one's attribution.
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
  let results: Awaited<ReturnType<ReturnType<typeof createPinnedAxeBuilder>['analyze']>>;
  try {
    results = await createPinnedAxeBuilder(session.page)
      .options({ ancestry: true } as RunOptions)
      .analyze();
    assertPinnedAxeResult(results);
  } catch (err) {
    return {
      engine: AXE_ENGINE,
      findings: [],
      incomplete: [],
      scanError: err instanceof Error ? err.message : String(err),
      allIdentifiable: false,
      intendedScope,
      coversDocument:
        intendedScope !== null && (containsBody || (partition.total > 0 && outsideElements === 0)),
      scopeMatched,
      outsideElements,
      totalElements: partition.total,
    };
  }

  const findings: ScannedFinding[] = [];
  const incomplete: ScannedIncomplete[] = [];
  let allIdentifiable = true;

  const collect = (rules: typeof results.violations): ScannedFinding[] => {
    const collected: ScannedFinding[] = [];
    for (const rule of rules) {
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
      collected.push({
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
    return collected;
  };
  findings.push(...collect(results.violations));
  incomplete.push(
    ...collect(results.incomplete).map((f) => ({
      ...f,
      reason: f.ruleId === 'frame-tested' ? 'coverage-gap' as const : 'axe-incomplete' as const,
    })),
  );

  return {
    engine: AXE_ENGINE,
    findings,
    incomplete,
    scanError: null,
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

export interface RegressionScanComparison {
  readonly measured: boolean;
  readonly regressed: boolean;
  readonly granularity?: 'node' | 'rule';
  readonly newFindings: readonly ScannedFinding[];
  /** Incomplete evidence introduced by, or changed in, the fix arm. */
  readonly newOrChangedIncomplete: readonly RegressionUncertainty[];
  /**
   * Evidence present in both arms that still intersects the required surface.
   * It blocks readiness, but it is not evidence that the candidate introduced
   * a regression.
   */
  readonly persistentRequiredUncertainty: readonly RegressionUncertainty[];
  /**
   * Evidence present in both arms whose anonymous identity cannot prove it is
   * the same node. It stays blocking even when attributed outside the target.
   */
  readonly ambiguousPersistentUncertainty: readonly RegressionUncertainty[];
  /** Union retained for callers that only need the fail-closed decision. */
  readonly newIncomplete: readonly RegressionUncertainty[];
  readonly baselineLimitations: readonly RegressionUncertainty[];
  readonly reason?: string;
}

function validFinding(value: unknown, incomplete: boolean): boolean {
  if (value === null || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const identity = v['identity'];
  if (
    typeof v['ruleId'] !== 'string' ||
    v['ruleId'].trim() === '' ||
    typeof v['inTargetScope'] !== 'boolean'
  ) return false;
  if (identity === null || typeof identity !== 'object') return false;
  const i = identity as Record<string, unknown>;
  if (
    typeof i['key'] !== 'string' ||
    i['key'].trim() === '' ||
    typeof i['nodeIdentifiable'] !== 'boolean' ||
    typeof i['descriptor'] !== 'string' ||
    i['descriptor'].trim() === ''
  ) return false;
  if (i['basis'] !== undefined && !['stable-attribute', 'accessible-name', 'shape'].includes(String(i['basis']))) return false;
  return !incomplete || v['reason'] === 'axe-incomplete' || v['reason'] === 'coverage-gap';
}

function validateScan(value: unknown, arm: 'baseline' | 'fix'): RegressionScan | string {
  if (value === null || typeof value !== 'object') {
    return `the ${arm} arm produced no comparable regression scan`;
  }
  const v = value as Record<string, unknown>;
  // A scan that threw has no completed engine/result envelope to validate.
  // Preserve that operational cause before checking completed-scan metadata;
  // it remains fail-closed because compareRegressionScans turns this string
  // into an unmeasured scan-invalid uncertainty. Only a nonempty string is the
  // explicit failure shape. `null` means the scan claims completion and must
  // satisfy the full schema below.
  if (!Object.prototype.hasOwnProperty.call(v, 'scanError')) {
    return `the ${arm} arm regression scan has no scanError status; this legacy/untyped shape ` +
      `cannot prove that axe completed`;
  }
  if (typeof v['scanError'] === 'string') {
    if (v['scanError'].trim() === '') {
      return `the ${arm} arm regression scan has an invalid scanError status`;
    }
    return `the ${arm} arm regression scan failed: ${v['scanError'].trim()}`;
  }
  if (v['scanError'] !== null) {
    return `the ${arm} arm regression scan has an invalid scanError status`;
  }
  const engine = v['engine'];
  if (engine === null || typeof engine !== 'object') {
    return `the ${arm} arm regression scan has no axe engine identity`;
  }
  const e = engine as Record<string, unknown>;
  if (
    e['name'] !== 'axe-core' ||
    typeof e['version'] !== 'string' ||
    e['version'].trim() === '' ||
    typeof e['sourceSha256'] !== 'string' ||
    !/^[0-9a-f]{64}$/.test(e['sourceSha256'])
  ) {
    return `the ${arm} arm regression scan has an invalid axe engine identity`;
  }
  if (!Array.isArray(v['findings']) || !v['findings'].every((f) => validFinding(f, false))) {
    return `the ${arm} arm regression scan has no typed findings channel`;
  }
  if (!Array.isArray(v['incomplete']) || !v['incomplete'].every((f) => validFinding(f, true))) {
    return `the ${arm} arm regression scan has no typed incomplete/coverage channel`;
  }
  const validCount = (count: unknown): count is number =>
    typeof count === 'number' && Number.isSafeInteger(count) && count >= 0;
  if (
    typeof v['allIdentifiable'] !== 'boolean' ||
    !('intendedScope' in v) ||
    (v['intendedScope'] !== null && typeof v['intendedScope'] !== 'string') ||
    typeof v['coversDocument'] !== 'boolean' ||
    !validCount(v['scopeMatched']) ||
    !validCount(v['outsideElements']) ||
    !validCount(v['totalElements'])
  ) {
    return `the ${arm} arm regression scan has incomplete scope/coverage metadata`;
  }
  return v as unknown as RegressionScan;
}

function pairPersisting<T>(
  before: readonly T[],
  after: readonly T[],
  keyOf: (value: T) => string,
): { readonly pairs: readonly { readonly before: T; readonly after: T }[]; readonly added: readonly T[] } {
  const available = new Map<string, T[]>();
  for (const f of before) {
    const key = keyOf(f);
    const bucket = available.get(key);
    if (bucket) bucket.push(f);
    else available.set(key, [f]);
  }
  const pairs: { before: T; after: T }[] = [];
  const added: T[] = [];
  for (const f of after) {
    const bucket = available.get(keyOf(f));
    const previous = bucket?.shift();
    if (previous) pairs.push({ before: previous, after: f });
    else added.push(f);
  }
  return { pairs, added };
}

function uncertainty(
  finding: ScannedFinding,
  reason: RegressionUncertainty['reason'],
  inTargetScope = finding.inTargetScope,
): RegressionUncertainty {
  return {
    engine: 'axe',
    ruleId: finding.ruleId,
    fingerprint: finding.identity.descriptor,
    reason,
    inTargetScope,
  };
}

function invalidScanUncertainty(reason: string): RegressionUncertainty {
  return {
    engine: 'axe',
    ruleId: 'scan-completion',
    fingerprint: reason,
    reason: 'scan-invalid',
    inTargetScope: true,
  };
}

function invalidComparison(reason: string): RegressionScanComparison {
  const invalid = invalidScanUncertainty(reason);
  return {
    measured: false,
    regressed: false,
    newFindings: [],
    newOrChangedIncomplete: [invalid],
    persistentRequiredUncertainty: [],
    ambiguousPersistentUncertainty: [],
    newIncomplete: [invalid],
    baselineLimitations: [],
    reason,
  };
}

/** Compare every result on the page; intendedScope attributes, but never exempts. */
export function compareRegressionScans(beforeValue: unknown, afterValue: unknown): RegressionScanComparison {
  const before = validateScan(beforeValue, 'baseline');
  if (typeof before === 'string') {
    return invalidComparison(before);
  }
  const after = validateScan(afterValue, 'fix');
  if (typeof after === 'string') {
    return invalidComparison(after);
  }
  if (
    before.engine.name !== after.engine.name ||
    before.engine.version !== after.engine.version ||
    before.engine.sourceSha256 !== after.engine.sourceSha256
  ) {
    return invalidComparison(
      `the two scans used different axe engines ` +
        `(baseline ${before.engine.name} ${before.engine.version} ${before.engine.sourceSha256}, ` +
        `fix ${after.engine.name} ${after.engine.version} ${after.engine.sourceSha256})`,
    );
  }
  if (before.intendedScope !== after.intendedScope) {
    return invalidComparison(
      `the two scans used different intended scopes (baseline ${JSON.stringify(before.intendedScope)}, fix ${JSON.stringify(after.intendedScope)})`,
    );
  }
  if (after.intendedScope !== null && (before.scopeMatched === 0 || after.scopeMatched === 0)) {
    return invalidComparison(
      `the intended scope ${JSON.stringify(after.intendedScope)} matched no element ` +
        `(baseline ${before.scopeMatched}, fix ${after.scopeMatched})`,
    );
  }

  // Exact multiset identity remains useful even when some other result is
  // ambiguous. The old all-or-nothing fallback discarded stable identities and
  // missed a fixed named target being replaced by a broken unnamed sibling of
  // the same rule and count.
  const added = newFindings(before.findings, after.findings);
  // A required change can remove the only fallback name from an otherwise
  // unidentifiable node. Its violation then has a different key even though
  // the rule did not gain a finding (MOS-1907: td aria-label removal). Do not
  // call that a new violation, and do not call it clean: identity was lost.
  // Stable new findings remain definite even when another node of the same
  // rule disappears. Any rule-count growth also remains a definite regression.
  const growth = new Map(rulesThatGrew(before.findings, after.findings)
    .map(({ ruleId, before: countBefore, after: countAfter }) => [ruleId, countAfter - countBefore]));
  const retiredStable = new Map<string, number>();
  for (const finding of newFindings(after.findings, before.findings)) {
    if (finding.identity.basis === 'stable-attribute') {
      retiredStable.set(finding.ruleId, (retiredStable.get(finding.ruleId) ?? 0) + 1);
    }
  }
  const definite = added.filter(f => f.identity.nodeIdentifiable);
  for (const finding of definite) {
    const remaining = growth.get(finding.ruleId) ?? 0;
    if (remaining > 0) growth.set(finding.ruleId, remaining - 1);
  }
  const lostIdentity: RegressionUncertainty[] = [];
  for (const finding of added.filter(f => !f.identity.nodeIdentifiable)) {
    const remaining = growth.get(finding.ruleId) ?? 0;
    if (remaining > 0) {
      definite.push(finding);
      growth.set(finding.ruleId, remaining - 1);
    } else if ((retiredStable.get(finding.ruleId) ?? 0) > 0) {
      // A former finding anchored by an author-controlled attribute cannot be
      // paired with this anonymous candidate. Keep the same-rule sibling
      // regression definite even when the old anchored finding was fixed.
      definite.push(finding);
      retiredStable.set(finding.ruleId, (retiredStable.get(finding.ruleId) ?? 0) - 1);
    } else {
      lostIdentity.push(uncertainty(finding, 'identity-ambiguous'));
    }
  }
  // An incomplete result's kind is part of its meaning. `axe-incomplete` says
  // axe could not decide a rule; `coverage-gap` says part of the page was not
  // examined. Matching only the node key launders a change between those facts
  // into an unchanged baseline limitation.
  const comparedIncomplete = pairPersisting(
    before.incomplete,
    after.incomplete,
    (f) => `${f.identity.key}\u0000${f.reason}`,
  );
  const addedIncomplete = comparedIncomplete.added.map((f) => uncertainty(f, f.reason));
  const persistingAmbiguous = pairPersisting(
    before.findings,
    after.findings,
    (f) => f.identity.key,
  ).pairs.filter(
    ({ after: f }) => !f.identity.nodeIdentifiable,
  );

  // Existing uncertainty inside the changed/required surface cannot license a
  // PASS for that surface. Outside it, it remains an explicit baseline limit.
  const persistentRequiredUncertainty: RegressionUncertainty[] = [];
  const ambiguousPersistentUncertainty: RegressionUncertainty[] = [];
  const baselineLimitations: RegressionUncertainty[] = [];
  for (const pair of comparedIncomplete.pairs) {
    // Required-surface attribution is sticky across arms. A changed selector or
    // render must not move unresolved baseline evidence outside the target and
    // thereby convert it into a harmless limitation.
    const required = pair.before.inTargetScope || pair.after.inTargetScope;
    if (!pair.before.identity.nodeIdentifiable || !pair.after.identity.nodeIdentifiable) {
      ambiguousPersistentUncertainty.push(
        uncertainty(pair.after, 'identity-ambiguous', required),
      );
    } else {
      const u = uncertainty(pair.after, pair.after.reason, required);
      (required ? persistentRequiredUncertainty : baselineLimitations).push(u);
    }
  }
  for (const pair of persistingAmbiguous) {
    const required = pair.before.inTargetScope || pair.after.inTargetScope;
    const u = uncertainty(pair.after, 'identity-ambiguous', required);
    (required ? persistentRequiredUncertainty : baselineLimitations).push(u);
  }

  return {
    measured: true,
    regressed: definite.length > 0,
    granularity: definite.every((f) => f.identity.nodeIdentifiable) ? 'node' : 'rule',
    newFindings: definite,
    newOrChangedIncomplete: addedIncomplete,
    persistentRequiredUncertainty,
    ambiguousPersistentUncertainty: [...ambiguousPersistentUncertainty, ...lostIdentity],
    newIncomplete: [
      ...addedIncomplete,
      ...persistentRequiredUncertainty,
      ...ambiguousPersistentUncertainty,
      ...lostIdentity,
    ],
    baselineLimitations,
  };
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
          'no intendedScope supplied — G5 needs changed-surface attribution for unresolved ' +
            'coverage and identity limitations. Pass the edited selector, or null when no ' +
            'narrower changed surface is known.',
        );
      }

      const after = await scanForRegression(session, opts.intendedScope);
      const before = opts.baseline;
      const comparison = compareRegressionScans(before, after);
      if (!comparison.measured) {
        return abstain(comparison.reason ?? 'the scans were not comparable', {
          axeEngines: { baseline: before.engine, candidate: after.engine },
          [G5_INCOMPLETE]: comparison.newIncomplete,
          [G5_BASELINE_LIMITATIONS]: comparison.baselineLimitations,
        });
      }

      const outcomes: AssertionOutcome[] = [];
      // The structured evidence `toRegression` turns into `Regression`. Built
      // here, where the rule ids and identity keys still exist — the old shim
      // reconstructed violations from the assertion's `nodes`, which the
      // rule-level branch does not populate, so a rule-level FAIL produced an
      // EMPTY regression: a measured, dirty page reported as measured and clean.
      const violations: Violation[] = comparison.newFindings.map((f) => ({
        engine: 'axe', ruleId: f.ruleId, fingerprint: f.identity.descriptor,
      }));
      const hasViolations = violations.length > 0;
      const hasUncertainty = comparison.newIncomplete.length > 0;
      outcomes.push(
        hasViolations
          ? {
              assertionId: 'g5-whole-page-regression',
              status: 'fail',
              expected: 'no new violations or unresolved coverage anywhere on the evaluated page',
              actual: [
                ...violations.map((v) => `violation: ${v.fingerprint}`),
                ...comparison.newIncomplete.map((v) => `${v.reason}: ${v.fingerprint}`),
              ].slice(0, 10).join(', '),
              nodes: [...violations, ...comparison.newIncomplete].map((v) => ({ selector: v.fingerprint })),
            }
          : hasUncertainty
            ? {
                assertionId: 'g5-whole-page-regression',
                status: 'inconclusive',
                expected: 'complete regression evidence across the evaluated page',
                actual: comparison.newIncomplete
                  .map((v) => `${v.reason}: ${v.ruleId} at ${v.fingerprint}`)
                  .slice(0, 10)
                  .join(', '),
                reason:
                  'the regression scan found unresolved incomplete or coverage evidence; ' +
                  'this is uncertainty, not a proven accessibility violation',
                nodes: comparison.newIncomplete.map((v) => ({ selector: v.fingerprint })),
              }
            : {
              assertionId: 'g5-whole-page-regression',
              status: 'pass',
              actual:
                `no new violations or unresolved coverage across ${after.totalElements} element(s)` +
                (comparison.baselineLimitations.length > 0
                  ? `; ${comparison.baselineLimitations.length} unchanged baseline limitation(s) remain explicit`
                  : ''),
            },
      );

      return {
        gate: 'G5',
        status: hasViolations ? 'fail' : hasUncertainty ? 'inconclusive' : 'pass',
        assertions: outcomes,
        durationMs: Date.now() - started,
        detail: {
          // compareRegressionScans has already required byte-for-byte engine
          // identity equality, so this single identity describes both arms.
          axeEngine: after.engine,
          granularity: comparison.granularity,
          intendedScope: after.intendedScope,
          before: before.findings.length,
          after: after.findings.length,
          outsideElements: after.outsideElements,
          totalElements: after.totalElements,
          findingsBefore: before.findings.length,
          findingsAfter: after.findings.length,
          [G5_VIOLATIONS]: violations,
          [G5_INCOMPLETE]: comparison.newIncomplete,
          [G5_BASELINE_LIMITATIONS]: comparison.baselineLimitations,
          ...(hasUncertainty
            ? { error: `${comparison.newIncomplete.length} unresolved incomplete/coverage result(s)` }
            : {}),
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
export const G5_INCOMPLETE = 'g5Incomplete';
export const G5_BASELINE_LIMITATIONS = 'g5BaselineLimitations';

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
 *   - gate `fail` → measured only when typed violations are present. A malformed
 *     or uncertainty-only failure stays unmeasured and never invents a rule.
 */
export function toRegression(result: GateResult): Regression {
  if (result.status === 'skipped') {
    return UNMEASURED_REGRESSION;
  }

  const newViolations = readPublishedViolations(result.detail);
  const unresolvedIncomplete = readPublishedUncertainty(result.detail, G5_INCOMPLETE);
  const baselineLimitations = readPublishedUncertainty(result.detail, G5_BASELINE_LIMITATIONS);

  if (result.status === 'inconclusive') {
    return {
      ...UNMEASURED_REGRESSION,
      unresolvedIncomplete:
        unresolvedIncomplete.length > 0
          ? unresolvedIncomplete
          : [invalidScanUncertainty(String(result.detail?.['error'] ?? 'G5 was inconclusive'))],
      baselineLimitations,
    };
  }

  // A FAIL without published violations is malformed or uncertainty-only. Do
  // not manufacture a `g5` rule violation: downstream consumers would call it
  // an introduced accessibility defect that axe never reported. Preserve the
  // failure as unresolved evidence and mark the comparison unmeasured.
  if (result.status === 'fail' && newViolations.length === 0) {
    const detail = result.assertions
      .filter((a) => a.status === 'fail')
      .map((a) => String(a.actual ?? a.reason ?? ''))
      .filter(Boolean)
      .join('; ');
    return {
      ...UNMEASURED_REGRESSION,
      unresolvedIncomplete:
        unresolvedIncomplete.length > 0
          ? unresolvedIncomplete
          : [invalidScanUncertainty(detail || 'G5 reported failure without typed violation evidence')],
      baselineLimitations,
    };
  }

  return {
    measured: true,
    newViolations,
    axTreeDiff: [],
    visualDiff: [],
    unresolvedIncomplete,
    baselineLimitations,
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

/** Untyped GateResult.detail must prove every uncertainty field; malformed entries are dropped. */
function readPublishedUncertainty(
  detail: Readonly<Record<string, unknown>> | undefined,
  key: typeof G5_INCOMPLETE | typeof G5_BASELINE_LIMITATIONS,
): RegressionUncertainty[] {
  const raw = detail?.[key];
  if (!Array.isArray(raw)) return [];
  const out: RegressionUncertainty[] = [];
  for (const v of raw) {
    if (v === null || typeof v !== 'object') continue;
    const item = v as Record<string, unknown>;
    if (
      item['engine'] === 'axe' &&
      typeof item['ruleId'] === 'string' &&
      typeof item['fingerprint'] === 'string' &&
      (item['reason'] === 'axe-incomplete' ||
        item['reason'] === 'coverage-gap' ||
        item['reason'] === 'identity-ambiguous' ||
        item['reason'] === 'scan-invalid') &&
      typeof item['inTargetScope'] === 'boolean'
    ) {
      out.push(item as unknown as RegressionUncertainty);
    }
  }
  return out;
}
