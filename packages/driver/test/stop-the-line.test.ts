import { FAKE_ACCEPTANCE_MANIFEST } from '../src/testing.js';
import { FIXTURE_POLICY, FIXTURE_TRUST } from './acceptance-fixture.js';
import { describe, expect, it } from 'vitest';
import {
  Campaign,
  CampaignHaltedError,
  InMemoryHaltStore,
  UnknownConfigKeyError,
  resolveDriverConfig,
  type DriverConfig,
  type FalsePassEvidence,
} from '../src/index.js';
import { FakeClock } from '../src/testing.js';

const evidence: FalsePassEvidence = {
  ticketKey: 'MOS-1917',
  detectedBy: 'human',
  finding: 'the tooltip still has no accessible name; NVDA announces "button"',
};

describe('stop-the-line is a latch, not a flag', () => {
  it('never returns — the signature says so and the implementation keeps it', async () => {
    const campaign = await Campaign.open(new InMemoryHaltStore(), new FakeClock());
    await expect(campaign.stopTheLine(evidence)).rejects.toThrow(CampaignHaltedError);
    expect(campaign.halted).toBe(true);
  });

  it('halts every subsequent operation, so swallowing the abort buys nothing', async () => {
    const campaign = await Campaign.open(new InMemoryHaltStore(), new FakeClock());
    // The five-line consumer that would defeat a weaker design:
    try {
      await campaign.stopTheLine(evidence);
    } catch {
      /* swallowed, deliberately */
    }
    expect(() => campaign.assertRunnable()).toThrow(CampaignHaltedError);
  });

  it('survives the process: a brand-new Campaign on the same store refuses to open', async () => {
    const store = new InMemoryHaltStore();
    const first = await Campaign.open(store, new FakeClock());
    await expect(first.stopTheLine(evidence)).rejects.toThrow(CampaignHaltedError);

    // A caller who decides to "just start a new campaign object" gets the halt
    // back off the persisted record, in a fresh object with fresh state.
    await expect(Campaign.open(store, new FakeClock())).rejects.toThrow(CampaignHaltedError);
  });

  it('carries the evidence into the refusal, so the post-mortem starts with facts', async () => {
    const campaign = await Campaign.open(new InMemoryHaltStore(), new FakeClock());
    try {
      await campaign.stopTheLine(evidence);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CampaignHaltedError);
      const e = err as CampaignHaltedError;
      expect(e.message).toContain('STOP THE LINE');
      expect(e.message).toContain('MOS-1917');
      expect(e.message).toContain('NVDA announces');
      expect(e.message).toContain('A human must review');
    }
  });

  it('keeps the FIRST halt when a second one arrives — the original cause is not overwritten', async () => {
    const store = new InMemoryHaltStore();
    const campaign = await Campaign.open(store, new FakeClock());
    await expect(campaign.stopTheLine(evidence)).rejects.toThrow(CampaignHaltedError);
    await expect(
      campaign.stopTheLine({ ...evidence, ticketKey: 'MOS-1850', finding: 'a later, different thing' }),
    ).rejects.toThrow(/MOS-1917/);
    expect((await store.readHalt())?.ticketKey).toBe('MOS-1917');
  });

  it('halts even when the detector supplies no evidence text, and says so', async () => {
    const campaign = await Campaign.open(new InMemoryHaltStore(), new FakeClock());
    await expect(campaign.stopTheLine({ ...evidence, finding: '   ' })).rejects.toThrow(/investigate the detector too/);
  });

  it('exposes no way to untrip it', () => {
    const names = new Set([
      ...Object.getOwnPropertyNames(Campaign.prototype),
      ...Object.getOwnPropertyNames(Campaign),
    ]);
    for (const forbidden of ['resume', 'clear', 'reset', 'untrip', 'unhalt', 'setHalted', 'ignore', 'override']) {
      expect(names.has(forbidden), `Campaign exposes '${forbidden}'`).toBe(false);
    }
  });
});

describe('stop-the-line cannot be configured off', () => {
  const base: DriverConfig = { acceptanceTrust: FIXTURE_TRUST, acceptanceVerifierVersion: 'fixture-verifier', acceptanceHarnessIdentity: FIXTURE_POLICY, acceptanceManifest: FAKE_ACCEPTANCE_MANIFEST, ticketKey: 'MOS-1917', budgetCapTokens: 1_000_000 };

  it('rejects the flag a caller would reach for, rather than ignoring it', () => {
    expect(() =>
      resolveDriverConfig({ ...base, continueOnFalsePass: true } as unknown as DriverConfig),
    ).toThrow(UnknownConfigKeyError);
    expect(() => resolveDriverConfig({ ...base, stopTheLine: false } as unknown as DriverConfig)).toThrow(
      UnknownConfigKeyError,
    );
    expect(() => resolveDriverConfig({ ...base, haltOnFalsePass: false } as unknown as DriverConfig)).toThrow(
      UnknownConfigKeyError,
    );
  });

  it('names the offending key, so nobody is left believing a setting took effect', () => {
    try {
      resolveDriverConfig({ ...base, continueOnFalsePass: true } as unknown as DriverConfig);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect((err as UnknownConfigKeyError).keys).toEqual(['continueOnFalsePass']);
      expect((err as Error).message).toContain('an ignored key reads like a setting that took effect');
    }
  });

  it('accepts only the documented keys', () => {
    const resolved = resolveDriverConfig({
      acceptanceTrust: FIXTURE_TRUST, acceptanceVerifierVersion: 'fixture-verifier', acceptanceHarnessIdentity: FIXTURE_POLICY, acceptanceManifest: FAKE_ACCEPTANCE_MANIFEST,
      ticketKey: 'MOS-1917',
      budgetCapTokens: 1_000_000,
      maxBudgetUsd: 7,
      callEstimates: { fix: 111 },
      gates: ['build'],
      briefBoilerplate: { failureModeIFear: 'x', whatNotToTouch: 'y' },
      branch: 'b',
      prTitle: 't',
      stopAfterEvidence: true,
    });
    expect(resolved.callEstimates.fix).toBe(111);
    expect(resolved.gates).toEqual(['build']);
    expect(resolved.branch).toBe('b');
    expect(resolved.maxBudgetUsd).toBe(7);
    expect(resolved.stopAfterEvidence).toBe(true);
  });
});
