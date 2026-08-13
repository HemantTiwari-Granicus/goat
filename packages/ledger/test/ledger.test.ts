/**
 * L0 ledger: well-formedness, append-only, fingerprint determinism,
 * per-target namespacing, activation off-by-default, stats.
 */
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  attributeNamesFromSnippet,
  buildLedgerRecord,
  collectLedgerStats,
  createLedgerSink,
  createLedgerWriter,
  fingerprintFromEvidence,
  fingerprintNode,
  ledgerStatusLine,
  parseLedgerRecord,
  resolveLedgerActivation,
  sanitiseTargetRepo,
} from '../src/index.js';

async function tmpStore(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'wcag-ledger-'));
}

const baseSnapshot = {
  ticket: 'DMSMVR-5192',
  compileKey: 'pattern:focus-trap',
  specId: 'abc123',
  nodeFacts: {
    tag: 'div',
    role: 'dialog',
    attributeNames: ['aria-modal'],
    parentLandmark: 'main' as string | null,
  },
  outcome: {
    kind: 'PR-READY' as const,
    baseline: { verdict: 'FAIL', assertions: [{ id: 'a', status: 'fail', actual: { role: 'dialog' } }] },
    fixed: { verdict: 'PASS' },
    vacuity: { verdict: 'FAIL' },
    regression: { status: 'pass', measured: true },
    patch: {
      files: [{ path: 'containers/react/src/Dialog.tsx', linesChanged: 4 }],
      changes: ['trap focus inside dialog'],
      provenance: 'model:cursor-agent',
    },
    attempted: [
      { provider: 'codemod', outcome: 'refused' as const, detail: 'already binds keydown' },
      { provider: 'model:cursor-agent', outcome: 'patch' as const, detail: 'trap focus' },
    ],
  },
};

describe('fingerprint', () => {
  it('is deterministic and ignores attribute values', () => {
    const a = fingerprintNode({
      tag: 'Button',
      role: 'button',
      attributeNames: ['aria-expanded', 'type'],
      parentLandmark: 'main',
    });
    const b = fingerprintNode({
      tag: 'button',
      role: 'button',
      attributeNames: ['type', 'aria-expanded', 'aria-expanded'],
      parentLandmark: 'MAIN',
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^button\|role=button\|attrs=aria-expanded,type\|landmark=main#[0-9a-f]{16}$/);
  });

  it('does not change when a checkout path would', () => {
    const fp = fingerprintFromEvidence({
      tag: 'button',
      role: 'button',
      attributeNames: ['aria-pressed', 'type', 'class'],
      parentLandmark: 'navigation',
    });
    expect(fp).not.toMatch(/Users|file:|http/i);
    // class is noise and must not mint identity
    expect(fp).toMatch(/^button\|role=button\|attrs=aria-pressed,type\|landmark=navigation#/);
    expect(attributeNamesFromSnippet('<button aria-pressed="true" type="button">')).toEqual([
      'aria-pressed',
      'type',
    ]);
  });

  it('never parses prose or snippets on the fingerprint path (Decision B)', () => {
    // Passing only structured fields; a hypothetical snippet argument is ignored
    // because the function no longer accepts one.
    const fromStructured = fingerprintFromEvidence({
      tag: 'button',
      role: 'button',
      attributeNames: ['type'],
      parentLandmark: null,
    });
    const unknown = fingerprintFromEvidence({});
    expect(unknown).toMatch(/^unknown\|role=-\|attrs=-\|landmark=-#/);
    expect(fromStructured).not.toBe(unknown);
  });

  it('survives moving the same structural node', () => {
    const left = fingerprintFromEvidence({
      tag: 'a',
      role: 'link',
      attributeNames: ['href'],
      parentLandmark: 'banner',
    });
    const right = fingerprintFromEvidence({
      tag: 'a',
      role: 'link',
      attributeNames: ['href'],
      parentLandmark: 'header',
    });
    expect(left).toBe(right);
  });
});

describe('activation: off by default', () => {
  it('is off when neither flag nor env is set', () => {
    expect(resolveLedgerActivation({ env: {} })).toEqual({ enabled: false });
    expect(ledgerStatusLine({ enabled: false })).toBe('ledger: off');
  });

  it('turns on from --ledger <dir> with a target repo', () => {
    const a = resolveLedgerActivation({
      flag: '/tmp/ledger-store',
      targetRepoFlag: 'apex',
      env: {},
    });
    expect(a.enabled).toBe(true);
    if (a.enabled) {
      expect(a.targetRepo).toBe('apex');
      expect(a.source).toBe('flag');
      expect(ledgerStatusLine(a)).toContain('ledger: on');
      expect(ledgerStatusLine(a)).toContain('apex');
    }
  });

  it('turns on from WCAG_BOT_LEDGER when flag absent', () => {
    const a = resolveLedgerActivation({
      env: { WCAG_BOT_LEDGER: '/tmp/from-env', WCAG_BOT_TARGET_REPO: 'mosaic' },
    });
    expect(a.enabled).toBe(true);
    if (a.enabled) {
      expect(a.source).toBe('env');
      expect(a.targetRepo).toBe('mosaic');
    }
  });

  it('refuses ledger-on without a target repo', () => {
    expect(() => resolveLedgerActivation({ flag: '/tmp/x', env: {} })).toThrow(/target repo/i);
  });

  it('refuses path-traversal target repos', () => {
    expect(() => sanitiseTargetRepo('../evil')).toThrow();
    expect(() => sanitiseTargetRepo('a/b')).toThrow();
  });
});

describe('writer: append-only + namespacing', () => {
  it('appends well-formed records under ledger/<targetRepo>/records.jsonl', async () => {
    const root = await tmpStore();
    const writer = createLedgerWriter({ rootDir: root, targetRepo: 'apex' });
    const record = buildLedgerRecord({
      snapshot: baseSnapshot,
      componentPath: 'containers/react/src/Dialog.tsx',
      now: () => new Date('2026-08-13T12:00:00.000Z'),
    });
    await writer.append(record);
    await writer.append({ ...record, ticket: 'DMSMVR-4584' });

    const text = await readFile(writer.recordsPath, 'utf8');
    const lines = text.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(writer.recordsPath).toBe(join(root, 'apex', 'records.jsonl'));

    const parsed = parseLedgerRecord(JSON.parse(lines[0]!));
    expect(parsed.ticket).toBe('DMSMVR-5192');
    expect(parsed.outcome).toBe('PR-READY');
    expect(parsed.escalationCause).toBeNull();
    expect(parsed.ruleKey).toBe('pattern:focus-trap');
    expect(parsed.componentPath).toBe('containers/react/src/Dialog.tsx');
    expect(parsed.provenance).toBe('model:cursor-agent');
    expect(parsed.gateEvidence).toEqual({
      baseline: 'fail',
      fixed: 'pass',
      vacuity: 'fail',
      g5: 'pass',
    });
    expect(parsed.attempts).toHaveLength(2);
    expect(parsed.recordedAt).toBe('2026-08-13T12:00:00.000Z');
    expect(parsed.fingerprint).not.toMatch(/Users|file:|http/i);
    // Decision C: patch files always carry a hunks array (empty when unknown).
    expect(parsed.patch?.files[0]?.hunks).toEqual([]);
  });

  it('stores minimal before→after hunks, never whole files (Decision C)', () => {
    const record = buildLedgerRecord({
      snapshot: {
        ...baseSnapshot,
        nodeFacts: {
          tag: 'dialog',
          role: 'dialog',
          attributeNames: ['aria-modal'],
          parentLandmark: 'main',
        },
        outcome: {
          ...baseSnapshot.outcome,
          patch: {
            files: [
              {
                path: 'containers/react/src/Dialog.tsx',
                linesChanged: 2,
                before: 'line1\nold\nline3\n',
                after: 'line1\nnew\nline3\n',
              },
            ],
            changes: ['trap focus'],
            provenance: 'model:cursor-agent',
          },
        },
      },
      now: () => new Date('2026-08-13T12:00:00.000Z'),
    });
    expect(record.patch?.files[0]?.hunks).toEqual([
      {
        beforeStart: 2,
        afterStart: 2,
        beforeLines: ['old'],
        afterLines: ['new'],
      },
    ]);
    // Whole-file text must not appear in the record.
    expect(JSON.stringify(record)).not.toContain('line1');
    expect(JSON.stringify(record)).not.toContain('line3');
  });

  it('keeps tenants isolated', async () => {
    const root = await tmpStore();
    const apex = createLedgerWriter({ rootDir: root, targetRepo: 'apex' });
    const other = createLedgerWriter({ rootDir: root, targetRepo: 'other' });
    const record = buildLedgerRecord({ snapshot: baseSnapshot, now: () => new Date('2026-08-13T12:00:00.000Z') });
    await apex.append(record);
    expect(await other.readAll()).toEqual([]);
    expect(await apex.readAll()).toHaveLength(1);
  });

  it('rejects absolute componentPath and absolute patch paths', async () => {
    const root = await tmpStore();
    const writer = createLedgerWriter({ rootDir: root, targetRepo: 'apex' });
    const good = buildLedgerRecord({ snapshot: baseSnapshot, now: () => new Date('2026-08-13T12:00:00.000Z') });
    await expect(
      writer.append({ ...good, componentPath: '/Users/me/repo/src/X.tsx' }),
    ).rejects.toThrow(/absolute/i);
    await expect(
      writer.append({
        ...good,
        patch: { files: [{ path: '/abs/X.tsx', linesChanged: 1, hunks: [] }], summary: 'x' },
      }),
    ).rejects.toThrow(/absolute/i);
  });

  it('records escalations as first-class', () => {
    const record = buildLedgerRecord({
      snapshot: {
        ticket: 'DMSMVR-5192',
        compileKey: 'pattern:focus-trap',
        specId: 'xyz',
        outcome: {
          kind: 'FIX-REFUSED',
          baseline: { verdict: 'FAIL' },
          attempted: [{ provider: 'codemod', outcome: 'refused', detail: 'already binds keydown' }],
        },
      },
      now: () => new Date('2026-08-13T12:00:00.000Z'),
    });
    expect(record.outcome).toBe('ESCALATED');
    expect(record.escalationCause).toBe('FIX-REFUSED');
    expect(record.patch).toBeNull();
  });
});

describe('stats', () => {
  it('counts by ruleKey / outcome / provenance', async () => {
    const root = await tmpStore();
    const sink = createLedgerSink({
      rootDir: root,
      targetRepo: 'apex',
      now: () => new Date('2026-08-13T12:00:00.000Z'),
    });
    expect(await sink.sink(baseSnapshot)).toEqual({ ok: true, path: sink.writer.recordsPath });
    expect(
      await sink.sink({
        ...baseSnapshot,
        ticket: 'T-2',
        outcome: { kind: 'FIX-REFUSED', baseline: { verdict: 'FAIL' } },
      }),
    ).toMatchObject({ ok: true });

    const stats = await collectLedgerStats(root, 'apex');
    expect(stats.total).toBe(2);
    expect(stats.byOutcome).toEqual({ 'PR-READY': 1, ESCALATED: 1 });
    expect(stats.byRuleKey['pattern:focus-trap']).toBe(2);
    expect(stats.byProvenance['model:cursor-agent']).toBe(1);
  });
});

describe('sink never throws into verification', () => {
  it('returns ok:false when the store cannot be written', async () => {
    const root = await tmpStore();
    // Create a FILE where the tenant directory must be; append will fail.
    await writeFile(join(root, 'apex'), 'not-a-dir', 'utf8');
    const sink = createLedgerSink({ rootDir: root, targetRepo: 'apex' });
    const result = await sink.sink(baseSnapshot);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
  });
});

describe('buildLedgerRecord path safety at construction', () => {
  it('rejects absolute componentPath before write', () => {
    expect(() =>
      buildLedgerRecord({
        snapshot: baseSnapshot,
        componentPath: '/abs/path.tsx',
        now: () => new Date('2026-08-13T12:00:00.000Z'),
      }),
    ).toThrow(/absolute/i);
  });
});

describe('empty store', () => {
  it('stats over a missing root are zero, not an error', async () => {
    const root = join(await tmpStore(), 'does-not-exist-yet');
    const stats = await collectLedgerStats(root);
    expect(stats.total).toBe(0);
  });

  it('can create the git-tracked ledger layout shape', async () => {
    const root = await tmpStore();
    await mkdir(join(root, 'apex'), { recursive: true });
    const writer = createLedgerWriter({ rootDir: root, targetRepo: 'apex' });
    await writer.append(
      buildLedgerRecord({
        snapshot: baseSnapshot,
        now: () => new Date('2026-08-13T12:00:00.000Z'),
      }),
    );
    expect(await readFile(join(root, 'apex', 'records.jsonl'), 'utf8')).toContain('DMSMVR-5192');
  });
});
