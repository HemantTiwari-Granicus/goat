/**
 * The review ledger: schema enforcement, append-only writes, and stats that
 * refuse rather than lie over zero observations.
 *
 * Two halves, per the ticket's own warning against a validator that passes
 * vacuously:
 *   - POSITIVE CONTROL: a well-formed verdict of each of the three `verdict`
 *     values is recorded, read back, and counted correctly.
 *   - NEGATIVE CONTROL: each schema rule is violated in turn and the write
 *     is refused, with nothing appended.
 */
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FAILURE_MODES,
  InvalidReviewVerdictError,
  VERDICTS,
  buildReviewVerdictCandidate,
  cmdRecord,
  cmdStats,
  collectReviewLedgerStats,
  computeFailureModeRate,
  computePrecisionAtMerge,
  createReviewLedger,
  deriveVerdictId,
  parseReviewVerdict,
  recordVerdict,
  run,
  USAGE,
  type Io,
} from '../src/index.js';

async function tmpLedgerPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'review-ledger-'));
  return join(dir, 'nested', 'verdicts.jsonl');
}

function fakeIo(): Io & { outLines: string[]; errLines: string[] } {
  const outLines: string[] = [];
  const errLines: string[] = [];
  return {
    outLines,
    errLines,
    out: (t) => outLines.push(t),
    err: (t) => errLines.push(t),
  };
}

const WELL_FORMED_ACCEPTED = {
  schemaVersion: 1 as const,
  verdictId: 'DMSMVR-5139-accepted-1',
  recordedAt: '2026-08-14T12:00:00.000Z',
  ticket: { key: 'DMSMVR-5139', url: 'https://jira.example.com/browse/DMSMVR-5139' },
  run: {
    specId: 'spec-abc123',
    compileKey: 'act:97a4e1',
    verifierVersion: 'oracle-abcdef012345',
    provenance: 'codemod:insert-skip-link',
  },
  pr: { url: 'https://github.com/org/repo/pull/123', draft: true },
  verdict: 'accepted' as const,
  failureMode: null,
  reviewer: 'jane.doe',
  notes: '',
};

const WELL_FORMED_REJECTED = {
  ...WELL_FORMED_ACCEPTED,
  verdictId: 'DMSMVR-5139-rejected-1',
  verdict: 'rejected' as const,
  failureMode: 'wrong-fix' as const,
  notes: 'patch touches the wrong button',
};

const WELL_FORMED_ACCEPTED_WITH_CHANGES = {
  ...WELL_FORMED_ACCEPTED,
  verdictId: 'DMSMVR-5139-awc-1',
  verdict: 'accepted-with-changes' as const,
  failureMode: 'style-violation' as const,
  notes: 'fixed whitespace before merge',
};

describe('schema: positive control — every verdict value records, reads back, and counts', () => {
  it('accepts a well-formed record of each verdict value', () => {
    expect(parseReviewVerdict(WELL_FORMED_ACCEPTED).verdict).toBe('accepted');
    expect(parseReviewVerdict(WELL_FORMED_REJECTED).verdict).toBe('rejected');
    expect(parseReviewVerdict(WELL_FORMED_ACCEPTED_WITH_CHANGES).verdict).toBe('accepted-with-changes');
  });

  it('writer.readAll() sees all three, and stats counts each correctly', async () => {
    const ledger = createReviewLedger(await tmpLedgerPath());
    await ledger.append(WELL_FORMED_ACCEPTED);
    await ledger.append(WELL_FORMED_REJECTED);
    await ledger.append(WELL_FORMED_ACCEPTED_WITH_CHANGES);

    const { records } = await ledger.readAll();
    expect(records).toHaveLength(3);
    // A reader returning {} regardless of input would pass a naive "count is
    // right" check; assert every distinct value round-trips as itself.
    expect(records.map((r) => r.verdict).sort()).toEqual(
      ['accepted', 'accepted-with-changes', 'rejected'].sort(),
    );
    expect(records.find((r) => r.verdict === 'rejected')?.failureMode).toBe('wrong-fix');
    expect(records.find((r) => r.verdict === 'accepted')?.failureMode).toBeNull();

    const stats = collectReviewLedgerStats(records);
    expect(stats.total).toBe(3);
    expect(stats.byVerdict).toEqual({ accepted: 1, 'accepted-with-changes': 1, rejected: 1 });
    expect(stats.byFailureMode['wrong-fix']).toBe(1);
    expect(stats.byFailureMode['style-violation']).toBe(1);
    expect(stats.byFailureMode['incomplete']).toBe(0);
    expect(stats.precisionAtMerge).toEqual({ status: 'ok', rate: 1 / 3, numerator: 1, denominator: 3 });
  });
});

describe('schema: negative control — each rule violated in turn is refused, nothing appended', () => {
  it('refuses failureMode null on a rejection', () => {
    expect(() => parseReviewVerdict({ ...WELL_FORMED_REJECTED, failureMode: null })).toThrow(
      InvalidReviewVerdictError,
    );
  });

  it('refuses failureMode null on accepted-with-changes', () => {
    expect(() =>
      parseReviewVerdict({ ...WELL_FORMED_ACCEPTED_WITH_CHANGES, failureMode: null }),
    ).toThrow(InvalidReviewVerdictError);
  });

  it('refuses failureMode set on an acceptance', () => {
    expect(() => parseReviewVerdict({ ...WELL_FORMED_ACCEPTED, failureMode: 'wrong-fix' })).toThrow(
      InvalidReviewVerdictError,
    );
  });

  it('accepts failureMode set on rejected and accepted-with-changes', () => {
    expect(() => parseReviewVerdict(WELL_FORMED_REJECTED)).not.toThrow();
    expect(() => parseReviewVerdict(WELL_FORMED_ACCEPTED_WITH_CHANGES)).not.toThrow();
  });

  it('accepts failureMode null on accepted', () => {
    expect(() => parseReviewVerdict(WELL_FORMED_ACCEPTED)).not.toThrow();
    expect(parseReviewVerdict(WELL_FORMED_ACCEPTED).failureMode).toBeNull();
  });

  it('refuses a failureMode outside the seven-value enum', () => {
    expect(() =>
      parseReviewVerdict({ ...WELL_FORMED_REJECTED, failureMode: 'not-a-real-mode' }),
    ).toThrow(InvalidReviewVerdictError);
  });

  it('refuses a missing pr.url', () => {
    const { pr, ...rest } = WELL_FORMED_ACCEPTED;
    expect(() => parseReviewVerdict({ ...rest, pr: { draft: pr.draft } })).toThrow(
      InvalidReviewVerdictError,
    );
  });

  it('refuses a missing run.specId', () => {
    const { specId, ...restRun } = WELL_FORMED_ACCEPTED.run;
    expect(() => parseReviewVerdict({ ...WELL_FORMED_ACCEPTED, run: restRun })).toThrow(
      InvalidReviewVerdictError,
    );
  });

  it('refuses an unknown verdict value', () => {
    expect(() => parseReviewVerdict({ ...WELL_FORMED_ACCEPTED, verdict: 'pending' })).toThrow(
      InvalidReviewVerdictError,
    );
  });

  it('none of the above actually reach the file: append() rejects before writing', async () => {
    const ledger = createReviewLedger(await tmpLedgerPath());
    await expect(ledger.append({ ...WELL_FORMED_REJECTED, failureMode: null })).rejects.toThrow(
      InvalidReviewVerdictError,
    );
    await expect(ledger.append({ ...WELL_FORMED_ACCEPTED, verdict: 'pending' })).rejects.toThrow();
    // Ledger file was never created — nothing appended, not even an empty line.
    expect(await ledger.readAll()).toEqual({ records: [], malformed: [] });
  });

  it('a good record survives a later refused one — append-only, not all-or-nothing per session', async () => {
    const ledger = createReviewLedger(await tmpLedgerPath());
    await ledger.append(WELL_FORMED_ACCEPTED);
    await expect(ledger.append({ ...WELL_FORMED_REJECTED, failureMode: 'nonsense' })).rejects.toThrow();
    const { records } = await ledger.readAll();
    expect(records).toHaveLength(1);
    expect(records[0]!.verdict).toBe('accepted');
  });

  it('also refuses other required fields when absent: ticket.key, verdictId, reviewer', () => {
    const { ticket, ...rest } = WELL_FORMED_ACCEPTED;
    expect(() => parseReviewVerdict({ ...rest, ticket: { url: ticket.url } })).toThrow(
      InvalidReviewVerdictError,
    );
    const { reviewer, ...restNoReviewer } = WELL_FORMED_ACCEPTED;
    expect(() => parseReviewVerdict(restNoReviewer)).toThrow(InvalidReviewVerdictError);
  });

  it('refuses a reviewer field that is multi-line prose, not an identifier', () => {
    expect(() =>
      parseReviewVerdict({ ...WELL_FORMED_ACCEPTED, reviewer: 'Jane Doe\nreviewed on Tuesday' }),
    ).toThrow(InvalidReviewVerdictError);
  });

  it('refuses a recordedAt that is not UTC ISO 8601', () => {
    expect(() =>
      parseReviewVerdict({ ...WELL_FORMED_ACCEPTED, recordedAt: '2026-08-14T12:00:00.000+05:30' }),
    ).toThrow(InvalidReviewVerdictError);
    expect(() => parseReviewVerdict({ ...WELL_FORMED_ACCEPTED, recordedAt: 'not-a-date' })).toThrow(
      InvalidReviewVerdictError,
    );
  });
});

describe('the failure-mode enum is exactly the seven listed values', () => {
  it('matches the ticket table exactly, in count and membership', () => {
    expect(FAILURE_MODES).toHaveLength(7);
    expect([...FAILURE_MODES].sort()).toEqual(
      [
        'wrong-fix',
        'incomplete',
        'out-of-scope',
        'style-violation',
        'regression',
        'wrong-layer',
        'unnecessary',
      ].sort(),
    );
  });

  it('every enum value is independently accepted as a rejection failureMode', () => {
    for (const mode of FAILURE_MODES) {
      expect(() =>
        parseReviewVerdict({ ...WELL_FORMED_REJECTED, failureMode: mode }),
      ).not.toThrow();
    }
  });
});

describe('precision-at-merge: refuses over zero observations, never returns a number', () => {
  it('refuses on an empty list — not 0, 1, NaN, or null', () => {
    const result = computePrecisionAtMerge([]);
    expect(result.status).toBe('no-observations');
    if (result.status === 'ok') throw new Error('unreachable');
    expect(result.reason).toMatch(/undefined, not 0/);
  });

  it('reports a real rate once there is at least one observation', () => {
    const result = computePrecisionAtMerge([parseReviewVerdict(WELL_FORMED_ACCEPTED)]);
    expect(result).toEqual({ status: 'ok', rate: 1, numerator: 1, denominator: 1 });
  });

  it('an all-rejected ledger reports 0, distinctly from refusing — 0 is a real answer once denominator > 0', () => {
    const result = computePrecisionAtMerge([parseReviewVerdict(WELL_FORMED_REJECTED)]);
    expect(result).toEqual({ status: 'ok', rate: 0, numerator: 0, denominator: 1 });
  });
});

describe('failure-mode rate: refuses over zero rejections/accepted-with-changes', () => {
  it('refuses when every recorded verdict is a plain acceptance', () => {
    const result = computeFailureModeRate([parseReviewVerdict(WELL_FORMED_ACCEPTED)]);
    expect(result.status).toBe('no-observations');
  });

  it('computes real per-mode shares once at least one failureMode is recorded', () => {
    const result = computeFailureModeRate([
      parseReviewVerdict(WELL_FORMED_REJECTED),
      parseReviewVerdict(WELL_FORMED_ACCEPTED_WITH_CHANGES),
    ]);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') throw new Error('unreachable');
    expect(result.denominator).toBe(2);
    expect(result.rates['wrong-fix']).toBeCloseTo(0.5);
    expect(result.rates['style-violation']).toBeCloseTo(0.5);
    expect(result.rates['incomplete']).toBe(0);
  });
});

describe('empty ledger end to end: stats on a ledger with zero records', () => {
  it('collectReviewLedgerStats on [] refuses both rates while still reporting total=0 and zeroed counts', () => {
    const stats = collectReviewLedgerStats([]);
    expect(stats.total).toBe(0);
    expect(stats.malformedCount).toBe(0);
    expect(stats.byVerdict).toEqual({ accepted: 0, 'accepted-with-changes': 0, rejected: 0 });
    expect(stats.precisionAtMerge).toEqual({
      status: 'no-observations',
      reason: expect.stringContaining('undefined, not 0'),
    });
    expect(stats.failureModeRate.status).toBe('no-observations');
  });

  it('readAll() on a ledger file that was never created returns empty records, not an error', async () => {
    const ledger = createReviewLedger(await tmpLedgerPath());
    expect(await ledger.readAll()).toEqual({ records: [], malformed: [] });
  });

  it('CLI stats on a never-written ledger exits 3 and prints NO OBSERVATIONS, never a percentage', async () => {
    const io = fakeIo();
    const code = await cmdStats(['--ledger', await tmpLedgerPath()], io);
    expect(code).toBe(3);
    const printed = io.outLines.join('\n');
    expect(printed).toContain('NO OBSERVATIONS');
    expect(printed).not.toMatch(/0\.0%|0%/);
  });
});

describe('verdictId derivation', () => {
  const baseIdInput = {
    ticket: { key: 'DMSMVR-1' },
    run: { specId: 'spec-1' },
    recordedAt: 't',
    verdict: 'accepted' as const,
    failureMode: null,
    reviewer: 'jane.doe',
  };

  it('is deterministic given the same inputs', () => {
    const a = deriveVerdictId(baseIdInput);
    const b = deriveVerdictId(baseIdInput);
    expect(a).toBe(b);
  });

  it('differs when ticket key differs', () => {
    const a = deriveVerdictId(baseIdInput);
    const b = deriveVerdictId({ ...baseIdInput, ticket: { key: 'DMSMVR-2' } });
    expect(a).not.toBe(b);
  });

  it('differs when verdict, failureMode, or reviewer differ at the same instant', () => {
    const base = deriveVerdictId(baseIdInput);
    const otherVerdict = deriveVerdictId({ ...baseIdInput, verdict: 'rejected', failureMode: 'wrong-fix' });
    const otherReviewer = deriveVerdictId({ ...baseIdInput, reviewer: 'john.doe' });
    expect(base).not.toBe(otherVerdict);
    expect(base).not.toBe(otherReviewer);
  });

  it('buildReviewVerdictCandidate fills verdictId and recordedAt when the caller omits them', () => {
    const now = () => new Date('2026-08-14T00:00:00.000Z');
    const candidate = buildReviewVerdictCandidate(
      {
        ticket: WELL_FORMED_ACCEPTED.ticket,
        run: WELL_FORMED_ACCEPTED.run,
        pr: WELL_FORMED_ACCEPTED.pr,
        verdict: 'accepted',
        reviewer: 'jane.doe',
      },
      now,
    ) as Record<string, unknown>;
    expect(candidate['recordedAt']).toBe('2026-08-14T00:00:00.000Z');
    expect(typeof candidate['verdictId']).toBe('string');
    expect(candidate['failureMode']).toBeNull();
    expect(candidate['notes']).toBe('');
    expect(parseReviewVerdict(candidate).verdict).toBe('accepted');
  });
});

describe('recording a rejection is exactly as easy as recording an acceptance', () => {
  it('both go through the same recordVerdict call shape — only failureMode differs', async () => {
    const ledger = createReviewLedger(await tmpLedgerPath());
    const now = () => new Date('2026-08-14T00:00:00.000Z');

    const accepted = await recordVerdict(
      ledger,
      {
        ticket: WELL_FORMED_ACCEPTED.ticket,
        run: WELL_FORMED_ACCEPTED.run,
        pr: WELL_FORMED_ACCEPTED.pr,
        verdict: 'accepted',
        reviewer: 'jane.doe',
      },
      { now },
    );
    const rejected = await recordVerdict(
      ledger,
      {
        ticket: WELL_FORMED_ACCEPTED.ticket,
        run: WELL_FORMED_ACCEPTED.run,
        pr: WELL_FORMED_ACCEPTED.pr,
        verdict: 'rejected',
        failureMode: 'unnecessary',
        reviewer: 'jane.doe',
      },
      { now },
    );

    expect(accepted.verdict).toBe('accepted');
    expect(rejected.verdict).toBe('rejected');
    const { records } = await ledger.readAll();
    expect(records).toHaveLength(2);
  });

  it('a rejection with no failureMode is refused with the same clarity as any other malformed input', async () => {
    const ledger = createReviewLedger(await tmpLedgerPath());
    await expect(
      recordVerdict(ledger, {
        ticket: WELL_FORMED_ACCEPTED.ticket,
        run: WELL_FORMED_ACCEPTED.run,
        pr: WELL_FORMED_ACCEPTED.pr,
        verdict: 'rejected',
        reviewer: 'jane.doe',
      }),
    ).rejects.toThrow(/failureMode is required/);
  });
});

describe('writer: file without trailing newline', () => {
  it('append after a file whose last line lacks \\n still yields two readable records', async () => {
    const path = await tmpLedgerPath();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(WELL_FORMED_ACCEPTED), 'utf8');

    const ledger = createReviewLedger(path);
    await ledger.append(WELL_FORMED_REJECTED);

    const { records } = await ledger.readAll();
    expect(records).toHaveLength(2);
    expect(records.map((r) => r.verdict).sort()).toEqual(['accepted', 'rejected']);
  });
});

describe('writer: malformed lines do not destroy valid records', () => {
  it('a trailing partial line still yields earlier valid records', async () => {
    const path = await tmpLedgerPath();
    await mkdir(dirname(path), { recursive: true });
    const body = `${JSON.stringify(WELL_FORMED_ACCEPTED)}\n${JSON.stringify(WELL_FORMED_REJECTED).slice(0, 40)}`;
    await writeFile(path, body, 'utf8');

    const ledger = createReviewLedger(path);
    const { records, malformed } = await ledger.readAll();
    expect(records).toHaveLength(1);
    expect(records[0]!.verdict).toBe('accepted');
    expect(malformed).toHaveLength(1);
    expect(malformed[0]!.lineNumber).toBe(2);
  });

  it('a malformed line in the middle still yields records before and after it', async () => {
    const path = await tmpLedgerPath();
    await mkdir(dirname(path), { recursive: true });
    const body = [
      JSON.stringify(WELL_FORMED_ACCEPTED),
      '{"not":"a valid verdict"',
      JSON.stringify(WELL_FORMED_REJECTED),
    ].join('\n');
    await writeFile(path, `${body}\n`, 'utf8');

    const ledger = createReviewLedger(path);
    const { records, malformed } = await ledger.readAll();
    expect(records).toHaveLength(2);
    expect(records.map((r) => r.verdict).sort()).toEqual(['accepted', 'rejected']);
    expect(malformed).toHaveLength(1);
    expect(malformed[0]!.lineNumber).toBe(2);
  });

  it('stats reports malformed count and does not pretend the ledger is clean', async () => {
    const path = await tmpLedgerPath();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(WELL_FORMED_ACCEPTED)}\n{broken\n`, 'utf8');

    const ledger = createReviewLedger(path);
    const { records, malformed } = await ledger.readAll();
    const stats = collectReviewLedgerStats(records, malformed);
    expect(stats.total).toBe(1);
    expect(stats.malformedCount).toBe(1);

    const io = fakeIo();
    const code = await cmdStats(['--ledger', path], io);
    expect(code).toBe(0);
    const printed = io.outLines.join('\n');
    expect(printed).toContain('malformed line(s): 1');
    expect(printed).toContain('ledger is not clean');
  });
});

describe('append-only: no edit, no amend, no delete surface', () => {
  it('the writer module exposes exactly append and readAll', async () => {
    const ledger = createReviewLedger(await tmpLedgerPath());
    const keys = Object.keys(ledger).sort();
    expect(keys).toEqual(['append', 'path', 'readAll']);
  });

  it('the CLI declares no edit/amend/fix flags or subcommands, and the dispatcher rejects them', async () => {
    // The only mention of --edit/--amend/--fix anywhere in the usage text is
    // the sentence disclaiming them; neither `record` nor `stats`' own
    // documented flag list offers one.
    const [recordSection] = USAGE.split(/\n\n/).filter((s) => s.includes('review-ledger record'));
    const [statsSection] = USAGE.split(/\n\n/).filter((s) => s.includes('review-ledger stats'));
    for (const section of [recordSection, statsSection]) {
      expect(section).not.toMatch(/--edit|--amend|--fix/);
    }
    expect(USAGE).toMatch(/no --edit, --amend, or --fix/i);

    const io = fakeIo();
    for (const command of ['edit', 'amend', 'fix', 'delete']) {
      const code = await run([command], io);
      expect(code).toBe(2);
    }
  });

  it('writing two records never truncates or reorders the first', async () => {
    const ledger = createReviewLedger(await tmpLedgerPath());
    await ledger.append(WELL_FORMED_ACCEPTED);
    await ledger.append(WELL_FORMED_REJECTED);
    const text = await readFile(ledger.path, 'utf8');
    const lines = text.split('\n').filter((l) => l.trim());
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!).verdictId).toBe(WELL_FORMED_ACCEPTED.verdictId);
    expect(JSON.parse(lines[1]!).verdictId).toBe(WELL_FORMED_REJECTED.verdictId);
  });
});

describe('cross-platform: CRLF-written files read identically to LF', () => {
  it('parses a ledger file whose lines are separated by \\r\\n', async () => {
    const path = await tmpLedgerPath();
    const crlfBody =
      [JSON.stringify(WELL_FORMED_ACCEPTED), JSON.stringify(WELL_FORMED_REJECTED)].join('\r\n') + '\r\n';
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, crlfBody, 'utf8');
    const ledger = createReviewLedger(path);
    const { records } = await ledger.readAll();
    expect(records).toHaveLength(2);
    expect(records.map((r) => r.verdict).sort()).toEqual(['accepted', 'rejected']);
  });
});

describe('CLI: record and stats end to end', () => {
  it('cmdRecord refuses a malformed input file with exit 1 and writes nothing', async () => {
    const ledgerPath = await tmpLedgerPath();
    const inputDir = await mkdtemp(join(tmpdir(), 'review-ledger-input-'));
    const inputPath = join(inputDir, 'bad.json');
    await writeFile(inputPath, JSON.stringify({ ...WELL_FORMED_REJECTED, failureMode: null }), 'utf8');

    const io = fakeIo();
    const code = await cmdRecord(['--input', inputPath, '--ledger', ledgerPath], io);
    expect(code).toBe(1);
    expect(io.errLines.join('\n')).toContain('failureMode');

    const ledger = createReviewLedger(ledgerPath);
    expect(await ledger.readAll()).toEqual({ records: [], malformed: [] });
  });

  it('cmdRecord accepts a well-formed input file with exit 0 and cmdStats then sees it', async () => {
    const ledgerPath = await tmpLedgerPath();
    const inputDir = await mkdtemp(join(tmpdir(), 'review-ledger-input-'));
    const inputPath = join(inputDir, 'good.json');
    await writeFile(inputPath, JSON.stringify(WELL_FORMED_ACCEPTED), 'utf8');

    const recordIo = fakeIo();
    const recordCode = await cmdRecord(['--input', inputPath, '--ledger', ledgerPath], recordIo);
    expect(recordCode).toBe(0);
    expect(recordIo.outLines.join('\n')).toContain('RECORDED');

    const statsIo = fakeIo();
    const statsCode = await cmdStats(['--ledger', ledgerPath, '--json'], statsIo);
    expect(statsCode).toBe(0);
    const stats = JSON.parse(statsIo.outLines.join(''));
    expect(stats.total).toBe(1);
    expect(stats.precisionAtMerge).toEqual({ status: 'ok', rate: 1, numerator: 1, denominator: 1 });
  });

  it('cmdRecord fills schemaVersion/verdictId/recordedAt when a hand-written input file omits them', async () => {
    const ledgerPath = await tmpLedgerPath();
    const inputDir = await mkdtemp(join(tmpdir(), 'review-ledger-input-'));
    const inputPath = join(inputDir, 'minimal.json');
    const { schemaVersion, verdictId, recordedAt, ...minimal } = WELL_FORMED_ACCEPTED;
    void schemaVersion;
    void verdictId;
    void recordedAt;
    await writeFile(inputPath, JSON.stringify(minimal), 'utf8');

    const io = fakeIo();
    const code = await cmdRecord(['--input', inputPath, '--ledger', ledgerPath], io);
    expect(code).toBe(0);

    const ledger = createReviewLedger(ledgerPath);
    const { records } = await ledger.readAll();
    expect(records).toHaveLength(1);
    expect(records[0]!.schemaVersion).toBe(1);
    expect(typeof records[0]!.verdictId).toBe('string');
    expect(typeof records[0]!.recordedAt).toBe('string');
  });

  it('cmdRecord and cmdStats both require --ledger with no default', async () => {
    const io1 = fakeIo();
    expect(await cmdRecord(['--input', '-'], io1)).toBe(2);
    const io2 = fakeIo();
    expect(await cmdStats([], io2)).toBe(2);
  });
});

describe('VERDICTS constant matches the ticket exactly', () => {
  it('has exactly these three values, in this order', () => {
    expect(VERDICTS).toEqual(['accepted', 'accepted-with-changes', 'rejected']);
  });
});
