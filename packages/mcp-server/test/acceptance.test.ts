import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { acceptanceManifestId, readAcceptanceHarnessIdentity, type AcceptanceManifest } from '@wcag-bot/assertion-spec';
import { createHostAcceptanceContext } from '@wcag-bot/acceptance';
import { readVerifierVersion } from '@wcag-bot/a11y-verify';
import { createTools } from '../src/tools.js';
import { SessionStore } from '../src/sessions.js';
import { compileSpec } from '../src/operations.js';
import { hostAcceptanceContextFromEnvironment, installedGoatRepository } from '../src/server.js';
const ticket = { key: 'MOS-1929', url: 'https://jira.invalid/MOS-1929', title: 'Escape cancels', body: 'Escape cancels at all affected callers' };
const goatRepo = resolve(import.meta.dirname, '../../..');
const hostProfile = JSON.parse(readFileSync(join(goatRepo, 'packages/project-profile/profiles/sv-mosaic.json'), 'utf8'));
const policyHash = readAcceptanceHarnessIdentity(goatRepo, hostProfile);
const verifierVersion = readVerifierVersion();
const spec = compileSpec({ key: 'pattern:dialog-cancellation-preserves-state', params: { dialog: '#dialog', invoker: '#open', data: '#edited-data', navigation: '#navigation-state' }, ticket, substrate: { kind: 'page', url: 'http://localhost/dialog' } });
if (spec.status !== 'compiled') throw new Error(spec.reason);
const ids = spec.spec.assertions.map(a => a.id);
const manifest: AcceptanceManifest = { version: 1, ticketKey: ticket.key, requirements: [{ id: 'cancel', source: 'ticket', quote: ticket.body, assertionIds: ids, scenarioIds: ['playground', 'form'] }], scenarios: ['playground', 'form'].map(id => ({ id, caller: id, initialState: 'dialog closed', setup: ['retain data'], actions: ['open', 'Escape'], expectedResult: 'closed with data retained and focus restored', verificationMethod: 'browser', evidenceIdentity: spec.spec.specId, assertionIds: ids })), affectedCallers: ['playground', 'form'], coverageGaps: [], requiredProjectChecks: ['test'] };
const evidence = { manifest, candidateIdentity: { candidateCommit: 'fixture-candidate', verifierVersion, acceptancePolicyHash: policyHash }, scenarioResults: manifest.scenarios.map(s => ({ phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion, acceptancePolicyHash: policyHash }, manifestId: acceptanceManifestId(manifest), scenarioId: s.id, caller: s.caller, evidenceIdentity: s.evidenceIdentity, verificationMethod: 'browser', evidence: 'pinned browser trace', assertions: ids.map(assertionId => ({ assertionId, verdict: 'PASS', evidence: 'observed outcome' })) })), projectChecks: [{ phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion, acceptancePolicyHash: policyHash }, id: 'test', verdict: 'PASS', evidence: 'candidate test output' }], nonRegression: { phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion, acceptancePolicyHash: policyHash }, id: 'non-regression', verdict: 'PASS', evidence: 'cross-arm non-regression' } };

const artifactRoot = mkdtempSync(join(tmpdir(), 'mcp-acceptance-'));
const inventory = JSON.stringify({
  schemaVersion: 1, ticketKey: ticket.key, candidateCommit: 'fixture-candidate', verifierVersion,
  acceptancePolicyHash: policyHash, capturedAt: '2026-09-21T08:00:00.000Z',
  sourceGraph: { scope: 'Mosaic dialog callers', method: 'typescript-source-graph', methodVersion: '1.0.0' },
  review: { reviewer: 'MCP host test', reviewedAt: '2026-09-21T08:05:00.000Z' },
  discoveredCallers: ['playground', 'form'], unresolvedEdges: [],
});
writeFileSync(join(artifactRoot, 'inventory.json'), inventory);
const acceptanceTrust = { artifactRoot, expectedAcceptancePolicyHash: policyHash, expectedBuildFingerprint: 'fixture-build',
  callerInventory: { path: 'inventory.json', sha256: createHash('sha256').update(inventory).digest('hex') } };
const hostAcceptanceContext = createHostAcceptanceContext({
  goatRepo, profile: hostProfile, profileSource: 'MCP host test profile', manifest,
  manifestAuthority: { kind: 'host-config', identity: 'MCP host test manifest' }, trust: acceptanceTrust,
  expectedCandidateCommit: 'fixture-candidate',
});
afterAll(() => rmSync(artifactRoot, { recursive: true, force: true }));

describe('shared readiness through the public MCP seam', () => {
  const accept = createTools(new SessionStore(), { acceptanceTrust }).find(t => t.name === 'wcag_accept_task')!;
  const hostAccept = createTools(new SessionStore(), { hostAcceptanceContext }).find(t => t.name === 'wcag_accept_task')!;
  const call = async (input: Record<string, unknown>) => { const result = await accept.handle(input); return JSON.parse(result.content.at(-1)!.text); };
  const hostCall = async (input: Record<string, unknown>) => { const result = await hostAccept.handle(input); return JSON.parse(result.content.at(-1)!.text); };
  it('requires a configured host context before complete observations can be READY', async () => {
    expect(await call(evidence)).toMatchObject({ disposition: 'PARTIAL', ready: false });
    expect((await call(evidence)).issues.map((issue: { code: string }) => issue.code)).toContain('HOST_CONTEXT_REQUIRED');
    expect(await hostCall(evidence)).toMatchObject({ disposition: 'READY', ready: true });
    const incomplete = { ...evidence, candidateIdentity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier' }, scenarioResults: evidence.scenarioResults.slice(0, 1) };
    expect(await hostCall(incomplete)).toMatchObject({ disposition: 'PARTIAL', ready: false });
  });
  it('cannot advance from omitted coverage or covered:true alone', async () => {
    expect(await call({})).toMatchObject({ ready: false });
    expect(await call({ manifest: { covered: true } })).toMatchObject({ ready: false });
  });
  it('ignores acceptanceTrust supplied through untrusted tool arguments', async () => {
    const untrusted = createTools(new SessionStore()).find(t => t.name === 'wcag_accept_task')!;
    const result = await untrusted.handle({ ...evidence, acceptanceTrust, profile: hostProfile });
    expect(JSON.parse(result.content.at(-1)!.text)).toMatchObject({ ready: false, disposition: 'PARTIAL' });
  });
  it('builds full host authority only from configured files outside tool arguments', async () => {
    const profilePath = join(artifactRoot, 'profile.json');
    const manifestPath = join(artifactRoot, 'manifest.json');
    const trustPath = join(artifactRoot, 'trust.json');
    writeFileSync(profilePath, JSON.stringify(hostProfile));
    writeFileSync(manifestPath, JSON.stringify(manifest));
    writeFileSync(trustPath, JSON.stringify(acceptanceTrust));
    const configured = hostAcceptanceContextFromEnvironment({
      WCAG_ACCEPTANCE_GOAT_REPO: goatRepo,
      WCAG_ACCEPTANCE_PROFILE_PATH: profilePath,
      WCAG_ACCEPTANCE_MANIFEST_PATH: manifestPath,
      WCAG_ACCEPTANCE_TRUST_PATH: trustPath,
    });
    expect(configured?.ok).toBe(true);
    if (!configured) throw new Error('host configuration was not loaded');
    const configuredTool = createTools(new SessionStore(), { hostAcceptanceContext: configured }).find(t => t.name === 'wcag_accept_task')!;
    const result = await configuredTool.handle({ ...evidence, manifest: { covered: true }, acceptanceTrust: { artifactRoot: '/forged' } });
    const decision = JSON.parse(result.content.at(-1)!.text);
    expect(decision).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(decision.issues.map((issue: { code: string }) => issue.code)).toContain('HOST_MANIFEST_MISMATCH');
  });
  it('uses the installed GOAT repository for policy identity, never the target working directory', () => {
    expect(installedGoatRepository()).toBe(goatRepo);
  });
  it('creates host authority from the installed GOAT root after the host enters a target directory', () => {
    const profilePath = join(artifactRoot, 'cwd-profile.json');
    const manifestPath = join(artifactRoot, 'cwd-manifest.json');
    const trustPath = join(artifactRoot, 'cwd-trust.json');
    writeFileSync(profilePath, JSON.stringify(hostProfile));
    writeFileSync(manifestPath, JSON.stringify(manifest));
    writeFileSync(trustPath, JSON.stringify(acceptanceTrust));
    const originalCwd = process.cwd();
    try {
      process.chdir(artifactRoot);
      const configured = hostAcceptanceContextFromEnvironment({
        WCAG_ACCEPTANCE_PROFILE_PATH: profilePath,
        WCAG_ACCEPTANCE_MANIFEST_PATH: manifestPath,
        WCAG_ACCEPTANCE_TRUST_PATH: trustPath,
      });
      expect(configured?.ok).toBe(true);
    } finally {
      process.chdir(originalCwd);
    }
  });
  it('rejects a green manifest which omitted a production caller from independent inventory', async () => {
    const omittedManifest = structuredClone(manifest);
    omittedManifest.affectedCallers = ['playground'];
    omittedManifest.scenarios = [omittedManifest.scenarios[0]!];
    omittedManifest.requirements[0]!.scenarioIds = ['playground'];
    const omittedEvidence = structuredClone(evidence);
    omittedEvidence.manifest = omittedManifest;
    omittedEvidence.scenarioResults = [omittedEvidence.scenarioResults[0]!];
    omittedEvidence.scenarioResults[0]!.manifestId = acceptanceManifestId(omittedManifest);
    const result = await call(omittedEvidence);
    expect(result).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(result.reasons).toContain('caller inventory uncovered by manifest: form');
  });
  it('does not accept a plain-text claim for a real-reader scenario', async () => {
    const readerEvidence = structuredClone(evidence);
    readerEvidence.manifest.scenarios[1]!.verificationMethod = 'real-reader';
    readerEvidence.manifest.scenarios[1]!.readerAction = 'Escape';
    const nextId = acceptanceManifestId(readerEvidence.manifest);
    for (const result of readerEvidence.scenarioResults) result.manifestId = nextId;
    readerEvidence.scenarioResults[1]!.verificationMethod = 'real-reader';
    readerEvidence.scenarioResults[1]!.evidence = 'plain text claim that VoiceOver passed';
    const result = await call(readerEvidence);
    expect(result).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(result.reasons).toContain('real-reader receipt missing: form');
  });
  it('compile uses the same readiness setup on the public MCP compiler', () => {
    const compiled = compileSpec({ key: 'pattern:dialog-cancellation-preserves-state', params: { dialog: '#dialog', invoker: '#open', data: '#edited-data', navigation: '#navigation-state' }, ticket, substrate: { kind: 'component', component: 'Dialog', fixture: 'default', harnessUrl: 'http://localhost/dialog' } });
    expect(compiled.status === 'compiled' && compiled.spec.substrate.setup?.some(step => step.do === 'waitFor')).toBe(true);
  });
});
