import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { acceptanceManifestId, readAcceptanceHarnessIdentity, type AcceptanceManifest } from '@wcag-bot/assertion-spec';
import { readVerifierVersion } from '@wcag-bot/a11y-verify';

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
function result(verifierVersion: string) {
  const identity = { candidateCommit: 'candidate', verifierVersion, acceptancePolicyHash: readAcceptanceHarnessIdentity() };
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
  it('accepts matching observations and supplies a detached frozen contract to the runner', async () => {
    runner.runTicket.mockResolvedValueOnce(result(readVerifierVersion()));
    const output = await runTicket(input, { acceptanceTrust });
    expect(output.status === 'ran' && output.acceptance.ready).toBe(true);
    const contract = runner.runTicket.mock.calls.at(-1)![0].acceptanceManifest;
    expect(contract).not.toBe(manifest);
    expect(Object.isFrozen(contract.scenarios[0].actions)).toBe(true);
  });
  it('refuses complete evidence when the supplied acceptance policy pin is stale', async () => {
    runner.runTicket.mockResolvedValueOnce(result(readVerifierVersion()));
    const output = await runTicket(input, { acceptanceTrust: { ...acceptanceTrust, expectedAcceptancePolicyHash: '0'.repeat(64) } });
    expect(output.status).toBe('ran');
    if (output.status !== 'ran') throw new Error('runner did not run');
    expect(output.acceptance.ready).toBe(false);
    expect(output.acceptance.reasons).toContain('acceptance policy identity differs from the trusted pin');
  });
});
