import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  CHECKPOINT_SCHEMA_VERSION,
  FileCheckpointStore,
  FileHaltStore,
  MalformedCheckpointError,
  UnknownCheckpointVersionError,
  checkpointFileName,
  parseCheckpoint,
  type Checkpoint,
} from '../src/index.js';

const created: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'wcagbot-driver-'));
  created.push(dir);
  return dir;
}
afterAll(async () => {
  for (const dir of created) await fs.rm(dir, { recursive: true, force: true });
});

const valid: Checkpoint = {
  schemaVersion: CHECKPOINT_SCHEMA_VERSION,
  ticketKey: 'MOS-1917',
  state: 'FIXING',
  completedStages: ['triage', 'cluster', 'compile', 'baseline'],
  iteration: 1,
  fixCallsStarted: 1,
  maxFixCalls: 3,
  lastFailingCount: 2,
  prReworkRounds: 0,
  qeCycles: 0,
  budget: {
    capTokens: 2_000_000,
    capUsd: 5,
    committedTokens: 35_000,
    committedDollars: 0.42,
    callCount: 2,
    unavailableTokenCount: 0,
    unavailableDollarCount: 0,
    stageDollars: { triage: { committedUsd: 0.1, unavailableCount: 0 }, fix: { committedUsd: 0.32, unavailableCount: 0 } },
  },
  slots: { ticket: { key: 'MOS-1917' }, spec: { specId: 'abc' } },
  history: [{ from: 'INTAKE', trigger: 'intake-complete', to: 'CLUSTERED', at: 't0', note: null }],
  updatedAt: 't1',
};

describe('checkpoint schema version', () => {
  it('round-trips a valid checkpoint', () => {
    const parsed = parseCheckpoint(JSON.parse(JSON.stringify(valid)) as unknown);
    expect(parsed).toEqual(valid);
  });

  it('refuses an unknown schema version rather than best-effort parsing it', () => {
    const future = { ...valid, schemaVersion: CHECKPOINT_SCHEMA_VERSION + 1 };
    expect(() => parseCheckpoint(future)).toThrow(UnknownCheckpointVersionError);
  });

  it('refuses a v1 checkpoint rather than defaulting the rework counters it predates', () => {
    // The v1 build let `prCommentRework()` run unbounded, so this ticket may have
    // spent any number of rounds. Reading the absent field as 0 would hand exactly
    // those tickets a fresh §3a allowance — the cap failing open, silently, on the
    // population it exists to bound.
    const { prReworkRounds: _pr, qeCycles: _qe, ...v1 } = { ...valid, schemaVersion: 1 };
    expect(() => parseCheckpoint(v1)).toThrow(UnknownCheckpointVersionError);
  });

  it('refuses a v3 checkpoint because cancelled fixer calls were not counted', () => {
    expect(() => parseCheckpoint({ ...valid, schemaVersion: 3 })).toThrow(UnknownCheckpointVersionError);
  });

  it('rejects a v4 checkpoint whose rework counters are missing or not counts', () => {
    const { prReworkRounds: _drop, ...noPr } = valid;
    expect(() => parseCheckpoint(noPr)).toThrow(MalformedCheckpointError);
    const { qeCycles: _drop2, ...noQe } = valid;
    expect(() => parseCheckpoint(noQe)).toThrow(MalformedCheckpointError);
    expect(() => parseCheckpoint({ ...valid, prReworkRounds: -1 })).toThrow(MalformedCheckpointError);
    expect(() => parseCheckpoint({ ...valid, qeCycles: 1.5 })).toThrow(MalformedCheckpointError);
  });

  it('checks the version before any other field, so the refusal names the real cause', () => {
    // A v2 checkpoint whose other fields are nonsense must still be rejected for
    // being v2 — otherwise the operator chases a field that was never the issue.
    const future = { schemaVersion: 99, garbage: true };
    try {
      parseCheckpoint(future);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(UnknownCheckpointVersionError);
      expect((err as UnknownCheckpointVersionError).found).toBe(99);
      expect((err as UnknownCheckpointVersionError).expected).toBe(CHECKPOINT_SCHEMA_VERSION);
    }
  });

  it('refuses a missing version', () => {
    const { schemaVersion: _drop, ...rest } = valid;
    expect(() => parseCheckpoint(rest)).toThrow(UnknownCheckpointVersionError);
  });
});

describe('checkpoint validation', () => {
  it('rejects an unknown state', () => {
    expect(() => parseCheckpoint({ ...valid, state: 'DEPLOYED' })).toThrow(MalformedCheckpointError);
  });
  it('rejects an unknown completed stage', () => {
    expect(() => parseCheckpoint({ ...valid, completedStages: ['triage', 'deploy'] })).toThrow(MalformedCheckpointError);
  });
  it('rejects an unknown transition trigger in the history', () => {
    expect(() =>
      parseCheckpoint({ ...valid, history: [{ from: 'INTAKE', trigger: 'teleport', to: 'MERGED', at: 't', note: null }] }),
    ).toThrow(MalformedCheckpointError);
  });
  it('rejects a negative iteration and a negative budget field', () => {
    expect(() => parseCheckpoint({ ...valid, iteration: -1 })).toThrow(MalformedCheckpointError);
    expect(() => parseCheckpoint({ ...valid, budget: { ...valid.budget, committedTokens: -5 } })).toThrow(
      MalformedCheckpointError,
    );
    expect(() => parseCheckpoint({ ...valid, budget: { ...valid.budget, capUsd: -1 } })).toThrow(
      MalformedCheckpointError,
    );
  });
  it('requires bounded, internally consistent fixer-call accounting', () => {
    const { fixCallsStarted: _missingStarted, ...withoutStarted } = valid;
    const { maxFixCalls: _missingCap, ...withoutCap } = valid;
    expect(() => parseCheckpoint(withoutStarted)).toThrow(MalformedCheckpointError);
    expect(() => parseCheckpoint(withoutCap)).toThrow(MalformedCheckpointError);
    expect(() => parseCheckpoint({ ...valid, fixCallsStarted: -1 })).toThrow(MalformedCheckpointError);
    expect(() => parseCheckpoint({ ...valid, maxFixCalls: 0 })).toThrow(MalformedCheckpointError);
    expect(() => parseCheckpoint({ ...valid, maxFixCalls: 4 })).toThrow(MalformedCheckpointError);
    expect(() => parseCheckpoint({ ...valid, fixCallsStarted: 3, maxFixCalls: 2 })).toThrow(MalformedCheckpointError);
  });
  it('accepts spent rework counters, which is the state a resumed rework ticket is in', () => {
    expect(parseCheckpoint({ ...valid, prReworkRounds: 2, qeCycles: 2 })).toMatchObject({
      prReworkRounds: 2,
      qeCycles: 2,
    });
  });

  it('accepts a null lastFailingCount (nothing measured yet) but not a fractional one', () => {
    expect(() => parseCheckpoint({ ...valid, lastFailingCount: null })).not.toThrow();
    expect(() => parseCheckpoint({ ...valid, lastFailingCount: 1.5 })).toThrow(MalformedCheckpointError);
  });
});

describe('ticket keys as file names — cross-platform', () => {
  it('accepts ordinary ticket keys', () => {
    expect(checkpointFileName('MOS-1917')).toBe('MOS-1917.checkpoint.json');
    expect(checkpointFileName('DMSMVR_4996')).toBe('DMSMVR_4996.checkpoint.json');
  });

  it('refuses anything that could escape the directory or break on Windows', () => {
    for (const bad of ['../evil', 'a/b', 'a\\b', 'C:evil', 'a:b', 'a*b', 'a?b', 'a|b', '..', '']) {
      expect(() => checkpointFileName(bad), bad).toThrow(MalformedCheckpointError);
    }
  });
});

describe('FileCheckpointStore', () => {
  it('returns null for a ticket it has never seen', async () => {
    const store = new FileCheckpointStore(await tempDir());
    expect(await store.read('MOS-1917')).toBeNull();
  });

  it('writes then reads the same checkpoint', async () => {
    const store = new FileCheckpointStore(await tempDir());
    await store.write('MOS-1917', valid);
    expect(parseCheckpoint(await store.read('MOS-1917'))).toEqual(valid);
  });

  it('leaves no temp file behind', async () => {
    const dir = await tempDir();
    const store = new FileCheckpointStore(dir);
    await store.write('MOS-1917', valid);
    expect((await fs.readdir(dir)).sort()).toEqual(['MOS-1917.checkpoint.json']);
  });

  it('tolerates a BOM, which is how a file written on Windows can arrive', async () => {
    const dir = await tempDir();
    const store = new FileCheckpointStore(dir);
    await fs.writeFile(path.join(dir, 'MOS-1917.checkpoint.json'), `﻿${JSON.stringify(valid)}\r\n`, 'utf8');
    expect(parseCheckpoint(await store.read('MOS-1917'))).toEqual(valid);
  });
});

describe('FileHaltStore — the sentinel that survives a process restart', () => {
  it('reports no halt when the file is absent', async () => {
    expect(await new FileHaltStore(await tempDir()).readHalt()).toBeNull();
  });

  it('persists the first halt and refuses to overwrite it', async () => {
    const dir = await tempDir();
    const store = new FileHaltStore(dir);
    const first = {
      haltedAt: 't0',
      ticketKey: 'MOS-1917',
      detectedBy: 'human' as const,
      verifierVerdict: 'PASS' as const,
      finding: 'the tooltip still has no accessible name',
      reason: 'false pass',
    };
    await store.writeHalt(first);
    await store.writeHalt({ ...first, ticketKey: 'MOS-1850', finding: 'something else' });
    expect(await store.readHalt()).toEqual(first);
  });

  it('treats an unreadable halt file as a halt, not as "no halt"', async () => {
    const dir = await tempDir();
    await fs.writeFile(path.join(dir, 'HALT.json'), 'this is not json { [', 'utf8');
    const halt = await new FileHaltStore(dir).readHalt();
    expect(halt).not.toBeNull();
    expect(halt?.reason).toBe('unreadable halt record');
    expect(halt?.finding).toContain('unreadable');
  });
});
