import { describe, expect, it } from 'vitest';
import { decide, SIGNAL_ROUTES, type DecideInput } from '../src/decide.js';
import { OBSERVATION_SURFACES, type ObservationSignal } from '../src/observation.js';
import { obs, snapshot } from './fixtures.js';

/**
 * The decision table, exercised at the precedences that matter.
 *
 * Every test here is a case where a plausible simpler implementation gets the
 * wrong answer, and the comment says which one.
 */

function input(partial: Partial<DecideInput> & Pick<DecideInput, 'state' | 'snapshots'>): DecideInput {
  return {
    seen: new Set(),
    seenDigests: new Map(),
    botIdentities: new Set(),
    ...partial,
  };
}

describe('decide — the approval asymmetry', () => {
  it('does NOT accept a merged PR that carries an unread comment', () => {
    // The defect this prevents: a reviewer clicks Approve/merge while typing
    // "the button still doesn't announce". A watcher that let an approving
    // signal explain the prose beside it would merge and bury the defect report
    // — a false pass manufactured by the component meant to catch them.
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [
          snapshot('pr', [
            obs({ id: 'pr:1#merged', signal: 'pr-merged', body: 'merged' }),
            obs({ id: 'pr:comment/9', body: 'the button still does not announce its state' }),
          ]),
        ],
      }),
    );
    expect(d.kind).toBe('park');
    expect(d.reason).toContain('cannot read');
  });

  it('accepts a merged PR when nothing on it is unreadable', () => {
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [snapshot('pr', [obs({ id: 'pr:1#merged', signal: 'pr-merged', body: 'merged' })])],
      }),
    );
    expect(d.kind).toBe('accept');
  });

  it('lets a rework signal explain the prose beside it', () => {
    // A CHANGES_REQUESTED review already routes its whole thread into the fix
    // loop, so its comments are the rework input rather than a second question.
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [
          snapshot('pr', [
            obs({ id: 'pr:review/1', signal: 'pr-changes-requested', body: 'please fix the focus order' }),
            obs({ id: 'pr:comment/2', body: 'specifically line 40' }),
          ]),
        ],
      }),
    );
    expect(d.kind).toBe('rework');
    // Both observations ride along: the thread is the input.
    expect([...d.observationIds].sort()).toEqual(['pr:comment/2', 'pr:review/1']);
  });

  it('treats an approval with no merge as idle, not as acceptance', () => {
    // `human-approves` is the edge the transition table glosses as "a human
    // approved AND merged". An approved-but-unmerged PR has not been merged.
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [snapshot('pr', [obs({ id: 'pr:review/1', signal: 'pr-approved', body: 'lgtm' })])],
      }),
    );
    expect(d.kind).toBe('idle');
    expect(d.observationIds).toEqual(['pr:review/1']);
  });
});

describe('decide — stop the line', () => {
  it('outranks a merge on the same poll', () => {
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [
          snapshot('pr', [
            obs({ id: 'pr:1#merged', signal: 'pr-merged', body: 'merged' }),
            obs({ id: 'pr:comment/3', body: 'wcag-bot: defect-alive\nstill not announced in VO' }),
          ]),
        ],
      }),
    );
    expect(d.kind).toBe('stop-the-line');
  });

  it('parks rather than halting when the verifier has claimed no pass to a human yet', () => {
    // A false pass is "the verifier said PASS and a human found the defect
    // alive". At FIXING the verifier has claimed nothing, so the same words are
    // an ordinary finding on work in progress.
    const d = decide(
      input({
        state: 'FIXING',
        snapshots: [snapshot('notes', [obs({ surface: 'notes', id: 'notes:n.md', body: 'wcag-bot: defect-alive' })])],
      }),
    );
    expect(d.kind).toBe('park');
    expect(d.reason).toContain('FIXING');
  });
});

describe('decide — each surface decides only its own gate', () => {
  it('defers a QE verdict that arrives before the merge was observed', () => {
    // Acting on it would mean synthesizing the merge the watcher never saw, in
    // order to reach the gate NORTH-STAR §2 counts.
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [
          snapshot('ticket', [obs({ surface: 'ticket', id: 'ticket:M-1#status/closed', signal: 'ticket-closed-passed', body: 'Closed' })]),
        ],
      }),
    );
    expect(d.kind).toBe('idle');
    // And crucially NOT consumed: an empty id list is what leaves it fresh for
    // the gate it speaks for.
    expect(d.observationIds).toEqual([]);
  });

  it('never lets one gate consume the signal the other gate is waiting for', () => {
    // The hole this closes: a Jira "Closed" already visible while the PR is open
    // used to ride along on the PR-gate decision and be marked seen. The ticket
    // then reached MERGED with its QE pass already spent and sat there forever.
    const ticketClosed = obs({ surface: 'ticket', id: 'ticket:M-1#status/closed', signal: 'ticket-closed-passed', body: 'Closed' });
    const snapshots = [
      snapshot('pr', [obs({ id: 'pr:1#merged', signal: 'pr-merged', body: 'merged' })]),
      snapshot('ticket', [ticketClosed]),
    ];

    const atPrGate = decide(input({ state: 'PR_OPEN', snapshots }));
    expect(atPrGate.kind).toBe('accept');
    expect(atPrGate.observationIds).not.toContain(ticketClosed.id);

    // Now at the QE gate, with the PR-gate decision already applied.
    const atQeGate = decide(
      input({ state: 'MERGED', snapshots, seen: new Set(atPrGate.observationIds) }),
    );
    expect(atQeGate.kind).toBe('accept');
    expect(atQeGate.observationIds).toContain(ticketClosed.id);
  });

  it('routes a rework at MERGED to the QE gate, not the PR gate', () => {
    const d = decide(
      input({
        state: 'MERGED',
        snapshots: [
          snapshot('ticket', [obs({ surface: 'ticket', id: 'ticket:M-1#status/rework', signal: 'ticket-moved-to-rework', body: 'Rework' })]),
        ],
      }),
    );
    expect(d.kind).toBe('rework');
    expect(d.reason).toContain('QE testing');
  });
});

describe('decide — unreadable input', () => {
  it('parks on a directive it cannot parse, ahead of every other reading', () => {
    // The mistyped verb might have been `defect-alive`, so nothing below may run.
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [
          snapshot('pr', [
            obs({ id: 'pr:1#merged', signal: 'pr-merged', body: 'merged' }),
            obs({ id: 'pr:comment/4', body: 'wcag-bot: defect-alve' }),
          ]),
        ],
      }),
    );
    expect(d.kind).toBe('park');
    expect(d.reason).toContain('cannot parse');
  });

  it('parks on two different directives in one comment rather than picking one', () => {
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [snapshot('pr', [obs({ id: 'pr:comment/5', body: 'wcag-bot: no-action\nwcag-bot: defect-alive' })])],
      }),
    );
    expect(d.kind).toBe('park');
    expect(d.reason).toContain('different directives');
  });

  it('parks on a comment already applied whose text later changed', () => {
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [snapshot('pr', [obs({ id: 'pr:comment/6', body: 'v2', digest: 'bbbb' })])],
        seen: new Set(['pr:comment/6']),
        seenDigests: new Map([['pr:comment/6', 'aaaa']]),
      }),
    );
    expect(d.kind).toBe('park');
    expect(d.reason).toContain('changed after the watcher acted');
  });

  it('does not park on the bot own comments', () => {
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [
          snapshot('pr', [
            obs({ id: 'pr:1#merged', signal: 'pr-merged', body: 'merged' }),
            obs({ id: 'pr:comment/7', author: 'wcag-bot', body: 'evidence attached' }),
          ]),
        ],
        botIdentities: new Set(['wcag-bot']),
      }),
    );
    expect(d.kind).toBe('accept');
  });

  it('honours an explicit no-action so ordinary thread chatter does not park', () => {
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [
          snapshot('pr', [
            obs({ id: 'pr:1#merged', signal: 'pr-merged', body: 'merged' }),
            obs({ id: 'pr:comment/8', body: 'nice, thanks\n\nwcag-bot: no-action' }),
          ]),
        ],
      }),
    );
    expect(d.kind).toBe('accept');
  });
});

describe('decide — rejection', () => {
  it('parks a reject that carries no failure-mode label', () => {
    // ARCHITECTURE §6 makes that label the input to prompt and pattern-library
    // work, and the driver refuses a blank one. Asking is better than inventing.
    const d = decide(
      input({ state: 'PR_OPEN', snapshots: [snapshot('notes', [obs({ surface: 'notes', id: 'notes:a.md', body: 'wcag-bot: reject' })])] }),
    );
    expect(d.kind).toBe('park');
  });

  it('carries the label through when one is given', () => {
    const d = decide(
      input({
        state: 'PR_OPEN',
        snapshots: [snapshot('notes', [obs({ surface: 'notes', id: 'notes:a.md', body: 'wcag-bot: reject wrong-component' })])],
      }),
    );
    expect(d.kind).toBe('reject');
    expect(d.label).toBe('wrong-component');
  });

  it('labels a PR closed without a merge with what actually happened', () => {
    const d = decide(
      input({ state: 'PR_OPEN', snapshots: [snapshot('pr', [obs({ id: 'pr:1#closed', signal: 'pr-closed-unmerged', body: 'closed' })])] }),
    );
    expect(d.kind).toBe('reject');
    expect(d.label).toBe('pr-closed-without-merge');
  });
});

describe('decide — table completeness', () => {
  it('routes every signal to a state the transition table can leave', () => {
    // A signal routed to a state with no matching edge would reach the driver
    // and throw there, which reads as a driver bug rather than as a mapping one.
    const gates: readonly string[] = ['PR_OPEN', 'MERGED'];
    for (const [signal, states] of Object.entries(SIGNAL_ROUTES)) {
      for (const state of states) {
        expect(gates, `${signal} routes to ${state}, which is not a human gate`).toContain(state);
      }
    }
  });

  it('has a route entry for every signal, so a new signal cannot default to unrouted', () => {
    const signals: readonly ObservationSignal[] = [
      'pr-changes-requested',
      'pr-approved',
      'pr-merged',
      'pr-closed-unmerged',
      'ticket-moved-to-rework',
      'ticket-closed-passed',
      'defect-alive',
      'no-action',
    ];
    expect(Object.keys(SIGNAL_ROUTES).sort()).toEqual([...signals].sort());
  });

  it('names exactly three surfaces', () => {
    expect(OBSERVATION_SURFACES).toEqual(['pr', 'ticket', 'notes']);
  });
});
