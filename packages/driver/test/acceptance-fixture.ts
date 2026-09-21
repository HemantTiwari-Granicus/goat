import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';
import type { AcceptanceTrust } from '@wcag-bot/assertion-spec';

export const FIXTURE_POLICY = 'a'.repeat(64);
const artifactRoot = mkdtempSync(join(tmpdir(), 'driver-inventory-'));
const inventory = JSON.stringify({
  schemaVersion: 1, ticketKey: 'MOS-1917', candidateCommit: 'fixture-candidate',
  verifierVersion: 'fixture-verifier', acceptancePolicyHash: FIXTURE_POLICY,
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
