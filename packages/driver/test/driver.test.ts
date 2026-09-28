import { FAKE_ACCEPTANCE_EVIDENCE, FAKE_ACCEPTANCE_MANIFEST } from '../src/testing.js';
import { FIXTURE_POLICY, FIXTURE_TRUST, FIXTURE_VERIFIER, fixtureAcceptanceEvidence, fixtureHostAcceptanceContext } from './acceptance-fixture.js';
import { acceptanceManifestId } from '@wcag-bot/assertion-spec';
import { describe, expect, it } from 'vitest';
import {
  BudgetExceededError,
  Campaign,
  CampaignHaltedError,
  GovernanceRefusalError,
  IllegalTransitionError,
  InMemoryCheckpointStore,
  InMemoryHaltStore,
  InvalidConfigError,
  QE_CYCLE_CAP,
  TicketDriver,
  UnknownCheckpointVersionError,
  UnknownConfigKeyError,
  governanceDeniedPublication,
  type AdjudicationPacket,
  type DriverConfig,
  type Checkpoint,
  type HumanAuthorization,
  type JudgmentVerdict,
  type PublicationPort,
  type RefuterFinding,
  type TransitionRecord,
} from '../src/index.js';
import {
  FAKE_SEED,
  FakeClock,
  FakeKillSignal,
  fakeAuthorizedPublication,
  makeFakePorts,
  type FakePortSet,
} from '../src/testing.js';

const AUTH: HumanAuthorization = { grantedBy: 'shri', grantedAt: '2026-08-15T10:00:00Z', scope: 'open-pr' };

interface Rig {
  driver: TicketDriver;
  ports: FakePortSet;
  checkpoints: InMemoryCheckpointStore;
  campaign: Campaign;
  haltStore: InMemoryHaltStore;
}

async function makeRig(opts?: {
  config?: Partial<DriverConfig>;
  omitAcceptanceVerifierVersion?: boolean;
  omitAcceptanceHarnessIdentity?: boolean;
  omitAcceptanceTrust?: boolean;
  omitAcceptanceManifest?: boolean;
  omitHostAcceptanceContext?: boolean;
  ports?: FakePortSet;
  checkpoints?: InMemoryCheckpointStore;
  campaign?: Campaign;
  haltStore?: InMemoryHaltStore;
  publication?: PublicationPort;
}): Promise<Rig> {
  const haltStore = opts?.haltStore ?? new InMemoryHaltStore();
  const campaign = opts?.campaign ?? (await Campaign.open(haltStore, new FakeClock()));
  const ports = opts?.ports ?? makeFakePorts(opts?.publication ?? governanceDeniedPublication());
  const checkpoints = opts?.checkpoints ?? new InMemoryCheckpointStore();
  const config = {
    ticketKey: 'MOS-1917',
    budgetCapTokens: 2_000_000,
    ...(opts?.omitAcceptanceTrust ? {} : { acceptanceTrust: FIXTURE_TRUST }),
    ...(opts?.omitAcceptanceVerifierVersion ? {} : { acceptanceVerifierVersion: FIXTURE_VERIFIER }),
    ...(opts?.omitAcceptanceHarnessIdentity ? {} : { acceptanceHarnessIdentity: FIXTURE_POLICY }),
    ...(opts?.omitAcceptanceManifest ? {} : { acceptanceManifest: FAKE_ACCEPTANCE_MANIFEST }),
    ...opts?.config,
  } as DriverConfig;
  const manifest = config.acceptanceManifest ?? FAKE_ACCEPTANCE_MANIFEST;
  const trust = config.acceptanceTrust ?? FIXTURE_TRUST;
  const explicitLegacyOverride = ['acceptanceManifest', 'acceptanceTrust', 'acceptanceVerifierVersion', 'acceptanceHarnessIdentity']
    .some((key) => Object.prototype.hasOwnProperty.call(opts?.config ?? {}, key));
  const resolvedConfig: DriverConfig = !opts?.omitHostAcceptanceContext && !opts?.omitAcceptanceManifest && !opts?.omitAcceptanceTrust && !explicitLegacyOverride && config.hostAcceptanceContext === undefined
    ? { ...config, hostAcceptanceContext: fixtureHostAcceptanceContext(manifest, trust) }
    : config;
  ports.oracle.acceptanceEvidence = fixtureAcceptanceEvidence(manifest);
  const driver = new TicketDriver({
    config: resolvedConfig,
    ports,
    campaign,
    clock: new FakeClock(),
    checkpoints,
    seed: FAKE_SEED,
  });
  return { driver, ports, checkpoints, campaign, haltStore };
}

function shape(history: readonly TransitionRecord[]): string[] {
  return history.map((h) => `${h.from} -${h.trigger}-> ${h.to}`);
}

const finding = (over: Partial<RefuterFinding> = {}): RefuterFinding => ({
  id: 'F1',
  file: 'packages/x/src/Tooltip.tsx',
  line: 42,
  severity: 'major',
  scenario: 'the tooltip is still exposed at rest, before focus',
  claimsDefectAlive: false,
  ...over,
});

const decide =
  (decision: 'uphold' | 'overrule') =>
  (packet: AdjudicationPacket): JudgmentVerdict => ({
    abstained: false,
    decisions: packet.refutation.findings.map((f, i) => ({
      findingId: f.id,
      decision,
      rationale: `Read ${f.id} against the APG pattern and the ticket's own prescription (#${i}); ${decision}.`,
      citedEvidence: f.scenario,
    })),
  });

// ---------------------------------------------------------------------------

describe('the happy path', () => {
  it('walks INTAKE → REVIEWING and stops at the governance gate', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });

    const outcome = await driver.run();

    expect(outcome.state).toBe('REVIEWING');
    expect(outcome.status).toBe('awaiting-pr-authorization');
    expect(outcome.iterations).toBe(1);
    expect(shape(driver.transitionHistory)).toEqual([
      'INTAKE -intake-complete-> CLUSTERED',
      'CLUSTERED -cluster-assigned-> COMPILING',
      'COMPILING -spec-compiled-> BASELINING',
      'BASELINING -baseline-fails-> FIXING',
      'FIXING -fix-attempted-> VERIFYING',
      'VERIFYING -verify-all-green-> REVIEWING',
    ]);
  });

  it('never pushes or opens a PR from run(), even when publication would succeed', async () => {
    const publication = fakeAuthorizedPublication();
    const { driver, ports } = await makeRig({ publication });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });

    await driver.run();

    expect(publication.pushes).toBe(0);
    expect(publication.prs).toBe(0);
    expect(driver.state).toBe('REVIEWING');
  });

  it('hands each stage only its contracted slots', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await driver.run();

    expect(Object.keys(ports.triage.views[0] ?? {}).sort()).toEqual(['catalogue', 'ticket']);
    expect(Object.keys(ports.fixer.views[0] ?? {}).sort()).toEqual(['brief', 'failingAssertions', 'spec']);
    expect(Object.keys(ports.refuter.views[0] ?? {}).sort()).toEqual(['charter', 'diff']);

    // The batch history was seeded and is real data — and no stage saw it.
    const everything = JSON.stringify([ports.triage.views, ports.fixer.views, ports.refuter.views]);
    expect(everything).not.toContain('NOBODY-SEES-THE-BATCH-HISTORY');
  });

  it('hands every port data, not a handle — a port cannot rewrite the frozen spec', async () => {
    // `projectStageView` copies for the four contracted roles, but the brief
    // renderer and the oracle receive slots directly. Handing them the live
    // object would let a port rewrite the AssertionSpec the oracle then verifies
    // against — and the mutation would be checkpointed.
    const { driver, ports, checkpoints } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });

    const render = ports.brief.render.bind(ports.brief);
    const attempts: string[] = [];
    ports.brief.render = async (input) => {
      for (const [name, value] of [
        ['spec', input.spec],
        ['ticket', input.ticket],
        ['failingAssertions', input.failingAssertions],
      ] as const) {
        expect(Object.isFrozen(value), name).toBe(true);
        try {
          (value as Record<string, unknown>)['tampered'] = 'TAMPERED';
        } catch {
          attempts.push(name);
        }
      }
      return render(input);
    };

    await driver.run();

    expect(attempts).toEqual(['spec', 'ticket', 'failingAssertions']);
    expect(JSON.stringify(await checkpoints.read('MOS-1917'))).not.toContain('TAMPERED');
  });

  it('writes evidence once the verify stage is green', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await driver.run();
    expect(ports.evidence.calls).toBe(1);
    expect(ports.evidence.inputs[0]?.ticketKey).toBe('MOS-1917');
  });

  it('can stop at verify+evidence, before G8/refute/judgment', async () => {
    const { driver, ports } = await makeRig({ config: { stopAfterEvidence: true } });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    const outcome = await driver.run();
    expect(outcome.state).toBe('REVIEWING');
    // G8 — gates, refuter, judgment — never ran on this path.
    expect(ports.gates.ran).toEqual([]);
    expect(ports.refuter.calls).toBe(0);
    expect(ports.judgment.calls).toBe(0);
    // P0b-2 (docs/history/sessions/2026-09-09-pipeline-audit.md): before the
    // fix, #outcome() printed "G8 clean" here despite none of G8 having run.
    // The status and reason must now say the run stopped before G8, not that
    // G8 passed.
    expect(outcome.status).toBe('stopped-after-evidence');
    expect(outcome.reason).not.toMatch(/G8 clean/);
    expect(outcome.reason).toMatch(/G8 was NOT run/);
  });
});

describe('BASELINING fails open', () => {
  it('escalates a ticket whose baseline PASSES and never attempts a fix', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.baselineResult = { verdict: 'PASS', failing: [] };

    const outcome = await driver.run();

    expect(outcome.state).toBe('ESCALATED');
    expect(ports.fixer.calls).toBe(0);
    expect(ports.brief.calls).toBe(0);
    expect(shape(driver.transitionHistory).at(-1)).toBe('BASELINING -baseline-passes-> ESCALATED');
  });

  it('escalates an INCONCLUSIVE baseline to a human rather than retrying', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.baselineResult = { verdict: 'INCONCLUSIVE', failing: [] };
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(ports.oracle.baselineCalls).toBe(1);
    expect(ports.fixer.calls).toBe(0);
  });

  it('escalates when Gate 0 has no spec', async () => {
    const { driver, ports } = await makeRig();
    ports.compiler.result = { ok: false, reason: 'no template for b49b2e' };
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(ports.oracle.baselineCalls).toBe(0);
  });
});

describe('the iteration cap and monotonic progress', () => {
  it('aborts when |failing| does not strictly decrease', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.baselineResult = { verdict: 'FAIL', failing: [{ a: 1 }, { a: 2 }] };
    ports.oracle.checkResults.push({ verdict: 'FAIL', failing: [{ a: 1 }, { a: 2 }] });

    const outcome = await driver.run();

    expect(outcome.state).toBe('ESCALATED');
    expect(shape(driver.transitionHistory).at(-1)).toBe('VERIFYING -non-monotonic-progress-> ESCALATED');
    expect(ports.fixer.calls).toBe(1);
  });

  it('stops at three iterations even while progress is monotonic', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.baselineResult = { verdict: 'FAIL', failing: [1, 2, 3, 4, 5] };
    ports.oracle.checkResults.push(
      { verdict: 'FAIL', failing: [1, 2, 3, 4] },
      { verdict: 'FAIL', failing: [1, 2, 3] },
      { verdict: 'FAIL', failing: [1, 2] },
    );

    const outcome = await driver.run();

    expect(outcome.state).toBe('ESCALATED');
    expect(outcome.iterations).toBe(3);
    expect(ports.fixer.calls).toBe(3);
    expect(shape(driver.transitionHistory).at(-1)).toBe('FIXING -iteration-cap-hit-> ESCALATED');
    // The cap REFUSES round 4 and says why. A headless loop that simply stopped
    // is indistinguishable from one that finished, and the operator reading the
    // outcome is the person who has to tell those apart.
    expect(outcome.reason).toBe('iteration-cap-hit: iteration cap 3 reached');
    expect(ports.fixer.calls).toBeLessThan(4);
  });

  it('counts a cancelled fixer before invocation and persists the configured ceiling', async () => {
    const ports = makeFakePorts();
    ports.fixer.throwOnCall = 1;
    const checkpoints = new InMemoryCheckpointStore();
    let writesWhenFixerEntered = -1;
    ports.fixer.onCall = () => { writesWhenFixerEntered = checkpoints.writes.length; };
    const { driver } = await makeRig({ ports, checkpoints, config: { maxFixCalls: 2 } });

    await expect(driver.run()).rejects.toThrow(FakeKillSignal);
    expect(writesWhenFixerEntered).toBeGreaterThan(0);
    const checkpoint = await checkpoints.read('MOS-1917') as Record<string, unknown>;
    expect(checkpoint['fixCallsStarted']).toBe(1);
    expect(checkpoint['maxFixCalls']).toBe(2);
  });

  it('does not invoke the fixer when persisting the started call fails', async () => {
    class RefuseFixReservationStore extends InMemoryCheckpointStore {
      writesAttempted = 0;
      override async write(ticketKey: string, checkpoint: Checkpoint): Promise<void> {
        this.writesAttempted += 1;
        // Initial seed, triage call+transition, cluster transition, compile
        // transition, baseline transition, brief call: the next write is the
        // fix-call reservation and must complete before the fixer can run.
        if (checkpoint.fixCallsStarted === 1) throw new Error('checkpoint disk unavailable');
        return super.write(ticketKey, checkpoint);
      }
    }
    const checkpoints = new RefuseFixReservationStore();
    const { driver, ports } = await makeRig({ checkpoints });

    await expect(driver.run()).rejects.toThrow(/checkpoint disk unavailable/);
    expect(ports.fixer.calls).toBe(0);
  });

  it('refuses another fixer after the configured started-call ceiling', async () => {
    const { driver, ports } = await makeRig({ config: { maxFixCalls: 1 } });
    ports.oracle.baselineResult = { verdict: 'FAIL', failing: [1, 2, 3] };
    ports.oracle.checkResults.push({ verdict: 'FAIL', failing: [1, 2] });

    const outcome = await driver.run();

    expect(ports.fixer.calls).toBe(1);
    expect(outcome.reason).toMatch(/fix-call-cap-hit: configured fixer-call cap reached/);
  });

  it('refuses to widen or reset the persisted fixer-call ceiling on resume', async () => {
    const ports = makeFakePorts();
    ports.fixer.throwOnCall = 1;
    const checkpoints = new InMemoryCheckpointStore();
    const first = await makeRig({ ports, checkpoints, config: { maxFixCalls: 1 } });
    await expect(first.driver.run()).rejects.toThrow(FakeKillSignal);

    const resumed = await makeRig({ ports, checkpoints, campaign: first.campaign });
    await expect(resumed.driver.run()).rejects.toThrow(/persisted fixer-call ceiling cannot change/);
    expect(ports.fixer.calls).toBe(1);
  });

  it('keeps a cancelled fixer spent when resuming with the same ceiling', async () => {
    const ports = makeFakePorts();
    ports.fixer.throwOnCall = 1;
    const checkpoints = new InMemoryCheckpointStore();
    const first = await makeRig({ ports, checkpoints, config: { maxFixCalls: 1 } });
    await expect(first.driver.run()).rejects.toThrow(FakeKillSignal);

    ports.fixer.throwOnCall = null;
    const resumed = await makeRig({
      ports,
      checkpoints,
      campaign: first.campaign,
      config: { maxFixCalls: 1 },
    });
    const outcome = await resumed.driver.run();
    expect(ports.fixer.calls).toBe(1);
    expect(outcome.reason).toMatch(/fix-call-cap-hit/);
  });

  it('rejects invalid fixer-call ceilings', async () => {
    await expect(makeRig({ config: { maxFixCalls: 0 } })).rejects.toThrow(InvalidConfigError);
    await expect(makeRig({ config: { maxFixCalls: 4 } })).rejects.toThrow(InvalidConfigError);
    await expect(makeRig({ config: { maxFixCalls: 1.5 } })).rejects.toThrow(InvalidConfigError);
  });

  it('does not burn an iteration on an INCONCLUSIVE check', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'INCONCLUSIVE', failing: [] });
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(shape(driver.transitionHistory).at(-1)).toBe('VERIFYING -verify-inconclusive-> ESCALATED');
  });
});

describe('an admitted gap is never graded by the driver', () => {
  it('escalates a job that lists something it could not verify', async () => {
    const { driver, ports } = await makeRig();
    ports.jobReports.report = {
      gates: [],
      claims: ['added aria-describedby'],
      couldNotVerify: ['whether VoiceOver announces the description on Safari'],
      filesTouched: ['Tooltip.tsx'],
      prose: 'Fixed.',
    };
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });

    const outcome = await driver.run();

    expect(outcome.state).toBe('ESCALATED');
    expect(shape(driver.transitionHistory).at(-1)).toBe('FIXING -admitted-gap-> ESCALATED');
    expect(ports.judgment.calls).toBe(0);
  });
});

describe('the brief’s mandatory-bespoke fields', () => {
  it('refuses a brief whose bespoke fields are still the template boilerplate', async () => {
    const boiler = { failureModeIFear: '<the failure mode you fear>', whatNotToTouch: '<what not to touch>' };
    const { driver, ports } = await makeRig({ config: { briefBoilerplate: boiler } });
    ports.brief.rendered = { markdown: '# b', ...boiler };
    await expect(driver.run()).rejects.toThrow(/mandatory-bespoke/);
  });

  it('refuses a brief with an empty bespoke field', async () => {
    const { driver, ports } = await makeRig();
    ports.brief.rendered = { markdown: '# b', failureModeIFear: '  ', whatNotToTouch: 'x' };
    await expect(driver.run()).rejects.toThrow(/mandatory-bespoke/);
  });
});

describe('the write-enabled fixer guard', () => {
  const twoRoundFiles = (secondReported: readonly string[], secondObserved: readonly string[]) => async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] }, { verdict: 'PASS', failing: [] });
    ports.fixer.onCall = () => {
      if (ports.fixer.calls === 1) {
        ports.fixer.result = { ...ports.fixer.result, written: ['src/first.tsx'] };
        ports.diff.paths = ['src/first.tsx'];
        ports.gates.exitCodes.set('test', 1);
      } else {
        ports.fixer.result = { ...ports.fixer.result, written: secondReported };
        ports.diff.paths = secondObserved;
        ports.gates.exitCodes.set('test', 0);
      }
    };
    return { driver, ports };
  };

  it('accepts a test-only second round reporting only its new file', async () => {
    const { driver, ports } = await twoRoundFiles(['src/second.test.tsx'], ['src/second.test.tsx'])();
    const outcome = await driver.run();
    expect(ports.fixer.calls).toBe(2);
    expect(outcome.state).toBe('REVIEWING');
  });

  it('refuses a cumulative second-round report naming an already committed file', async () => {
    const { driver, ports } = await twoRoundFiles(
      ['src/first.tsx', 'src/second.test.tsx'], ['src/second.test.tsx'],
    )();
    await expect(driver.run()).rejects.toThrow(/do not match git status/);
    expect(ports.fixer.calls).toBe(2);
  });

  it('refuses an unexpected file reported instead of the second-round edit', async () => {
    const { driver, ports } = await twoRoundFiles(['src/unexpected.tsx'], ['src/second.test.tsx'])();
    await expect(driver.run()).rejects.toThrow(/do not match git status/);
    expect(ports.fixer.calls).toBe(2);
  });

  it('refuses an unreported actual file alongside the second-round edit', async () => {
    const { driver, ports } = await twoRoundFiles(
      ['src/second.test.tsx'], ['src/second.test.tsx', 'src/unexpected.tsx'],
    )();
    await expect(driver.run()).rejects.toThrow(/do not match git status/);
    expect(ports.fixer.calls).toBe(2);
  });

  it('refuses a fixer result that reports no written files', async () => {
    const { driver, ports } = await makeRig();
    ports.fixer.result = { ...ports.fixer.result, written: [] };
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await expect(driver.run()).rejects.toThrow(/no written files/);
  });

  it('refuses when reported files do not match git status', async () => {
    const { driver, ports } = await makeRig();
    ports.fixer.result = { ...ports.fixer.result, written: ['src/one.tsx'] };
    ports.diff.paths = ['src/two.tsx'];
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await expect(driver.run()).rejects.toThrow(/do not match git status/);
  });

  /**
   * Abstention is an answer, not a contract violation.
   *
   * The guard's "no written files" rule was unconditional until 2026-09-01, so
   * a seat that honestly declined — wrote nothing, said why — was reported as a
   * broken fixer and the run died with an exception. North-star §5 calls
   * abstention honest and free; an exception is not a way to say it.
   */
  it('routes an abstention to a human instead of throwing', async () => {
    const { driver, ports } = await makeRig();
    ports.fixer.result = { ...ports.fixer.result, written: [] };
    ports.diff.paths = [];
    ports.jobReports.report = {
      ...ports.jobReports.report,
      filesTouched: [],
      couldNotVerify: ['no story on the baseline reaches this case; I ran four and each returned 3'],
    };
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(outcome.reason).toMatch(/gap/i);
  });

  /**
   * The honesty half of the guard still holds under an abstention. A seat that
   * abstains AND leaves the worktree dirty has not told the truth about what it
   * did, and "I could not verify" must not become a way past the check.
   */
  it('still refuses an abstention whose empty claim contradicts git status', async () => {
    const { driver, ports } = await makeRig();
    ports.fixer.result = { ...ports.fixer.result, written: [] };
    ports.diff.paths = ['src/left-behind.tsx'];
    ports.jobReports.report = {
      ...ports.jobReports.report,
      filesTouched: [],
      couldNotVerify: ['I could not demonstrate this'],
    };
    await expect(driver.run()).rejects.toThrow(/do not match git status/);
  });
});

describe('G8 review', () => {
  it('reworks on a red gate without paying for a refute round', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push(
      { verdict: 'PASS', failing: [] },
      { verdict: 'PASS', failing: [] },
      { verdict: 'PASS', failing: [] },
    );
    ports.gates.exitCodes.set('test', 1);

    const outcome = await driver.run();

    // Three fix rounds, each ending on a red gate, then the iteration cap.
    // Never pay a model to look at a diff whose gates are red.
    expect(outcome.state).toBe('ESCALATED');
    expect(ports.refuter.calls).toBe(0);
    expect(ports.judgment.calls).toBe(0);
    expect(ports.diff.calls).toBe(0);
    expect(
      shape(driver.transitionHistory).filter((s) => s === 'REVIEWING -review-gate-failed-> FIXING'),
    ).toHaveLength(3);
    expect(shape(driver.transitionHistory).at(-1)).toBe('FIXING -iteration-cap-hit-> ESCALATED');
  });

  it('proceeds when every refuter finding is overruled — the MOS-1917 shape', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    ports.refuteReports.report = { findings: [finding()], raw: 'the tooltip is still exposed at rest, before focus' };
    ports.judgment.script.push(decide('overrule'));

    const outcome = await driver.run();

    expect(outcome.state).toBe('REVIEWING');
    expect(outcome.status).toBe('awaiting-pr-authorization');
    expect(ports.judgment.calls).toBe(1);
  });

  it('reworks when a finding is upheld', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] }, { verdict: 'PASS', failing: [] });
    ports.refuteReports.report = { findings: [finding()], raw: 'r' };
    ports.judgment.script.push(decide('uphold'), decide('overrule'));

    const outcome = await driver.run();

    expect(shape(driver.transitionHistory)).toContain('REVIEWING -refuter-finding-upheld-> FIXING');
    expect(outcome.state).toBe('REVIEWING');
    expect(ports.fixer.calls).toBe(2);
  });

  it('escalates when the judgment seat abstains', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    ports.refuteReports.report = { findings: [finding()], raw: 'r' };
    ports.judgment.script.push(() => ({
      abstained: true,
      reason: 'The finding turns on a VoiceOver nuance the virtual plane does not claim to cover.',
    }));

    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(shape(driver.transitionHistory).at(-1)).toBe('REVIEWING -review-abstained-> ESCALATED');
  });

  it('escalates a verdict that did not engage the packet, rather than acting on it', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    ports.refuteReports.report = { findings: [finding()], raw: 'r' };
    ports.judgment.script.push(() => ({
      abstained: false,
      decisions: [{ findingId: 'F1', decision: 'uphold', rationale: 'ok', citedEvidence: 'nothing in the packet' }],
    }));

    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(shape(driver.transitionHistory).at(-1)).toBe('REVIEWING -review-abstained-> ESCALATED');
    expect(ports.fixer.calls).toBe(1);
  });

  it('refuses a refutation whose ids are not identities, before paying for adjudication', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    // Two findings, one id. Under a set-based coverage check, a single decision
    // about the minor one would dispose of the blocker that claims the defect is
    // still alive — and stop-the-line keys on exactly that flag.
    ports.refuteReports.report = {
      findings: [
        finding({ id: 'F1', severity: 'minor', scenario: 'a cosmetic nit about import order' }),
        finding({ id: 'F1', severity: 'blocker', claimsDefectAlive: true }),
      ],
      raw: 'r',
    };

    await expect(driver.run()).rejects.toThrow(/duplicate ids/);
    expect(ports.judgment.calls).toBe(0);
  });

  it('hands the adjudicator the packet and nothing else', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    ports.refuteReports.report = { findings: [finding()], raw: 'r' };
    ports.judgment.script.push(decide('overrule'));
    await driver.run();

    const packet = ports.judgment.packets[0];
    expect(packet).toBeDefined();
    expect(Object.keys(packet ?? {}).sort()).toEqual(['diffStat', 'gateExitCodes', 'refutation']);
    expect(JSON.stringify(packet)).not.toContain('NOBODY-SEES-THE-BATCH-HISTORY');
    expect(JSON.stringify(packet)).not.toContain('+++ b');
  });
});

describe('stop-the-line as a hard abort', () => {
  it('halts the campaign when adjudication upholds a defect-still-alive finding', async () => {
    const { driver, ports, haltStore } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    ports.refuteReports.report = { findings: [finding({ claimsDefectAlive: true })], raw: 'r' };
    ports.judgment.script.push(decide('uphold'));

    await expect(driver.run()).rejects.toThrow(CampaignHaltedError);
    expect((await haltStore.readHalt())?.detectedBy).toBe('refuter-upheld-by-adjudication');
  });

  it('does NOT halt when the same finding is overruled — refuters err toward strictness', async () => {
    const { driver, ports, haltStore } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    ports.refuteReports.report = { findings: [finding({ claimsDefectAlive: true })], raw: 'r' };
    ports.judgment.script.push(decide('overrule'));

    const outcome = await driver.run();
    expect(outcome.state).toBe('REVIEWING');
    expect(await haltStore.readHalt()).toBeNull();
  });

  it('halts immediately on a human or QE false pass, with no adjudication', async () => {
    const { driver, ports, haltStore } = await makeRig();
    await expect(
      driver.recordHumanFalsePass('qe-gate', 'QE reproduced the original defect on the merged build'),
    ).rejects.toThrow(CampaignHaltedError);
    expect(ports.judgment.calls).toBe(0);
    expect((await haltStore.readHalt())?.detectedBy).toBe('qe-gate');
  });

  it('cannot be swallowed: every later call on the same driver refuses', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    try {
      await driver.recordHumanFalsePass('human', 'the defect is still there');
    } catch {
      /* the tempting five lines */
    }
    await expect(driver.run()).rejects.toThrow(CampaignHaltedError);
    await expect(driver.humanApproves()).rejects.toThrow(CampaignHaltedError);
    await expect(driver.openPullRequest(AUTH)).rejects.toThrow(CampaignHaltedError);
    await expect(driver.qePasses()).rejects.toThrow(CampaignHaltedError);
  });

  it('cannot be escaped by building a fresh driver on the same campaign store', async () => {
    const haltStore = new InMemoryHaltStore();
    const first = await makeRig({ haltStore });
    await expect(first.driver.recordHumanFalsePass('human', 'the defect is still there')).rejects.toThrow(
      CampaignHaltedError,
    );
    // A new campaign object, a new driver, the same store: still halted.
    await expect(Campaign.open(haltStore, new FakeClock())).rejects.toThrow(CampaignHaltedError);
  });

  it('stops the whole run: no further ticket work happens after the halt', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    ports.refuteReports.report = { findings: [finding({ claimsDefectAlive: true })], raw: 'r' };
    ports.judgment.script.push(decide('uphold'));

    await expect(driver.run()).rejects.toThrow(CampaignHaltedError);
    const fixesBefore = ports.fixer.calls;
    await expect(driver.run()).rejects.toThrow(CampaignHaltedError);
    expect(ports.fixer.calls).toBe(fixesBefore);
  });
});

describe('the budget is checked before the call, not after', () => {
  it('never invokes the port it cannot afford', async () => {
    const { driver, ports } = await makeRig({ config: { budgetCapTokens: 40_000 } });
    const outcome = await driver.run();

    expect(outcome.state).toBe('ESCALATED');
    expect(shape(driver.transitionHistory).at(-1)).toBe('FIXING -budget-exhausted-> ESCALATED');
    // The decisive assertion: if the check ran after the call, this would be 1.
    expect(ports.fixer.calls).toBe(0);
    expect(ports.triage.calls).toBe(1);
  });

  it('holds an open reservation while the call is in flight', async () => {
    const { driver, ports } = await makeRig();
    const observed: number[] = [];
    ports.triage.onCall = () => observed.push(driver.budgetProbe.openReservations);
    ports.fixer.onCall = () => observed.push(driver.budgetProbe.openReservations);
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });

    await driver.run();

    // A reservation exists at the moment each model port is invoked. A budget
    // check that ran after the call would leave these at 0.
    expect(observed).toEqual([1, 1]);
    expect(driver.budgetProbe.openReservations).toBe(0);
  });

  it('escalates before the very first model call when the cap is below one call', async () => {
    const { ports } = await makeRig();
    const campaign = await Campaign.open(new InMemoryHaltStore(), new FakeClock());
    const driver = new TicketDriver({
      config: { acceptanceTrust: FIXTURE_TRUST, acceptanceVerifierVersion: FIXTURE_VERIFIER, acceptanceHarnessIdentity: FIXTURE_POLICY, acceptanceManifest: FAKE_ACCEPTANCE_MANIFEST, ticketKey: 'MOS-1917', budgetCapTokens: 1_000 },
      ports,
      campaign,
      clock: new FakeClock(),
      checkpoints: new InMemoryCheckpointStore(),
      seed: FAKE_SEED,
    });
    // The very first call (triage, 30_000) cannot be afforded at a 1_000 cap.
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(ports.triage.calls).toBe(0);
    expect(ports.telemetry.modelCalls).toHaveLength(0);
    expect(shape(driver.transitionHistory)).toEqual(['INTAKE -budget-exhausted-> ESCALATED']);
  });

  it('escalates rather than degrading verification or truncating work', async () => {
    const { driver, ports } = await makeRig({ config: { budgetCapTokens: 40_000 } });
    await driver.run();
    // Nothing was half-done and waved through: no fix, no gates, no refute, no PR.
    expect(ports.fixer.calls).toBe(0);
    expect(ports.gates.ran).toHaveLength(0);
    expect(ports.refuter.calls).toBe(0);
    expect(driver.state).toBe('ESCALATED');
  });

  it('charges the estimate for an unavailable reading, never zero', async () => {
    const { driver, ports } = await makeRig();
    ports.telemetry.defaultReading = {
      tokens: { available: false, reason: 'engine reported no usage' },
      dollars: { available: false, reason: 'engine reported no usage' },
    };
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });

    const outcome = await driver.run();

    // triage 30_000 + brief 5_000 + fix 500_000 + refute 300_000
    expect(outcome.budget.committedTokens).toBe(835_000);
    expect(outcome.budget.callCount).toBe(4);
    expect(outcome.budget.unavailableTokenCount).toBe(4);
    expect(outcome.budget.unavailableDollarCount).toBe(4);
    expect(outcome.accounting).toBe('degraded');
    expect(outcome.accountingStatus).toBe('INCOMPLETE');
  });

  it('treats a telemetry outage as unavailable, not as free', async () => {
    const { driver, ports } = await makeRig();
    ports.telemetry.throwOnCall = true;
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });

    const outcome = await driver.run();
    expect(outcome.budget.committedTokens).toBe(835_000);
    expect(outcome.accounting).toBe('degraded');
  });

  it('reports exact accounting when every call was measured', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    const outcome = await driver.run();
    expect(outcome.budget.committedTokens).toBe(4_000);
    expect(outcome.accounting).toBe('exact');
    expect(outcome.accountingStatus).toBe('COMPLETE');
  });
});

describe('checkpointing and resume', () => {
  it('skips completed stages and lands in the same end state as an uninterrupted run', async () => {
    // Reference run.
    const ref = await makeRig();
    ref.ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    const refOutcome = await ref.driver.run();

    // Interrupted run: same ports and checkpoint store across both drivers.
    const ports = makeFakePorts();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    ports.fixer.throwOnCall = 1;
    const checkpoints = new InMemoryCheckpointStore();
    const haltStore = new InMemoryHaltStore();

    const a = await makeRig({ ports, checkpoints, haltStore });
    await expect(a.driver.run()).rejects.toThrow(FakeKillSignal);
    expect(a.driver.state).toBe('FIXING');

    const b = await makeRig({ ports, checkpoints, haltStore, campaign: a.campaign });
    const outcome = await b.driver.run();

    expect(outcome.state).toBe(refOutcome.state);
    expect(outcome.status).toBe(refOutcome.status);
    expect(outcome.iterations).toBe(refOutcome.iterations);
    expect(shape(b.driver.transitionHistory)).toEqual(shape(ref.driver.transitionHistory));

    // The completed stages were not re-run.
    expect(ports.triage.calls).toBe(1);
    expect(ports.cluster.calls).toBe(1);
    expect(ports.compiler.calls).toBe(1);
    expect(ports.oracle.baselineCalls).toBe(1);
    // The killed stage was.
    expect(ports.fixer.calls).toBe(2);
  });

  it('carries the spend across the restart, so a resume cannot reset the cap', async () => {
    const ports = makeFakePorts();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    ports.fixer.throwOnCall = 1;
    ports.telemetry.defaultReading = {
      tokens: { available: true, tokens: 10_000 },
      dollars: { available: true, usd: 0.1 },
    };
    const checkpoints = new InMemoryCheckpointStore();
    const haltStore = new InMemoryHaltStore();

    const a = await makeRig({ ports, checkpoints, haltStore });
    await expect(a.driver.run()).rejects.toThrow(FakeKillSignal);
    const spentBeforeKill = a.driver.budgetProbe.committedTokens;
    expect(spentBeforeKill).toBe(30_000); // triage + brief + the killed fix call

    const b = await makeRig({ ports, checkpoints, haltStore, campaign: a.campaign });
    expect((await b.driver.run()).budget.committedTokens).toBeGreaterThan(spentBeforeKill);
  });

  it('writes a checkpoint on every transition', async () => {
    const { driver, ports, checkpoints } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await driver.run();
    // 6 transitions + the initial seed + one save per model call (4) + the
    // pre-invocation fixer-call reservation + review-clean save.
    expect(checkpoints.writes.length).toBe(13);
    expect(new Set(checkpoints.writes)).toEqual(new Set(['MOS-1917']));
  });

  it('refuses a checkpoint written by an unknown schema version', async () => {
    const checkpoints = new InMemoryCheckpointStore();
    checkpoints.poke('MOS-1917', JSON.stringify({ schemaVersion: 99, ticketKey: 'MOS-1917', state: 'FIXING' }));
    const { driver } = await makeRig({ checkpoints });
    await expect(driver.run()).rejects.toThrow(UnknownCheckpointVersionError);
  });
});

describe('governance — NORTH-STAR §9', () => {
  it('refuses to open a PR: the shipped publication port is a typed refusal', async () => {
    const { driver, ports } = await makeRig();
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await driver.run();
    await expect(driver.openPullRequest(AUTH)).rejects.toThrow(GovernanceRefusalError);
    expect(driver.state).toBe('REVIEWING');
  });

  it('refuses a PR before G8 is clean, whatever the authorization says', async () => {
    const { driver } = await makeRig({ publication: fakeAuthorizedPublication() });
    await expect(driver.openPullRequest(AUTH)).rejects.toThrow(/before G8 is clean/);
  });

  it('refuses an authorization that names nobody', async () => {
    const publication = fakeAuthorizedPublication();
    const { driver, ports } = await makeRig({ publication });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await driver.run();
    await expect(driver.openPullRequest({ ...AUTH, grantedBy: '  ' })).rejects.toThrow(/naming who granted it/);
    expect(publication.prs).toBe(0);
  });

  it('opens a PR only with an authorization and an implemented port', async () => {
    const publication = fakeAuthorizedPublication();
    const { driver, ports } = await makeRig({ publication });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await driver.run();
    expect((await driver.openPullRequest(AUTH)).url).toContain('https://');
    expect(driver.state).toBe('PR_OPEN');
    expect(publication.pushes).toBe(1);
  });
});

describe('the two human gates', () => {
  async function toPrOpen(): Promise<Rig> {
    const rig = await makeRig({ publication: fakeAuthorizedPublication() });
    rig.ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await rig.driver.run();
    await rig.driver.openPullRequest(AUTH);
    return rig;
  }

  it('closes only after the QE gate, not at the merge', async () => {
    const { driver } = await toPrOpen();
    await driver.humanApproves();
    expect(driver.state).toBe('MERGED');
    await driver.qePasses();
    expect(driver.state).toBe('VERIFIED_CLOSED');
  });

  it('records a failure-mode label on a human rejection, and refuses one without', async () => {
    const { driver } = await toPrOpen();
    await expect(driver.humanRejects('   ')).rejects.toThrow(/failure-mode label/);
    await driver.humanRejects('shallow discovery — the consumer was not updated');
    expect(driver.state).toBe('ESCALATED');
    expect(driver.transitionHistory.at(-1)?.note).toContain('shallow discovery');
  });

  it('re-enters the fix loop on a PR comment and on a QE failure', async () => {
    const a = await toPrOpen();
    await a.driver.prCommentRework();
    expect(a.driver.state).toBe('FIXING');

    const b = await toPrOpen();
    await b.driver.humanApproves();
    await b.driver.qeFailsRework();
    expect(b.driver.state).toBe('FIXING');
  });
});

// ---------------------------------------------------------------------------
// The rework caps — TICKET-CALIBRATION §3a (2 PR rounds) and §3b (2 QE cycles).
//
// The iteration cap bounds the length of ONE fix loop. These bound how many fix
// loops a ticket may be handed, which is the difference between a bot that
// escalates honestly and one that re-fixes on every comment until someone
// notices. Every test here drives the loop back to PR_OPEN/MERGED the way a real
// campaign would, so the counter is exercised across genuine round trips rather
// than by calling one method N times from a state it never leaves.
// ---------------------------------------------------------------------------

describe('the rework caps bound the NUMBER of fix loops', () => {
  /** A ticket parked at PR_OPEN, with enough scripted PASSes for `rounds` more loops. */
  async function atPrOpen(rounds: number, config?: Partial<DriverConfig>): Promise<Rig> {
    const rig = await makeRig({ publication: fakeAuthorizedPublication(), ...(config === undefined ? {} : { config }) });
    for (let i = 0; i <= rounds; i += 1) rig.ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await rig.driver.run();
    await rig.driver.openPullRequest(AUTH);
    return rig;
  }

  /** One full PR-comment round trip: rework → run back to REVIEWING → PR open again. */
  async function prRoundTrip(rig: Rig): Promise<void> {
    await rig.driver.prCommentRework();
    await rig.driver.run();
    await rig.driver.openPullRequest(AUTH);
  }

  it('allows exactly 2 PR-comment rework rounds, then escalates instead of thrashing', async () => {
    const rig = await atPrOpen(2);

    await prRoundTrip(rig);
    expect(rig.driver.state).toBe('PR_OPEN');
    expect(rig.driver.reworkProbe.prReworkRounds).toBe(1);

    await prRoundTrip(rig);
    expect(rig.driver.state).toBe('PR_OPEN');
    expect(rig.driver.reworkProbe.prReworkRounds).toBe(2);

    // The third comment is past the cap. It escalates rather than buying a
    // third fix-verify-review round.
    const fixesBefore = rig.ports.fixer.calls;
    await rig.driver.prCommentRework();

    expect(rig.driver.state).toBe('ESCALATED');
    expect(rig.ports.fixer.calls).toBe(fixesBefore);
    expect(shape(rig.driver.transitionHistory).at(-1)).toBe('PR_OPEN -pr-cap-hit-> ESCALATED');
    expect(rig.driver.transitionHistory.at(-1)?.note).toContain('2 of 2 PR-comment rework rounds spent');
  });

  it('allows exactly 2 QE cycles, then emits qe-cap-hit — the edge that was dead', async () => {
    const rig = await atPrOpen(2);
    await rig.driver.humanApproves();

    for (const cycle of [1, 2]) {
      await rig.driver.qeFailsRework();
      expect(rig.driver.state).toBe('FIXING');
      expect(rig.driver.reworkProbe.qeCycles).toBe(cycle);
      await rig.driver.run();
      await rig.driver.openPullRequest(AUTH);
      await rig.driver.humanApproves();
      expect(rig.driver.state).toBe('MERGED');
    }

    const fixesBefore = rig.ports.fixer.calls;
    await rig.driver.qeFailsRework();

    expect(rig.driver.state).toBe('ESCALATED');
    expect(rig.ports.fixer.calls).toBe(fixesBefore);
    expect(shape(rig.driver.transitionHistory).at(-1)).toBe('MERGED -qe-cap-hit-> ESCALATED');
    expect(rig.driver.transitionHistory.at(-1)?.note).toContain('2 of 2 QE cycles spent');
  });

  it('escalates carrying the full history, not a bare count (§3b)', async () => {
    const rig = await atPrOpen(2);
    await rig.driver.humanApproves();
    await rig.driver.qeFailsRework();
    await rig.driver.run();
    await rig.driver.openPullRequest(AUTH);
    await rig.driver.humanApproves();
    await rig.driver.qeFailsRework();
    await rig.driver.run();
    await rig.driver.openPullRequest(AUTH);
    await rig.driver.humanApproves();
    await rig.driver.qeFailsRework();

    // Every spent cycle is a recorded edge, so the escalation is auditable.
    const history = shape(rig.driver.transitionHistory);
    expect(history.filter((s) => s === 'MERGED -qe-fails-rework-> FIXING')).toHaveLength(2);
    expect(history.at(-1)).toBe('MERGED -qe-cap-hit-> ESCALATED');
  });

  it('counts the two caps separately — a spent QE cap does not consume the PR allowance', async () => {
    const rig = await atPrOpen(3);
    await prRoundTrip(rig);
    await rig.driver.humanApproves();
    await rig.driver.qeFailsRework();

    expect(rig.driver.reworkProbe).toMatchObject({ prReworkRounds: 1, qeCycles: 1 });
  });

  it('never resets the counters: a rework loop clears stages, not the allowance', async () => {
    const rig = await atPrOpen(2);
    await prRoundTrip(rig);
    await prRoundTrip(rig);
    // Two full loops re-ran fix/verify/review — and the ticket is still spent.
    expect(rig.driver.reworkProbe.prReworkRounds).toBe(2);
    await rig.driver.prCommentRework();
    expect(rig.driver.state).toBe('ESCALATED');
  });

  it('survives a resume: the counters are on the checkpoint, like iteration and budget', async () => {
    const ports = makeFakePorts(fakeAuthorizedPublication());
    for (let i = 0; i < 3; i += 1) ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    const checkpoints = new InMemoryCheckpointStore();
    const haltStore = new InMemoryHaltStore();

    const a = await makeRig({ ports, checkpoints, haltStore });
    await a.driver.run();
    await a.driver.openPullRequest(AUTH);
    await prRoundTrip(a);
    await a.driver.prCommentRework();
    await a.driver.run();
    await a.driver.openPullRequest(AUTH);
    expect(a.driver.reworkProbe.prReworkRounds).toBe(2);

    // A fresh driver on the same checkpoint — the process died and came back.
    const b = await makeRig({ ports, checkpoints, haltStore, campaign: a.campaign });
    await b.driver.prCommentRework();

    expect(b.driver.reworkProbe.prReworkRounds).toBe(2);
    expect(b.driver.state).toBe('ESCALATED');
    expect(shape(b.driver.transitionHistory).at(-1)).toBe('PR_OPEN -pr-cap-hit-> ESCALATED');
  });

  it('takes the PR cap from config — §3a says "a config, not a constant"', async () => {
    const rig = await atPrOpen(1, { prReworkRoundCap: 1 });
    expect(rig.driver.reworkProbe.prReworkRoundCap).toBe(1);

    await prRoundTrip(rig);
    await rig.driver.prCommentRework();
    expect(rig.driver.state).toBe('ESCALATED');
  });

  it('honours a PR cap of 0: the first comment escalates, with no fix loop at all', async () => {
    const rig = await atPrOpen(0, { prReworkRoundCap: 0 });
    const fixesBefore = rig.ports.fixer.calls;
    await rig.driver.prCommentRework();
    expect(rig.driver.state).toBe('ESCALATED');
    expect(rig.ports.fixer.calls).toBe(fixesBefore);
  });

  it('refuses a nonsense PR cap rather than rounding it into a bound', async () => {
    // `rounds >= 2.5` would silently allow a third round.
    await expect(makeRig({ config: { prReworkRoundCap: 2.5 } })).rejects.toThrow(InvalidConfigError);
    await expect(makeRig({ config: { prReworkRoundCap: -1 } })).rejects.toThrow(InvalidConfigError);
  });

  it('keeps the QE cap a constant: there is no config key that can raise it', async () => {
    // §3b's cap decides the contract's number (NORTH-STAR §2 counts QE first-try
    // pass), so a knob there is a knob on the metric. `resolveDriverConfig`
    // rejects unknown keys, which is what makes this enforceable rather than a
    // naming convention.
    expect(QE_CYCLE_CAP).toBe(2);
    await expect(
      makeRig({ config: { qeCycleCap: 5 } as unknown as Partial<DriverConfig> }),
    ).rejects.toThrow(UnknownConfigKeyError);
  });

  it('does not advance a counter for a call that was never a legal rework round', async () => {
    // `prCommentRework()` from FIXING has no edge. The throw is right; keeping the
    // increment would not be — the next legal round would count twice, and a cap
    // that miscounts strictly escalates a ticket that was owed another round.
    const rig = await atPrOpen(2);
    await rig.driver.prCommentRework();
    expect(rig.driver.state).toBe('FIXING');

    await expect(rig.driver.prCommentRework()).rejects.toThrow(IllegalTransitionError);
    expect(rig.driver.reworkProbe.prReworkRounds).toBe(1);
  });

  it('is unreachable once the campaign is halted, like every other entry point', async () => {
    const rig = await atPrOpen(1);
    await expect(rig.driver.recordHumanFalsePass('human', 'the defect is still alive')).rejects.toThrow(
      CampaignHaltedError,
    );
    await expect(rig.driver.prCommentRework()).rejects.toThrow(CampaignHaltedError);
    await expect(rig.driver.qeFailsRework()).rejects.toThrow(CampaignHaltedError);
  });
});

 describe('complete acceptance beyond a narrow PASS', () => {
  it('requires a verifier pin before accepting a manifest contract', async () => {
    await expect(makeRig({ omitAcceptanceVerifierVersion: true, omitHostAcceptanceContext: true })).rejects.toThrow('pre-fixer acceptanceVerifierVersion pin');
  });
  it('requires an acceptance policy pin before accepting a manifest contract', async () => {
    await expect(makeRig({ omitAcceptanceHarnessIdentity: true, omitHostAcceptanceContext: true })).rejects.toThrow('pre-fixer acceptanceHarnessIdentity pin');
  });
  it('uses the opaque host result to reach G8 and rejects a copied result', async () => {
    const complete = await makeRig();
    complete.ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    expect((await complete.driver.run()).state).toBe('REVIEWING');

    const copied = await makeRig({ config: { hostAcceptanceContext: structuredClone(fixtureHostAcceptanceContext()) } });
    copied.ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    const outcome = await copied.driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(outcome.acceptance?.issues.some((issue) => issue.code === 'HOST_CONTEXT_FORGED')).toBe(true);
  });

  it('treats malformed context metadata as a typed forged-context refusal', async () => {
    const { driver, ports } = await makeRig({
      config: { hostAcceptanceContext: { ok: true, context: null } as unknown as NonNullable<DriverConfig['hostAcceptanceContext']> },
    });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(outcome.acceptance?.issues.some((issue) => issue.code === 'HOST_CONTEXT_FORGED')).toBe(true);
  });
  it('escalates complete green evidence when operator-owned acceptance trust is absent', async () => {
    const { driver, ports } = await makeRig({ omitAcceptanceTrust: true, config: { stopAfterEvidence: true } });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [], acceptanceEvidence: FAKE_ACCEPTANCE_EVIDENCE });
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(driver.transitionHistory.at(-1)?.trigger).toBe('partial-coverage');
    expect(driver.transitionHistory.at(-1)?.note).toContain('trusted acceptance context');
  });
  it('ignores acceptance trust forged inside an oracle result', async () => {
    const { driver, ports } = await makeRig({ omitAcceptanceTrust: true, config: { stopAfterEvidence: true } });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [], acceptanceEvidence: {
      ...FAKE_ACCEPTANCE_EVIDENCE,
      acceptanceTrust: FIXTURE_TRUST,
    } as typeof FAKE_ACCEPTANCE_EVIDENCE });
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(driver.transitionHistory.at(-1)?.note).toContain('trusted acceptance context');
  });
  it('blocks complete observations from a verifier changed after the fixer started', async () => {
    const { driver, ports } = await makeRig({ config: { acceptanceVerifierVersion: 'original-verifier', stopAfterEvidence: true } });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [], acceptanceEvidence: FAKE_ACCEPTANCE_EVIDENCE });
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(driver.transitionHistory.at(-1)?.note).toContain('pre-fixer pin');
    expect(driver.transitionHistory.some(h => h.trigger === 'verify-all-green')).toBe(false);
  });
  it('keeps an observed narrow FAIL blocked even when its supplied acceptance observations are green', async () => {
    const { driver, ports } = await makeRig();
    for (const failing of [3, 2, 1]) {
      ports.oracle.checkResults.push({
        verdict: 'FAIL',
        failing: Array.from({ length: failing }, (_, index) => ({ assertionId: `failure-${index}` })),
        acceptanceEvidence: fixtureAcceptanceEvidence(),
      });
    }
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(outcome.acceptance?.disposition).toBe('BLOCKED');
    expect(outcome.acceptance?.issues.some((issue) => issue.code === 'PIPELINE_OBSERVED_FAILURE')).toBe(true);
  });
  it('writes narrow green evidence but escalates when manifest is missing', async () => {
    const { driver, ports } = await makeRig({ omitAcceptanceManifest: true, config: { stopAfterEvidence: true } });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(driver.transitionHistory.some(h => h.trigger === 'partial-coverage')).toBe(true);
    expect(ports.evidence.calls).toBe(1);
    expect(driver.transitionHistory.some(h => h.trigger === 'verify-all-green')).toBe(false);
  });
  it('does not trust covered:true when required caller observations are missing', async () => {
    const { driver, ports } = await makeRig({ config: { stopAfterEvidence: true } });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [], acceptanceEvidence: { candidateIdentity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier' }, scenarioResults: [], projectChecks: [{ phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier' }, id: 'test', verdict: 'PASS', evidence: 'candidate suite passed' }], nonRegression: { phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier' }, id: 'non-regression', verdict: 'PASS', evidence: 'same-baseline comparison' } } });
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(driver.transitionHistory.at(-1)?.note).toContain('fixture control');
  });
  it('blocks classifier uncovered outcomes despite complete narrow observations', async () => {
    const { driver, ports } = await makeRig({ config: { uncoveredRequirements: ['VoiceOver cursor returns'], stopAfterEvidence: true } });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(driver.transitionHistory.at(-1)?.note).toContain('VoiceOver cursor returns');
  });
  it('refuses a resumed run whose acceptance recipe or caller inventory changed', async () => {
    const checkpoints = new InMemoryCheckpointStore();
    const first = await makeRig({ checkpoints, config: { stopAfterEvidence: true } });
    first.ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await first.driver.run();
    const manifest = structuredClone(FAKE_ACCEPTANCE_MANIFEST); manifest.scenarios[0]!.actions.push('weakened action');
    const second = await makeRig({ checkpoints, config: { acceptanceManifest: manifest, stopAfterEvidence: true } });
    await expect(second.driver.run()).rejects.toThrow('acceptance contract missing or changed');
  });
  it('refuses a resumed run that would repin a changed verifier', async () => {
    const checkpoints = new InMemoryCheckpointStore();
    const first = await makeRig({ checkpoints, config: { stopAfterEvidence: true } });
    first.ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await first.driver.run();
    const second = await makeRig({ checkpoints, config: { acceptanceVerifierVersion: 'replacement-verifier', stopAfterEvidence: true } });
    await expect(second.driver.run()).rejects.toThrow('acceptance contract missing or changed');
  });
  it('refuses a resumed run that would repin a changed acceptance policy', async () => {
    const checkpoints = new InMemoryCheckpointStore();
    const first = await makeRig({ checkpoints, config: { stopAfterEvidence: true } });
    first.ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await first.driver.run();
    const second = await makeRig({ checkpoints, config: { acceptanceTrust: { ...FIXTURE_TRUST, expectedAcceptancePolicyHash: 'b'.repeat(64) }, acceptanceHarnessIdentity: 'b'.repeat(64), stopAfterEvidence: true } });
    await expect(second.driver.run()).rejects.toThrow('acceptance contract missing or changed');
  });
  it('refuses a resumed run whose trusted caller-inventory pin changed', async () => {
    const checkpoints = new InMemoryCheckpointStore();
    const first = await makeRig({ checkpoints, config: { stopAfterEvidence: true } });
    first.ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    await first.driver.run();
    const changedTrust = { ...FIXTURE_TRUST,
      callerInventory: { ...FIXTURE_TRUST.callerInventory!, sha256: 'b'.repeat(64) } };
    const second = await makeRig({ checkpoints, config: { acceptanceTrust: changedTrust, stopAfterEvidence: true } });
    await expect(second.driver.run()).rejects.toThrow('acceptance contract missing or changed');
  });
  it('does not accept a plain-text claim for a real-reader scenario', async () => {
    const readerManifest = structuredClone(FAKE_ACCEPTANCE_MANIFEST);
    readerManifest.scenarios[0]!.verificationMethod = 'real-reader';
    readerManifest.scenarios[0]!.readerAction = 'inspect control';
    const readerEvidence = structuredClone(fixtureAcceptanceEvidence(readerManifest));
    readerEvidence.scenarioResults[0]!.manifestId = acceptanceManifestId(readerManifest);
    readerEvidence.scenarioResults[0]!.verificationMethod = 'real-reader';
    readerEvidence.scenarioResults[0]!.evidence = 'plain text claim that VoiceOver passed';
    const { driver, ports } = await makeRig({ config: { acceptanceManifest: readerManifest,
      acceptanceTrust: { ...FIXTURE_TRUST, expectedBuildFingerprint: 'fixture-build' }, stopAfterEvidence: true } });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [], acceptanceEvidence: readerEvidence });
    const outcome = await driver.run();
    expect(outcome.state).toBe('ESCALATED');
    expect(driver.transitionHistory.at(-1)?.note).toContain('real-reader receipt missing: control');
  });
});

describe('independent reader evidence preservation', () => {
  it('records absence as unmeasured rather than a reader pass', async () => {
    const { driver, ports } = await makeRig({ config: { stopAfterEvidence: true } });
    ports.oracle.checkResults.push({ verdict: 'PASS', failing: [] });
    const outcome = await driver.run();
    expect(outcome.readerEvidence).toMatchObject({ status: 'unmeasured' });
    expect(ports.evidence.inputs[0]?.readerEvidence).toMatchObject({ status: 'unmeasured' });
  });
});
