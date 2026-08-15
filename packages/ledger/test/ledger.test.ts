/**
 * L0 ledger: well-formedness, append-only, fingerprint determinism,
 * per-target namespacing, activation off-by-default, stats.
 */
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertInsideRoot,
  attributeNamesFromSnippet,
  buildLedgerRecord,
  collectLedgerStats,
  createLedgerSink,
  createLedgerWriter,
  fingerprintFromEvidence,
  fingerprintNode,
  formatLedgerStats,
  ledgerOutcomeLine,
  ledgerStatusLine,
  listLedgerTenants,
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
      snippet: '<button class="x" aria-pressed="true" type="button">',
      role: 'button',
      parentLandmark: 'navigation',
    });
    expect(fp).not.toMatch(/Users|file:|http/i);
    expect(attributeNamesFromSnippet('<button aria-pressed="true" type="button">')).toEqual([
      'aria-pressed',
      'type',
    ]);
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
        patch: { files: [{ path: '/abs/X.tsx', linesChanged: 1 }], summary: 'x' },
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

describe('F8 — an explicit --ledger false is OFF and wins over the environment', () => {
  it('does not fall through to WCAG_BOT_LEDGER when the flag says false', () => {
    const a = resolveLedgerActivation({
      flag: 'false',
      env: { WCAG_BOT_LEDGER: '/tmp/from-env', WCAG_BOT_TARGET_REPO: 'apex' },
    });
    expect(a).toEqual({ enabled: false });
  });

  it('treats 0 / off / no, case-insensitively, the same way as false', () => {
    for (const v of ['0', 'off', 'OFF', 'No', 'FALSE']) {
      expect(
        resolveLedgerActivation({
          flag: v,
          env: { WCAG_BOT_LEDGER: '/tmp/from-env', WCAG_BOT_TARGET_REPO: 'apex' },
        }),
      ).toEqual({ enabled: false });
    }
  });
});

describe('F4 — tenant isolation must survive a case-insensitive filesystem', () => {
  it('folds apex / Apex / APEX to one recordsPath', () => {
    const a = createLedgerWriter({ rootDir: '/tmp/wcag-ledger-store', targetRepo: 'apex' });
    const b = createLedgerWriter({ rootDir: '/tmp/wcag-ledger-store', targetRepo: 'Apex' });
    const c = createLedgerWriter({ rootDir: '/tmp/wcag-ledger-store', targetRepo: 'APEX' });
    expect(a.recordsPath).toBe(b.recordsPath);
    expect(a.recordsPath).toBe(c.recordsPath);
    expect(a.targetRepo).toBe('apex');
  });

  it('shows the folded slug in the status line', () => {
    const activation = resolveLedgerActivation({ flag: '/tmp/x', targetRepoFlag: 'Apex', env: {} });
    expect(activation.enabled && activation.targetRepo).toBe('apex');
  });

  it('listLedgerTenants de-duplicates case-variant tenant directories', async () => {
    const root = await tmpStore();
    await mkdir(join(root, 'apex'), { recursive: true });
    await writeFile(join(root, 'apex', 'records.jsonl'), '', 'utf8');
    await mkdir(join(root, 'Apex'), { recursive: true });
    await writeFile(join(root, 'Apex', 'records.jsonl'), '', 'utf8');
    expect(await listLedgerTenants(root)).toEqual(['apex']);
  });
});

describe('F5 — a malformed line must not destroy the valid rows', () => {
  it('skips a conflict-marker line, reports it, and keeps the valid records (exit stays 0-shaped)', async () => {
    const root = await tmpStore();
    const dir = join(root, 'apex');
    await mkdir(dir, { recursive: true });
    const good1 = JSON.stringify(
      buildLedgerRecord({ snapshot: baseSnapshot, now: () => new Date('2026-08-13T12:00:00.000Z') }),
    );
    const good2 = JSON.stringify(
      buildLedgerRecord({
        snapshot: { ...baseSnapshot, ticket: 'DMSMVR-2' },
        now: () => new Date('2026-08-13T12:00:00.000Z'),
      }),
    );
    // A git conflict marker: exactly what §8 decision 1's one-append-only-file
    // per tenant guarantees you eventually get from a merge.
    await writeFile(join(dir, 'records.jsonl'), [good1, '<<<<<<< HEAD', good2, ''].join('\n'), 'utf8');

    const stats = await collectLedgerStats(root, 'apex');
    expect(stats.total).toBe(2);
    expect(stats.unparseable).toBe(1);
    expect(formatLedgerStats(stats)).toContain('apex/records.jsonl:2');

    const writer = createLedgerWriter({ rootDir: root, targetRepo: 'apex' });
    const detailed = await writer.readAllDetailed();
    expect(detailed.records).toHaveLength(2);
    expect(detailed.malformed).toEqual([{ lineNumber: 2, reason: expect.any(String) }]);
    // readAll() stays non-throwing and returns only the valid rows.
    expect(await writer.readAll()).toHaveLength(2);
  });

  it('parses a CRLF file cleanly — a \\r\\n file must not report every line as malformed', async () => {
    const root = await tmpStore();
    const dir = join(root, 'apex');
    await mkdir(dir, { recursive: true });
    const rec = JSON.stringify(
      buildLedgerRecord({ snapshot: baseSnapshot, now: () => new Date('2026-08-13T12:00:00.000Z') }),
    );
    await writeFile(join(dir, 'records.jsonl'), `${rec}\r\n${rec}\r\n`, 'utf8');
    const writer = createLedgerWriter({ rootDir: root, targetRepo: 'apex' });
    const detailed = await writer.readAllDetailed();
    expect(detailed.malformed).toEqual([]);
    expect(detailed.records).toHaveLength(2);
  });
});

describe('F9 — the store-root escape guard must be a real, reachable check', () => {
  it('assertInsideRoot throws for a candidate outside the root', () => {
    expect(() => assertInsideRoot('/tmp/wcag-store', '/tmp/wcag-store-evil/records.jsonl')).toThrow(/escape/i);
    expect(() => assertInsideRoot('/tmp/wcag-store', '/tmp/other/records.jsonl')).toThrow(/escape/i);
    expect(() => assertInsideRoot('/tmp/wcag-store', '/tmp/wcag-store/../evil/records.jsonl')).toThrow(/escape/i);
  });

  it('does not throw for a candidate genuinely inside the root', () => {
    expect(() => assertInsideRoot('/tmp/wcag-store', '/tmp/wcag-store/apex/records.jsonl')).not.toThrow();
    expect(() => assertInsideRoot('/tmp/wcag-store', '/tmp/wcag-store/apex/sub/records.jsonl')).not.toThrow();
  });
});

describe('F3 — ledgerOutcomeLine must never launder a write failure as "ledger: on"', () => {
  const enabledOn = { enabled: true as const, rootDir: '/tmp/store', targetRepo: 'apex', source: 'flag' as const };

  it('NEVER contains the substring "ledger: on" when failed > 0, whatever written is', () => {
    for (const written of [0, 1, 5]) {
      const line = ledgerOutcomeLine(enabledOn, { written, failed: 1, lastReason: 'boom' });
      expect(line).not.toContain('ledger: on');
      expect(line).toMatch(/^ledger: FAILED/);
      expect(line).toContain('boom');
    }
  });

  it('says "on" with a count when every write succeeded', () => {
    const line = ledgerOutcomeLine(enabledOn, { written: 2, failed: 0 });
    expect(line).toMatch(/^ledger: on/);
    expect(line).toContain('2 record(s) written');
  });

  it('names the F10 shape — no record, not success — when nothing was ever written', () => {
    const line = ledgerOutcomeLine(enabledOn, { written: 0, failed: 0 });
    expect(line).not.toContain('ledger: on');
    expect(line).toMatch(/no record/);
  });

  it('carries a misconfiguration reason when activation itself was refused (F7)', () => {
    const line = ledgerOutcomeLine({ enabled: false, misconfigured: 'no target repo' }, { written: 0, failed: 0 });
    expect(line).toBe('ledger: off (misconfigured: no target repo)');
  });

  it('is plain "ledger: off" when disabled with no misconfiguration', () => {
    expect(ledgerOutcomeLine({ enabled: false }, { written: 0, failed: 0 })).toBe('ledger: off');
  });
});

describe('DEFECT PIN (F1/F2): fingerprint does NOT discriminate on production-shaped evidence', () => {
  // Blocks LEARNING.md §1's class tier (same rule key + same node fingerprint):
  // real gates put a STRING in `actual`, and the one object payload
  // (`summarise()` in packages/a11y-verify/src/ax/node.ts) carries no `tag`.
  // The real fix is adding `tag` to the oracle's summarise() output — out of
  // scope here (a11y-verify is not touched by this branch). See the doc
  // comment atop packages/ledger/src/fingerprint.ts.
  //
  // WHEN THE FINGERPRINT IS FIXED, THIS TEST MUST FAIL LOUDLY AND BE
  // REPLACED — NOT RELAXED. It pins a defect, not a spec.
  it('collapses two unrelated tickets to the same fingerprint on string actuals', () => {
    const a = fingerprintFromEvidence({ actuals: ['a dialog with no accessible name'] });
    const b = fingerprintFromEvidence({ actuals: ['a button that does not announce its state'] });
    expect(a).toBe(b);
    expect(a).toMatch(/^unknown\|role=-\|attrs=-\|landmark=-#[0-9a-f]{16}$/);
  });

  it('tag stays "unknown" and landmark stays "-" on the real summarise() shape', () => {
    // summarise()'s actual shape: { role, name, states? } — no tag, ever.
    const fp = fingerprintFromEvidence({ actuals: [{ role: 'button', name: 'Submit', states: { pressed: 'false' } }] });
    expect(fp).toMatch(/^unknown\|role=button\|attrs=aria-pressed\|landmark=-#[0-9a-f]{16}$/);
  });
});
