import { ConstantRationaleError, VacuousJudgmentError } from './errors.js';
import { stableStringify, type JsonValue } from './json.js';

/** A refuter finding, in the structured shape cost-critique §2.3 specifies. */
export interface RefuterFinding {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly severity: 'blocker' | 'major' | 'minor';
  /** The concrete failing scenario. CURSOR-PLAYBOOK §3 requires one. */
  readonly scenario: string;
  /**
   * The refuter asserts the original defect is still live despite a PASS. This
   * is a *claim*, not a verdict: it routes to adjudication, and only an upheld
   * claim stops the line.
   */
  readonly claimsDefectAlive: boolean;
}

export interface RefuteReport {
  readonly findings: readonly RefuterFinding[];
  /** The refuter's verbatim output. */
  readonly raw: string;
}

export interface GateExitCode {
  readonly gate: string;
  readonly exitCode: number;
}

/**
 * The adjudication packet — CURSOR-PLAYBOOK §6 and cost-critique §1 lever 1:
 * refutation output + `git diff --stat` + gate exit codes, **and nothing else**.
 *
 * Not the diff. Not the fixer's transcript. Not the batch history. The packet's
 * narrowness is the cost mechanism *and* the quality mechanism: §6's protocol is
 * "read the refutation and the diff-stat, run the gates yourself".
 */
export interface AdjudicationPacket {
  readonly refutation: RefuteReport;
  readonly diffStat: string;
  readonly gateExitCodes: readonly GateExitCode[];
}

export interface JudgmentDecision {
  readonly findingId: string;
  readonly decision: 'uphold' | 'overrule';
  /** Why. Must be specific to this finding. */
  readonly rationale: string;
  /**
   * An exact substring of the packet that the decision rests on. This field is
   * what makes a blanket auto-accepter impossible to write: a caller that did
   * not read the packet cannot produce a substring of it.
   */
  readonly citedEvidence: string;
}

export type JudgmentVerdict =
  | { readonly abstained: false; readonly decisions: readonly JudgmentDecision[] }
  | { readonly abstained: true; readonly reason: string };

/**
 * The judgment seat. **Judgment is never mechanized.**
 *
 * The driver sequences and executes. It never decides whether an admitted gap is
 * acceptable or whether a refuter finding is correct. When judgment is required
 * it assembles the packet and calls this port.
 *
 * ### Why an auto-accept implementation is wrong — the measured case
 *
 * In the STABLE-5 campaign the MOS-1917 refuter raised a rest-state finding. It
 * was **overruled** by judgment, against the APG pattern and the ticket's own
 * prescription — the refuter was wrong. *A driver that auto-accepted refuter
 * findings would have "fixed" a correct fix.* Refuters err toward strictness
 * because they are briefed to ("default to refuted when uncertain"); that brief
 * is only safe because a judgment seat sits downstream of it.
 *
 * So: `return { abstained: false, decisions: findings.map(f => ({ ...f,
 * decision: 'uphold' })) }` is not a shortcut, it is the defect. It is also
 * *structurally* rejected here — see `validateJudgmentVerdict`:
 *
 *  - a decision must cite an exact substring of the packet (a caller that did
 *    not read the packet cannot produce one);
 *  - rationales must be substantive and distinct per finding (one blanket
 *    sentence stamped across every finding is not per-finding judgment);
 *  - the verdict must cover every finding exactly, or abstain with a reason
 *    (partial coverage is the "Fixed. / Left open:" shape as a schema field);
 *  - and `AdjudicationLog` refuses a rationale byte-identical to one already
 *    given for a structurally different packet.
 *
 * None of that makes a *bad* judgment impossible. It makes an *absent* one
 * impossible to disguise as a judgment.
 */
export interface JudgmentCaller {
  adjudicate(packet: AdjudicationPacket): Promise<JudgmentVerdict>;
}

/** A rationale shorter than this is not a reason, it is an assertion. */
export const MIN_RATIONALE_CHARS = 24;
/** A citation shorter than this could be matched by accident. */
export const MIN_CITATION_CHARS = 12;

function packetText(packet: AdjudicationPacket): string {
  return [
    packet.refutation.raw,
    ...packet.refutation.findings.map((f) => `${f.id} ${f.file}:${f.line} ${f.severity} ${f.scenario}`),
    packet.diffStat,
    ...packet.gateExitCodes.map((g) => `${g.gate}=${g.exitCode}`),
  ].join('\n');
}

/**
 * Validate a verdict against the packet it answers. Throws
 * `VacuousJudgmentError` — which escalates the ticket — rather than accepting a
 * verdict that does not demonstrate the packet was read.
 */
export function validateJudgmentVerdict(packet: AdjudicationPacket, verdict: JudgmentVerdict): void {
  if (verdict.abstained) {
    if (verdict.reason.trim().length < MIN_RATIONALE_CHARS) {
      throw new VacuousJudgmentError(
        `an abstention must say what could not be decided (at least ${MIN_RATIONALE_CHARS} characters)`,
      );
    }
    return;
  }

  const expected = packet.refutation.findings.map((f) => f.id);
  const got = verdict.decisions.map((d) => d.findingId);
  const expectedSet = new Set(expected);
  const gotSet = new Set(got);

  // A finding id is an *identity*. If two findings share one, "full coverage"
  // stops meaning what it says: one decision satisfies the count for both, and a
  // rationale written about the harmless finding silently disposes of the other.
  // That is the "Fixed. / Left open:" shape again, and it is worse here — the
  // finding that goes unjudged may be the one claiming the defect is still
  // alive, which is the input stop-the-line depends on. Refuse the packet.
  if (expectedSet.size !== expected.length || expected.some((id) => id.trim().length === 0)) {
    throw new VacuousJudgmentError(
      `the refutation's finding ids are not unique and non-empty [${expected.join(', ')}]; ` +
        `per-finding judgment is impossible when one id names two findings`,
    );
  }

  if (got.length !== gotSet.size) {
    throw new VacuousJudgmentError(`duplicate decisions for finding(s): ${got.join(', ')}`);
  }
  const missing = expected.filter((id) => !gotSet.has(id));
  const extra = got.filter((id) => !expectedSet.has(id));
  if (missing.length > 0 || extra.length > 0) {
    // Full coverage or abstain — the same rule the charter puts on multi-finding
    // tickets. A verdict that quietly skips a finding is "Fixed. / Left open:".
    throw new VacuousJudgmentError(
      `full coverage or abstain: ${missing.length} finding(s) undecided [${missing.join(', ')}]` +
        (extra.length > 0 ? `, ${extra.length} decision(s) for unknown finding(s) [${extra.join(', ')}]` : ''),
    );
  }

  const text = packetText(packet);
  const seenRationales = new Set<string>();
  for (const d of verdict.decisions) {
    const rationale = d.rationale.trim();
    if (rationale.length < MIN_RATIONALE_CHARS) {
      throw new VacuousJudgmentError(
        `decision on '${d.findingId}' has a ${rationale.length}-character rationale; ` +
          `at least ${MIN_RATIONALE_CHARS} are required`,
      );
    }
    if (seenRationales.has(rationale)) {
      throw new VacuousJudgmentError(
        `the same rationale was given for more than one finding — that is one blanket decision ` +
          `wearing N hats, not N judgments`,
      );
    }
    seenRationales.add(rationale);

    const cite = d.citedEvidence.trim();
    if (cite.length < MIN_CITATION_CHARS) {
      throw new VacuousJudgmentError(
        `decision on '${d.findingId}' cites ${cite.length} characters of the packet; ` +
          `at least ${MIN_CITATION_CHARS} are required`,
      );
    }
    if (!text.includes(cite)) {
      throw new VacuousJudgmentError(
        `decision on '${d.findingId}' cites text that does not appear in the packet: ${JSON.stringify(cite.slice(0, 60))}`,
      );
    }
  }
}

/** FNV-1a over the packet's stable serialisation. Identity, not security. */
function packetHash(packet: AdjudicationPacket): string {
  const json: JsonValue = {
    raw: packet.refutation.raw,
    findings: packet.refutation.findings.map((f) => ({
      id: f.id,
      file: f.file,
      line: f.line,
      severity: f.severity,
      scenario: f.scenario,
      claimsDefectAlive: f.claimsDefectAlive,
    })),
    diffStat: packet.diffStat,
    gates: packet.gateExitCodes.map((g) => ({ gate: g.gate, exitCode: g.exitCode })),
  };
  const s = stableStringify(json);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Cross-call anti-vacuity. A caller that is not reading packets produces the
 * same rationale for structurally different ones; that is the tell, and it is
 * cheap to detect.
 *
 * Known false-positive: a genuinely recurring defect class can honestly earn the
 * same sentence twice. The consequence is an escalation to a human, not a halt —
 * escalation is the cheap side of this trade, and "two different refutations got
 * a byte-identical rationale" is worth thirty seconds of a human's attention.
 */
export class AdjudicationLog {
  readonly #byRationale = new Map<string, string>();

  record(packet: AdjudicationPacket, verdict: JudgmentVerdict): void {
    if (verdict.abstained) return;
    const hash = packetHash(packet);
    for (const d of verdict.decisions) {
      const rationale = d.rationale.trim();
      const priorHash = this.#byRationale.get(rationale);
      if (priorHash !== undefined && priorHash !== hash) {
        throw new ConstantRationaleError(rationale);
      }
      this.#byRationale.set(rationale, hash);
    }
  }
}
