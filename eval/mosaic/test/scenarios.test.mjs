import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { compileFromKey } from '@wcag-bot/gate0';
import { readAcceptanceHarnessIdentity, withReadinessSetup } from '@wcag-bot/assertion-spec';
import { createHostAcceptanceContext } from '@wcag-bot/acceptance';
import { readVerifierVersion } from '@wcag-bot/a11y-verify';
import { runAcceptance, EXIT_CODES, createDefaultDeps } from '../lib.mjs';

const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const callers = ['Playground', 'Form.tsx', 'FormFieldAddress.tsx', 'FormFieldMapCoordinates.tsx'];
const goatRepo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const hostProfile = JSON.parse(readFileSync(join(goatRepo, 'packages/project-profile/profiles/sv-mosaic.json'), 'utf8'));
const scan = () => ({ engine: { name: 'axe-core', version: '4.13.0', sourceSha256: 'a'.repeat(64) },
  findings: [], incomplete: [], scanError: null, allIdentifiable: true, intendedScope: '#dialog',
  coversDocument: false, scopeMatched: 1, outsideElements: 5, totalElements: 6 });

function setup({ badCaller, badIdentity = false, skippedCaller, projectFail = false, basePrimaryPass = false, readerScenario = false, omittedCaller } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'goat-scenarios-'));
  dirs.push(dir);
  const bindings = callers.map((caller, i) => {
    const compiled = compileFromKey({ key: 'pattern:dialog-cancellation-preserves-state',
      ticket: { key: 'MOS-1929', url: 'https://example.test/MOS-1929', title: 'Safe cancellation', body: '' },
      substrate: { kind: 'component', harnessUrl: `http://localhost:10021/iframe.html?id=dialog-${i}&viewMode=story`, component: caller, fixture: 'default' },
      params: { invoker: '#open', dialog: '#dialog', data: '#value', navigation: '#route' } });
    if (!compiled.ok) throw new Error(compiled.reason);
    return { scenarioId: caller, spec: withReadinessSetup(compiled.spec) };
  });
  const manifest = { version: 1, ticketKey: 'MOS-1929', affectedCallers: callers, coverageGaps: [],
    requiredProjectChecks: ['test'],
    requirements: [{ id: 'cancel', source: 'ticket', quote: 'Cancel safely in all callers',
      assertionIds: ['cancel-preserves-state'], scenarioIds: callers }],
    scenarios: bindings.map(({ scenarioId, spec }) => ({ id: scenarioId, caller: scenarioId,
      initialState: 'closed with edited value', setup: [], actions: ['Open', 'Escape'],
      expectedResult: 'Value and route preserved, focus returns', verificationMethod: 'browser',
      evidenceIdentity: spec.specId, assertionIds: ['cancel-preserves-state'] })) };
  if (readerScenario) {
    manifest.scenarios[1].verificationMethod = 'real-reader';
    manifest.scenarios[1].readerAction = 'Escape';
  }
  if (omittedCaller) {
    manifest.affectedCallers = manifest.affectedCallers.filter(caller => caller !== omittedCaller);
    manifest.scenarios = manifest.scenarios.filter(scenario => scenario.caller !== omittedCaller);
    manifest.requirements[0].scenarioIds = manifest.requirements[0].scenarioIds.filter(id => id !== omittedCaller);
  }
  const specPath = join(dir, 'spec.json');
  writeFileSync(specPath, JSON.stringify(bindings[0].spec));
  const policyHash = readAcceptanceHarnessIdentity(goatRepo, hostProfile);
  const verifierVersion = readVerifierVersion();
  const inventoryBytes = JSON.stringify({
    schemaVersion: 1, ticketKey: 'MOS-1929', candidateCommit: 'candidate', verifierVersion,
    acceptancePolicyHash: policyHash, capturedAt: '2026-09-21T08:00:00.000Z',
    sourceGraph: { scope: 'eval/mosaic production callers', method: 'typescript-source-graph', methodVersion: '1.0.0' },
    review: { reviewer: 'mosaic-acceptance-test', reviewedAt: '2026-09-21T08:05:00.000Z' },
    discoveredCallers: callers, unresolvedEdges: [],
  });
  writeFileSync(join(dir, 'caller-inventory.json'), inventoryBytes);
  const acceptanceTrust = { artifactRoot: dir,
    callerInventory: { path: 'caller-inventory.json', sha256: createHash('sha256').update(inventoryBytes).digest('hex') },
    expectedAcceptancePolicyHash: policyHash, expectedBuildFingerprint: 'mosaic-test-build' };
  const hostAcceptanceContext = createHostAcceptanceContext({
    goatRepo, profile: hostProfile, profileSource: 'Mosaic host test profile', manifest,
    manifestAuthority: { kind: 'host-config', identity: 'Mosaic host test manifest' }, trust: acceptanceTrust,
    expectedCandidateCommit: 'candidate',
  });
  const opts = { targetRepo: dir, story: 'dialog-0', specPath, baselineRef: 'base', fixRef: 'candidate',
    port: 10021, acceptanceManifest: manifest, acceptanceScenarios: bindings.filter(b => b.scenarioId !== skippedCaller && b.scenarioId !== omittedCaller), acceptanceTrust, hostAcceptanceContext };
  let ref;
  let calls = 0;
  const executed = [];
  const deps = { log() {}, async mkTempWorktreeDir() { return dir; },
    async gitWorktreeAdd(_repo, _dir, revision) { ref = revision; calls = 0; }, async gitWorktreeRemove() {},
    async installDeps() {}, async buildEsm() {}, async startStorybook() { return { async stop() {} }; },
    async waitForHttp200() {}, async waitForPortFree() {},
    async readCandidateIdentity() { return { candidateCommit: ref, verifierVersion, acceptancePolicyHash: policyHash }; },
    async runProjectChecks() { return [{ id: 'test', verdict: projectFail ? 'FAIL' : 'PASS', evidence: 'host test command' }]; },
    async runGate(spec) {
      const primary = calls++ === 0;
      executed.push(`${ref}:${spec.substrate.component}:${primary}`);
      const fail = ref === 'base' ? !(primary && basePrimaryPass) : spec.substrate.component === badCaller;
      const verdict = fail ? 'FAIL' : 'PASS';
      return { verdict, evidence: `${spec.substrate.component}: ${verdict}`, regressionScan: scan(),
        raw: { specId: badIdentity && ref === 'candidate' ? 'stale' : spec.specId,
          verifierVersion, verdict, target: [{ assertionId: 'cancel-preserves-state',
            status: fail ? 'fail' : 'pass', actual: fail ? 'data changed or dialog stayed open' : 'cancelled safely' }] } };
    } };
  return { opts, deps, executed };
}

describe('required production scenarios through the acceptance harness', () => {
  it('executes all four callers against both arms and returns shared READY', async () => {
    const { opts, deps, executed } = setup();
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.SUCCESS);
    expect(result.acceptance.ready, JSON.stringify(result.acceptance)).toBe(true);
    expect(result.acceptanceEvidence.scenarioResults).toHaveLength(4);
    for (const caller of callers) expect(executed).toContain(`candidate:${caller}:false`);
    expect(result.acceptanceEvidence.candidateIdentity.candidateCommit).toBe('candidate');
  });
  it.each(callers.slice(1))('rejects Playground-only repair when %s still fails', async badCaller => {
    const { opts, deps } = setup({ badCaller });
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.FIX_STILL_FAILS);
    expect(result.fix.raw.verdict).toBe('PASS');
    expect(result.fix.verdict).toBe('FAIL');
    expect(result.acceptance.reasons.join(' ')).toContain(badCaller);
  });
  it('reports a missing production binding as untested without narrowing the manifest', async () => {
    const { opts, deps } = setup({ skippedCaller: 'Form.tsx' });
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(result.acceptance.reasons.join(' ')).toContain('required scenario untested: Form.tsx');
  });
  it('rejects a manifest that omits a production caller present in the independent inventory', async () => {
    const omitted = 'Form.tsx';
    const { opts, deps } = setup({ omittedCaller: omitted });
    const result = await runAcceptance(opts, deps);
    expect(result.acceptance).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(result.acceptance.reasons).toContain(`caller inventory uncovered by manifest: ${omitted}`);
  });
  it('keeps raw evidence partial when no host acceptance context is configured', async () => {
    const { opts, deps } = setup();
    delete opts.hostAcceptanceContext;
    const result = await runAcceptance(opts, deps);
    expect(result.acceptance).toMatchObject({ ready: false, disposition: 'PARTIAL' });
    expect(result.acceptance.issues.map(issue => issue.code)).toContain('HOST_CONTEXT_REQUIRED');
  });
  it('accepts reproduction in a production scenario even when the primary already passed', async () => {
    const { opts, deps } = setup({ basePrimaryPass: true });
    const result = await runAcceptance(opts, deps);
    expect(result.baseline.raw.verdict).toBe('PASS');
    expect(result.baseline.verdict).toBe('FAIL');
    expect(result.acceptance.ready).toBe(true);
  });
  it.each([{ badIdentity: true }, { projectFail: true }])('blocks stale raw results or failed host checks: %j', async changes => {
    const { opts, deps } = setup(changes);
    const result = await runAcceptance(opts, deps);
    expect(result.code).not.toBe(EXIT_CODES.SUCCESS);
    expect(result.acceptance.ready).toBe(false);
  });
  it('requires a detached committed candidate for complete acceptance', async () => {
    const { opts, deps } = setup();
    delete opts.fixRef;
    await expect(runAcceptance(opts, deps)).rejects.toThrow(/isolated committed candidate/);
  });
  it('rejects source or verifier mutation by a candidate build', async () => {
    const { opts, deps } = setup();
    const read = deps.readCandidateIdentity;
    let changed = false;
    deps.buildEsm = async () => { changed = true; };
    deps.readCandidateIdentity = async () => ({ ...(await read()), verifierVersion: changed ? 'changed-verifier' : readVerifierVersion() });
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(result.acceptance.ready).toBe(false);
    expect(result.baseline.error).toMatch(/changed while building/);
  });
  it('rejects a project test that modifies source after browser verification', async () => {
    const { opts, deps } = setup();
    const read = deps.readCandidateIdentity;
    let changed = false;
    deps.runProjectChecks = async () => { changed = true; return [{ id: 'test', verdict: 'PASS', evidence: 'test exited 0' }]; };
    deps.readCandidateIdentity = async () => {
      const identity = await read();
      if (changed) throw new Error('acceptance requires a clean committed candidate');
      return identity;
    };
    const result = await runAcceptance(opts, deps);
    expect(result.code).toBe(EXIT_CODES.INCONCLUSIVE);
    expect(result.acceptance.ready).toBe(false);
  });
  it('does not upgrade browser execution into real-reader evidence', async () => {
    const { opts, deps } = setup({ readerScenario: true });
    const result = await runAcceptance(opts, deps);
    expect(result.acceptance.ready).toBe(false);
    expect(result.acceptance.reasons.join(' ')).toContain('required scenario untested: Form.tsx');
  });
  it('runs the profile host-test command and preserves unavailable check evidence', async () => {
    const deps = createDefaultDeps({ profile: { commands: { test: 'node -e "process.exit(0)"' } } });
    const checks = await deps.runProjectChecks(process.cwd(), ['test', 'reader']);
    expect(checks.map(c => c.verdict)).toEqual(['PASS', 'UNSUPPORTED']);
  });
});
