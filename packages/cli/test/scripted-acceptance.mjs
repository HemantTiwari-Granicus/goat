import { acceptanceManifestId, readAcceptanceHarnessIdentity } from '@wcag-bot/assertion-spec';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readVerifierVersion } from '../../a11y-verify/dist/index.js';

const goatRepo = resolve(import.meta.dirname, '../../..');
export const SCRIPTED_ACCEPTANCE_PROFILE_PATH = join(goatRepo, 'packages/project-profile/profiles/sv-mosaic.json');
const profile = JSON.parse(await (await import('node:fs/promises')).readFile(SCRIPTED_ACCEPTANCE_PROFILE_PATH, 'utf8'));
/** Explicit fixture observations for CLI ledger plumbing tests, not browser claims. */
export function scriptedAcceptanceManifest(ticketKey) {
  return { version: 1, ticketKey, requirements: [{ id: 'name', source: 'ticket', quote: 'scripted control is named', assertionIds: ['name'], scenarioIds: ['control'] }], scenarios: [{ id: 'control', caller: 'scripted fixture', initialState: 'unnamed', setup: [], actions: ['inspect name'], expectedResult: 'named', verificationMethod: 'host-test', evidenceIdentity: 'stub-spec-id', assertionIds: ['name'] }], affectedCallers: ['scripted fixture'], coverageGaps: [], requiredProjectChecks: ['test'] };
}
export function scriptedAcceptanceEvidence(manifest) {
  const identity = { candidateCommit: 'fixture-candidate', verifierVersion: readVerifierVersion(), acceptancePolicyHash: readAcceptanceHarnessIdentity(goatRepo, profile) };
  return { candidateIdentity: identity, scenarioResults: [{ phase: 'candidate', identity: identity, manifestId: acceptanceManifestId(manifest), scenarioId: 'control', caller: 'scripted fixture', evidenceIdentity: 'stub-spec-id', verificationMethod: 'host-test', evidence: 'scripted host observation', assertions: [{ assertionId: 'name', verdict: 'PASS', evidence: 'scripted name present' }] }], projectChecks: [{ phase: 'candidate', identity: identity, id: 'test', verdict: 'PASS', evidence: 'scripted project checks' }], nonRegression: { phase: 'candidate', identity: identity, id: 'non-regression', verdict: 'PASS', evidence: 'scripted baseline/candidate comparison' } };
}

/** Operator-side fixture setup, deliberately separate from the stub runner. */
export function writeScriptedAcceptanceTrust(artifactRoot, ticketKey) {
  const policy = readAcceptanceHarnessIdentity(goatRepo, profile);
  const inventory = JSON.stringify({ schemaVersion: 1, ticketKey,
    candidateCommit: 'fixture-candidate', verifierVersion: readVerifierVersion(),
    acceptancePolicyHash: policy, capturedAt: '2026-09-21T00:00:00Z',
    sourceGraph: { scope: 'scripted fixture', method: 'fixture-inspection', methodVersion: '1' },
    review: { reviewer: 'independent test harness', reviewedAt: '2026-09-21T00:00:00Z' },
    discoveredCallers: ['scripted fixture'], unresolvedEdges: [] });
  writeFileSync(join(artifactRoot, 'inventory.json'), inventory);
  const trust = { artifactRoot, expectedAcceptancePolicyHash: policy,
    callerInventory: { path: 'inventory.json', sha256: createHash('sha256').update(inventory).digest('hex') } };
  const path = join(artifactRoot, 'trust.json');
  writeFileSync(path, JSON.stringify(trust));
  return path;
}
