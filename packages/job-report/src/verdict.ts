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
import { SEVERITY_ORDER, type Finding, type GateResult, type JobReport, type RefuteReport, type Severity } from './schema.js';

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

function severityRank(s: Severity): number {
  return SEVERITY_ORDER.indexOf(s);
}

function isAtOrAboveFloor(f: Finding, floor: Severity): boolean {
  return severityRank(f.severity) >= severityRank(floor);
}

/** A gate that ran (not skipped) and returned a non-zero exit code. */
function failingGates(gates: readonly GateResult[]): Array<Extract<GateResult, { status: 'passed' | 'failed' }>> {
  return gates.filter(
    (g): g is Extract<GateResult, { status: 'passed' | 'failed' }> => g.status !== 'skipped' && g.exitCode !== 0,
  );
}

export interface AdjudicationPacket {
  readonly ticketKey: string;
  readonly gates: readonly GateResult[];
  /** Gate ids with a non-zero exit code — the number, read off every gate regardless of its self-reported status word. */
  readonly failingGates: readonly string[];
  readonly filesTouched: readonly string[];
  readonly claims: readonly string[];
  readonly couldNotVerify: readonly string[];
  readonly leftOpen: readonly string[];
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
 * the required set from the ticket, plus one addition documented below:
 *
 * 1. `job.leftOpen` is non-empty.
 * 2. Any gate's exit code is non-zero (checked on the number, never on the
 *    gate's own `status` word — see `schema.ts`'s header for why a gate may
 *    validly claim `'passed'` next to a non-zero `exitCode`).
 * 3. `job.couldNotVerify` is non-empty.
 * 4. Any refuter finding is at or above {@link SEVERITY_FLOOR}.
 * 5. **Addition:** `refute.decision === 'refuted'`, even if every attached
 *    finding is below the floor. The floor is tuned for silence (how loud
 *    does an UNNOTICED defect have to be before it needs a human), not for
 *    disagreement — a refuter that explicitly decided "this is wrong" and
 *    only attached low-severity findings is still a refuter saying no, and
 *    routing that through a floor built for the other case would let an
 *    explicit "refuted" get silently absorbed.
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

  if (job.leftOpen.length > 0) {
    reasons.push(`leftOpen is non-empty (${job.leftOpen.length}): ${job.leftOpen.join('; ')}`);
  }

  const failing = failingGates(job.gates);
  if (failing.length > 0) {
    reasons.push(
      `gate(s) with a non-zero exit code: ${failing.map((g) => `${g.gate}=${g.exitCode}`).join(', ')}`,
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
