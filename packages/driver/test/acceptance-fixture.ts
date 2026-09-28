import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll } from 'vitest';
import { acceptanceManifestId, readAcceptanceHarnessIdentity, type AcceptanceManifest, type AcceptanceTrust } from '@wcag-bot/assertion-spec';
import { readVerifierVersion } from '@wcag-bot/a11y-verify';
import { createHostAcceptanceContext, type HostAcceptanceContextResult } from '@wcag-bot/acceptance';
import { FAKE_ACCEPTANCE_MANIFEST } from '../src/testing.js';

const goatRepo = resolve(import.meta.dirname, '../../..');
const profilePath = join(goatRepo, 'packages/project-profile/profiles/sv-mosaic.json');
const fixtureProfile = JSON.parse(readFileSync(profilePath, 'utf8'));
export const FIXTURE_POLICY = readAcceptanceHarnessIdentity(goatRepo, fixtureProfile);
export const FIXTURE_VERIFIER = readVerifierVersion();
const artifactRoot = mkdtempSync(join(tmpdir(), 'driver-inventory-'));
const inventory = JSON.stringify({
  schemaVersion: 1, ticketKey: 'MOS-1917', candidateCommit: 'fixture-candidate',
  verifierVersion: FIXTURE_VERIFIER, acceptancePolicyHash: FIXTURE_POLICY,
  capturedAt: '2026-09-21T00:00:00Z',
  sourceGraph: { scope: 'state-machine fixture', method: 'independent-fixture-inspection', methodVersion: '1' },
  review: { reviewer: 'test harness', reviewedAt: '2026-09-21T00:00:00Z' },
  discoveredCallers: ['fixture control'], unresolvedEdges: [],
});
writeFileSync(join(artifactRoot, 'inventory.json'), inventory);
afterAll(() => rmSync(artifactRoot, { recursive: true, force: true }));
export const FIXTURE_TRUST: AcceptanceTrust = {
  artifactRoot, expectedAcceptancePolicyHash: FIXTURE_POLICY,
  callerInventory: { path: 'inventory.json', sha256: createHash('sha256').update(inventory).digest('hex') },
};


/** Exact opaque result passed into the driver. Never clone or serialize it. */
export function fixtureHostAcceptanceContext(
  manifest: AcceptanceManifest = FAKE_ACCEPTANCE_MANIFEST,
  trust: AcceptanceTrust = FIXTURE_TRUST,
): HostAcceptanceContextResult {
  return createHostAcceptanceContext({
    goatRepo,
    profile: fixtureProfile,
    profileSource: profilePath,
    manifest,
    manifestAuthority: { kind: 'host-config', identity: 'driver-test-fixture' },
    trust,
    expectedCandidateCommit: 'fixture-candidate',
  });
}

/** Observations carry no manifest; their identity is bound by the host result. */
export function fixtureAcceptanceEvidence(manifest: AcceptanceManifest = FAKE_ACCEPTANCE_MANIFEST) {
  const identity = {
    candidateCommit: 'fixture-candidate',
    verifierVersion: FIXTURE_VERIFIER,
    acceptancePolicyHash: FIXTURE_POLICY,
  };
  return {
    candidateIdentity: identity,
    scenarioResults: manifest.scenarios.map((scenario) => ({
      phase: 'candidate' as const,
      identity,
      manifestId: acceptanceManifestId(manifest),
      scenarioId: scenario.id,
      caller: scenario.caller,
      evidenceIdentity: scenario.evidenceIdentity,
      verificationMethod: scenario.verificationMethod,
      evidence: 'scripted browser observation',
      assertions: scenario.assertionIds.map((assertionId) => ({ assertionId, verdict: 'PASS' as const, evidence: 'scripted name present' })),
    })),
    projectChecks: manifest.requiredProjectChecks.map((id) => ({ phase: 'candidate' as const, identity, id, verdict: 'PASS' as const, evidence: 'scripted project check' })),
    nonRegression: { phase: 'candidate' as const, identity, id: 'non-regression', verdict: 'PASS' as const, evidence: 'scripted baseline/candidate comparison' },
  };
}
