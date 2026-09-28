import { acceptanceManifestId } from '@wcag-bot/assertion-spec';
import { readVerifierVersion } from '../../a11y-verify/dist/index.js';

/** Stub only for exercising the real MCP/CLI run adapters with controlled evidence. */
export async function runTicket(input) {
  const replay = process.env['WCAG_ACCEPTANCE_PARITY_EVIDENCE'];
  if (replay !== undefined) {
    return {
      acceptanceEvidence: JSON.parse(replay),
      outcome: { kind: 'PR-READY', patch: { files: [], changes: [], provenance: 'Mosaic evidence replay' } },
      steps: [],
      durationMs: 1,
    };
  }
  const manifest = input.acceptanceManifest ?? JSON.parse(process.env['WCAG_ACCEPTANCE_PARITY_MANIFEST']);
  const policy = process.env['WCAG_ACCEPTANCE_PARITY_POLICY'];
  const caseId = process.env['WCAG_ACCEPTANCE_PARITY_CASE'];
  const identity = {
    candidateCommit: caseId === 'candidate' ? 'fixer-claimed-candidate' : 'parity-candidate',
    verifierVersion: readVerifierVersion(),
    acceptancePolicyHash: policy,
  };
  const evidence = {
    candidateIdentity: identity,
    scenarioResults: manifest.scenarios.map(scenario => ({
      phase: 'candidate', identity, manifestId: acceptanceManifestId(manifest),
      scenarioId: scenario.id, caller: scenario.caller,
      evidenceIdentity: scenario.evidenceIdentity,
      verificationMethod: scenario.verificationMethod,
      evidence: 'parity runner observation',
      assertions: scenario.assertionIds.map(assertionId => ({ assertionId, verdict: 'PASS', evidence: 'observed pass' })),
    })),
    projectChecks: manifest.requiredProjectChecks.map(id => ({ phase: 'candidate', identity, id, verdict: 'PASS', evidence: 'exit 0' })),
    nonRegression: { phase: 'candidate', identity, id: 'non-regression', verdict: caseId === 'regression' ? 'FAIL' : 'PASS', evidence: 'baseline comparison' },
  };
  if (caseId === 'missing-evidence') evidence.scenarioResults = [];
  if (caseId === 'manifest') {
    evidence.manifest = structuredClone(manifest);
    evidence.manifest.requirements[0].quote = 'different raw requirement';
    const changedManifestId = acceptanceManifestId(evidence.manifest);
    evidence.scenarioResults = evidence.scenarioResults.map(result => ({ ...result, manifestId: changedManifestId }));
  }
  if (caseId === 'order-invariance') {
    evidence.scenarioResults = [...evidence.scenarioResults].reverse()
      .map(result => ({ ...result, assertions: [...result.assertions].reverse() }));
    evidence.projectChecks = [...evidence.projectChecks].reverse();
  }
  return {
    acceptanceEvidence: evidence,
    outcome: { kind: 'PR-READY', patch: { files: [], changes: [], provenance: 'parity fixture' } },
    steps: [],
    durationMs: 1,
  };
}
