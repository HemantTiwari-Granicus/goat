import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { acceptanceManifestId, readAcceptanceHarnessIdentity, type AcceptanceManifest } from '@wcag-bot/assertion-spec';
import { readVerifierVersion } from '@wcag-bot/a11y-verify';
import { createHostAcceptanceContext, type HostAcceptanceContextResult } from '@wcag-bot/acceptance';

const runner = vi.hoisted(() => ({ runTicket: vi.fn() }));
vi.mock('../src/runner-binding.js', () => ({
  resolveRunner: async () => ({ available: true, runner, specifier: 'trusted-test-runner' }),
  resolveFixer: async () => ({ available: true, deps: {}, specifier: 'trusted-test-fixer', provides: [] }),
}));
import { runTicket } from '../src/operations.js';

const manifest: AcceptanceManifest = {
  version: 1, ticketKey: 'PIN-1',
  requirements: [{ id: 'name', source: 'ticket', quote: 'control is named', assertionIds: ['name'], scenarioIds: ['control'] }],
  scenarios: [{ id: 'control', caller: 'production control', initialState: 'unnamed', setup: [], actions: ['inspect name'], expectedResult: 'named', verificationMethod: 'host-test', evidenceIdentity: 'recipe', assertionIds: ['name'] }],
  affectedCallers: ['production control'], coverageGaps: [], requiredProjectChecks: ['test'],
};
function result(verifierVersion: string, acceptancePolicyHash = readAcceptanceHarnessIdentity()) {
  const identity = { candidateCommit: 'candidate', verifierVersion, acceptancePolicyHash };
  return { outcome: { kind: 'PR-READY' }, acceptanceEvidence: {
    candidateIdentity: identity,
    scenarioResults: [{ phase: 'candidate', identity, manifestId: acceptanceManifestId(manifest), scenarioId: 'control', caller: 'production control', evidenceIdentity: 'recipe', verificationMethod: 'host-test', evidence: 'independent host test', assertions: [{ assertionId: 'name', verdict: 'PASS', evidence: 'observed name' }] }],
    projectChecks: [{ phase: 'candidate', identity, id: 'test', verdict: 'PASS', evidence: 'candidate suite passed' }],
    nonRegression: { phase: 'candidate', identity, id: 'non-regression', verdict: 'PASS', evidence: 'baseline comparison passed' },
  } };
}
describe('MCP pipeline verifier pin', () => {
  const input = { ticket: { key: 'PIN-1', url: 'https://jira.invalid/PIN-1', title: 'name', body: 'control is named' }, substrate: { kind: 'page' as const, url: 'http://localhost/control' }, intendedScope: null, acceptanceManifest: manifest };
  let artifactRoot: string;
  let acceptanceTrust: { artifactRoot: string; callerInventory: { path: string; sha256: string }; expectedAcceptancePolicyHash: string; expectedBuildFingerprint: string };
  let hostAcceptanceContext: HostAcceptanceContextResult;
  const goatRepo = resolve(import.meta.dirname, '../../..');
  beforeAll(async () => {
    artifactRoot = await mkdtemp(join(tmpdir(), 'mcp-acceptance-trust-'));
    const policyHash = readAcceptanceHarnessIdentity();
    const inventory = {
      schemaVersion: 1,
      ticketKey: 'PIN-1',
      candidateCommit: 'candidate',
      verifierVersion: readVerifierVersion(),
      acceptancePolicyHash: policyHash,
      capturedAt: '2026-09-21T00:00:00.000Z',
      sourceGraph: { scope: 'test fixture', method: 'fixture', methodVersion: '1' },
      review: { reviewer: 'test', reviewedAt: '2026-09-21T00:00:01.000Z' },
      discoveredCallers: ['production control'],
      unresolvedEdges: [],
    };
    const bytes = Buffer.from(JSON.stringify(inventory));
    await writeFile(join(artifactRoot, 'caller-inventory.json'), bytes);
    acceptanceTrust = {
      artifactRoot,
      callerInventory: { path: 'caller-inventory.json', sha256: createHash('sha256').update(bytes).digest('hex') },
      expectedAcceptancePolicyHash: policyHash,
      expectedBuildFingerprint: 'test-build',
    };
    const profile = JSON.parse(await readFile(join(goatRepo, 'packages/project-profile/profiles/sv-mosaic.json'), 'utf8'));
    const hostPolicy = readAcceptanceHarnessIdentity(goatRepo, profile);
    const hostInventory = { ...inventory, acceptancePolicyHash: hostPolicy };
    const hostBytes = Buffer.from(JSON.stringify(hostInventory));
    await writeFile(join(artifactRoot, 'host-caller-inventory.json'), hostBytes);
    hostAcceptanceContext = createHostAcceptanceContext({
      goatRepo, profile, profileSource: 'MCP runner host test profile', manifest,
      manifestAuthority: { kind: 'host-config', identity: 'MCP runner host test manifest' },
      trust: {
        artifactRoot,
        callerInventory: { path: 'host-caller-inventory.json', sha256: createHash('sha256').update(hostBytes).digest('hex') },
        expectedAcceptancePolicyHash: hostPolicy,
        expectedBuildFingerprint: 'test-build',
      },
      expectedCandidateCommit: 'candidate',
    });
  });
  afterAll(async () => { await rm(artifactRoot, { recursive: true, force: true }); });
  it('preserves raw green while refusing complete evidence from a different verifier', async () => {
    const raw = result('modified-verifier'); runner.runTicket.mockResolvedValueOnce(raw);
    const output = await runTicket(input, { acceptanceTrust });
    expect(output.status).toBe('ran');
    if (output.status !== 'ran') throw new Error('runner did not run');
    expect(output.result).toBe(raw);
    expect(output.acceptance.ready).toBe(false);
    expect(output.acceptance.reasons).toContain('verifier identity differs from the pre-fixer pin');
  });
  it('keeps matching legacy runner observations partial and supplies a detached frozen contract', async () => {
    runner.runTicket.mockResolvedValueOnce(result(readVerifierVersion()));
    const output = await runTicket(input, { acceptanceTrust });
    expect(output.status === 'ran' && output.acceptance.ready).toBe(false);
    if (output.status !== 'ran') throw new Error('runner did not run');
    expect(output.acceptance.issues.map(issue => issue.code)).toContain('HOST_CONTEXT_REQUIRED');
    const contract = runner.runTicket.mock.calls.at(-1)![0].acceptanceManifest;
    expect(contract).not.toBe(manifest);
    expect(Object.isFrozen(contract.scenarios[0].actions)).toBe(true);
  });
  it('keeps a stale policy pin and all legacy runner observations scoped', async () => {
    runner.runTicket.mockResolvedValueOnce(result(readVerifierVersion()));
    const output = await runTicket(input, { acceptanceTrust: { ...acceptanceTrust, expectedAcceptancePolicyHash: '0'.repeat(64) } });
    expect(output.status).toBe('ran');
    if (output.status !== 'ran') throw new Error('runner did not run');
    expect(output.acceptance.ready).toBe(false);
    expect(output.acceptance.issues.map(issue => issue.code)).toContain('HOST_CONTEXT_REQUIRED');
  });
  it('adjudicates matching runner evidence through host authority', async () => {
    expect(hostAcceptanceContext.ok).toBe(true);
    if (!hostAcceptanceContext.ok) throw new Error('host context fixture did not build');
    runner.runTicket.mockResolvedValueOnce(result(readVerifierVersion(), hostAcceptanceContext.context.acceptancePolicyHash));
    const output = await runTicket(input, { hostAcceptanceContext });
    expect(output.status).toBe('ran');
    if (output.status !== 'ran') throw new Error('runner did not run');
    expect(output.scope).toBe('whole-task-acceptance');
    expect(output.acceptance).toMatchObject({ ready: true, disposition: 'READY' });
    expect(runner.runTicket.mock.calls.at(-1)![0].acceptanceManifest).toBe(hostAcceptanceContext.context.manifest);
  });
  it('caps a runner result when its supplied manifest contradicts host authority', async () => {
    expect(hostAcceptanceContext.ok).toBe(true);
    if (!hostAcceptanceContext.ok) throw new Error('host context fixture did not build');
    runner.runTicket.mockResolvedValueOnce(result(readVerifierVersion(), hostAcceptanceContext.context.acceptancePolicyHash));
    const untrustedManifest = { ...manifest, coverageGaps: ['fixer supplied extra scope'] };
    const output = await runTicket({ ...input, acceptanceManifest: untrustedManifest }, { hostAcceptanceContext });
    expect(output.status).toBe('ran');
    if (output.status !== 'ran') throw new Error('runner did not run');
    expect(output.acceptance).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(output.acceptance.issues.map(issue => issue.code)).toContain('HOST_MANIFEST_MISMATCH');
    expect(runner.runTicket.mock.calls.at(-1)![0].acceptanceManifest).toBe(hostAcceptanceContext.context.manifest);
  });
  it('reports a malformed host manifest through typed adjudication without forwarding it to the runner', async () => {
    const malformedManifest = { covered: true };
    const failedHostContext = createHostAcceptanceContext({
      goatRepo,
      profile: JSON.parse(await readFile(join(goatRepo, 'packages/project-profile/profiles/sv-mosaic.json'), 'utf8')),
      profileSource: 'MCP malformed host manifest test',
      manifest: malformedManifest,
      manifestAuthority: { kind: 'host-config', identity: 'MCP malformed host manifest test' },
      trust: acceptanceTrust,
    });
    expect(failedHostContext).toMatchObject({ ok: false });
    runner.runTicket.mockResolvedValueOnce(result(readVerifierVersion()));
    const output = await runTicket({ ...input, acceptanceManifest: malformedManifest }, { hostAcceptanceContext: failedHostContext });
    expect(output.status).toBe('ran');
    if (output.status !== 'ran') throw new Error('runner did not run');
    expect(output.acceptance.issues.map(issue => issue.code)).toContain('HOST_MANIFEST_INVALID');
    expect(runner.runTicket.mock.calls.at(-1)![0]).not.toHaveProperty('acceptanceManifest');
  });

  it('allows a host-bound run with no raw manifest argument', async () => {
    expect(hostAcceptanceContext.ok).toBe(true);
    if (!hostAcceptanceContext.ok) throw new Error('host context fixture did not build');
    runner.runTicket.mockResolvedValueOnce(result(readVerifierVersion(), hostAcceptanceContext.context.acceptancePolicyHash));
    const { acceptanceManifest: _rawManifest, ...withoutManifest } = input;
    const output = await runTicket(withoutManifest, { hostAcceptanceContext });
    expect(output.status === 'ran' && output.acceptance.ready).toBe(true);
  });
});
