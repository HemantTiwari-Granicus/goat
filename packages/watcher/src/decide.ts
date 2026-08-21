import type { TicketState } from '@wcag-bot/driver';
import { isKnownDirective, isUnknownDirective, parseDirectives } from './directive.js';
import type { Observation, ObservationSignal, SurfaceSnapshot } from './observation.js';

/**
 * Snapshots in, one decision out. Pure: no clock, no filesystem, no driver.
 *
 * This is the file that decides whether a human's comment re-opens a run, closes
 * a ticket, or halts the campaign. It is written to be read, not to be short.
 */

/** What the watcher decided about everything it can currently see. */
export type DecisionKind =
  /** NORTH-STAR rule 4. Halts the campaign. Outranks every other reading. */
  | 'stop-the-line'
  /** A rework round at whichever gate the ticket is sitting at (§3a or §3b). */
  | 'rework'
  /** The gate the ticket is sitting at was passed. */
  | 'accept'
  /** A human rejected, with the failure-mode label ARCHITECTURE §6 requires. */
  | 'reject'
  /** Something is unreadable or out of order. The ticket stops until a human says what it means. */
  | 'park'
  /** Nothing new, or nothing new that moves this gate. */
  | 'idle';

export interface Decision {
  readonly kind: DecisionKind;
  /** Why, in one line, for the journal and for the human review queue. */
  readonly reason: string;
  /** The observations this decision consumes. Marked seen only once it is applied. */
  readonly observationIds: readonly string[];
  /** Set for `reject` only. */
  readonly label: string | null;
  /** The comment bodies behind the decision, verbatim — the §4 lesson-candidate text. */
  readonly evidence: readonly string[];
}

/**
 * Which ticket states a signal is allowed to speak for.
 *
 * **Each surface decides only its own gate.** The PR thread governs the §3a gate
 * (`PR_OPEN`); the Jira ticket governs the §3b gate (`MERGED`). A QE verdict seen
 * while the ticket is still at `PR_OPEN` is not evidence that the merge happened,
 * so the watcher does not act on it and does not mark it seen — it is *deferred*
 * until the ticket reaches the gate it speaks for. NORTH-STAR §2 counts *QE
 * first-try pass at the §3b gate*, so a state the watcher invented on the way
 * there would be an invented row in the number the whole contract rests on.
 */
export const SIGNAL_ROUTES: Readonly<Record<ObservationSignal, readonly TicketState[]>> = {
  'pr-changes-requested': ['PR_OPEN'],
  /**
   * Routable, but it moves nothing on its own — see `decide`'s step 5. An
   * approved PR is not a merged PR, and `human-approves` is the edge whose
   * meaning the transition table gives as "a human approved **and merged**".
   */
  'pr-approved': ['PR_OPEN'],
  'pr-merged': ['PR_OPEN'],
  'pr-closed-unmerged': ['PR_OPEN'],
  'ticket-moved-to-rework': ['MERGED'],
  'ticket-closed-passed': ['MERGED'],
  /**
   * A false pass is "the verifier said pass and a human found the defect alive".
   * Before `PR_OPEN` the verifier has made no claim to a human, so a defect
   * report there is an ordinary finding on work in progress, not an incident.
   */
  'defect-alive': ['PR_OPEN', 'MERGED'],
  /** Chatter is chatter in every state; it never routes anywhere. */
  'no-action': [],
};

/**
 * Signals that *explain* the undirected prose sitting beside them.
 *
 * A `CHANGES_REQUESTED` review already routes its whole thread into the fix loop,
 * so the comments on it are the rework input rather than a separate question.
 *
 * **Approval is deliberately absent, and that asymmetry is this file's safety
 * property**: a PR approved with an unread comment on it is not an approval the
 * watcher may act on. Were `pr-approved` an explanation, a reviewer who clicked
 * Approve while writing "the button still doesn't announce" would have handed
 * the bot a merge with the defect report buried under it — a false pass produced
 * by the component whose job is to catch them.
 */
const EXPLAINS_PROSE: ReadonlySet<ObservationSignal> = new Set<ObservationSignal>([
  'pr-changes-requested',
  'ticket-moved-to-rework',
  'pr-closed-unmerged',
]);

export interface DecideInput {
  readonly state: TicketState;
  readonly snapshots: readonly SurfaceSnapshot[];
  /** Observation ids already folded into an applied decision. */
  readonly seen: ReadonlySet<string>;
  /** Digest recorded for each seen observation, so an edit to an applied comment is detected. */
  readonly seenDigests: ReadonlyMap<string, string>;
  /**
   * Author names whose comments are the bot's own and never park a ticket.
   *
   * An empty set excludes nobody, which parks *more* — the safe direction, and
   * the only reason this field is allowed a default at all. A default that
   * excluded an author would be a default that could silence a human.
   */
  readonly botIdentities: ReadonlySet<string>;
}

/**
 * Why an observation could not be read.
 *
 * The two are handled at different precedences, which is why they are separate
 * values rather than one boolean. `directive` means a human typed the
 * `wcag-bot:` prefix and got the rest wrong — that could have been
 * `defect-alive`, so it parks ahead of everything except an edit. `prose` means
 * an ordinary comment with nothing structural on it, which a rework signal
 * beside it is allowed to explain.
 */
type UnreadableKind = 'directive' | 'prose';

/** An observation paired with what the watcher managed to read out of it. */
interface Read {
  readonly obs: Observation;
  /** The signal in force: the directive's, or the surface's own, or none. */
  readonly signal: ObservationSignal | 'reject' | null;
  readonly label: string | null;
  readonly unreadable: { readonly kind: UnreadableKind; readonly why: string } | null;
}

function readOne(obs: Observation, botIdentities: ReadonlySet<string>): Read {
  const directives = parseDirectives(obs.body);

  const unknown = directives.find(isUnknownDirective);
  if (unknown !== undefined) {
    return {
      obs,
      signal: null,
      label: null,
      unreadable: { kind: 'directive', why: `unrecognised directive ${JSON.stringify(unknown.raw)}` },
    };
  }

  // Every directive is known past the early return above; `isKnownDirective` is
  // the narrowing form of the same check, so the type below is earned rather
  // than asserted.
  const known = directives.filter(isKnownDirective);

  // Two different verbs in one body. Refused rather than resolved by order or by
  // precedence: the author wrote both, so which one they meant is a question for
  // them. Resolving it here would let `no-action` above `defect-alive` silence a
  // stop-the-line report, and `defect-alive` above `no-action` halt a campaign
  // over a quoted example.
  const distinct = new Set(known.map((d) => d.signal));
  if (distinct.size > 1) {
    return {
      obs,
      signal: null,
      label: null,
      unreadable: {
        kind: 'directive',
        why: `carries ${distinct.size} different directives (${[...distinct].sort().join(', ')})`,
      },
    };
  }

  const directive = known[0];
  if (directive !== undefined) {
    return { obs, signal: directive.signal, label: directive.label, unreadable: null };
  }

  // No directive. The surface's own structural signal stands, if it has one.
  if (obs.signal !== null) return { obs, signal: obs.signal, label: null, unreadable: null };

  // Nothing structural and nothing typed. The bot's own comments are chatter by
  // construction; anyone else's prose is a comment the watcher cannot read.
  if (botIdentities.has(obs.author)) return { obs, signal: 'no-action', label: null, unreadable: null };
  return {
    obs,
    signal: null,
    label: null,
    unreadable: { kind: 'prose', why: 'prose with no directive and no platform signal' },
  };
}

function excerpt(body: string, max = 200): string {
  const oneLine = body.replace(/\s+/g, ' ').trim();
  return oneLine.length <= max ? oneLine : `${oneLine.slice(0, max - 1)}…`;
}

function park(reason: string, reads: readonly Read[]): Decision {
  return {
    kind: 'park',
    reason,
    observationIds: reads.map((r) => r.obs.id),
    label: null,
    evidence: reads.map((r) => r.obs.body),
  };
}

function describe(reads: readonly Read[]): string {
  return reads.map((r) => `${r.obs.id} (${r.unreadable?.why ?? 'unreadable'}): ${excerpt(r.obs.body)}`).join(' · ');
}

function gateName(state: TicketState): string {
  return state === 'MERGED' ? 'QE testing' : 'PR review';
}

/**
 * Decide what the current external state means for a ticket in `state`.
 *
 * Precedence, highest first — and the order is the argument:
 *
 *  1. **A comment edited after the watcher acted on it.** Parks. It is neither
 *     the observation that was applied nor a new one, and both tidy answers are
 *     wrong: re-firing it can burn a rework round on a typo fix, and ignoring it
 *     can drop a human's correction of what they first wrote.
 *  2. **A directive the watcher could not parse.** Parks. Someone typed the
 *     prefix on purpose, so the verb they meant might have been `defect-alive`,
 *     and nothing below may run while that is unresolved.
 *  3. **`defect-alive`.** Halts the campaign. It outranks an approval and a merge
 *     on purpose: a human seeing the defect alive is not a claim to be weighed
 *     against the other signals, it is the measurement the verifier got wrong.
 *  4. **Rework, then rejection.** These route their whole thread into the fix
 *     loop, so the undirected prose beside them is input rather than a question.
 *  5. **Prose nothing explained.** Parks — and this sits ABOVE acceptance, which
 *     is the asymmetry described on `EXPLAINS_PROSE`.
 *  6. **Acceptance.** Reached only when everything visible was readable.
 *  7. **Idle.**
 *
 * A read belonging to the *other* gate is deferred at every step: never acted
 * on, and never marked seen.
 */
export function decide(input: DecideInput): Decision {
  const all = input.snapshots.flatMap((s) => s.observations);

  // 1. Edits to observations already applied.
  const edited = all.filter((o) => {
    const priorDigest = input.seenDigests.get(o.id);
    return priorDigest !== undefined && priorDigest !== o.digest;
  });
  if (edited.length > 0) {
    return park(
      `${edited.length} comment(s) changed after the watcher acted on them: ` +
        `${edited.map((o) => o.id).sort().join(', ')}. ` +
        `An edited comment is neither the one that was applied nor a new one.`,
      edited.map((obs) => ({
        obs,
        signal: null,
        label: null,
        unreadable: { kind: 'prose' as const, why: 'edited after apply' },
      })),
    );
  }

  const fresh = all.filter((o) => !input.seen.has(o.id));
  if (fresh.length === 0) {
    return { kind: 'idle', reason: 'nothing new on any surface', observationIds: [], label: null, evidence: [] };
  }

  const reads = fresh.map((o) => readOne(o, input.botIdentities));
  const routable = (r: Read, signal: ObservationSignal): boolean =>
    r.signal === signal && SIGNAL_ROUTES[signal].includes(input.state);

  /**
   * Does this read speak for a gate the ticket has not reached?
   *
   * Such a read is neither acted on nor consumed. Consuming it would mark it
   * seen, and a decision at one gate would silently eat the signal the *other*
   * gate is waiting for: a Jira "Closed" already visible while the PR is open
   * would be swallowed by the PR-review decision, and the ticket would then sit
   * at MERGED forever with its QE pass already spent. Left unconsumed, it simply
   * waits, and fires on the first poll after the merge is observed.
   */
  const deferred = (r: Read): boolean =>
    r.signal !== null &&
    r.signal !== 'reject' &&
    SIGNAL_ROUTES[r.signal].length > 0 &&
    !SIGNAL_ROUTES[r.signal].includes(input.state);

  /** Everything this poll is entitled to mark seen. */
  const consumable = reads.filter((r) => !deferred(r));

  // 2. A directive nobody can parse.
  const badDirectives = reads.filter((r) => r.unreadable?.kind === 'directive');
  if (badDirectives.length > 0) {
    return park(`${badDirectives.length} directive(s) the watcher cannot parse: ${describe(badDirectives)}`, badDirectives);
  }

  // 3. Stop the line.
  const alive = reads.filter((r) => r.signal === 'defect-alive');
  const aliveHere = alive.filter((r) => routable(r, 'defect-alive'));
  if (aliveHere.length > 0) {
    return {
      kind: 'stop-the-line',
      reason:
        `a human reported the defect still alive after the verifier passed it ` +
        `(${aliveHere.map((r) => r.obs.id).join(', ')})`,
      observationIds: aliveHere.map((r) => r.obs.id),
      label: null,
      evidence: aliveHere.map((r) => r.obs.body),
    };
  }
  // A defect-alive report from a state that has made no claim to a human is not
  // an incident, but it is not nothing either. It parks.
  if (alive.length > 0) {
    return park(`defect-alive reported from ${input.state}, where the verifier has claimed no pass to a human`, alive);
  }

  // 4. Rework and rejection, which carry the thread's prose with them.
  const rework = reads.filter((r) => routable(r, 'pr-changes-requested') || routable(r, 'ticket-moved-to-rework'));
  if (rework.length > 0) {
    return {
      kind: 'rework',
      reason: `${rework.map((r) => r.obs.id).join(', ')} requests changes at the ${gateName(input.state)} gate`,
      observationIds: consumable.map((r) => r.obs.id),
      label: null,
      evidence: consumable.map((r) => r.obs.body),
    };
  }

  const rejected = reads.filter((r) => r.signal === 'reject' || routable(r, 'pr-closed-unmerged'));
  const firstRejection = rejected[0];
  if (firstRejection !== undefined) {
    // `pr-closed-unmerged` is a platform fact with no label attached, so the
    // watcher supplies the only label it can defend: what actually happened.
    const label = firstRejection.label ?? (firstRejection.signal === 'pr-closed-unmerged' ? 'pr-closed-without-merge' : null);
    if (label === null) {
      return park('a rejection arrived without the failure-mode label ARCHITECTURE §6 requires', rejected);
    }
    return {
      kind: 'reject',
      reason: `${firstRejection.obs.id} rejected the submission`,
      observationIds: consumable.map((r) => r.obs.id),
      label,
      evidence: consumable.map((r) => r.obs.body),
    };
  }

  // 5. Prose nothing explained. Above acceptance, deliberately.
  const explained = reads.some((r) => r.signal !== null && EXPLAINS_PROSE.has(r.signal as ObservationSignal));
  const proseUnreadable = reads.filter((r) => r.unreadable?.kind === 'prose');
  if (proseUnreadable.length > 0 && !explained) {
    return park(`${proseUnreadable.length} comment(s) the watcher cannot read: ${describe(proseUnreadable)}`, proseUnreadable);
  }

  // 6. Acceptance. Every fresh observation was readable to get here.
  const accepting = reads.filter((r) => routable(r, 'pr-merged') || routable(r, 'ticket-closed-passed'));
  if (accepting.length > 0) {
    return {
      kind: 'accept',
      reason: `${accepting.map((r) => r.obs.id).join(', ')} passed the ${gateName(input.state)} gate`,
      observationIds: consumable.map((r) => r.obs.id),
      label: null,
      evidence: accepting.map((r) => r.obs.body),
    };
  }

  // 7. Readable, but nothing that moves this gate: an approval with no merge
  //    yet, chatter, or a signal belonging to a gate this ticket has not
  //    reached. Recorded as seen so it is not re-read on every poll.
  return {
    kind: 'idle',
    reason: `${reads.length} new observation(s), none of which move a ticket in ${input.state}`,
    observationIds: consumable.map((r) => r.obs.id),
    label: null,
    evidence: [],
  };
}
