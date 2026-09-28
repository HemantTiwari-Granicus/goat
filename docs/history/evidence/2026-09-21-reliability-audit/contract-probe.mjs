import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.cwd();
const { acceptanceManifestId, calculateAcceptance, readAcceptanceHarnessIdentity } = await import(pathToFileURL(join(root, 'packages/assertion-spec/dist/index.js')));
const { acceptTask, readVerifierVersion } = await import(pathToFileURL(join(root, 'packages/mcp-server/dist/operations.js')));
const profile = JSON.parse(readFileSync(join(root, 'packages/project-profile/profiles/sv-mosaic.json'), 'utf8'));
const artifactRoot = mkdtempSync(join(tmpdir(), 'goat-audit-inventory-'));
try {
  const identity = { candidateCommit: 'synthetic-candidate', verifierVersion: readVerifierVersion(), acceptancePolicyHash: readAcceptanceHarnessIdentity(root, profile) };
  const inventory = { schemaVersion: 1, ticketKey: 'AUDIT-1', ...identity,
    capturedAt: '2026-09-21T08:00:00.000Z', review: { reviewer: 'audit-fixture-only', reviewedAt: '2026-09-21T08:01:00.000Z' },
    sourceGraph: { scope: 'synthetic fixture only', method: 'synthetic audit fixture', methodVersion: '1' }, discoveredCallers: ['Form'], unresolvedEdges: [] };
  const bytes = JSON.stringify(inventory);
  writeFileSync(join(artifactRoot, 'inventory.json'), bytes);
  const trust = { artifactRoot, callerInventory: { path: 'inventory.json', sha256: createHash('sha256').update(bytes).digest('hex') }, expectedAcceptancePolicyHash: identity.acceptancePolicyHash };
  function fixture(includeDataRequirement) {
    const requirements = [{ id: 'close', source: 'ticket', quote: 'Escape closes the dialog', assertionIds: ['close'], scenarioIds: ['Form-escape'] }];
    if (includeDataRequirement) requirements.push({ id: 'preserve', source: 'ticket', quote: 'Escape preserves entered data', assertionIds: ['data'], scenarioIds: ['Form-escape'] });
    const assertionIds = includeDataRequirement ? ['close', 'data'] : ['close'];
    const manifest = { version: 1, ticketKey: 'AUDIT-1', requirements, scenarios: [{ id: 'Form-escape', caller: 'Form', initialState: 'dirty form, dialog open', setup: [], actions: ['Escape'], expectedResult: includeDataRequirement ? 'dialog closes and data is preserved' : 'dialog closes', verificationMethod: 'browser', evidenceIdentity: 'synthetic-spec', assertionIds }], affectedCallers: ['Form'], coverageGaps: [], requiredProjectChecks: ['test'] };
    const scenarioResults = [{ phase: 'candidate', identity, manifestId: acceptanceManifestId(manifest), scenarioId: 'Form-escape', caller: 'Form', evidenceIdentity: 'synthetic-spec', verificationMethod: 'browser', evidence: 'SYNTHETIC, NO BROWSER RUN', assertions: [{ assertionId: 'close', verdict: 'PASS', evidence: 'synthetic passing observation' }] }];
    return { manifest, candidateIdentity: identity, scenarioResults, projectChecks: [{ phase: 'candidate', identity, id: 'test', verdict: 'PASS', evidence: 'synthetic' }], nonRegression: { phase: 'candidate', identity, id: 'non-regression', verdict: 'PASS', evidence: 'synthetic' } };
  }
  const full = calculateAcceptance(fixture(true), trust);
  const narrowed = calculateAcceptance(fixture(false), trust);
  const publicAdjudication = acceptTask(fixture(false), trust);
  console.log(JSON.stringify({ note: 'Contract-layer synthetic probe; no live ticket, browser, reader, or QE verdict.', completeManifestMissingDataObservation: full, omittedRequirementAndObservation: narrowed, mcpAdjudicationOfProfileBoundEvidence: publicAdjudication, profileHashDiffersFromProfilelessHash: identity.acceptancePolicyHash !== readAcceptanceHarnessIdentity(root) }, null, 2));
} finally { rmSync(artifactRoot, { recursive: true, force: true }); }
