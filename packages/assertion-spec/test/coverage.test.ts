import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { acceptanceManifestId, calculateAcceptance, freezeAcceptanceManifest, type AcceptanceManifest, type AcceptanceTrust } from '../src/index.js';
const manifest: AcceptanceManifest = {
  version: 1, ticketKey: 'MOS-1929',
  requirements: [{ id: 'cancel', source: 'ticket', quote: 'Escape cancels without deleting data', assertionIds: ['escape', 'data'], scenarioIds: ['playground', 'production'] }],
  scenarios: ['playground', 'production'].map(id => ({ id, caller: id, initialState: 'dialog closed, values populated', setup: ['populate original data'], actions: ['open real invoker', 'Escape'], expectedResult: 'closed, data retained, focus restored', verificationMethod: 'browser', evidenceIdentity: `spec-${id}`, assertionIds: ['escape', 'data'] })),
  affectedCallers: ['playground', 'production'], coverageGaps: [], requiredProjectChecks: ['test'],
};
const evidence = () => ({ manifest, candidateIdentity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier', acceptancePolicyHash: policyHash }, scenarioResults: manifest.scenarios.map(s => ({ phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier', acceptancePolicyHash: policyHash }, manifestId: acceptanceManifestId(manifest), scenarioId: s.id, caller: s.caller, evidenceIdentity: s.evidenceIdentity, verificationMethod: s.verificationMethod, evidence: 'pinned candidate browser capture', assertions: s.assertionIds.map(assertionId => ({ assertionId, verdict: 'PASS', evidence: 'observed cancellation outcome' })) })), projectChecks: [{ phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier', acceptancePolicyHash: policyHash }, id: 'test', verdict: 'PASS', evidence: 'candidate test exit 0' }], nonRegression: { phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier', acceptancePolicyHash: policyHash }, id: 'non-regression', verdict: 'PASS', evidence: 'baseline/candidate comparison' } });

let artifactRoot = '';
const policyHash = 'a'.repeat(64);
beforeEach(() => { artifactRoot = mkdtempSync(join(tmpdir(), 'acceptance-evidence-')); });
afterEach(() => { rmSync(artifactRoot, { recursive: true, force: true }); });

function writeArtifact(path: string, value: unknown) {
  const bytes = JSON.stringify(value);
  writeFileSync(join(artifactRoot, path), bytes);
  return { path, sha256: createHash('sha256').update(bytes).digest('hex') };
}

function acceptanceTrust(overrides: Partial<AcceptanceTrust> = {}): AcceptanceTrust {
  const callerInventory = writeArtifact('callers.json', {
    schemaVersion: 1,
    ticketKey: 'MOS-1929',
    candidateCommit: 'fixture-candidate',
    verifierVersion: 'fixture-verifier',
    acceptancePolicyHash: policyHash,
    capturedAt: '2026-09-21T08:00:00.000Z',
    sourceGraph: { scope: 'packages/app/src', method: 'typescript-source-graph', methodVersion: '1.0.0' },
    review: { reviewer: 'acceptance-orchestrator', reviewedAt: '2026-09-21T08:05:00.000Z' },
    discoveredCallers: ['playground', 'production'],
    unresolvedEdges: [],
  });
  return { artifactRoot, callerInventory, expectedAcceptancePolicyHash: policyHash, expectedBuildFingerprint: 'build-fixture', ...overrides };
}

function decide(input: ReturnType<typeof evidence>, trust: AcceptanceTrust = acceptanceTrust()) {
  return calculateAcceptance(input, trust);
}
describe('immutable requirement/scenario acceptance', () => {
  it('requires every affected caller despite all-green Playground evidence', () => {
    const input = evidence(); input.scenarioResults.pop();
    expect(decide(input)).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(decide(input).reasons.join()).toContain('production');
  });
  it('cannot accept a two-property repair when its data postcondition was not observed', () => {
    const input = evidence(); input.scenarioResults[1]!.assertions.pop();
    expect(decide(input).ready).toBe(false);
    expect(decide(input).reasons.join()).toContain('production/data');
  });
  it('fails closed on absent manifest, classifier covered:true, and missing project or regression evidence', () => {
    expect(calculateAcceptance({ manifest: { covered: true } }).ready).toBe(false);
    expect(calculateAcceptance({ ...evidence(), projectChecks: undefined }, acceptanceTrust()).ready).toBe(false);
    expect(calculateAcceptance({ ...evidence(), nonRegression: undefined }, acceptanceTrust()).ready).toBe(false);
  });
  it('cannot use a wrong recipe, skipped assertion, duplicate result or unsupported observation', () => {
    for (const mutate of [(input: ReturnType<typeof evidence>) => { input.scenarioResults[0]!.evidenceIdentity = 'different-spec'; }, (input: ReturnType<typeof evidence>) => { input.scenarioResults[0]!.assertions[0]!.verdict = 'UNSUPPORTED'; }, (input: ReturnType<typeof evidence>) => { input.scenarioResults.push(input.scenarioResults[0]!); }]) {
      const input = evidence(); mutate(input); expect(decide(input).ready).toBe(false);
    }
  });
  it('distinguishes an observed failure from an unmeasured obligation', () => {
    const input = evidence(); input.scenarioResults[1]!.assertions[1]!.verdict = 'FAIL';
    expect(decide(input)).toMatchObject({ disposition: 'BLOCKED', issues: expect.arrayContaining([
      expect.objectContaining({ code: 'ASSERTION_NOT_PASS', subject: 'production/data' }),
    ]) });
    expect(decide(evidence())).toMatchObject({ disposition: 'READY', ready: true, issues: [] });
  });
  it('rejects replayed baseline or different-candidate observations and stale project checks', () => {
    const input = evidence(); input.scenarioResults[0]!.identity.candidateCommit = 'baseline-commit';
    expect(decide(input).ready).toBe(false);
    expect(decide(input).reasons.join()).toContain('candidate evidence identity mismatch');
    const checks = evidence(); checks.projectChecks[0]!.identity.verifierVersion = 'older-verifier';
    expect(decide(checks).ready).toBe(false);
    expect(calculateAcceptance({ ...evidence(), candidateIdentity: undefined }, acceptanceTrust()).ready).toBe(false);
    expect(calculateAcceptance({ ...evidence(), nonRegression: { ...evidence().nonRegression, id: 'unrelated-pass' } }, acceptanceTrust()).ready).toBe(false);
  });
  it('rejects a manifest omitting a listed caller or using unmatched requirement assertions', () => {
    const missing = structuredClone(manifest); missing.scenarios.pop();
    expect(calculateAcceptance({ ...evidence(), manifest: missing }, acceptanceTrust()).ready).toBe(false);
    const unknown = structuredClone(manifest); unknown.requirements[0]!.assertionIds.push('not-checked');
    expect(calculateAcceptance({ ...evidence(), manifest: unknown }, acceptanceTrust()).ready).toBe(false);
  });
  it('freezes a copy and binds even initial state and actions into identity', () => {
    const input = structuredClone(manifest); const frozen = freezeAcceptanceManifest(input);
    input.scenarios[0]!.actions.push('weakened action');
    expect(frozen.scenarios[0]!.actions).toHaveLength(2);
    expect(() => frozen.scenarios[0]!.actions.push('mutation')).toThrow();
    expect(acceptanceManifestId(input)).not.toBe(acceptanceManifestId(frozen));
  });

  it('does not let a manifest omit production callers discovered independently', () => {
    const input = evidence();
    input.manifest = structuredClone(manifest);
    input.manifest.requirements[0]!.scenarioIds = ['playground'];
    input.manifest.scenarios = [input.manifest.scenarios[0]!];
    input.manifest.affectedCallers = ['playground'];
    input.scenarioResults = [input.scenarioResults[0]!];
    input.scenarioResults[0]!.manifestId = acceptanceManifestId(input.manifest);
    const decision = calculateAcceptance(input, acceptanceTrust());
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(decision.reasons).toContain('caller inventory uncovered by manifest: production');
    expect(decision.issues).toContainEqual(expect.objectContaining({ code: 'CALLER_UNCOVERED_BY_MANIFEST', subject: 'production' }));
  });

  it('requires operator trust, exact inventory bytes, policy identity, and resolved graph edges', () => {
    expect(calculateAcceptance(evidence()).reasons.join()).toContain('trusted acceptance context');
    const stale = acceptanceTrust({ expectedAcceptancePolicyHash: 'b'.repeat(64) });
    expect(calculateAcceptance(evidence(), stale).reasons.join()).toContain('acceptance-policy identity mismatch');
    const tampered = acceptanceTrust();
    writeFileSync(join(artifactRoot, 'callers.json'), '{}');
    expect(calculateAcceptance(evidence(), tampered).reasons.join()).toContain('SHA-256 mismatch');
    const unresolvedPin = writeArtifact('unresolved.json', {
      schemaVersion: 1, ticketKey: 'MOS-1929', candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier',
      acceptancePolicyHash: policyHash, capturedAt: '2026-09-21T08:00:00.000Z',
      sourceGraph: { scope: 'packages/app/src', method: 'typescript-source-graph', methodVersion: '1.0.0' },
      review: { reviewer: 'acceptance-orchestrator', reviewedAt: '2026-09-21T08:05:00.000Z' },
      discoveredCallers: ['playground', 'production'], unresolvedEdges: [{ from: 'lazy registry', reason: 'dynamic key unresolved' }],
    });
    const unresolved = calculateAcceptance(evidence(), acceptanceTrust({ callerInventory: unresolvedPin }));
    expect(unresolved.reasons.join()).toContain('caller inventory unresolved edge');
  });

  it('does not mix scenario evidence from a different acceptance policy', () => {
    const input = evidence();
    input.candidateIdentity.acceptancePolicyHash = 'b'.repeat(64);
    const decision = calculateAcceptance(input, acceptanceTrust());
    expect(decision.ready).toBe(false);
    expect(decision.reasons).toContain('candidate acceptance-policy identity missing or mismatched');
  });
});

function realReaderEvidence(status: 'pass' | 'fail' = 'pass', action = 'Escape') {
  const input: any = evidence();
  input.manifest = structuredClone(manifest);
  input.manifest.scenarios[0].verificationMethod = 'real-reader';
  input.manifest.scenarios[0].readerAction = 'Escape';
  const manifestId = acceptanceManifestId(input.manifest);
  for (const result of input.scenarioResults) result.manifestId = manifestId;
  input.scenarioResults[0].verificationMethod = 'real-reader';

  const common = {
    action, observedAt: '2026-09-21T08:10:00.000Z', method: 'voiceover-capture',
    methodVersion: '1.0.0', reader: 'voiceover', readerVersion: 'macOS 27', readerMode: 'navigation',
  };
  const phrasePath = 'voiceover-phrase.json';
  const cursorPath = 'voiceover-cursor.json';
  const phraseObservation = {
    ...common, observationId: 'phrase', kind: 'voiceover-phrase', status,
    artifactRefs: [phrasePath], phrase: 'Dialog closed',
  };
  const cursorObservation = {
    ...common, observationId: 'cursor', kind: 'voiceover-cursor', status: 'pass',
    artifactRefs: [cursorPath], cursorTarget: '#open-dialog',
  };
  const rawIdentity = {
    schemaVersion: 1, ticketKey: 'MOS-1929', candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier', dirty: false,
    acceptancePolicyHash: policyHash, buildFingerprint: 'build-fixture', manifestId, scenarioId: 'playground',
  };
  const phrase = writeArtifact(phrasePath, { ...rawIdentity, observation: phraseObservation });
  const cursor = writeArtifact(cursorPath, { ...rawIdentity, observation: cursorObservation });
  const receipt = writeArtifact('reader-receipt.json', {
    schemaVersion: 1,
    ticketKey: 'MOS-1929',
    candidateCommit: 'fixture-candidate',
    dirty: false,
    verifierVersion: 'fixture-verifier',
    acceptancePolicyHash: policyHash,
    buildFingerprint: 'build-fixture',
    manifestId,
    scenarioId: 'playground',
    evidenceIdentity: 'spec-playground',
    assertionIds: ['escape', 'data'],
    action,
    sampledReviewRequired: false,
    phraseObservation,
    cursorObservation,
    rawArtifacts: { phrase, cursor },
  });
  input.scenarioResults[0].readerReceipt = receipt;
  return { input, receipt, phrase, cursor };
}

describe('artifact-backed real-reader acceptance', () => {
  it('accepts a typed receipt tied to exact raw phrase and cursor captures', () => {
    const { input } = realReaderEvidence();
    expect(calculateAcceptance(input, acceptanceTrust())).toMatchObject({ ready: true, disposition: 'READY' });
  });

  it('does not treat a plain-text real-reader claim as evidence', () => {
    const { input } = realReaderEvidence();
    delete input.scenarioResults[0].readerReceipt;
    input.scenarioResults[0].evidence = 'plain text claim that VoiceOver passed';
    const decision = calculateAcceptance(input, acceptanceTrust());
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(decision.reasons).toContain('real-reader receipt missing: playground');
  });

  it('does not let a receipt for an earlier scenario action discharge the consequential reader action', () => {
    const { input } = realReaderEvidence('pass', 'open real invoker');
    const decision = calculateAcceptance(input, acceptanceTrust());
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(decision.reasons).toContain('real-reader receipt identity mismatch: playground');
  });

  it('keeps legacy real-reader manifests without an explicit consequential action PARTIAL', () => {
    const { input } = realReaderEvidence();
    delete input.manifest.scenarios[0].readerAction;
    const manifestId = acceptanceManifestId(input.manifest);
    for (const result of input.scenarioResults) result.manifestId = manifestId;
    const decision = calculateAcceptance(input, acceptanceTrust());
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(decision.reasons).toContain('real-reader consequential action missing: playground');
  });

  it('rejects stale builds, tampered receipts, and tampered raw captures', () => {
    const stale = realReaderEvidence();
    expect(calculateAcceptance(stale.input, acceptanceTrust({ expectedBuildFingerprint: 'newer-build' })).reasons.join()).toContain('receipt identity mismatch');

    const tamperedReceipt = realReaderEvidence();
    writeFileSync(join(artifactRoot, tamperedReceipt.receipt.path), '{}');
    expect(calculateAcceptance(tamperedReceipt.input, acceptanceTrust()).reasons.join()).toContain('SHA-256 mismatch');

    const tamperedRaw = realReaderEvidence();
    writeFileSync(join(artifactRoot, tamperedRaw.phrase.path), JSON.stringify({ schemaVersion: 1, phrase: 'Different speech' }));
    expect(calculateAcceptance(tamperedRaw.input, acceptanceTrust()).reasons.join()).toContain('raw artifact could not be verified');
  });

  it('blocks on an observed native-reader failure even when assertion summaries say PASS', () => {
    const { input } = realReaderEvidence('fail');
    const decision = calculateAcceptance(input, acceptanceTrust());
    expect(decision.disposition).toBe('BLOCKED');
    expect(decision.reasons).toContain('real-reader observed failure: playground/voiceover-phrase');
  });

  it('rejects native receipts that still require sampled review', () => {
    const { input } = realReaderEvidence();
    const receiptPath = join(artifactRoot, input.scenarioResults[0].readerReceipt.path);
    const raw = JSON.parse(readFileSync(receiptPath, 'utf8'));
    raw.sampledReviewRequired = true;
    input.scenarioResults[0].readerReceipt = writeArtifact('sampled-reader-receipt.json', raw);
    const decision = calculateAcceptance(input, acceptanceTrust());
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(decision.reasons.join()).toContain('receipt could not be verified');
  });

  it('rejects an old raw capture rewrapped with the same spoken words', () => {
    const { input } = realReaderEvidence();
    const currentReceiptPath = join(artifactRoot, input.scenarioResults[0].readerReceipt.path);
    const receipt = JSON.parse(readFileSync(currentReceiptPath, 'utf8'));
    const oldPhrase = {
      schemaVersion: 1,
      ticketKey: 'MOS-1929',
      candidateCommit: 'older-candidate',
      verifierVersion: 'fixture-verifier',
      dirty: false,
      acceptancePolicyHash: policyHash,
      buildFingerprint: 'older-build',
      manifestId: receipt.manifestId,
      scenarioId: 'playground',
      observation: { ...receipt.phraseObservation, artifactRefs: ['old-phrase.json'] },
    };
    const oldPin = writeArtifact('old-phrase.json', oldPhrase);
    receipt.phraseObservation.artifactRefs = ['old-phrase.json'];
    receipt.rawArtifacts.phrase = oldPin;
    input.scenarioResults[0].readerReceipt = writeArtifact('rewrapped-reader-receipt.json', receipt);
    const decision = calculateAcceptance(input, acceptanceTrust());
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(decision.reasons).toContain('real-reader raw phrase mismatch: playground');
  });

  it('keeps an unmeasured observation with no raw capture PARTIAL', () => {
    const { input } = realReaderEvidence();
    const receiptPath = join(artifactRoot, input.scenarioResults[0].readerReceipt.path);
    const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
    receipt.phraseObservation = {
      ...receipt.phraseObservation,
      status: 'unmeasured',
      artifactRefs: [],
      reason: 'VoiceOver session unavailable',
    };
    delete receipt.phraseObservation.phrase;
    delete receipt.rawArtifacts.phrase;
    input.scenarioResults[0].readerReceipt = writeArtifact('unmeasured-reader-receipt.json', receipt);
    const decision = calculateAcceptance(input, acceptanceTrust());
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
  });
});
