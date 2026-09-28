import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptanceManifestId,
  ACCEPTANCE_POLICY_FILES,
  ACCEPTANCE_POLICY_TREE_ROOTS,
  readAcceptanceHarnessIdentity,
  type AcceptanceInput,
  type AcceptanceManifest,
  type AcceptanceTrust,
  type CallerInventoryArtifact,
} from '@wcag-bot/assertion-spec';
import { readVerifierVersion } from '@wcag-bot/a11y-verify';
import {
  acceptWithoutHostContext,
  adjudicateAcceptance,
  capAcceptanceDecision,
  createHostAcceptanceContext,
  getTrustedAcceptanceContext,
  type CreateHostAcceptanceContextInput,
  type HostAcceptanceContextResult,
} from '../src/index.js';

const root = resolve(import.meta.dirname, '../../..');
const profile = JSON.parse(readFileSync(join(root, 'packages/project-profile/profiles/sv-mosaic.json'), 'utf8'));
const manifest: AcceptanceManifest = {
  version: 1,
  ticketKey: 'MOS-1929',
  requirements: [{ id: 'cancel', source: 'ticket', quote: 'Escape preserves data', assertionIds: ['escape'], scenarioIds: ['form'] }],
  scenarios: [{ id: 'form', caller: 'form', initialState: 'open with data', setup: ['populate'], actions: ['Escape'], expectedResult: 'closed with data', verificationMethod: 'browser', evidenceIdentity: 'spec-form', assertionIds: ['escape'] }],
  affectedCallers: ['form'],
  coverageGaps: [],
  requiredProjectChecks: ['test'],
};

let artifactRoot = '';
beforeEach(() => { artifactRoot = mkdtempSync(join(tmpdir(), 'host-acceptance-')); });
afterEach(() => { rmSync(artifactRoot, { recursive: true, force: true }); });

function pin(path: string, value: unknown) {
  const bytes = JSON.stringify(value);
  writeFileSync(join(artifactRoot, path), bytes);
  return { path, sha256: createHash('sha256').update(bytes).digest('hex') };
}

type FixtureHostInput = Omit<CreateHostAcceptanceContextInput, 'trust'> & {
  trust: AcceptanceTrust;
};

function inputs(
  overrides: Partial<Omit<CreateHostAcceptanceContextInput, 'trust'>> = {},
): { input: FixtureHostInput; inventory: CallerInventoryArtifact; policy: string } {
  const selectedRepo = overrides.goatRepo ?? root;
  const selectedProfile = overrides.profile ?? profile;
  const policy = readAcceptanceHarnessIdentity(selectedRepo, selectedProfile);
  const inventory: CallerInventoryArtifact = {
    schemaVersion: 1,
    ticketKey: manifest.ticketKey,
    candidateCommit: 'candidate-commit',
    verifierVersion: readVerifierVersion(),
    acceptancePolicyHash: policy,
    capturedAt: '2026-09-22T08:00:00.000Z',
    sourceGraph: { scope: 'packages/mosaic/src', method: 'typescript-source-graph', methodVersion: '1' },
    review: { reviewer: 'host acceptance test', reviewedAt: '2026-09-22T08:01:00.000Z' },
    discoveredCallers: ['form'],
    unresolvedEdges: [],
  };
  return {
    input: {
      goatRepo: selectedRepo,
      profile: selectedProfile,
      profileSource: 'sv-mosaic host config',
      manifest,
      manifestAuthority: { kind: 'host-config' as const, identity: 'manifest.json#sha256' },
      trust: {
        artifactRoot,
        callerInventory: pin('inventory.json', inventory),
        expectedAcceptancePolicyHash: policy,
      },
      ...overrides,
    },
    inventory,
    policy,
  };
}

function copyPolicyRepository(): string {
  const target = join(artifactRoot, 'policy-repository');
  for (const relative of ACCEPTANCE_POLICY_FILES) {
    const destination = join(target, relative);
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(join(root, relative), destination);
  }
  for (const relative of ACCEPTANCE_POLICY_TREE_ROOTS) {
    cpSync(join(root, relative), join(target, relative), { recursive: true });
  }
  return target;
}

function observations(context: Extract<HostAcceptanceContextResult, { ok: true }>['context']): AcceptanceInput {
  const identity = { ...context.candidateIdentity };
  return {
    candidateIdentity: identity,
    scenarioResults: [{
      phase: 'candidate', identity, manifestId: context.manifestId,
      scenarioId: 'form', caller: 'form', evidenceIdentity: 'spec-form',
      verificationMethod: 'browser', evidence: 'browser observation',
      assertions: [{ assertionId: 'escape', verdict: 'PASS', evidence: 'data retained' }],
    }],
    projectChecks: [{ phase: 'candidate', identity, id: 'test', verdict: 'PASS', evidence: 'exit 0' }],
    nonRegression: { phase: 'candidate', identity, id: 'non-regression', verdict: 'PASS', evidence: 'same baseline comparison' },
  };
}

function codes(result: { issues: readonly { code: string }[] }) {
  return result.issues.map(issue => issue.code);
}

describe('trusted host acceptance context', () => {
  it('binds validated profile commands, manifest, candidate, installed verifier, policy and artifact provenance', () => {
    const built = createHostAcceptanceContext(inputs().input);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.context.profile.commands.test).toBe(profile.commands.test);
    expect(built.context.manifestId).toBe(acceptanceManifestId(manifest));
    expect(built.context.candidateIdentity).toEqual({
      candidateCommit: 'candidate-commit',
      verifierVersion: readVerifierVersion(),
      acceptancePolicyHash: readAcceptanceHarnessIdentity(root, profile),
    });
    expect(built.context.provenance.candidate.kind).toBe('hash-pinned-caller-inventory');
    expect(Object.isFrozen(built.context)).toBe(true);
    expect(adjudicateAcceptance(built, observations(built.context))).toMatchObject({ ready: true, disposition: 'READY' });
  });

  it('rejects an incomplete profile command through a stable issue code', () => {
    const invalid = structuredClone(profile); invalid.commands.test = '   ';
    const built = createHostAcceptanceContext(inputs({ profile: invalid }).input);
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(codes(built.decision)).toContain('HOST_PROFILE_INVALID');

    const repositoryFixture = inputs();
    const missingRepository = createHostAcceptanceContext({ ...repositoryFixture.input, goatRepo: '' });
    expect(missingRepository.ok).toBe(false);
    if (missingRepository.ok) return;
    expect(codes(missingRepository.decision)).toContain('HOST_POLICY_MISMATCH');
  });

  it('rejects candidate, verifier, manifest and artifact provenance mismatches', () => {
    const candidate = createHostAcceptanceContext(inputs({ expectedCandidateCommit: 'other-head' }).input);
    expect(candidate.ok || codes(candidate.decision)).toContain('HOST_CANDIDATE_MISMATCH');

    const verifierFixture = inputs();
    verifierFixture.inventory.verifierVersion = 'stale-verifier';
    verifierFixture.input.trust = {
      ...verifierFixture.input.trust,
      callerInventory: pin('stale-verifier.json', verifierFixture.inventory),
    };
    const verifier = createHostAcceptanceContext(verifierFixture.input);
    expect(verifier.ok || codes(verifier.decision)).toContain('HOST_VERIFIER_MISMATCH');

    const manifestFixture = inputs();
    manifestFixture.inventory.ticketKey = 'MOS-OTHER';
    manifestFixture.input.trust = {
      ...manifestFixture.input.trust,
      callerInventory: pin('wrong-ticket.json', manifestFixture.inventory),
    };
    const wrongManifest = createHostAcceptanceContext(manifestFixture.input);
    expect(wrongManifest.ok || codes(wrongManifest.decision)).toContain('HOST_MANIFEST_MISMATCH');

    const tamperedFixture = inputs();
    writeFileSync(join(artifactRoot, tamperedFixture.input.trust.callerInventory!.path), '{}');
    const tampered = createHostAcceptanceContext(tamperedFixture.input);
    expect(tampered.ok || codes(tampered.decision)).toContain('HOST_ARTIFACT_UNVERIFIABLE');
  });

  it('keeps manifest arrays order-sensitive while object key order stays canonical', () => {
    const reorderedObject = {
      requiredProjectChecks: manifest.requiredProjectChecks,
      coverageGaps: manifest.coverageGaps,
      affectedCallers: manifest.affectedCallers,
      scenarios: manifest.scenarios,
      requirements: manifest.requirements,
      ticketKey: manifest.ticketKey,
      version: manifest.version,
    };
    expect(acceptanceManifestId(reorderedObject)).toBe(acceptanceManifestId(manifest));
    const reorderedArray = structuredClone(manifest);
    reorderedArray.scenarios[0]!.actions = ['inspect', ...reorderedArray.scenarios[0]!.actions];
    expect(acceptanceManifestId(reorderedArray)).not.toBe(acceptanceManifestId(manifest));
  });

  it('rejects a copied context brand and a raw candidate that differs from host authority', () => {
    const built = createHostAcceptanceContext(inputs().input);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(codes(adjudicateAcceptance({ ...built }, observations(built.context)))).toContain('HOST_CONTEXT_FORGED');
    const forged = { ok: true as const, context: { ...built.context } };
    expect(codes(adjudicateAcceptance(forged, observations(built.context)))).toContain('HOST_CONTEXT_FORGED');
    expect(getTrustedAcceptanceContext(built)).toBe(built.context);
    expect(getTrustedAcceptanceContext({ ok: true, context: null })).toBeNull();
    expect(codes(adjudicateAcceptance({ ok: true, context: null } as never, observations(built.context)))).toContain('HOST_CONTEXT_FORGED');
    const raw = {
      ...observations(built.context),
      candidateIdentity: { ...built.context.candidateIdentity, candidateCommit: 'fixer-claimed-commit' },
    };
    expect(codes(adjudicateAcceptance(built, raw))).toContain('HOST_CANDIDATE_MISMATCH');
  });

  it('rejects a contradictory raw manifest instead of silently replacing it', () => {
    const built = createHostAcceptanceContext(inputs().input);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const contradictory = structuredClone(manifest);
    contradictory.requirements[0]!.quote = 'different claimed requirement';
    const raw = { ...observations(built.context), manifest: contradictory };
    const decision = adjudicateAcceptance(built, raw);
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(codes(decision)).toContain('HOST_MANIFEST_MISMATCH');
    const separateClaim = adjudicateAcceptance(built, observations(built.context), [manifest, contradictory]);
    expect(codes(separateClaim).filter(code => code === 'HOST_MANIFEST_MISMATCH')).toHaveLength(1);
  });

  it('remeasures the installed profile policy when observations are adjudicated', () => {
    const policyRepository = copyPolicyRepository();
    const built = createHostAcceptanceContext(inputs({ goatRepo: policyRepository }).input);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    appendFileSync(join(policyRepository, 'packages/acceptance/src/index.ts'), '\n// post-context policy change\n');
    const decision = adjudicateAcceptance(built, observations(built.context));
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(codes(decision)).toContain('HOST_CONTEXT_STALE');
  });

  it('caps context-free green evidence at PARTIAL but preserves an observed BLOCKED failure', () => {
    const built = createHostAcceptanceContext(inputs().input);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const green = observations(built.context);
    const partial = acceptWithoutHostContext({ ...green, manifest }, built.context.trust);
    expect(partial).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(codes(partial)).toContain('HOST_CONTEXT_REQUIRED');
    const failed = structuredClone(green);
    (failed.scenarioResults as any[])[0]!.assertions[0]!.verdict = 'FAIL';
    expect(acceptWithoutHostContext({ ...failed, manifest }, built.context.trust).disposition).toBe('BLOCKED');
    const ready = adjudicateAcceptance(built, green);
    expect(capAcceptanceDecision(ready, [{ code: 'PIPELINE_INCOMPLETE', message: 'pipeline did not finish' }]).disposition).toBe('PARTIAL');
    expect(capAcceptanceDecision(ready, [{ code: 'PIPELINE_OBSERVED_FAILURE', message: 'pipeline observed failure' }], 'failed').disposition).toBe('BLOCKED');
  });
});
