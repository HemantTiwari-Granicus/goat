import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptWithoutHostContext, adjudicateAcceptance, type HostAcceptanceContextResult } from '@wcag-bot/acceptance';
import { createTools, SessionStore } from '@wcag-bot/mcp-server';
import {
  Campaign,
  FAKE_SEED,
  FakeClock,
  InMemoryCheckpointStore,
  InMemoryHaltStore,
  TicketDriver,
  makeFakePorts,
} from '@wcag-bot/driver';
import type { AcceptanceInput } from '@wcag-bot/assertion-spec';
import { run as runCli, type Io } from '../src/commands.js';
import {
  ACCEPTANCE_PARITY_CASE_COUNT,
  ACCEPTANCE_PARITY_RECORD_COUNT,
  ACCEPTANCE_PARITY_SURFACES,
  ACCEPTANCE_MOSAIC_CONTROL_RECORD_COUNT,
  ACCEPTANCE_MOSAIC_REPLAY_RECORD_COUNT,
  createAcceptanceParityFixture,
  exactMutationSurfacesFor,
  type AcceptanceParityFixture,
} from './acceptance-parity-fixture.js';

type Decision = ReturnType<typeof adjudicateAcceptance>;

function issueCodes(decision: Decision): string[] {
  return decision.issues.map(issue => issue.code);
}

async function throughMcpAccept(
  hostContext: HostAcceptanceContextResult | undefined,
  input: Record<string, unknown>,
  acceptanceTrust?: AcceptanceParityFixture['trust'],
): Promise<Decision> {
  const options = {
    ...(hostContext === undefined ? {} : { hostAcceptanceContext: hostContext }),
    ...(acceptanceTrust === undefined ? {} : { acceptanceTrust }),
  };
  const tool = createTools(new SessionStore(), options).find(entry => entry.name === 'wcag_accept_task');
  if (!tool) throw new Error('wcag_accept_task is missing');
  const result = await tool.handle(input);
  const payload = result.content.at(-1);
  if (!payload || payload.type !== 'text') throw new Error('wcag_accept_task omitted its JSON payload');
  return JSON.parse(payload.text) as Decision;
}

const fixtureModule = (name: string): string => new URL(`./${name}`, import.meta.url).href;

async function throughMcpRun(
  fixture: AcceptanceParityFixture,
  caseId: string,
  hostContext: HostAcceptanceContextResult | undefined,
  input: Record<string, unknown>,
  replayEvidence?: Record<string, unknown>,
  acceptanceTrust?: AcceptanceParityFixture['trust'],
): Promise<Decision> {
  process.env['WCAG_ACCEPTANCE_PARITY_CASE'] = caseId;
  const previousReplayEvidence = process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'];
  if (replayEvidence !== undefined) process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'] = JSON.stringify(replayEvidence);
  const options = {
    ...(hostContext === undefined ? {} : { hostAcceptanceContext: hostContext }),
    ...(acceptanceTrust === undefined ? {} : { acceptanceTrust }),
  };
  const tool = createTools(new SessionStore(), options).find(entry => entry.name === 'wcag_run_ticket');
  if (!tool) throw new Error('wcag_run_ticket is missing');
  try {
    const result = await tool.handle({
      ...(caseId === 'missing-host' && replayEvidence === undefined
        ? {}
        : { acceptanceManifest: input['manifest'] ?? fixture.manifest }),
      ticket: { key: fixture.manifest.ticketKey, url: 'https://example.test/PARITY-1', title: 'parity', body: 'Escape retains data' },
      substrate: { kind: 'page', url: 'https://example.test/parity' },
      intendedScope: null,
      classification: { key: 'act:97a4e1', params: {} },
      fixerModule: fixtureModule('stub-fixer.mjs'),
    });
    const payload = result.content.at(-1);
    if (!payload || payload.type !== 'text') throw new Error('wcag_run_ticket omitted its JSON payload');
    const parsed = JSON.parse(payload.text) as { status: string; acceptance?: Decision };
    if (parsed.status !== 'ran' || parsed.acceptance === undefined) throw new Error(`wcag_run_ticket did not run: ${payload.text}`);
    return parsed.acceptance;
  } finally {
    if (replayEvidence !== undefined) {
      if (previousReplayEvidence === undefined) delete process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'];
      else process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'] = previousReplayEvidence;
    }
  }
}

async function throughCliRun(
  fixture: AcceptanceParityFixture,
  entry: AcceptanceParityFixture['cases'][number],
  replayEvidence?: Record<string, unknown>,
): Promise<Decision> {
  process.env['WCAG_ACCEPTANCE_PARITY_CASE'] = entry.id;
  const profilePath = join(fixture.root, `${entry.id}-profile.json`);
  const trustPath = join(fixture.root, `${entry.id}-trust.json`);
  const inputPath = join(fixture.root, `${entry.id}-input.json`);
  writeFileSync(profilePath, JSON.stringify(entry.hostProfile));
  writeFileSync(trustPath, JSON.stringify(entry.hostTrust));
  process.env['WCAG_ACCEPTANCE_PROFILE_PATH'] = profilePath;
  process.env['WCAG_ACCEPTANCE_TRUST_PATH'] = trustPath;
  const manifest = entry.id === 'manifest' ? fixture.manifest : entry.input['manifest'] ?? fixture.manifest;
  writeFileSync(inputPath, JSON.stringify({
    ...(entry.id === 'missing-host' ? {} : { acceptanceManifest: manifest }),
    ...(entry.input['acceptanceTrust'] === undefined ? {} : { acceptanceTrust: entry.input['acceptanceTrust'] }),
    ticket: { key: fixture.manifest.ticketKey, url: 'https://example.test/PARITY-1', title: 'parity', body: 'Escape retains data' },
    substrate: { kind: 'page', url: 'https://example.test/parity' },
    intendedScope: null,
    classification: { key: 'act:97a4e1', params: {} },
  }));
  const out: string[] = [];
  const io: Io = { out: value => void out.push(value), err: () => {} };
  const previousReplayEvidence = process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'];
  if (replayEvidence !== undefined) process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'] = JSON.stringify(replayEvidence);
  let exit: number;
  try {
    exit = await runCli(['run', '--input', inputPath, '--fixer', fixtureModule('stub-fixer.mjs'), '--ledger', 'false', '--json'], io);
  } finally {
    if (replayEvidence !== undefined) {
      if (previousReplayEvidence === undefined) delete process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'];
      else process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'] = previousReplayEvidence;
    }
  }
  const payload = out.find(value => value.trimStart().startsWith('{'));
  if (!payload) throw new Error(`wcag run omitted JSON output (exit ${exit}): ${out.join('\n')}`);
  const parsed = JSON.parse(payload) as { acceptance: Decision };
  return parsed.acceptance;
}

async function throughDriver(
  fixture: AcceptanceParityFixture,
  entry: AcceptanceParityFixture['cases'][number],
  replayEvidence?: Record<string, unknown>,
  replayLegacyAuthority = false,
): Promise<Decision> {
  const clock = new FakeClock();
  const campaign = await Campaign.open(new InMemoryHaltStore(), clock);
  const ports = makeFakePorts();
  ports.oracle.checkResults.push({
    verdict: 'PASS',
    failing: [],
    acceptanceEvidence: (replayEvidence ?? entry.input) as Omit<AcceptanceInput, 'manifest'>,
  });
  const replayIdentity = replayEvidence?.['candidateIdentity'] as { readonly verifierVersion?: unknown } | undefined;
  const driver = new TicketDriver({
    config: {
      ticketKey: fixture.manifest.ticketKey,
      budgetCapTokens: 2_000_000,
      stopAfterEvidence: true,
      ...(entry.hostContext === undefined ? {} : { hostAcceptanceContext: entry.hostContext }),
      ...(replayLegacyAuthority ? {
        acceptanceManifest: fixture.manifest,
        acceptanceTrust: fixture.trust,
        acceptanceVerifierVersion: replayIdentity?.verifierVersion as string,
        acceptanceHarnessIdentity: fixture.trust.expectedAcceptancePolicyHash!,
      } : {}),
    },
    ports,
    campaign,
    clock,
    checkpoints: new InMemoryCheckpointStore(),
    seed: FAKE_SEED,
  });
  const outcome = await driver.run();
  if (outcome.acceptance === null) throw new Error(`driver omitted acceptance for ${entry.id}`);
  return outcome.acceptance;
}

const cleanRegressionScan = () => ({
  engine: { name: 'axe-core', version: '4.13.0', sourceSha256: 'a'.repeat(64) },
  findings: [],
  incomplete: [],
  scanError: null,
  allIdentifiable: true,
  intendedScope: '#open',
  coversDocument: false,
  scopeMatched: 1,
  outsideElements: 2,
  totalElements: 3,
});

async function throughMosaic(
  fixture: AcceptanceParityFixture,
  entry: AcceptanceParityFixture['cases'][number],
): Promise<{ readonly acceptance: Decision; readonly acceptanceEvidence: Record<string, unknown>; readonly manifest: AcceptanceParityFixture['manifest'] }> {
  // This is a JavaScript eval package by policy; its browser/process boundary
  // is the public injected `deps` argument, while all acceptance code stays real.
  // @ts-expect-error eval/mosaic is intentionally JavaScript and has no declaration output
  const { runAcceptance } = await import('../../../eval/mosaic/lib.mjs') as {
    runAcceptance(opts: Record<string, unknown>, deps: Record<string, unknown>): Promise<{ acceptance: Decision; acceptanceEvidence: Record<string, unknown> }>;
  };
  const rawManifest = entry.id === 'manifest' ? entry.input['manifest'] : fixture.manifest;
  const manifest = rawManifest as AcceptanceParityFixture['manifest'];
  const specPath = join(fixture.root, `${entry.id}-mosaic-spec.json`);
  writeFileSync(specPath, JSON.stringify(fixture.acceptanceScenarios[0]!.spec));
  let ref = 'base';
  let gateCall = 0;
  const verifierVersion = fixture.cases[0]!.input.candidateIdentity as { readonly verifierVersion: string; readonly acceptancePolicyHash: string };
  const fixIdentity = entry.input.candidateIdentity as { readonly candidateCommit: string; readonly verifierVersion: string; readonly acceptancePolicyHash: string };
  const deps = {
    log() {},
    async mkTempWorktreeDir() { return fixture.root; },
    async gitWorktreeAdd(_repo: string, _dir: string, revision: string) { ref = revision; gateCall = 0; },
    async gitWorktreeRemove() {},
    async installDeps() {},
    async buildEsm() {},
    async startStorybook() { return { async stop() {} }; },
    async waitForHttp200() {},
    async waitForPortFree() {},
    async readCandidateIdentity() {
      return ref === 'base'
        ? { candidateCommit: 'base', verifierVersion: verifierVersion.verifierVersion, acceptancePolicyHash: verifierVersion.acceptancePolicyHash }
        : fixIdentity;
    },
    async runProjectChecks(_workDir: string, ids: readonly string[]) {
      const checks = ids.map(id => ({ id, verdict: 'PASS', evidence: 'host command exited 0' }));
      return entry.id === 'order-invariance' ? checks.reverse() : checks;
    },
    async runGate(spec: AcceptanceParityFixture['acceptanceScenarios'][number]['spec']) {
      const primary = gateCall++ === 0;
      const baseline = ref === 'base';
      const verdict = baseline ? 'FAIL' : 'PASS';
      const regressionScan = cleanRegressionScan();
      if (entry.id === 'regression' && !baseline) {
        regressionScan.findings.push({
          ruleId: 'parity-regression',
          identity: { key: `new-${primary ? 'primary' : spec.specId}`, nodeIdentifiable: true, descriptor: 'new parity regression' },
          inTargetScope: true,
        } as never);
      }
      return {
        verdict,
        evidence: `${baseline ? 'baseline' : 'candidate'} ${primary ? 'primary' : spec.specId}: ${verdict}`,
        regressionScan,
        raw: {
          specId: spec.specId,
          verifierVersion: fixIdentity.verifierVersion,
          verdict,
          target: spec.assertions.map(assertion => ({
            assertionId: assertion.id,
            status: baseline ? 'fail' : 'pass',
            actual: baseline ? 'reproduced' : 'fixed',
          })),
        },
      };
    },
  };
  const result = await runAcceptance({
    targetRepo: fixture.root,
    story: 'parity-0',
    specPath,
    baselineRef: 'base',
    fixRef: fixIdentity.candidateCommit,
    port: 10021,
    acceptanceManifest: manifest,
    acceptanceScenarios: entry.id === 'missing-evidence' ? [] : fixture.acceptanceScenarios,
    acceptanceTrust: fixture.trust,
    hostAcceptanceContext: entry.hostContext,
  }, deps);
  return { acceptance: result.acceptance, acceptanceEvidence: result.acceptanceEvidence, manifest };
}

describe('trusted acceptance parity matrix', () => {
  let fixture: AcceptanceParityFixture;
  const previousRunner = process.env['WCAG_BOT_RUNNER'];
  const previousPolicy = process.env['WCAG_ACCEPTANCE_PARITY_POLICY'];
  const previousCase = process.env['WCAG_ACCEPTANCE_PARITY_CASE'];
  const previousManifest = process.env['WCAG_ACCEPTANCE_PARITY_MANIFEST'];
  const previousReplayEvidence = process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'];
  const previousProfile = process.env['WCAG_ACCEPTANCE_PROFILE_PATH'];
  const previousTrust = process.env['WCAG_ACCEPTANCE_TRUST_PATH'];
  beforeAll(() => {
    fixture = createAcceptanceParityFixture();
    delete process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'];
    process.env['WCAG_BOT_RUNNER'] = fixtureModule('acceptance-parity-runner.mjs');
    process.env['WCAG_ACCEPTANCE_PARITY_POLICY'] = fixture.trust.expectedAcceptancePolicyHash!;
    process.env['WCAG_ACCEPTANCE_PARITY_MANIFEST'] = JSON.stringify(fixture.manifest);
  });
  afterAll(() => {
    fixture.cleanup();
    if (previousRunner === undefined) delete process.env['WCAG_BOT_RUNNER']; else process.env['WCAG_BOT_RUNNER'] = previousRunner;
    if (previousPolicy === undefined) delete process.env['WCAG_ACCEPTANCE_PARITY_POLICY']; else process.env['WCAG_ACCEPTANCE_PARITY_POLICY'] = previousPolicy;
    if (previousCase === undefined) delete process.env['WCAG_ACCEPTANCE_PARITY_CASE']; else process.env['WCAG_ACCEPTANCE_PARITY_CASE'] = previousCase;
    if (previousManifest === undefined) delete process.env['WCAG_ACCEPTANCE_PARITY_MANIFEST']; else process.env['WCAG_ACCEPTANCE_PARITY_MANIFEST'] = previousManifest;
    if (previousReplayEvidence === undefined) delete process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE']; else process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'] = previousReplayEvidence;
    if (previousProfile === undefined) delete process.env['WCAG_ACCEPTANCE_PROFILE_PATH']; else process.env['WCAG_ACCEPTANCE_PROFILE_PATH'] = previousProfile;
    if (previousTrust === undefined) delete process.env['WCAG_ACCEPTANCE_TRUST_PATH']; else process.env['WCAG_ACCEPTANCE_TRUST_PATH'] = previousTrust;
  });

  it('freezes twelve mutation cases and truthful public-surface reachability', () => {
    expect(fixture.cases).toHaveLength(ACCEPTANCE_PARITY_CASE_COUNT);
    expect(ACCEPTANCE_PARITY_SURFACES).toHaveLength(6);
    expect(ACCEPTANCE_PARITY_RECORD_COUNT).toBe(47);
    expect(ACCEPTANCE_MOSAIC_CONTROL_RECORD_COUNT).toBe(11);
    expect(ACCEPTANCE_MOSAIC_REPLAY_RECORD_COUNT).toBe(42);
    expect(exactMutationSurfacesFor('baseline-ready')).toEqual(['mcp-accept', 'mcp-run', 'cli-run', 'driver']);
    expect(exactMutationSurfacesFor('forged-context')).toEqual(['mcp-accept', 'mcp-run', 'driver']);
    expect(fixture.cases.map(entry => entry.id)).toEqual([
      'baseline-ready',
      'profile-command', 'candidate', 'verifier', 'manifest', 'artifact',
      'forged-trust', 'forged-context', 'missing-host',
      'missing-evidence', 'regression', 'order-invariance',
    ]);
  });

  it('returns identical dispositions and stable issue codes through serialized and in-memory surfaces', async () => {
    const records: { caseId: string; surface: string; disposition: string; codes: string[] }[] = [];
    for (const entry of fixture.cases) {
      const direct = adjudicateAcceptance(entry.hostContext, entry.input);
      const mcpAccept = await throughMcpAccept(entry.hostContext, entry.input);
      const mcpRun = await throughMcpRun(fixture, entry.id, entry.hostContext, entry.input);
      const cliRun = entry.id === 'forged-context' ? null : await throughCliRun(fixture, entry);
      const driver = await throughDriver(fixture, entry);
      expect(mcpAccept.disposition, entry.id).toBe(direct.disposition);
      expect(issueCodes(mcpAccept), entry.id).toEqual(issueCodes(direct));
      expect(mcpRun.disposition, entry.id).toBe(direct.disposition);
      expect(issueCodes(mcpRun), entry.id).toEqual(issueCodes(direct));
      if (cliRun !== null) {
        expect(cliRun.disposition, entry.id).toBe(direct.disposition);
        expect(issueCodes(cliRun), entry.id).toEqual(issueCodes(direct));
      }
      expect(driver.disposition, entry.id).toBe(direct.disposition);
      expect(issueCodes(driver), entry.id).toEqual(issueCodes(direct));
      expect(direct.disposition, entry.id).toBe(entry.disposition);
      if (entry.code === null) expect(issueCodes(direct), entry.id).toEqual([]);
      else expect(issueCodes(direct), entry.id).toContain(entry.code);
      records.push(
        { caseId: entry.id, surface: 'mcp-accept', disposition: mcpAccept.disposition, codes: issueCodes(mcpAccept) },
        { caseId: entry.id, surface: 'mcp-run', disposition: mcpRun.disposition, codes: issueCodes(mcpRun) },
        { caseId: entry.id, surface: 'driver', disposition: driver.disposition, codes: issueCodes(driver) },
      );
      if (cliRun !== null) records.push(
        { caseId: entry.id, surface: 'cli-run', disposition: cliRun.disposition, codes: issueCodes(cliRun) },
      );
    }
    expect(records).toHaveLength(ACCEPTANCE_PARITY_RECORD_COUNT);
  });

  it('replays Mosaic-produced evidence with exact issue-code parity at every reachable entry point', async () => {
    const controls: { caseId: string; codes: string[] }[] = [];
    const replayRecords: { caseId: string; surface: string; codes: string[] }[] = [];
    for (const entry of fixture.cases) {
      // Mosaic receives trust only from its host options, so there is no raw
      // fixer-trust channel corresponding to the forged-trust control.
      if (entry.id === 'forged-trust') continue;
      const mosaic = await throughMosaic(fixture, entry);
      expect(mosaic.acceptance.disposition, entry.id).toBe(entry.disposition);
      if (entry.code === null) expect(issueCodes(mosaic.acceptance), entry.id).toEqual([]);
      else expect(issueCodes(mosaic.acceptance), entry.id).toContain(entry.code);
      controls.push({ caseId: entry.id, codes: issueCodes(mosaic.acceptance) });

      // Replay the bytes Mosaic actually produced. This keeps [] distinct from
      // undefined evidence and preserves its measured non-regression result.
      const replayInput = entry.hostContext === undefined || entry.id === 'manifest'
        ? { ...mosaic.acceptanceEvidence, manifest: mosaic.manifest }
        : mosaic.acceptanceEvidence;
      const direct = entry.hostContext === undefined
        ? acceptWithoutHostContext(replayInput, fixture.trust)
        : adjudicateAcceptance(entry.hostContext, mosaic.acceptanceEvidence, [mosaic.manifest]);
      expect(mosaic.acceptance.disposition, entry.id).toBe(direct.disposition);
      expect(issueCodes(mosaic.acceptance), entry.id).toEqual(issueCodes(direct));

      const mcpAccept = await throughMcpAccept(
        entry.hostContext,
        replayInput,
        entry.hostContext === undefined ? fixture.trust : undefined,
      );
      expect(mcpAccept.disposition, entry.id).toBe(direct.disposition);
      expect(issueCodes(mcpAccept), entry.id).toEqual(issueCodes(direct));
      replayRecords.push({ caseId: entry.id, surface: 'mcp-accept', codes: issueCodes(mcpAccept) });

      const mcpRun = await throughMcpRun(
        fixture,
        entry.id,
        entry.hostContext,
        replayInput,
        replayInput,
        entry.hostContext === undefined ? fixture.trust : undefined,
      );
      expect(mcpRun.disposition, entry.id).toBe(direct.disposition);
      expect(issueCodes(mcpRun), entry.id).toEqual(issueCodes(direct));
      replayRecords.push({ caseId: entry.id, surface: 'mcp-run', codes: issueCodes(mcpRun) });

      if (entry.id !== 'forged-context' && entry.id !== 'missing-host') {
        const cliRun = await throughCliRun(fixture, entry, replayInput);
        expect(cliRun.disposition, entry.id).toBe(direct.disposition);
        expect(issueCodes(cliRun), entry.id).toEqual(issueCodes(direct));
        replayRecords.push({ caseId: entry.id, surface: 'cli-run', codes: issueCodes(cliRun) });
      }

      const driver = await throughDriver(
        fixture,
        entry,
        replayInput,
        entry.hostContext === undefined,
      );
      expect(driver.disposition, entry.id).toBe(direct.disposition);
      expect(issueCodes(driver), entry.id).toEqual(issueCodes(direct));
      replayRecords.push({ caseId: entry.id, surface: 'driver', codes: issueCodes(driver) });
    }
    expect(controls).toHaveLength(ACCEPTANCE_MOSAIC_CONTROL_RECORD_COUNT);
    expect(replayRecords).toHaveLength(ACCEPTANCE_MOSAIC_REPLAY_RECORD_COUNT);
  });
});
