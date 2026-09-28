/**
 * Composition coverage for `runDrive`: real operator files and host-context
 * construction, with only the provider, project command, and browser harness
 * made cheap. This is deliberately not a browser E2E or parity mutation matrix.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readAcceptanceHarnessIdentity,
  withReadinessSetup,
  withSpecId,
  type AcceptanceManifest,
  type AcceptanceTrust,
  type AssertionSpec,
  type CallerInventoryArtifact,
} from '@wcag-bot/assertion-spec';
import { readVerifierVersion } from '../../a11y-verify/dist/index.js';
import { getTrustedAcceptanceContext } from '@wcag-bot/acceptance';
import { loadProfile, type ProfileDocument, type ProjectProfile } from '@wcag-bot/project-profile';

const originalLoadProfile = loadProfile;

type DriveAcceptanceFixture = {
  readonly root: string;
  readonly manifest: AcceptanceManifest;
  readonly trust: AcceptanceTrust;
  readonly acceptanceScenarios: readonly { readonly scenarioId: string; readonly spec: AssertionSpec }[];
  cleanup(): void;
};

/**
 * Independent host authority fixture for this public CLI composition suite.
 * It deliberately does not import the parity matrix, whose mutation rows evolve
 * independently from the three `runDrive` handoff cases exercised here.
 */
function createDriveAcceptanceFixture(): DriveAcceptanceFixture {
  const root = mkdtempSync(join(tmpdir(), 'drive-host-context-'));
  const goatRepo = resolve(import.meta.dirname, '../../..');
  const profile = JSON.parse(readFileSync(join(goatRepo, 'packages/project-profile/profiles/sv-mosaic.json'), 'utf8')) as ProjectProfile & ProfileDocument;
  const policyHash = readAcceptanceHarnessIdentity(goatRepo, profile);
  const acceptanceScenarios = ['dialog', 'form'].map((scenarioId, index) => {
    const spec = withReadinessSetup(withSpecId({
      specVersion: 1,
      ticket: { key: 'PARITY-1', url: 'https://example.test/PARITY-1', title: 'Drive host handoff', body: 'Escape retains data and focus' },
      criterion: { wcagSc: '2.4.3', level: 'A' },
      substrate: { kind: 'component', harnessUrl: `http://localhost:10021/iframe.html?id=drive-${index}&viewMode=story`, component: scenarioId, fixture: 'default' },
      target: { selector: '#open' },
      assertions: [
        { kind: 'behavior', id: 'retain', scenario: 'escape-cancels-dialog-preserving-state', params: { invoker: '#open', dialog: '#dialog', data: '#data', navigation: '#route' } },
        { kind: 'behavior', id: 'focus', scenario: 'escape-cancels-dialog-preserving-state', params: { invoker: '#open', dialog: '#dialog', data: '#data', navigation: '#route' } },
      ],
      scope: { allowedWritePaths: ['src/**'], deniedWritePaths: ['**/node_modules/**', 'packages/*/src/**', 'packages/*/test/**', 'eval/**', '**/.github/**', '**/*.lock'], maxFilesChanged: 2, maxLinesChanged: 100 },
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
    candidateCommit: 'drive-handoff-candidate',
    verifierVersion: readVerifierVersion(),
    acceptancePolicyHash: policyHash,
    capturedAt: '2026-09-22T09:00:00.000Z',
    sourceGraph: { scope: 'drive host handoff fixture', method: 'independent-test-inventory', methodVersion: '1' },
    review: { reviewer: 'cli drive composition test', reviewedAt: '2026-09-22T09:01:00.000Z' },
    discoveredCallers: ['dialog', 'form'],
    unresolvedEdges: [],
  };
  const inventoryBytes = JSON.stringify(inventory);
  writeFileSync(join(root, 'inventory.json'), inventoryBytes);
  return {
    root,
    manifest,
    trust: {
      artifactRoot: root,
      callerInventory: { path: 'inventory.json', sha256: createHash('sha256').update(inventoryBytes).digest('hex') },
      expectedAcceptancePolicyHash: policyHash,
    },
    acceptanceScenarios,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

const captured = vi.hoisted(() => ({
  driverContexts: [] as unknown[],
  mosaicContexts: [] as unknown[],
}));

vi.mock('@wcag-bot/driver', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@wcag-bot/driver')>();
  type CapturingDriverArgs = {
    readonly config: { readonly hostAcceptanceContext?: unknown };
    readonly ports: { readonly oracle: { check(spec: unknown): Promise<unknown> } };
  };
  class CapturingTicketDriver {
    readonly #args: CapturingDriverArgs;
    constructor(args: CapturingDriverArgs) {
      this.#args = args;
      captured.driverContexts.push(args.config.hostAcceptanceContext);
    }
    async run() {
      // Exercise the actual MosaicOracleRunner path for every factory result:
      // a refusal must remain an opaque typed result at the downstream boundary.
      await this.#args.ports.oracle.check({ specId: 'drive-composition' });
      return {
        acceptance: null,
        readerEvidence: { status: 'unmeasured' },
        state: 'ESCALATED', status: 'escalated', reason: 'test stops after host-context handoff',
        iterations: 0, budget: { capTokens: 1, capUsd: 1, committedTokens: 0, committedDollars: 0, callCount: 0, unavailableTokenCount: 0, unavailableDollarCount: 0, reservedDollars: 0, openReservations: 0, accounting: 'exact', stageDollars: {} },
        accounting: 'exact', accountingStatus: 'COMPLETE',
      };
    }
  }
  return { ...actual, TicketDriver: CapturingTicketDriver };
});

vi.mock('../../../eval/mosaic/lib.mjs', () => ({
  EXIT_CODES: { SUCCESS: 0, USAGE: 2, BASELINE_VACUOUS: 3, FIX_STILL_FAILS: 4, INCONCLUSIVE: 5, CLEANUP_FAILED: 6, REGRESSED: 8 },
  createDefaultDeps: () => ({}),
  runAcceptance: async (opts: Record<string, unknown>) => {
    captured.mosaicContexts.push(opts.hostAcceptanceContext);
    return {
      code: 0,
      baseline: { ok: true, verdict: 'PASS' },
      fix: { ok: true, verdict: 'PASS' },
      acceptanceEvidence: {},
    };
  },
}));

import { runDrive, type DriveIo } from '../src/drive.js';

function git(repo: string, ...args: string[]): void {
  execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
}

function io(): DriveIo { return { out: () => {}, err: () => {} }; }

describe('runDrive host acceptance construction and handoff', () => {
  let root: string;
  let target: string;
  let ledger: string;
  let fixture: DriveAcceptanceFixture;
  let envBefore: Record<string, string | undefined>;

  beforeEach(() => {
    captured.driverContexts.length = 0;
    captured.mosaicContexts.length = 0;
    fixture = createDriveAcceptanceFixture();
    root = mkdtempSync(join(tmpdir(), 'drive-acceptance-context-'));
    target = join(root, 'target');
    ledger = join(root, 'ledger');
    mkdirSync(target, { recursive: true });
    git(target, 'init', '--quiet');
    git(target, 'config', 'user.email', 'test@example.invalid');
    git(target, 'config', 'user.name', 'Test');
    const profile = loadProfile('sv-mosaic');
    const stories = join(target, profile.ui.storiesRoot);
    mkdirSync(stories, { recursive: true });
    writeFileSync(join(stories, 'Parity.stories.tsx'), "export default { title: 'Parity' }; export const Example = {};\n");
    git(target, 'add', '-A');
    git(target, 'commit', '--quiet', '-m', 'fixture');

    const bin = join(root, 'bin');
    mkdirSync(bin, { recursive: true });
    for (const name of ['pnpm', 'codex']) {
      const path = join(bin, name);
      writeFileSync(path, '#!/bin/sh\nexit 0\n');
      chmodSync(path, 0o755);
    }
    const acceptedPath = join(root, 'accepted.json');
    writeFileSync(acceptedPath, JSON.stringify({
      key: 'pattern:dialog-cancellation-preserves-state', target: 'dialog', asserts: 'Escape retains state',
      requirements: fixture.manifest.requirements.map(requirement => ({ quote: requirement.quote, covered: true })),
      acceptanceManifest: fixture.manifest,
      acceptanceScenarios: fixture.acceptanceScenarios,
    }));
    const specPath = join(root, 'spec.json');
    writeFileSync(specPath, JSON.stringify(fixture.acceptanceScenarios[0]!.spec));
    const trustPath = join(root, 'trust.json');
    writeFileSync(trustPath, JSON.stringify(fixture.trust));
    envBefore = Object.fromEntries([
      'PATH', 'WCAG_BOT_CODEX_BIN', 'WCAG_ACCEPTANCE_TRUST_PATH', 'WCAG_DRIVE_SPEC_PATH', 'WCAG_DRIVE_TARGET_REPO', 'WCAG_DRIVE_STORY', 'WCAG_DRIVE_BASELINE_REF', 'WCAG_DRIVE_ACCEPTED_PATH', 'WCAG_DRIVE_RUN_DIR', 'WCAG_BOT_CODEX_MODEL',
    ].map(key => [key, process.env[key]]));
    Object.assign(process.env, {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      WCAG_BOT_CODEX_BIN: join(bin, 'codex'),
      WCAG_ACCEPTANCE_TRUST_PATH: trustPath,
      WCAG_DRIVE_SPEC_PATH: specPath,
      WCAG_DRIVE_TARGET_REPO: target,
      WCAG_DRIVE_STORY: 'Parity/Example',
      WCAG_DRIVE_BASELINE_REF: 'HEAD',
      WCAG_DRIVE_ACCEPTED_PATH: acceptedPath,
      WCAG_DRIVE_RUN_DIR: join(root, 'run'),
      WCAG_BOT_CODEX_MODEL: 'fixture-model',
    });
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fixture.cleanup();
    rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  const invoke = () => runDrive({ ticketKey: 'PARITY-1', ledgerDir: ledger, profileId: 'sv-mosaic', providerId: 'codex-cli', model: 'fixture-model' }, io());

  it('passes the same factory-created opaque result to TicketDriver and Mosaic', async () => {
    expect(await invoke()).toBe(1);
    expect(captured.driverContexts).toHaveLength(1);
    expect(captured.mosaicContexts).toHaveLength(1);
    expect(captured.driverContexts[0]).toBe(captured.mosaicContexts[0]);
    expect(captured.driverContexts[0]).toMatchObject({ ok: true });
    expect(getTrustedAcceptanceContext(captured.driverContexts[0])).not.toBeNull();
  });

  it('keeps a profile command change as a typed host-policy refusal', async () => {
    const profileModule = await import('@wcag-bot/project-profile');
    vi.spyOn(profileModule, 'loadProfile').mockImplementation((id) => {
      const profile = originalLoadProfile(id);
      return { ...profile, commands: { ...profile.commands, test: `${profile.commands.test} && true` } };
    });
    expect(await invoke()).toBe(1);
    expect(captured.driverContexts).toHaveLength(1);
    expect(captured.driverContexts[0]).toMatchObject({ ok: false });
    expect(JSON.stringify(captured.driverContexts[0])).toContain('HOST_POLICY_MISMATCH');
    expect(captured.mosaicContexts).toHaveLength(1);
    expect(captured.driverContexts[0]).toBe(captured.mosaicContexts[0]);
  });

  it('keeps a missing trust file as a typed host-trust refusal', async () => {
    delete process.env.WCAG_ACCEPTANCE_TRUST_PATH;
    expect(await invoke()).toBe(1);
    expect(captured.driverContexts).toHaveLength(1);
    expect(captured.driverContexts[0]).toMatchObject({ ok: false });
    expect(JSON.stringify(captured.driverContexts[0])).toContain('HOST_TRUST_INVALID');
    expect(captured.mosaicContexts).toHaveLength(1);
    expect(captured.driverContexts[0]).toBe(captured.mosaicContexts[0]);
  });
});
