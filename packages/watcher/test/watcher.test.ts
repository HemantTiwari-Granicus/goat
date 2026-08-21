import { describe, expect, it } from 'vitest';
import { CampaignHaltedError } from '@wcag-bot/driver';
import { TicketWatcher } from '../src/watcher.js';
import { BlockedByPendingReviewError, InterruptedDecisionError, InvalidWatchConfigError, SourceUnavailableError } from '../src/errors.js';
import { parseJournal } from '../src/journal.js';
import { fakeGateway, fakeSource, memoryStore, NOW, obs } from './fixtures.js';
import type { WatchSource } from '../src/observation.js';

function watcher(opts: {
  state?: Parameters<typeof fakeGateway>[0];
  sources: WatchSource[];
  store?: ReturnType<typeof memoryStore>;
  gateway?: ReturnType<typeof fakeGateway>;
  botIdentities?: readonly string[];
}) {
  const store = opts.store ?? memoryStore();
  const gateway = opts.gateway ?? fakeGateway(opts.state ?? 'PR_OPEN');
  const w = new TicketWatcher(
    { ticketKey: 'MOS-1850', ...(opts.botIdentities ? { botIdentities: opts.botIdentities } : {}) },
    { gateway, sources: opts.sources, store, now: NOW },
  );
  return { w, store, gateway };
}

describe('TicketWatcher — idempotency, which is the whole reason the journal exists', () => {
  it('counts one rework round no matter how many times it polls the same comment', async () => {
    // The failure this prevents is not hypothetical: a timer-driven watcher with
    // no memory re-reads the same review on every tick, and the thing it
    // re-counts is a round against a cap of 2. The ticket's whole §3a allowance
    // is gone inside a minute, and the driver's own note says a cap that
    // miscounts strictly "escalates tickets that were owed another round".
    const source = fakeSource('pr', [obs({ id: 'pr:review/1', signal: 'pr-changes-requested', body: 'fix the focus order' })]);
    const { w, gateway } = watcher({ sources: [source] });

    const first = await w.poll();
    const second = await w.poll();
    const third = await w.poll();

    expect(first.applied).toBe('prCommentRework');
    expect(second.applied).toBe('none');
    expect(second.decision.kind).toBe('idle');
    expect(third.decision.kind).toBe('idle');
    expect(gateway.calls.filter((c) => c.method === 'prCommentRework')).toHaveLength(1);
    expect(source.reads).toBe(3);
  });

  it('acts again when a genuinely new comment arrives', async () => {
    const source = fakeSource('pr', [obs({ id: 'pr:review/1', signal: 'pr-changes-requested', body: 'round one' })]);
    const { w, gateway } = watcher({ sources: [source] });
    await w.poll();

    source.set([
      obs({ id: 'pr:review/1', signal: 'pr-changes-requested', body: 'round one' }),
      obs({ id: 'pr:review/2', signal: 'pr-changes-requested', body: 'round two' }),
    ]);
    const second = await w.poll();

    expect(second.applied).toBe('prCommentRework');
    expect(gateway.calls.filter((c) => c.method === 'prCommentRework')).toHaveLength(2);
  });

  it('writes no journal entry for an empty poll', async () => {
    const { w, store } = watcher({ sources: [fakeSource('pr', [])] });
    const result = await w.poll();
    expect(result.decision.kind).toBe('idle');
    expect(store.writes).toBe(0);
  });
});

describe('TicketWatcher — the crash window', () => {
  it('refuses to guess about a decision left in flight', async () => {
    // Both tidy recoveries are wrong, so neither is taken. Retrying re-counts a
    // round that may already be spent; skipping may drop a false-pass report.
    const store = memoryStore();
    await store.write('MOS-1850', {
      schemaVersion: 1,
      ticketKey: 'MOS-1850',
      entries: [
        {
          decisionId: 'abc123',
          kind: 'rework',
          status: 'in-flight',
          at: '2026-08-21T11:00:00.000Z',
          reason: 'pr:review/1 requests changes',
          observationIds: ['pr:review/1'],
          digests: { 'pr:review/1': 'dead' },
          parkResolution: null,
        },
      ],
    });
    const source = fakeSource('pr', [obs({ id: 'pr:review/1', signal: 'pr-changes-requested' })]);
    const { w, gateway } = watcher({ sources: [source], store });

    await expect(w.poll()).rejects.toBeInstanceOf(InterruptedDecisionError);
    // Refused before anything was read or called: an unmovable ticket must not
    // spend a `gh` invocation or an API round-trip.
    expect(source.reads).toBe(0);
    expect(gateway.calls).toHaveLength(0);
  });

  it('writes in-flight before the call and closes the entry after it', async () => {
    // The write sequence IS the two-phase property. A run that produced only one
    // write would be single-phase, and both single-phase orders lose something:
    // writing after the call loses the record on a crash, writing before and
    // never closing marks a decision applied that may never have landed.
    const store = memoryStore();
    const statuses: string[] = [];
    const recording = {
      ...store,
      async write(key: string, journal: Parameters<typeof store.write>[1]) {
        statuses.push(journal.entries.map((e) => e.status).join(','));
        await store.write(key, journal);
      },
    };
    const { w } = watcher({
      sources: [fakeSource('pr', [obs({ id: 'pr:review/1', signal: 'pr-changes-requested' })])],
      store: recording as ReturnType<typeof memoryStore>,
    });
    await w.poll();
    expect(statuses).toEqual(['in-flight', 'applied']);
  });

  it('records the intent before calling the gateway', async () => {
    // Proves the two-phase order directly: the gateway sees the journal already
    // holding its `in-flight` entry.
    const store = memoryStore();
    let statusAtCallTime: string | undefined;
    const gateway = fakeGateway('PR_OPEN');
    const spying: ReturnType<typeof fakeGateway> = {
      ...gateway,
      calls: gateway.calls,
      async prCommentRework(): Promise<void> {
        statusAtCallTime = parseJournal(store.raw).entries[0]?.status;
        gateway.calls.push({ method: 'prCommentRework', args: [] });
      },
    };
    const { w } = watcher({ sources: [fakeSource('pr', [obs({ id: 'pr:review/1', signal: 'pr-changes-requested' })])], store, gateway: spying });
    await w.poll();
    expect(statusAtCallTime).toBe('in-flight');
    expect(parseJournal(store.raw).entries[0]?.status).toBe('applied');
  });
});

describe('TicketWatcher — stop the line is never swallowed', () => {
  it('re-throws the halt instead of returning a poll result', async () => {
    // `stopline.ts`: "a headless loop that logs-and-continues past a false pass
    // converts the campaign's strongest safety property into a dashboard entry."
    // This watcher IS that headless loop.
    const { w, gateway, store } = watcher({
      sources: [fakeSource('pr', [obs({ id: 'pr:comment/1', body: 'wcag-bot: defect-alive' })])],
    });
    await expect(w.poll()).rejects.toBeInstanceOf(CampaignHaltedError);
    expect(gateway.calls.map((c) => c.method)).toEqual(['recordHumanFalsePass']);
    expect(gateway.calls[0]?.args[0]).toBe('human');
    expect(parseJournal(store.raw).entries[0]?.status).toBe('applied');
  });

  it('names QE as the detector when the report arrives at the post-merge gate', async () => {
    const { w, gateway } = watcher({
      state: 'MERGED',
      sources: [fakeSource('ticket', [obs({ surface: 'ticket', id: 'ticket:c/1', body: 'wcag-bot: defect-alive' })])],
    });
    await expect(w.poll()).rejects.toBeInstanceOf(CampaignHaltedError);
    expect(gateway.calls[0]?.args[0]).toBe('qe-gate');
  });

  it('refuses every later poll once the campaign is halted, before reading a surface', async () => {
    // Without this the watcher reads state straight off the checkpoint, walks
    // past the persisted latch, and reports a halted campaign as quiet on every
    // tick — the dashboard-entry failure `stopline.ts` names.
    const source = fakeSource('pr', [obs({ id: 'pr:comment/1', body: 'wcag-bot: defect-alive' })]);
    const { w } = watcher({ sources: [source] });
    await expect(w.poll()).rejects.toBeInstanceOf(CampaignHaltedError);

    const readsAtHalt = source.reads;
    await expect(w.poll()).rejects.toBeInstanceOf(CampaignHaltedError);
    await expect(w.inspect()).rejects.toBeInstanceOf(CampaignHaltedError);
    expect(source.reads).toBe(readsAtHalt);
  });

  it('rolls the journal back when the halt itself could not be written', async () => {
    // The halt did not land, so the observations must not be marked seen — the
    // next poll has to try again. Safe here and nowhere else in this method,
    // because re-halting is idempotent and re-applying a rework round is not.
    const gateway = fakeGateway('PR_OPEN', { throwOn: 'recordHumanFalsePass', error: new Error('disk full') });
    const { w, store } = watcher({
      sources: [fakeSource('pr', [obs({ id: 'pr:comment/1', body: 'wcag-bot: defect-alive' })])],
      gateway,
    });
    await expect(w.poll()).rejects.toThrow('disk full');
    expect(parseJournal(store.raw).entries).toHaveLength(0);
  });
});

describe('TicketWatcher — parking blocks the ticket', () => {
  it('stops polling until a human resolves the park', async () => {
    // Acting on a later comment while an earlier one is unread would state
    // something false about the thread: the newest comment may be a reply to
    // the one that could not be read.
    const source = fakeSource('pr', [obs({ id: 'pr:comment/1', body: 'not sure about the focus order here' })]);
    const { w, gateway } = watcher({ sources: [source] });

    const first = await w.poll();
    expect(first.decision.kind).toBe('park');
    expect(first.applied).toBe('none');

    source.set([
      obs({ id: 'pr:comment/1', body: 'not sure about the focus order here' }),
      obs({ id: 'pr:1#merged', signal: 'pr-merged', body: 'merged' }),
    ]);
    await expect(w.poll()).rejects.toBeInstanceOf(BlockedByPendingReviewError);
    expect(gateway.calls).toHaveLength(0);
  });

  it('polls again once the park is resolved, and records who resolved it', async () => {
    const source = fakeSource('pr', [obs({ id: 'pr:comment/1', body: 'not sure about this' })]);
    const { w } = watcher({ sources: [source] });
    const parked = await w.poll();
    expect(parked.decision.kind).toBe('park');

    const parkId = (await w.history())[0]!.decisionId;
    await w.resolvePark(parkId, 'shri', 'chatter');
    expect((await w.history())[0]?.parkResolution?.by).toBe('shri');

    source.set([obs({ id: 'pr:comment/1', body: 'not sure about this' }), obs({ id: 'pr:1#merged', signal: 'pr-merged', body: 'merged' })]);
    const after = await w.poll();
    expect(after.applied).toBe('humanApproves');
  });

  it('refuses to resolve a park without naming who resolved it', async () => {
    const { w } = watcher({ sources: [fakeSource('pr', [obs({ id: 'pr:comment/1', body: 'hmm' })])] });
    await w.poll();
    const id = (await w.history())[0]!.decisionId;
    await expect(w.resolvePark(id, '  ', 'x')).rejects.toBeInstanceOf(InvalidWatchConfigError);
  });

  it('refuses to resolve an entry that is not a park', async () => {
    const { w } = watcher({ sources: [fakeSource('pr', [obs({ id: 'pr:review/1', signal: 'pr-changes-requested' })])] });
    await w.poll();
    const id = (await w.history())[0]!.decisionId;
    await expect(w.resolvePark(id, 'shri', 'x')).rejects.toThrow(/is a 'rework' decision/);
  });
});

describe('TicketWatcher — refusals and configuration', () => {
  it('records a gateway refusal without blocking the next poll', async () => {
    const gateway = fakeGateway('PR_OPEN', { throwOn: 'prCommentRework', error: new Error('cap already spent') });
    const { w, store } = watcher({ sources: [fakeSource('pr', [obs({ id: 'pr:review/1', signal: 'pr-changes-requested' })])], gateway });
    const result = await w.poll();
    expect(result.applied).toBe('none');
    expect(result.refusal).toContain('cap already spent');
    expect(parseJournal(store.raw).entries[0]?.status).toBe('refused');

    // Seen, so a refusal is not retried on a timer forever.
    const again = await w.poll();
    expect(again.decision.kind).toBe('idle');
  });

  it('fails the poll when a surface is unreadable, rather than reporting quiet', async () => {
    // An outage and a quiet ticket must never share a representation; the whole
    // value of this component is that "no new comments" is a real observation.
    const broken: WatchSource = {
      surface: 'ticket',
      async snapshot() {
        throw new SourceUnavailableError('ticket', 'jira returned 503');
      },
    };
    const { w } = watcher({ sources: [broken] });
    await expect(w.poll()).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  it('refuses a source that mislabels its own snapshot', async () => {
    const liar: WatchSource = {
      surface: 'ticket',
      async snapshot() {
        return { surface: 'pr', observations: [] };
      },
    };
    const { w } = watcher({ sources: [liar] });
    await expect(w.poll()).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  it('refuses a watcher with no sources', () => {
    expect(() => watcher({ sources: [] })).toThrow(InvalidWatchConfigError);
  });

  it('refuses two sources claiming one surface', () => {
    expect(() => watcher({ sources: [fakeSource('pr', []), fakeSource('pr', [])] })).toThrow(/both claim/);
  });

  it('refuses a blank ticket key', () => {
    expect(() => watcher({ sources: [fakeSource('pr', [])] })).not.toThrow();
    expect(
      () => new TicketWatcher({ ticketKey: '   ' }, { gateway: fakeGateway('PR_OPEN'), sources: [fakeSource('pr', [])], store: memoryStore(), now: NOW }),
    ).toThrow(InvalidWatchConfigError);
  });
});

describe('TicketWatcher — inspect is a dry run', () => {
  it('reports the decision without calling the gateway or writing a journal', async () => {
    const { w, gateway, store } = watcher({
      sources: [fakeSource('pr', [obs({ id: 'pr:review/1', signal: 'pr-changes-requested', body: 'fix it' })])],
    });
    const seen = await w.inspect();
    expect(seen.decision.kind).toBe('rework');
    expect(seen.stateBefore).toBe('PR_OPEN');
    expect(gateway.calls).toHaveLength(0);
    expect(store.writes).toBe(0);
  });

  it('still refuses on an unreadable surface', async () => {
    const broken: WatchSource = {
      surface: 'notes',
      async snapshot() {
        throw new SourceUnavailableError('notes', 'no such directory');
      },
    };
    const { w } = watcher({ sources: [broken] });
    await expect(w.inspect()).rejects.toBeInstanceOf(SourceUnavailableError);
  });
});
