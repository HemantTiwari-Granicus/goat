import { IllegalTransitionError } from './errors.js';

/**
 * ARCHITECTURE §6 — the ticket state machine, as data.
 *
 *      INTAKE ──▶ CLUSTERED ──▶ COMPILING ──▶ BASELINING ──▶ FIXING ⇄ VERIFYING
 *                                   │              │             │        │
 *                                   │ no spec      │ baseline    │        │ all green
 *                                   ▼              │ PASSES      ▼        ▼
 *                               ESCALATED ◀────────┘         ESCALATED  REVIEWING (G8)
 *                                   ▲                (not reproducible)      │
 *                                   │                                        ▼
 *                                   └──────────── cap hit ───────────  PR_OPEN
 *                                                                           │
 *                                     human approves ──▶ MERGED ──▶ VERIFIED_CLOSED
 *                                     human rejects  ──▶ ESCALATED (+ label the failure mode)
 */
export const TICKET_STATES = [
  'INTAKE',
  'CLUSTERED',
  'COMPILING',
  'BASELINING',
  'FIXING',
  'VERIFYING',
  'REVIEWING',
  'PR_OPEN',
  'MERGED',
  'VERIFIED_CLOSED',
  'ESCALATED',
] as const;

export type TicketState = (typeof TICKET_STATES)[number];

/** States from which nothing further happens without a new ticket. */
export const TERMINAL_STATES: readonly TicketState[] = ['VERIFIED_CLOSED', 'ESCALATED'];

/**
 * States the *driver* cannot leave on its own: they wait on a human or on an
 * asynchronous external gate (TICKET-CALIBRATION §3b — QE tests days after the
 * merge). A headless `run()` stops here rather than spinning.
 */
export const AWAITING_HUMAN_STATES: readonly TicketState[] = ['PR_OPEN', 'MERGED'];

export function isTerminal(state: TicketState): boolean {
  return TERMINAL_STATES.includes(state);
}

export function isAwaitingHuman(state: TicketState): boolean {
  return AWAITING_HUMAN_STATES.includes(state);
}

/**
 * Every reason a ticket may change state. The trigger, not the destination, is
 * the API: a caller names *why*, and the table decides *where*. That makes an
 * arbitrary (from → to) jump unexpressible rather than merely discouraged.
 */
export const TRANSITION_TRIGGERS = [
  'intake-complete',
  'cluster-assigned',
  'spec-compiled',
  'no-spec',
  'baseline-fails',
  'baseline-passes',
  'baseline-inconclusive',
  'fix-attempted',
  'verify-failed',
  'verify-all-green',
  'partial-coverage',
  'verify-inconclusive',
  'iteration-cap-hit',
  'fix-call-cap-hit',
  'non-monotonic-progress',
  'admitted-gap',
  'budget-exhausted',
  'review-gate-failed',
  'refuter-finding-upheld',
  'review-abstained',
  'pr-authorized',
  'human-approves',
  'human-rejects',
  'pr-comment-rework',
  'pr-cap-hit',
  'qe-passes',
  'qe-fails-rework',
  'qe-cap-hit',
] as const;

export type TransitionTrigger = (typeof TRANSITION_TRIGGERS)[number];

export interface TransitionEdge {
  readonly from: TicketState;
  readonly trigger: TransitionTrigger;
  readonly to: TicketState;
  /** Where this edge comes from, so a reader can audit the table against the docs. */
  readonly source: string;
  /** Human-readable meaning, surfaced in checkpoints and escalations. */
  readonly meaning: string;
}

const A6 = 'ARCHITECTURE §6 diagram';
const A5 = 'ARCHITECTURE §5 (INCONCLUSIVE routes to a human, never to a retry)';
const A6E = 'ARCHITECTURE §6 enforced-by-the-orchestrator list';
const TC3A = 'TICKET-CALIBRATION §3a (PR comments re-enter the fix loop)';
const TC3B = 'TICKET-CALIBRATION §3b (QE rework re-enters the fix loop)';
const CP3 = 'CURSOR-PLAYBOOK §3 + cost-critique §3.8 (an upheld refuter finding is rework, not a merge)';
const NS9 = 'NORTH-STAR §9 (a PR is opened only on the user’s authorization)';
const CGAP =
  'cost-critique §2.3 + §3.4 (a could-not-verify entry is an abstention; the driver never grades one as acceptable)';

/**
 * The complete edge set. Edges NOT drawn in the §6 diagram are marked with their
 * own provenance — they are the two documented rework loops plus the three
 * post-G8 outcomes the diagram compresses into one arrow. Nothing here is
 * invented: every edge cites the document that requires it.
 */
export const TRANSITIONS: readonly TransitionEdge[] = [
  { from: 'INTAKE', trigger: 'intake-complete', to: 'CLUSTERED', source: A6, meaning: 'ticket ingested and classified' },
  { from: 'CLUSTERED', trigger: 'cluster-assigned', to: 'COMPILING', source: A6, meaning: 'grouped by target.componentPath' },
  { from: 'COMPILING', trigger: 'spec-compiled', to: 'BASELINING', source: A6, meaning: 'Gate 0 produced a frozen AssertionSpec' },
  { from: 'COMPILING', trigger: 'no-spec', to: 'ESCALATED', source: A6, meaning: 'Gate 0 refused — no template for this rule' },

  // BASELINING fails open. This is the edge that retires stale tickets for free.
  { from: 'BASELINING', trigger: 'baseline-fails', to: 'FIXING', source: A6, meaning: 'defect reproduced on this substrate — the only way into the fix loop' },
  { from: 'BASELINING', trigger: 'baseline-passes', to: 'ESCALATED', source: A6, meaning: 'NOT REPRODUCIBLE — stale ticket, already fixed, or wrong substrate. Never attempt a fix.' },
  { from: 'BASELINING', trigger: 'baseline-inconclusive', to: 'ESCALATED', source: A5, meaning: 'the oracle could not decide — routes to a human, never to a retry' },

  { from: 'FIXING', trigger: 'fix-attempted', to: 'VERIFYING', source: A6, meaning: 'a fix was authored; the oracle decides' },
  { from: 'FIXING', trigger: 'iteration-cap-hit', to: 'ESCALATED', source: A6E, meaning: 'iteration cap 3 reached' },
  { from: 'FIXING', trigger: 'fix-call-cap-hit', to: 'ESCALATED', source: A6E, meaning: 'configured fixer-call cap reached' },
  { from: 'FIXING', trigger: 'admitted-gap', to: 'ESCALATED', source: CGAP, meaning: 'the job listed something it could not verify — an abstention the driver refuses to grade' },
  { from: 'FIXING', trigger: 'budget-exhausted', to: 'ESCALATED', source: A6E, meaning: 'per-ticket budget cap reached' },

  { from: 'VERIFYING', trigger: 'verify-failed', to: 'FIXING', source: A6, meaning: 'still failing, and strictly fewer than last time' },
  { from: 'VERIFYING', trigger: 'partial-coverage', to: 'ESCALATED', source: 'M1 acceptance contract / draft PR review step 2', meaning: 'narrow assertions pass but required acceptance outcomes remain unresolved' },
  { from: 'VERIFYING', trigger: 'verify-all-green', to: 'REVIEWING', source: A6, meaning: 'all target assertions pass and no regression' },
  { from: 'VERIFYING', trigger: 'verify-inconclusive', to: 'ESCALATED', source: A5, meaning: 'the oracle could not decide — never burns an iteration' },
  { from: 'VERIFYING', trigger: 'iteration-cap-hit', to: 'ESCALATED', source: A6E, meaning: 'iteration cap 3 reached' },
  { from: 'VERIFYING', trigger: 'non-monotonic-progress', to: 'ESCALATED', source: A6E, meaning: '|failing| did not strictly decrease — the loop is not converging' },
  { from: 'VERIFYING', trigger: 'budget-exhausted', to: 'ESCALATED', source: A6E, meaning: 'per-ticket budget cap reached' },

  // There is deliberately no "G8 was clean" edge. A clean review leaves the
  // ticket parked in REVIEWING with the outcome `awaiting-pr-authorization`;
  // `pr-authorized` is the only edge out, and only a human can supply it.
  { from: 'REVIEWING', trigger: 'pr-authorized', to: 'PR_OPEN', source: NS9, meaning: 'a human authorized the PR; only then does publication run' },
  { from: 'REVIEWING', trigger: 'review-gate-failed', to: 'FIXING', source: CP3, meaning: 'a gate exited non-zero — rework, not a merge' },
  { from: 'REVIEWING', trigger: 'refuter-finding-upheld', to: 'FIXING', source: CP3, meaning: 'adjudication upheld a refuter finding — rework' },
  { from: 'REVIEWING', trigger: 'review-abstained', to: 'ESCALATED', source: CP3, meaning: 'adjudication abstained — a human decides' },
  { from: 'REVIEWING', trigger: 'iteration-cap-hit', to: 'ESCALATED', source: A6E, meaning: 'iteration cap 3 reached before review converged' },
  { from: 'REVIEWING', trigger: 'budget-exhausted', to: 'ESCALATED', source: A6E, meaning: 'per-ticket budget cap reached' },

  { from: 'PR_OPEN', trigger: 'human-approves', to: 'MERGED', source: A6, meaning: 'a human approved and merged' },
  { from: 'PR_OPEN', trigger: 'human-rejects', to: 'ESCALATED', source: A6, meaning: 'a human rejected — recorded with a failure-mode label' },
  { from: 'PR_OPEN', trigger: 'pr-comment-rework', to: 'FIXING', source: TC3A, meaning: 'a review comment re-enters the fix loop on the same branch' },
  // Deliberately NOT `human-rejects`. That edge is ARCHITECTURE §6's and demands
  // a failure-mode label, whose table §6 makes the input to prompt and
  // pattern-library work; a spent cap is the bot giving up on its own budget, not
  // a human's verdict, and filing it under one would poison that table with rows
  // no human wrote. The trigger names *why*, so a distinct why gets a distinct edge.
  { from: 'PR_OPEN', trigger: 'pr-cap-hit', to: 'ESCALATED', source: TC3A, meaning: '2 PR-comment rework rounds spent — escalate honestly on the PR instead of thrashing' },

  { from: 'MERGED', trigger: 'qe-passes', to: 'VERIFIED_CLOSED', source: TC3B, meaning: 'QE passed at the testing gate — the ledger row finalizes here' },
  { from: 'MERGED', trigger: 'qe-fails-rework', to: 'FIXING', source: TC3B, meaning: 'QE failed — rework lands as a follow-up PR' },
  { from: 'MERGED', trigger: 'qe-cap-hit', to: 'ESCALATED', source: TC3B, meaning: '2 QE cycles spent — honest escalation with the full history' },

  // Escalation on budget is reachable from every pre-fix state too: the triage
  // and compile stages make model calls of their own.
  { from: 'INTAKE', trigger: 'budget-exhausted', to: 'ESCALATED', source: A6E, meaning: 'per-ticket budget cap reached' },
  { from: 'CLUSTERED', trigger: 'budget-exhausted', to: 'ESCALATED', source: A6E, meaning: 'per-ticket budget cap reached' },
  { from: 'COMPILING', trigger: 'budget-exhausted', to: 'ESCALATED', source: A6E, meaning: 'per-ticket budget cap reached' },
  { from: 'BASELINING', trigger: 'budget-exhausted', to: 'ESCALATED', source: A6E, meaning: 'per-ticket budget cap reached' },
];

const EDGE_INDEX: ReadonlyMap<string, TransitionEdge> = new Map(
  TRANSITIONS.map((e) => [`${e.from} ${e.trigger}`, e] as const),
);

export function legalTriggersFrom(state: TicketState): readonly TransitionTrigger[] {
  return TRANSITIONS.filter((e) => e.from === state).map((e) => e.trigger);
}

/**
 * The only way to change a ticket's state. An unlisted (state, trigger) pair
 * throws — it is never a silent no-op, because a headless driver that silently
 * stayed put would look identical to one that progressed.
 */
export function transition(from: TicketState, trigger: TransitionTrigger): TransitionEdge {
  const edge = EDGE_INDEX.get(`${from} ${trigger}`);
  if (edge === undefined) {
    throw new IllegalTransitionError(from, trigger, legalTriggersFrom(from));
  }
  return edge;
}

/** Derived from the table; there is no second source of truth. */
export function isLegalTransition(from: TicketState, to: TicketState): boolean {
  return TRANSITIONS.some((e) => e.from === from && e.to === to);
}
