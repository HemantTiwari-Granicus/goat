import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PlaywrightSubstrate, type PageSession } from '@wcag-bot/a11y-verify';
import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import { runTicket, type RunResult, type RunTicketInput } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(HERE, 'fixtures/broken.html');
const FIXED = join(HERE, 'fixtures/fixed.html');
const url = (path: string): string => pathToFileURL(path).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;
let repoRoot: string;
let harnessPath: string;

beforeAll(async () => {
  repoRoot = mkdtempSync(join(tmpdir(), 'wcag-harness-trust-'));
  harnessPath = 'fixtures/broken.html';
  mkdirSync(join(repoRoot, 'fixtures'), { recursive: true });
  copyFileSync(FIXTURE, join(repoRoot, harnessPath));
  substrate = new PlaywrightSubstrate();
  session = await substrate.open({ substrate: { kind: 'page', url: url(FIXTURE) } } as AssertionSpec);
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
  rmSync(repoRoot, { recursive: true, force: true });
});

const sharedOpener = () => async () => ({ session, dispose: async () => {} });

const baseInput = (over: Partial<RunTicketInput> = {}): RunTicketInput => ({
  ticket: {
    key: 'TEST-HARNESS',
    url: 'https://example.test/browse/TEST-HARNESS',
    title: 'aria-label used as a test hook on a wrapper',
    body: '',
    wcagSc: '1.3.1',
  },
  substrate: {
    kind: 'component',
    harnessPath,
    component: 'Fixture',
    fixture: 'default',
  },
  repoRoot,
  classification: { key: 'pattern:generic-wrapper-has-no-aria-label', params: {} },
  selectors: { selector: '#edit .wrap > div' },
  targetSelector: '#edit .wrap > div',
  intendedScope: '#edit',
  scope: { allowedWritePaths: ['containers/**'], maxFilesChanged: 5, maxLinesChanged: 100 },
  ...over,
});

describe('harnessPath trust boundary at the runner', () => {
  it('rejects the old bypass shape (both path and URL, no repoRoot) at classify', async () => {
    const derived = url(join(repoRoot, harnessPath));
    const result = await runTicket(
      baseInput({
        substrate: {
          kind: 'component',
          harnessPath,
          harnessUrl: derived,
          component: 'Fixture',
          fixture: 'default',
        },
      }),
      {
        fix: () => ({ ok: false, cause: 'provider-unresolved', reason: 'not exercised' }),
        applyPatch: { alreadyApplied: 'not reached' },
        openSession: sharedOpener(),
      },
    );
    expect(result.outcome.kind).toBe('RUNNER-FAULT');
    if (result.outcome.kind !== 'RUNNER-FAULT') throw new Error(String(result.outcome));
    expect(result.outcome.summary).toMatch(/not both|harnessPath|repoRoot/);
  });

  it('verifies the patched override while specId stays identical to baseline compile', async () => {
    const result: RunResult = await runTicket(baseInput(), {
      fix: () => ({
        ok: true,
        patch: {
          files: [{ path: 'containers/app/x.html', linesChanged: 1 }],
          changes: ['removed aria-label="record-title" from a generic <div>'],
          patchedSubstrateUrl: url(FIXED),
        },
      }),
      openSession: sharedOpener(),
      applyPatch: { alreadyApplied: 'pre-built patched fixture on disk for this test' },
    });

    expect(result.outcome.kind).toBe('PR-READY');
    if (result.outcome.kind !== 'PR-READY') throw new Error(result.outcome.summary);

    expect(result.specId).toBeTruthy();
    expect(result.outcome.fixed.url).toBe(url(FIXED));
    expect(result.outcome.baseline.url).toBe(url(join(repoRoot, harnessPath)));
    expect(result.outcome.fixed.url).not.toBe(result.outcome.baseline.url);
  });
});
