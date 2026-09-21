/**
 * The driver-facing routing helper.
 *
 * CURSOR-PLAYBOOK.md §6 spells out what Claude Code reads to adjudicate a
 * merged cursor job cheaply: the refutation output, `git diff --stat`, and
 * gate exit codes — never the whole diff. {@link buildAdjudicationPacket}
 * assembles exactly that packet from a validated {@link JobReport} /
 * {@link RefuteReport} pair, plus a machine-checkable `needsJudgment` flag.
 *
 * **This function decides nothing. It routes.** TICKET-CALIBRATION.md §9's
 * lever 1 names the guardrail directly: "judgment is never mechanized" — a
 * headless driver that auto-accepts a refuter's silence (or auto-dismisses
 * its noise) reproduces the STABLE-5 failure one layer up, a mechanized
 * "looks fine" that nobody read. The proof this matters already happened:
 * SESSION-REPORT-cost-critique.md records the MOS-1917 refuter's rest-state
 * finding being correctly OVERRULED by human/model judgment against the APG
 * pattern's own prescription — a rule that said "always escalate a refuted
 * finding" would have "fixed" a build that was already correct.
 *
 * The next person to read this file will be tempted to add an
 * `accept()`/`merge()` export next to `needsJudgment`. Don't. That decision
 * belongs to the seats CURSOR-PLAYBOOK.md §1 names for it (Claude Code
 * adjudicates; a human authorizes anything that pushes) — not to a boolean
 * this module can compute alone.
 */
import {
  SEVERITY_ORDER,
  type Finding,
  type GateResult,
  type JobReport,
  type RefuteReport,
  type Severity,
  type EvidenceReport,
} from './schema.js';

/**
 * The severity at/above which a single refuter finding forces a judgment
 * seat, independent of the refuter's own `decision`.
 *
 * **Admitted gap, not a calibrated number.** TICKET-CALIBRATION.md §9
 * (lever 3b) says it plainly for the sibling case of spot-check sweeps:
 * "clean track record ... denominator is currently zero" — there are no
 * QE-gate ledger rows yet to calibrate a floor against. `'medium'` is a
 * prior, chosen because CURSOR-PLAYBOOK.md §3's refute brief asks four
 * questions (vacuous pass, an unfalsifiable check, a weakened test, an
 * unmeasured number) and none of those four reads as `'low'` in this
 * package's own scale — `'low'` is reserved for wording/style nits that
 * do not touch correctness. **What would calibrate this:** once
 * QE-gate ledger rows exist (TICKET-CALIBRATION §3b), measure whether any
 * `'medium'`-severity finding ever preceded a QE rework request; if none
 * did across a real sample, raise the floor to `'high'` per NORTH-STAR §7's
 * promotion/demotion rule. Until then this is a prior, and the caller
 * should treat it as one.
 */
export const SEVERITY_FLOOR: Severity = 'medium';

/**
 * `low` < `medium` < `high` < `critical`, per {@link SEVERITY_ORDER}.
 *
 * **Fails closed for anything not in that list.** The parameter is typed
 * `string`, not `Severity`, on purpose: `Severity` only describes what a
 * value *should* be after `SeveritySchema.parse` accepted it, and this
 * function cannot enforce that at runtime — `buildAdjudicationPacket`'s own
 * `refute: RefuteReport` parameter is exactly this kind of unchecked
 * boundary, since TypeScript types are erased and a caller can hand it an
 * object that was never run through `parseRefuteReport` (see
 * `test/verdict.test.ts`'s "fails closed" block, which does exactly that).
 *
 * `Array.prototype.indexOf` returning `-1` for "not found" is the wrong
 * default for a safety floor: `-1 < 0`, so an unrecognized severity —
 * `"blocker"`, `"URGENT"`, a case mismatch like `"Medium"`, or `""` — would
 * rank as the LEAST severe possible value and silently lose every floor
 * comparison, never routing to judgment. A safety mechanism must fail
 * closed, so an unrecognized value here ranks ABOVE `'critical'` (one past
 * the end of {@link SEVERITY_ORDER}) instead — guaranteed to be at or above
 * any real floor, never silently below `'low'`.
 */
function severityRank(s: string): number {
  const idx = (SEVERITY_ORDER as readonly string[]).indexOf(s);
  return idx === -1 ? SEVERITY_ORDER.length : idx;
}

function isAtOrAboveFloor(f: Finding, floor: Severity): boolean {
  return severityRank(f.severity) >= severityRank(floor);
}

/**
 * A gate that ran (not skipped) and failed — by a non-zero exit code, by a
 * self-reported `status: 'failed'`, or both. **BLOCKER 1 fix.** Neither
 * field is trusted alone, in either direction — the full `status` x
 * `exitCode` table for the two variants that carry an exit code:
 *
 * | status   | exitCode | in failingGates? | why                                              |
 * |----------|----------|-------------------|--------------------------------------------------|
 * | passed   | 0        | no                | both agree: success                              |
 * | passed   | nonzero  | YES               | exit code overrides a false "passed" (STABLE-5)  |
 * | failed   | 0        | YES               | status overrides a falsely-clean exit code (the bug this fixes) |
 * | failed   | nonzero  | YES               | both agree: failure                              |
 * | skipped  | (none)   | no — see {@link buildAdjudicationPacket}'s zero/all-skipped check (BLOCKER 2) instead |
 *
 * The previous version only ever consulted `exitCode`, which correctly
 * caught row 2 (a lying "passed") but silently dropped row 3: a gate that
 * self-reports `'failed'` with `exitCode: 0` — plausible whenever an author
 * only knows a gate failed and has no real number to write, and guesses `0`
 * — read as clean. `status.'failed'` must never be overridden by a
 * coincidentally-clean exit code; `exitCode !== 0` must still independently
 * catch a lying `'passed'`. Both conditions are checked, OR'd together.
 */
function failingGates(gates: readonly GateResult[]): Array<Extract<GateResult, { status: 'passed' | 'failed' }>> {
  return gates.filter(
    (g): g is Extract<GateResult, { status: 'passed' | 'failed' }> =>
      g.status !== 'skipped' && (g.status === 'failed' || g.exitCode !== 0),
  );
}

/** True when every gate in a non-empty list has `status: 'skipped'` — none of them actually ran. */
function allSkipped(gates: readonly GateResult[]): boolean {
  return gates.length > 0 && gates.every((g) => g.status === 'skipped');
}

export interface AdjudicationPacket {
  readonly ticketKey: string;
  readonly gates: readonly GateResult[];
  /**
   * Gate ids that failed — by a non-zero exit code, by a self-reported
   * `status: 'failed'`, or both; see {@link failingGates}'s table. Neither
   * signal alone is trusted: a self-reported "passed" cannot suppress a
   * non-zero exit code, and a self-reported "failed" cannot be waved off by
   * a coincidentally-clean `exitCode: 0`.
   */
  readonly failingGates: readonly string[];
  readonly filesTouched: readonly string[];
  readonly claims: readonly string[];
  readonly couldNotVerify: readonly string[];
  readonly leftOpen: readonly string[];
  /** Reader/browser handoffs, when this job carried them; absence is not a pass. */
  readonly readerEvidence?: readonly EvidenceReport[];
  readonly refutation: {
    readonly reviewer: string;
    readonly decision: RefuteReport['decision'];
    readonly findings: readonly Finding[];
    readonly findingsAtOrAboveFloor: readonly Finding[];
  };
  readonly severityFloor: Severity;
  /** True when this pair may not proceed without a human/model judgment seat. See the file header. */
  readonly needsJudgment: boolean;
  /** Why, in order checked — empty exactly when `needsJudgment` is false. */
  readonly reasons: readonly string[];
}

/**
 * Build the adjudication packet for one job+refute pair.
 *
 * `needsJudgment` is `true` whenever any of the following holds — this is
 * the required set from the ticket, plus the additions documented below:
 *
 * 1. `job.leftOpen` is non-empty.
 * 2. Any gate failed — by exit code, by self-reported `status`, or both; see
 *    {@link failingGates}'s table (never trust either signal alone — see
 *    `schema.ts`'s header for why a gate may validly claim `'passed'` next
 *    to a non-zero `exitCode`, and BLOCKER 1 in the accompanying repair
 *    report for the mirror case this also now catches).
 * 3. `job.couldNotVerify` is non-empty.
 * 4. Any refuter finding is at or above {@link SEVERITY_FLOOR} — ranked by a
 *    fail-closed `severityRank` (an unrecognized severity ranks above
 *    `'critical'`, never silently below `'low'`).
 * 5. **Addition:** `refute.decision === 'refuted'`, even if every attached
 *    finding is below the floor. The floor is tuned for silence (how loud
 *    does an UNNOTICED defect have to be before it needs a human), not for
 *    disagreement — a refuter that explicitly decided "this is wrong" and
 *    only attached low-severity findings is still a refuter saying no, and
 *    routing that through a floor built for the other case would let an
 *    explicit "refuted" get silently absorbed.
 * 6. **Addition (BLOCKER 2):** `job.gates` is empty, or every gate in it has
 *    `status: 'skipped'` — a job that ran or exercised zero gates must not
 *    read as may-proceed. Deliberately independent of #2: {@link failingGates}
 *    only looks at gates that ran and returned a bad signal, so an empty or
 *    all-skipped `gates` array produces an empty `failingGates` list —
 *    indistinguishable, without this check, from a genuinely clean run.
 *
 * A `ticketKey` mismatch between the two reports also forces judgment: they
 * cannot be adjudicated as a pair if they are not describing the same run.
 */
export function buildAdjudicationPacket(job: JobReport, refute: RefuteReport): AdjudicationPacket {
  const reasons: string[] = [];

  if (job.ticketKey !== refute.ticketKey) {
    reasons.push(
      `ticketKey mismatch: job reports "${job.ticketKey}", refute reports "${refute.ticketKey}" — these two reports cannot be paired`,
    );
  }

  // BLOCKER 2: zero gates, or every gate skipped, must not read as "clean".
  // Checked ahead of failingGates deliberately — both an empty list and an
  // all-skipped list make failingGates() return [] too, which is the exact
  // silent-launder shape this guards against.
  if (job.gates.length === 0) {
    reasons.push('job.gates is empty — zero gates were run; a report that verified nothing must not read as may-proceed');
  } else if (allSkipped(job.gates)) {
    reasons.push(
      `all ${job.gates.length} gate(s) were skipped, none actually executed (${job.gates.map((g) => g.gate).join(', ')}) — a report that verified nothing must not read as may-proceed`,
    );
  }

  if (job.leftOpen.length > 0) {
    reasons.push(`leftOpen is non-empty (${job.leftOpen.length}): ${job.leftOpen.join('; ')}`);
  }

  const failing = failingGates(job.gates);
  if (failing.length > 0) {
    // Keep the `gate=exitCode` token intact (existing tests match on it,
    // e.g. "test=1") and append the self-reported status alongside it, since
    // BLOCKER 1 means the exit code alone no longer tells the whole story —
    // `test=0 (self-reported status: failed)` is exactly the mirror case.
    reasons.push(
      `gate(s) that failed: ${failing.map((g) => `${g.gate}=${g.exitCode} (self-reported status: ${g.status})`).join(', ')}`,
    );
  }

  if (job.couldNotVerify.length > 0) {
    reasons.push(`couldNotVerify is non-empty (${job.couldNotVerify.length}): ${job.couldNotVerify.join('; ')}`);
  }

  const findingsAtOrAboveFloor = refute.findings.filter((f) => isAtOrAboveFloor(f, SEVERITY_FLOOR));
  if (findingsAtOrAboveFloor.length > 0) {
    reasons.push(
      `${findingsAtOrAboveFloor.length} finding(s) at/above severity floor "${SEVERITY_FLOOR}": ` +
        findingsAtOrAboveFloor.map((f) => `${f.file}:${f.line} (${f.severity})`).join(', '),
    );
  }

  if (refute.decision === 'refuted' && findingsAtOrAboveFloor.length === 0) {
    reasons.push(
      `refuter decision is "refuted" (with only below-floor findings attached) — a refutation is not silence`,
    );
  }

  return {
    ticketKey: job.ticketKey,
    gates: job.gates,
    failingGates: failing.map((g) => g.gate),
    filesTouched: job.filesTouched,
    claims: job.claims,
    couldNotVerify: job.couldNotVerify,
    leftOpen: job.leftOpen,
    ...(job.readerEvidence === undefined ? {} : { readerEvidence: job.readerEvidence }),
    refutation: {
      reviewer: refute.reviewer,
      decision: refute.decision,
      findings: refute.findings,
      findingsAtOrAboveFloor,
    },
    severityFloor: SEVERITY_FLOOR,
    needsJudgment: reasons.length > 0,
    reasons,
  };
}
