import type { VerifyResult } from './types.js';

/**
 * Format a FAIL for the fixer.
 *
 * This is the fix for the measured null result. In the published study the loop's
 * feedback was "still N violations" — true, but nothing to act on, which is why
 * iterating bought zero improvement at +52% cost. What goes back here is the
 * failing assertions with expected vs actual and the node they live on.
 *
 * Never emit a bare count.
 */
export function formatFeedback(result: VerifyResult): string {
  const baselineLimitations = () =>
    result.regression.baselineLimitations.length === 0
      ? []
      : [
          `\n! ${result.regression.baselineLimitations.length} unchanged baseline limitation(s) remain; ` +
            'these were not counted as new regressions:',
          ...result.regression.baselineLimitations.slice(0, 10).map(
            (v) => `    ${v.reason}: ${v.ruleId} at ${v.fingerprint}`,
          ),
        ];
  if (result.verdict === 'PASS') {
    // The same three-state honesty the verdict now carries. This line used to
    // claim "with no regression" on runs where no regression gate existed.
    const message = result.regression.measured
      ? 'All assertions passed, and the regression check found nothing new.'
      : 'All assertions passed. No regression check ran on this run — nothing compared this page before and after.';
    return [message, ...baselineLimitations()].join('\n');
  }

  const out: string[] = [];

  if (result.verdict === 'INCONCLUSIVE') {
    out.push('VERIFICATION INCONCLUSIVE — this is not a code failure. Do not retry.');
    out.push(...result.reasons.map((r) => `  · ${r}`));
    out.push(...baselineLimitations());
    return out.join('\n');
  }

  const failed = result.target.filter((a) => a.status === 'fail');

  // A FAIL caused only by a gate-level structural failure — a regression with
  // no per-assertion outcome, which is exactly G5's shape — has no entry in
  // `target`, so this used to return the empty string. The docblock promises
  // "never emit a bare count"; it emitted nothing at all, and `reasons` is the
  // only place that explanation exists.
  if (failed.length === 0) {
    out.push('VERIFICATION FAILED with no per-assertion detail:');
    out.push(...result.reasons.map((r) => `  · ${r}`));
    out.push(...baselineLimitations());
    return out.join('\n');
  }

  if (failed.length > 0) {
    out.push(`${failed.length} assertion(s) still failing:`);
    for (const a of failed) {
      out.push(`\n✗ ${a.assertionId}`);
      out.push(`    expected: ${render(a.expected)}`);
      out.push(`    actual:   ${render(a.actual)}`);
      for (const n of a.nodes ?? []) {
        out.push(`    at ${n.selector}`);
        if (n.axSubtree !== undefined) {
          out.push(`      ${indent(render(n.axSubtree), 6)}`);
        }
      }
    }
  }

  const r = result.regression;
  if (r.newViolations.length > 0) {
    out.push(`\n✗ regression — ${r.newViolations.length} new violation(s) your patch introduced:`);
    for (const v of r.newViolations.slice(0, 10)) {
      out.push(`    ${v.engine}/${v.ruleId} at ${v.fingerprint}`);
    }
    if (r.newViolations.length > 10) out.push(`    …and ${r.newViolations.length - 10} more`);
  }
  if (r.axTreeDiff.length > 0) {
    out.push(`\n✗ regression — accessibility tree changed outside the target subtree:`);
    for (const d of r.axTreeDiff.slice(0, 10)) out.push(`    ${d.selector}: ${d.change}`);
  }
  if (r.visualDiff.length > 0) {
    out.push(`\n✗ regression — visual change in: ${r.visualDiff.map((v) => v.fixture).join(', ')}`);
  }
  if (r.unitTests === 'fail') out.push('\n✗ unit tests failed on the touched packages');
  if (r.unresolvedIncomplete.length > 0) {
    out.push(
      `\n✗ ${r.unresolvedIncomplete.length} result(s) could not be determined ` +
        `(typically contrast over a gradient or background image). Resolve or waive each explicitly:`,
    );
    for (const v of r.unresolvedIncomplete.slice(0, 10)) out.push(`    ${v.ruleId} at ${v.fingerprint}`);
  }
  out.push(...baselineLimitations());

  return out.join('\n');
}

/**
 * Did this iteration make progress?
 *
 * The loop aborts when the failing set stops shrinking rather than spending its
 * remaining budget. Iterating without progress is precisely the +52%-for-nothing
 * result, and it is cheap to detect.
 */
export function madeProgress(previous: VerifyResult, current: VerifyResult): boolean {
  return countFailing(current) < countFailing(previous);
}

/**
 * How much is still wrong. Used only to decide whether an iteration made
 * progress, so an *undecided* assertion has to count.
 *
 * Counting definite failures alone made every iteration that converted failures
 * into abstentions score as progress: a crashed browser measured better than a
 * real fix (2 failing → 0), and `madeProgress` — whose whole job is to abort on
 * "the failing set stopped shrinking" — could never fire on infrastructure
 * flake. That defeats the +52%-for-nothing guard this function exists to serve.
 *
 * An assertion nobody could decide is not a fixed assertion.
 *
 * Nor is one that went `inapplicable`. This used to count only `fail` and
 * `inconclusive`, so a patch that made the target selector stop matching (a
 * rename, a moved wrapper) turned a `fail` into an `inapplicable`, the count
 * dropped, and `madeProgress` reported progress on a patch that broke the
 * target instead of fixing it. `collapseNodes` and `computeVerdict` step 5
 * both already treat `inapplicable` as undecided, not passing; this matches.
 */
export function countFailing(result: VerifyResult): number {
  const r = result.regression;
  return (
    result.target.filter(
      (a) => a.status === 'fail' || a.status === 'inconclusive' || a.status === 'inapplicable',
    ).length +
    r.newViolations.length +
    r.axTreeDiff.length +
    r.visualDiff.length +
    r.unresolvedIncomplete.length +
    (r.unitTests === 'fail' ? 1 : 0)
  );
}

function render(v: unknown): string {
  if (v === undefined) return '(absent)';
  if (typeof v === 'string') return JSON.stringify(v);
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

function indent(text: string, spaces: number): string {
  return text.split('\n').join('\n' + ' '.repeat(spaces));
}
