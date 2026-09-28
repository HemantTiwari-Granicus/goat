import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  acceptanceManifestId,
  readAcceptanceHarnessIdentity,
  withReadinessSetup,
  withSpecId,
  type AcceptanceInput,
  type AcceptanceIssueCode,
  type AcceptanceManifest,
  type AcceptanceTrust,
  type CallerInventoryArtifact,
  type AssertionSpec,
} from '@wcag-bot/assertion-spec';
import {
  createHostAcceptanceContext,
  type HostAcceptanceContextResult,
} from '@wcag-bot/acceptance';
import { readVerifierVersion } from '../../a11y-verify/dist/index.js';
import type { ProfileDocument, ProjectProfile } from '@wcag-bot/project-profile';

export const ACCEPTANCE_PARITY_SURFACES = ['mcp-accept', 'mcp-run', 'cli-run', 'cli-drive', 'driver', 'mosaic'] as const;
export type AcceptanceParitySurface = typeof ACCEPTANCE_PARITY_SURFACES[number];
export const ACCEPTANCE_EXACT_MUTATION_SURFACES = ['mcp-accept', 'mcp-run', 'cli-run', 'driver'] as const;
export const ACCEPTANCE_PARITY_CASE_COUNT = 12;

/**
 * `wcag drive` is counted separately as three public composition checks: its
 * real entry point constructs authority from host files, then hands the same
 * opaque result to Mosaic and the driver. It deliberately has no test-only
 * injection API for replaying raw observations through its 60–95 s browser
 * arms. A copied in-memory context likewise cannot enter serialized CLI run.
 */
export function exactMutationSurfacesFor(caseId: AcceptanceParityCase['id']): readonly typeof ACCEPTANCE_EXACT_MUTATION_SURFACES[number][] {
  return ACCEPTANCE_EXACT_MUTATION_SURFACES.filter(surface =>
    !(caseId === 'forged-context' && surface === 'cli-run'),
  );
}

export const ACCEPTANCE_PARITY_RECORD_COUNT =
  ACCEPTANCE_PARITY_CASE_COUNT * ACCEPTANCE_EXACT_MUTATION_SURFACES.length - 1;
export const ACCEPTANCE_MOSAIC_CONTROL_RECORD_COUNT = ACCEPTANCE_PARITY_CASE_COUNT - 1;
/** MCP accept 11 + MCP run 11 + CLI run 9 + driver 11. */
export const ACCEPTANCE_MOSAIC_REPLAY_RECORD_COUNT = 42;
export const ACCEPTANCE_DRIVE_HANDOFF_RECORD_COUNT = 3;

export interface AcceptanceParityCase {
  readonly id: 'baseline-ready' | 'profile-command' | 'candidate' | 'verifier' | 'manifest' | 'artifact'
    | 'forged-trust' | 'forged-context' | 'missing-host' | 'missing-evidence' | 'regression' | 'order-invariance';
  readonly hostContext: HostAcceptanceContextResult | undefined;
  readonly hostProfile: unknown;
  readonly hostTrust: unknown;
  readonly input: AcceptanceInput & Record<string, unknown>;
  readonly disposition: 'READY' | 'PARTIAL' | 'BLOCKED';
  readonly code: AcceptanceIssueCode | null;
}

export interface AcceptanceParityFixture {
  readonly root: string;
  readonly goatRepo: string;
  readonly profile: ProjectProfile & ProfileDocument;
  readonly manifest: AcceptanceManifest;
  readonly trust: AcceptanceTrust;
  readonly acceptanceScenarios: readonly { readonly scenarioId: string; readonly spec: AssertionSpec }[];
  readonly cases: readonly AcceptanceParityCase[];
  cleanup(): void;
}

/**
 * One authority/evidence matrix reused by the public mutation entry-point
 * tests. Keeping the rows here prevents an adapter from quietly testing an
 * easier variant.
 */
export function createAcceptanceParityFixture(): AcceptanceParityFixture {
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'acceptance-parity-'));
  const goatRepo = resolve(import.meta.dirname, '../../..');
  const profile = JSON.parse(readFileSync(join(goatRepo, 'packages/project-profile/profiles/sv-mosaic.json'), 'utf8')) as ProjectProfile & ProfileDocument;
  const verifierVersion = readVerifierVersion();
  const policyHash = readAcceptanceHarnessIdentity(goatRepo, profile);
  const acceptanceScenarios = ['dialog', 'form'].map((scenarioId, index) => {
    const spec = withReadinessSetup(withSpecId({
      specVersion: 1,
      ticket: { key: 'PARITY-1', url: 'https://example.test/PARITY-1', title: 'Acceptance parity', body: 'Escape retains data and focus' },
      criterion: { wcagSc: '2.4.3', level: 'A' },
      substrate: {
        kind: 'component',
        harnessUrl: `http://localhost:10021/iframe.html?id=parity-${index}&viewMode=story`,
        component: scenarioId,
        fixture: 'default',
      },
      target: { selector: '#open' },
      assertions: [
        { kind: 'behavior', id: 'retain', scenario: 'escape-cancels-dialog-preserving-state', params: { invoker: '#open', dialog: '#dialog', data: '#data', navigation: '#route' } },
        { kind: 'behavior', id: 'focus', scenario: 'escape-cancels-dialog-preserving-state', params: { invoker: '#open', dialog: '#dialog', data: '#data', navigation: '#route' } },
      ],
      scope: {
        allowedWritePaths: ['src/**'],
        deniedWritePaths: ['**/node_modules/**', 'packages/*/src/**', 'packages/*/test/**', 'eval/**', '**/.github/**', '**/*.lock'],
        maxFilesChanged: 2,
        maxLinesChanged: 100,
      },
    }));
    return { scenarioId, spec };
  });
  const manifest: AcceptanceManifest = {
    version: 1,
    ticketKey: 'PARITY-1',
    requirements: [{ id: 'retain', source: 'ticket', quote: 'Escape retains data and focus', assertionIds: ['retain', 'focus'], scenarioIds: ['dialog', 'form'] }],
    scenarios: [
      { id: 'dialog', caller: 'dialog', initialState: 'open with edited data', setup: ['edit'], actions: ['Escape'], expectedResult: 'closed with data retained', verificationMethod: 'browser', evidenceIdentity: acceptanceScenarios[0]!.spec.specId, assertionIds: ['retain', 'focus'] },
      { id: 'form', caller: 'form', initialState: 'open with edited form', setup: ['edit form'], actions: ['Escape'], expectedResult: 'closed with form retained', verificationMethod: 'browser', evidenceIdentity: acceptanceScenarios[1]!.spec.specId, assertionIds: ['retain', 'focus'] },
    ],
    affectedCallers: ['dialog', 'form'],
    coverageGaps: [],
    requiredProjectChecks: ['test', 'typecheck'],
  };
  const inventory: CallerInventoryArtifact = {
    schemaVersion: 1,
    ticketKey: manifest.ticketKey,
    candidateCommit: 'parity-candidate',
    verifierVersion,
    acceptancePolicyHash: policyHash,
    capturedAt: '2026-09-22T09:00:00.000Z',
    sourceGraph: { scope: 'parity dialog and form callers', method: 'independent-test-inventory', methodVersion: '1' },
    review: { reviewer: 'entry-point parity fixture', reviewedAt: '2026-09-22T09:01:00.000Z' },
    discoveredCallers: ['dialog', 'form'],
    unresolvedEdges: [],
  };
  const pin = (name: string, value: unknown) => {
    const bytes = JSON.stringify(value);
    writeFileSync(join(fixtureRoot, name), bytes);
    return { path: name, sha256: createHash('sha256').update(bytes).digest('hex') };
  };
  const trust: AcceptanceTrust = {
    artifactRoot: fixtureRoot,
    callerInventory: pin('inventory.json', inventory),
    expectedAcceptancePolicyHash: policyHash,
  };
  const context = (overrides: Record<string, unknown> = {}): HostAcceptanceContextResult => createHostAcceptanceContext({
    goatRepo,
    profile,
    profileSource: 'entry-point parity host profile',
    manifest,
    manifestAuthority: { kind: 'host-config', identity: 'entry-point parity manifest' },
    trust,
    expectedCandidateCommit: inventory.candidateCommit,
    ...overrides,
  });
  const validContext = context();
  if (!validContext.ok) throw new Error(`parity fixture host context failed: ${validContext.decision.reasons.join('; ')}`);
  const identity = { ...validContext.context.candidateIdentity };
  const observations: AcceptanceInput & Record<string, unknown> = {
    candidateIdentity: identity,
    scenarioResults: manifest.scenarios.map(scenario => ({ phase: 'candidate', identity, manifestId: acceptanceManifestId(manifest), scenarioId: scenario.id, caller: scenario.caller, evidenceIdentity: scenario.evidenceIdentity, verificationMethod: scenario.verificationMethod, evidence: 'host observation', assertions: scenario.assertionIds.map(assertionId => ({ assertionId, verdict: 'PASS', evidence: 'observed pass' })) })),
    projectChecks: manifest.requiredProjectChecks.map(id => ({ phase: 'candidate', identity, id, verdict: 'PASS', evidence: 'exit 0' })),
    nonRegression: { phase: 'candidate', identity, id: 'non-regression', verdict: 'PASS', evidence: 'baseline comparison' },
  };

  const changedProfile = {
    ...profile,
    commands: { ...profile.commands, test: `${profile.commands.test} && true` },
  };
  const staleInventory = { ...inventory, verifierVersion: 'stale-verifier' };
  const staleTrust: AcceptanceTrust = { ...trust, callerInventory: pin('stale-verifier.json', staleInventory) };
  const tamperedPin = pin('tampered.json', inventory);
  writeFileSync(join(fixtureRoot, tamperedPin.path), '{}');
  const tamperedTrust: AcceptanceTrust = { ...trust, callerInventory: tamperedPin };
  const changedManifest = structuredClone(manifest);
  changedManifest.requirements[0]!.quote = 'different raw requirement';
  const reorderedManifest = {
    requiredProjectChecks: manifest.requiredProjectChecks,
    coverageGaps: manifest.coverageGaps,
    affectedCallers: manifest.affectedCallers,
    scenarios: manifest.scenarios,
    requirements: manifest.requirements,
    ticketKey: manifest.ticketKey,
    version: manifest.version,
  };
  const changedIdentity = { ...identity, candidateCommit: 'fixer-claimed-candidate' };
  const candidateBase = structuredClone(observations);
  const candidateMismatch = {
    ...candidateBase,
    candidateIdentity: changedIdentity,
    scenarioResults: (candidateBase.scenarioResults as (Record<string, unknown> & { readonly identity: unknown })[])
      .map(result => ({ ...result, identity: changedIdentity })),
    projectChecks: (candidateBase.projectChecks as (Record<string, unknown> & { readonly identity: unknown })[])
      .map(check => ({ ...check, identity: changedIdentity })),
    nonRegression: { ...(candidateBase.nonRegression as Record<string, unknown>), identity: changedIdentity },
  };
  const missingEvidence = { ...observations, scenarioResults: [] };
  const regression = structuredClone(observations);
  (regression.nonRegression as { verdict: string }).verdict = 'FAIL';
  const reorderedBase = structuredClone(observations);
  const reorderedObservations = {
    ...reorderedBase,
    scenarioResults: [...(reorderedBase.scenarioResults as (Record<string, unknown> & { readonly assertions: readonly unknown[] })[])]
      .reverse()
      .map(result => ({ ...result, assertions: [...result.assertions].reverse() })),
    projectChecks: [...(reorderedBase.projectChecks as unknown[])].reverse(),
    manifest: reorderedManifest,
  };
  const changedManifestBase = structuredClone(observations);
  const changedManifestObservations = {
    ...changedManifestBase,
    scenarioResults: (changedManifestBase.scenarioResults as (Record<string, unknown> & { readonly manifestId: string })[])
      .map(result => ({ ...result, manifestId: acceptanceManifestId(changedManifest) })),
  };
  const forgedContext = structuredClone(validContext);

  const cases: readonly AcceptanceParityCase[] = [
    { id: 'baseline-ready', hostContext: validContext, hostProfile: profile, hostTrust: trust, input: observations, disposition: 'READY', code: null },
    { id: 'profile-command', hostContext: context({ profile: changedProfile }), hostProfile: changedProfile, hostTrust: trust, input: observations, disposition: 'PARTIAL', code: 'HOST_POLICY_MISMATCH' },
    { id: 'candidate', hostContext: validContext, hostProfile: profile, hostTrust: trust, input: candidateMismatch, disposition: 'PARTIAL', code: 'HOST_CANDIDATE_MISMATCH' },
    { id: 'verifier', hostContext: context({ trust: staleTrust }), hostProfile: profile, hostTrust: staleTrust, input: observations, disposition: 'PARTIAL', code: 'HOST_VERIFIER_MISMATCH' },
    { id: 'manifest', hostContext: validContext, hostProfile: profile, hostTrust: trust, input: { ...changedManifestObservations, manifest: changedManifest }, disposition: 'PARTIAL', code: 'HOST_MANIFEST_MISMATCH' },
    { id: 'artifact', hostContext: context({ trust: tamperedTrust }), hostProfile: profile, hostTrust: tamperedTrust, input: observations, disposition: 'PARTIAL', code: 'HOST_ARTIFACT_UNVERIFIABLE' },
    { id: 'forged-trust', hostContext: validContext, hostProfile: profile, hostTrust: trust, input: { ...observations, acceptanceTrust: { artifactRoot: '/fixer-forged' } }, disposition: 'READY', code: null },
    { id: 'forged-context', hostContext: forgedContext, hostProfile: profile, hostTrust: trust, input: observations, disposition: 'PARTIAL', code: 'HOST_CONTEXT_FORGED' },
    { id: 'missing-host', hostContext: undefined, hostProfile: profile, hostTrust: trust, input: { ...observations, acceptanceTrust: { artifactRoot: '/fixer-forged' } }, disposition: 'PARTIAL', code: 'HOST_CONTEXT_REQUIRED' },
    { id: 'missing-evidence', hostContext: validContext, hostProfile: profile, hostTrust: trust, input: missingEvidence, disposition: 'PARTIAL', code: 'SCENARIO_UNTESTED' },
    { id: 'regression', hostContext: validContext, hostProfile: profile, hostTrust: trust, input: regression, disposition: 'BLOCKED', code: 'NON_REGRESSION_NOT_PASS' },
    { id: 'order-invariance', hostContext: validContext, hostProfile: profile, hostTrust: trust, input: reorderedObservations, disposition: 'READY', code: null },
  ];
  if (cases.length !== ACCEPTANCE_PARITY_CASE_COUNT) throw new Error('acceptance parity matrix cardinality changed');
  return {
    root: fixtureRoot,
    goatRepo,
    profile,
    manifest,
    trust,
    acceptanceScenarios,
    cases,
    cleanup: () => rmSync(fixtureRoot, { recursive: true, force: true }),
  };
}
