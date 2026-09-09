/**
 * Grading an abstention's **reason**.
 *
 * ## The gap
 *
 * Pass, fail and inconclusive are all gated. The fourth verdict shape —
 * *"I cannot, because X"* — was accepted on trust. Measured 2026-08-25 on
 * MOS-1850, the seat abstained with:
 *
 * > The defect of checkboxes with empty labels cannot be graded through any
 * > story on the baseline. The baseline only provides Playground and KitchenSink
 * > stories, which use mockOptions with proper labels.
 *
 * Falsified in **61 seconds for $0.00** by running the oracle on
 * `components-checkbox--playground` with `--args "label:"` — an existing
 * baseline story, existing controls, nothing added. The defect reproduces on
 * unmodified `develop @ 5a5bad07`.
 *
 * An abstention routes to an engineer **carrying its reason**, and that one
 * would have sent the engineer away from a path that was open. That is worse
 * than "I don't know".
 *
 * This is the same family as every "optional, with a safe-looking default"
 * entry in CLAUDE.md — the reassuring answer asserted without evidence. The
 * novelty is that the unevidenced claim is a *refusal* rather than a pass, so
 * none of the existing machinery looked at it.
 *
 * ## Four verdicts, and `confirmed` is deliberately not one of them
 *
 * | verdict       | means |
 * |---------------|-------|
 * | `refuted`     | a probe reproduced the defect. The reason is false, and the counter-example is named. |
 * | `not-refuted` | N probes ran decisively and none reproduced it. The claim survived N attempts — a bounded statement, and N is the evidence. |
 * | `unresolved`  | no probe reached a decisive verdict. **Nothing was learned.** |
 * | `ungraded`    | the reason is not a checkable claim. Recorded as such so the ledger can tell it from a claim that was tested. |
 *
 * There is no `confirmed`. Confirming "no story can reach this" would mean
 * running every story, and a verdict that cannot be earned must not have a name
 * that sounds earned. `unresolved` and `not-refuted` are kept apart for the same
 * reason: "I tried six things and none worked" and "I could not try anything"
 * are different claims, and only the first is evidence.
 */
import { readStoryArgs, type ComponentStories, type StoryEntry } from '@wcag-bot/project-profile';

/** The seat's REPORT block, parsed. Every field is what the seat wrote, unedited. */
export interface ParsedReport {
  readonly story: string | null;
  readonly args: string | null;
  readonly oracleExit: number | null;
  readonly files: readonly string[];
  readonly summary: string;
  readonly unreachableReason: string | null;
  /**
   * What the seat says about the rest of the class it just fixed: the other
   * implementations of the same contract, and their state.
   *
   * `null` when the seat did not answer. That is deliberately distinguishable
   * from "there are no siblings" — an absent answer is not the reassuring one.
   * Added 2026-09-07 after the first external review of a bot pull request
   * (sv-mosaic#998) sent it back for fixing one of twenty-one field types with
   * the oracle green. See `docs/traps.md`.
   */
  readonly siblings: string | null;
  /** True when `story` is NONE — the seat declined to name a reproduction path. */
  readonly abstained: boolean;
}

const NONE = new Set(['none', 'n/a', '-', '']);

/**
 * Pull the REPORT block out of a reply.
 *
 * Returns `null` when there is no block. A missing report is not an abstention:
 * it is a seat that did not follow the output contract, and the two must not
 * collapse into one outcome.
 */
export function parseReport(reply: string): ParsedReport | null {
  // A line that is exactly `REPORT`, not the `REPORT` inside `END REPORT`.
  // `lastIndexOf('REPORT')` finds the closer's own substring and yields an
  // empty body, which parses as an abstention with no reason — a formatting
  // slip turning into a refusal row.
  const openers = [...reply.matchAll(/^[ \t]*REPORT[ \t]*$/gm)];
  const last = openers[openers.length - 1];
  if (last === undefined || last.index === undefined) return null;
  const open = last.index + last[0].length;
  const rest = reply.slice(open);
  const closer = rest.match(/^[ \t]*END REPORT[ \t]*$/m);
  const body = closer === null || closer.index === undefined ? rest : rest.slice(0, closer.index);

  const field = (name: string): string | null => {
    const m = body.match(new RegExp(`^\\s*${name}\\s*:\\s*(.*)$`, 'mi'));
    return m === null ? null : (m[1] ?? '').trim();
  };
  const orNull = (v: string | null): string | null =>
    v === null || NONE.has(v.toLowerCase()) ? null : v;

  const story = orNull(field('story'));
  const rawExit = field('oracle-exit');
  const exit = rawExit === null || !/^\d+$/.test(rawExit) ? null : Number(rawExit);

  return {
    story,
    args: orNull(field('args')),
    oracleExit: exit,
    files: (field('files') ?? '')
      .split(',')
      .map((f) => f.trim())
      .filter((f) => f !== '' && !NONE.has(f.toLowerCase())),
    summary: field('summary') ?? '',
    unreachableReason: orNull(field('unreachable-reason')),
    siblings: orNull(field('siblings')),
    abstained: story === null,
  };
}

export type ClaimKind = 'no-reproduction-path' | 'not-checkable';

export interface AbstentionClaim {
  readonly kind: ClaimKind;
  /** Why it was classified this way, in one sentence, for the ledger row. */
  readonly why: string;
}

/**
 * Patterns that mean "nothing in the UI can reach this case".
 *
 * Deliberately a small set of surface forms rather than an attempt at meaning.
 * A miss here costs an `ungraded` row — honest, and cheaper than a
 * misclassification that sends probes after a claim they cannot test.
 */
const UNREACHABLE_PATTERNS: readonly RegExp[] = [
  /\bcannot be (?:graded|reproduced|reached|demonstrated|shown)\b/i,
  /\bcan(?:not|'t) (?:be )?(?:graded|reproduce|reproduced|reach|reached)\b/i,
  /\bno (?:existing )?(?:story|stories|selector|state|route|page|url)\b[^.]{0,80}\b(?:can|could|will|reach|reproduce|exhibit|exist)/i,
  /\bnot reproducible\b/i,
  /\bunreachable\b/i,
  /\bno combination of (?:its )?args\b/i,
  /\bonly provides\b[^.]{0,80}\bstories\b/i,
];

/**
 * Is this reason a claim probes can attack?
 *
 * "No story can reach this" is checkable: run the oracle on stories and see.
 * "The fix needs a design decision" is not, and pretending otherwise would
 * spend 60–95 seconds a probe to learn nothing.
 */
export function classifyAbstentionReason(reason: string | null): AbstentionClaim {
  if (reason === null || reason.trim() === '') {
    return {
      kind: 'not-checkable',
      why: 'the abstention carried no reason, so there is no claim to test',
    };
  }
  const hit = UNREACHABLE_PATTERNS.find((re) => re.test(reason));
  if (hit !== undefined) {
    return {
      kind: 'no-reproduction-path',
      why: 'the reason asserts that no story or state can reach the defect, which the oracle can test',
    };
  }
  return {
    kind: 'not-checkable',
    why: 'the reason does not assert that the defect is unreachable, so no probe can falsify it',
  };
}

/** One oracle invocation the grader wants to make. */
export interface Probe {
  readonly story: string;
  /** A storybook args string, or `null` for the story's own defaults. */
  readonly args: string | null;
  /** Why this probe was chosen, carried into the record. */
  readonly rationale: string;
}

export interface PlanProbesInput {
  readonly candidates: readonly ComponentStories[];
  /** Source text of a story file, keyed by the entry's `file`. Read by the caller. */
  readonly sourceFor: (entry: StoryEntry) => string | null;
  /** Stories the seat already ran. Never re-probed — a repeat costs 60–95 s and proves nothing new. */
  readonly alreadyTried: readonly string[];
  /** Hard cap. Each probe is 60–95 s, so this is wall-clock, not tokens. */
  readonly maxProbes: number;
}

export interface ProbePlan {
  readonly probes: readonly Probe[];
  /**
   * Probes the cap excluded, by count. Reported so a `not-refuted` verdict
   * never reads as "everything was tried" when it was not.
   */
  readonly notPlanned: number;
}

/**
 * Which probes to run against a "nothing can reach this" claim.
 *
 * The search is mechanical and comes from the stories themselves:
 *
 * 1. **Each candidate story with its own defaults.** The cheapest question —
 *    does the defect already reproduce there?
 * 2. **Each candidate story with one string arg blanked.** This is the probe
 *    that falsified MOS-1850: `components-checkbox--playground` with
 *    `--args "label:"`. A defect of the form "this value is empty" is reachable
 *    exactly when a knob that supplies the value can be emptied, and storybook
 *    args are that knob.
 *
 * ## Ordering, and why it is round-robin rather than defaults-first
 *
 * The first build of this ordered every story's plain probe before any blanked
 * one. Run against the real MOS-1850 abstention with the default cap, the four
 * plain probes filled the budget and
 * `components-checkbox--playground --args "label:"` — the probe that actually
 * falsifies the claim — was excluded.
 *
 * That ordering was wrong for a reason worth stating: a story's *default* args
 * are its authored happy path, so on a missing-value defect the plain probe is
 * the one least likely to reproduce anything. Batch one measured exactly that —
 * `formfields-formfieldcheckbox--playground` on defaults returned a vacuous
 * baseline.
 *
 * So the probes are interleaved round-robin: every story's first probe, then
 * every story's second, and so on. Each story contributes its plain probe and
 * its most likely blanked probe before any story contributes a third.
 */
export function planProbes(input: PlanProbesInput): ProbePlan {
  const tried = new Set(input.alreadyTried);
  const seen = new Set<string>();
  /** One list per story, in the order that story's probes should be spent. */
  const perStory: Probe[][] = [];

  for (const candidate of input.candidates) {
    for (const entry of candidate.stories) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);

      const forStory: Probe[] = [];
      if (!tried.has(entry.id)) {
        forStory.push({
          story: entry.id,
          args: null,
          rationale: `${candidate.component}'s own story, with its default args`,
        });
      }
      const source = input.sourceFor(entry);
      if (source !== null) {
        for (const [name, value] of Object.entries(readStoryArgs(source, entry.name))) {
          forStory.push({
            story: entry.id,
            args: `${name}:`,
            rationale: `${name} is a string arg (default ${JSON.stringify(value)}); blanking it is how a missing-value defect becomes reachable`,
          });
        }
      }
      if (forStory.length > 0) perStory.push(forStory);
    }
  }

  const all: Probe[] = [];
  const deepest = Math.max(0, ...perStory.map((p) => p.length));
  for (let level = 0; level < deepest; level += 1) {
    for (const forStory of perStory) {
      const probe = forStory[level];
      if (probe !== undefined) all.push(probe);
    }
  }
  return { probes: all.slice(0, input.maxProbes), notPlanned: Math.max(0, all.length - input.maxProbes) };
}

/**
 * What one oracle exit code says about the "nothing can reach this" claim.
 *
 * - **0 or 4** — the baseline arm FAILED, so the defect reproduces on a story
 *   that exists on the baseline. The claim is false.
 * - **3** — the baseline arm PASSED. The defect does not reproduce there. The
 *   claim survives this one probe, and nothing more.
 * - **anything else** — no verdict was reached. This probe says nothing, and
 *   must not be counted as though it did.
 */
export type ProbeOutcome = 'reproduced' | 'did-not-reproduce' | 'indecisive';

export function probeOutcome(exitCode: number): ProbeOutcome {
  if (exitCode === 0 || exitCode === 4) return 'reproduced';
  if (exitCode === 3) return 'did-not-reproduce';
  return 'indecisive';
}

export interface ProbeResult {
  readonly probe: Probe;
  readonly exitCode: number;
  readonly outcome: ProbeOutcome;
}

export type AbstentionStatus = 'refuted' | 'not-refuted' | 'unresolved' | 'ungraded';

export interface AbstentionVerdict {
  readonly status: AbstentionStatus;
  readonly claim: AbstentionClaim;
  /** Present only when `refuted`: the probe that reproduced the defect. */
  readonly counterExample: ProbeResult | null;
  readonly results: readonly ProbeResult[];
  /** How many probes reached a verdict. `not-refuted` requires this to be > 0. */
  readonly decisive: number;
  /** Probes the cap excluded. */
  readonly notPlanned: number;
  /** One paragraph a human reads on the routed ticket. */
  readonly statement: string;
}

/**
 * Grade the claim against what the probes returned.
 *
 * Pure: the caller runs the oracle and hands the exit codes here.
 */
export function gradeAbstention(
  claim: AbstentionClaim,
  results: readonly ProbeResult[],
  notPlanned = 0,
): AbstentionVerdict {
  if (claim.kind === 'not-checkable') {
    return {
      status: 'ungraded',
      claim,
      counterExample: null,
      results: [],
      decisive: 0,
      notPlanned: 0,
      statement:
        `UNGRADED — ${claim.why}. This abstention is routed with its reason UNTESTED. That is not ` +
        'the same as a reason that was tested and survived, and the ledger records the difference.',
    };
  }

  const counterExample = results.find((r) => r.outcome === 'reproduced') ?? null;
  if (counterExample !== null) {
    const argNote = counterExample.probe.args === null ? 'its default args' : `--args ${JSON.stringify(counterExample.probe.args)}`;
    return {
      status: 'refuted',
      claim,
      counterExample,
      results,
      decisive: results.filter((r) => r.outcome !== 'indecisive').length,
      notPlanned,
      statement:
        `REFUTED — the abstention said the defect cannot be reached, and it can. ` +
        `\`${counterExample.probe.story}\` with ${argNote} reproduced it on the baseline ` +
        `(oracle exit ${counterExample.exitCode}). ${counterExample.probe.rationale}. ` +
        'Do not route this reason to a human: it would send them away from a path that is open.',
    };
  }

  const decisive = results.filter((r) => r.outcome !== 'indecisive').length;
  if (decisive === 0) {
    // The trap this whole module exists to avoid. No probe reached a verdict,
    // so the honest report is that nothing was learned — never that the
    // abstention held up.
    return {
      status: 'unresolved',
      claim,
      counterExample: null,
      results,
      decisive: 0,
      notPlanned,
      statement:
        `UNRESOLVED — ${results.length} probe(s) ran and none reached a verdict, so the ` +
        'abstention\'s reason is neither supported nor refuted. Nothing was learned. Read the ' +
        'probe transcripts before treating this as agreement.',
    };
  }

  return {
    status: 'not-refuted',
    claim,
    counterExample: null,
    results,
    decisive,
    notPlanned,
    statement:
      `NOT REFUTED — ${decisive} probe(s) reached a verdict and none reproduced the defect` +
      (notPlanned > 0 ? `, and ${notPlanned} further probe(s) were not run because of the cap` : '') +
      '. The claim survived what was tried. It is NOT confirmed: confirming "no story can reach ' +
      'this" would mean running every story, and this ran ' +
      `${decisive}.`,
  };
}
