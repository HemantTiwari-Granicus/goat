import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  Campaign,
  CampaignHaltedError,
  InMemoryCheckpointStore,
  InMemoryHaltStore,
  TicketDriver,
  type HumanAuthorization,
} from '@wcag-bot/driver';
import { FAKE_SEED, FakeClock, fakeAuthorizedPublication, makeFakePorts } from '@wcag-bot/driver';
import { checkpointState, driverGateway } from '../src/adapter.js';
import { createNotesSource } from '../src/sources/notes.js';
import { TicketWatcher } from '../src/watcher.js';
import { memoryStore, NOW } from './fixtures.js';

/**
 * The whole B6 loop against a **real** `TicketDriver`, not a fake gateway.
 *
 * Everything else in this package tests the watcher in isolation, which proves
 * it does what it says and proves nothing about whether the driver agrees. The
 * headless-driver report's own note on the six human-driven transitions was:
 * *"no watcher, PR thread, or Jira workflow calls these methods."* These tests
 * are the sentence that stops being true.
 */

const AUTH: HumanAuthorization = { grantedBy: 'shri', grantedAt: '2026-08-21T10:00:00Z', scope: 'open-pr' };
const TICKET = 'MOS-1850';

async function rigAtPrOpen(reworkRounds = 2) {
  const campaign = await Campaign.open(new InMemoryHaltStore(), new FakeClock());
  const ports = makeFakePorts(fakeAuthorizedPublication());
  const checkpoints = new InMemoryCheckpointStore();
  const driver = new TicketDriver({
    config: { ticketKey: TICKET, budgetCapTokens: 5_000_000 },
    ports,
    campaign,
    clock: new FakeClock(),
    checkpoints,
    seed: FAKE_SEED,
  });
  for (let i = 0; i <= reworkRounds; i += 1) ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
  await driver.run();
  await driver.openPullRequest(AUTH);
  return { driver, ports, checkpoints, campaign };
}

async function notesDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'wcag-watch-e2e-'));
}

function watcherOn(dir: string, driver: TicketDriver, campaign: Campaign, checkpoints: InMemoryCheckpointStore) {
  return new TicketWatcher(
    { ticketKey: TICKET, botIdentities: ['wcag-bot'] },
    {
      gateway: driverGateway(driver, campaign, checkpointState(checkpoints, TICKET)),
      sources: [createNotesSource({ dir, author: 'shri' })],
      store: memoryStore(),
      now: NOW,
    },
  );
}

describe('the watcher drives a real TicketDriver', () => {
  it('turns a Phase-A rework note into a §3a rework round on the real state machine', async () => {
    // TICKET-CALIBRATION §3a's Phase-A parity clause, executed: the note runs
    // "the identical loop" a GitHub review will, because it becomes the same
    // Observation and reaches the same driver method.
    const dir = await notesDir();
    try {
      const { driver, campaign, checkpoints } = await rigAtPrOpen();
      const watcher = watcherOn(dir, driver, campaign, checkpoints);

      expect(driver.state).toBe('PR_OPEN');
      expect(driver.reworkProbe.prReworkRounds).toBe(0);

      await fs.writeFile(path.join(dir, `${TICKET}-round-1.md`), 'wcag-bot: rework\ntighten the focus order on the second tab', 'utf8');
      const result = await watcher.poll();

      expect(result.applied).toBe('prCommentRework');
      expect(driver.state).toBe('FIXING');
      expect(driver.reworkProbe.prReworkRounds).toBe(1);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('spends the §3a cap over real round trips and then escalates, never a third round', async () => {
    const dir = await notesDir();
    try {
      const { driver, campaign, checkpoints } = await rigAtPrOpen(3);
      const watcher = watcherOn(dir, driver, campaign, checkpoints);

      for (const round of [1, 2]) {
        await fs.writeFile(path.join(dir, `${TICKET}-round-${round}.md`), `wcag-bot: rework\nround ${round}`, 'utf8');
        await watcher.poll();
        expect(driver.state).toBe('FIXING');
        // The bot does the work between rounds, then a human re-authorizes.
        await driver.run();
        await driver.openPullRequest(AUTH);
      }
      expect(driver.reworkProbe.prReworkRounds).toBe(2);

      await fs.writeFile(path.join(dir, `${TICKET}-round-3.md`), 'wcag-bot: rework\nround 3', 'utf8');
      const third = await watcher.poll();

      expect(third.applied).toBe('prCommentRework');
      // The driver, not the watcher, enforced the cap — the watcher only
      // reports that a comment arrived.
      expect(driver.state).toBe('ESCALATED');
      expect(driver.transitionHistory.at(-1)?.trigger).toBe('pr-cap-hit');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('carries a merge, then a QE pass, to VERIFIED_CLOSED through the two gates in order', async () => {
    const dir = await notesDir();
    try {
      const { driver, campaign, checkpoints } = await rigAtPrOpen();
      const watcher = watcherOn(dir, driver, campaign, checkpoints);

      await fs.writeFile(path.join(dir, `${TICKET}-merged.md`), 'wcag-bot: merged', 'utf8');
      expect((await watcher.poll()).applied).toBe('humanApproves');
      expect(driver.state).toBe('MERGED');

      // The same directive again does nothing: the §3b gate is a different gate
      // and `pr-merged` does not route from MERGED.
      await fs.writeFile(path.join(dir, `${TICKET}-qe.md`), 'wcag-bot: qe-pass', 'utf8');
      expect((await watcher.poll()).applied).toBe('qePasses');
      expect(driver.state).toBe('VERIFIED_CLOSED');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('carries a merge and a QE pass that were BOTH visible before the first poll', async () => {
    // Same two gates, but the QE verdict was already on the surface when the PR
    // gate was decided. A decision that consumed it there would leave the real
    // driver parked at MERGED with nothing left to fire.
    const dir = await notesDir();
    try {
      const { driver, campaign, checkpoints } = await rigAtPrOpen();
      const watcher = watcherOn(dir, driver, campaign, checkpoints);

      await fs.writeFile(path.join(dir, `${TICKET}-merged.md`), 'wcag-bot: merged', 'utf8');
      await fs.writeFile(path.join(dir, `${TICKET}-qe.md`), 'wcag-bot: qe-pass', 'utf8');

      expect((await watcher.poll()).applied).toBe('humanApproves');
      expect(driver.state).toBe('MERGED');
      expect((await watcher.poll()).applied).toBe('qePasses');
      expect(driver.state).toBe('VERIFIED_CLOSED');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('halts the real campaign on a defect-alive report, and the halt survives the watcher', async () => {
    // NORTH-STAR rule 4 end to end: the halt is persisted by the driver before
    // it is thrown, the watcher re-throws it instead of returning, and every
    // later driver call refuses from the persisted latch.
    const dir = await notesDir();
    try {
      const { driver, campaign, checkpoints } = await rigAtPrOpen();
      const watcher = watcherOn(dir, driver, campaign, checkpoints);

      await fs.writeFile(path.join(dir, `${TICKET}-vo.md`), 'wcag-bot: defect-alive\nVoiceOver still reads the old label', 'utf8');
      await expect(watcher.poll()).rejects.toBeInstanceOf(CampaignHaltedError);

      await expect(driver.humanApproves()).rejects.toBeInstanceOf(CampaignHaltedError);
      // And the watcher cannot restart it either.
      await expect(watcher.poll()).rejects.toBeInstanceOf(CampaignHaltedError);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('reads state from the checkpoint, not from a live driver object', async () => {
    // The case this component exists for: the process that ran the ticket is
    // gone. A second driver over the same checkpoint store answers correctly
    // because the state came off disk.
    const dir = await notesDir();
    try {
      const { checkpoints } = await rigAtPrOpen();
      expect(await checkpointState(checkpoints, TICKET)()).toBe('PR_OPEN');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses to poll a ticket that has never run', async () => {
    await expect(checkpointState(new InMemoryCheckpointStore(), 'MOS-9999')()).rejects.toThrow(/never run/);
  });
});
