/**
 * The read path — ADVISORY 7, and its one rule.
 *
 * `RunResult.telemetry` was produced and consumed by nothing. Adding a reader is
 * only half the job: **a total printed without the unmeasured count recreates
 * blocker 1 at the presentation layer**, because a number with nothing beside it
 * reads as complete. So every test here that checks a figure also checks that
 * the incompleteness is on the page, and the two negative tests check that a
 * record with nothing in it is never rendered as zero.
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run, USAGE, type Io } from '../src/commands.js';
import { renderMetric, renderTelemetrySummary, telemetryOf } from '../src/telemetry.js';

function io(): { io: Io; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t) => void out.push(t), err: (t) => void err.push(t) }, out, err };
}

async function tmpJson(name: string, value: unknown): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wcag-cli-telemetry-'));
  const path = join(dir, name);
  await writeFile(path, JSON.stringify(value, null, 2), 'utf8');
  return path;
}

const measured = (value: number) => ({ status: 'measured', value });

const unavailable = (measuredValue: number, unmeasuredSegments: number, reason: string) => ({
  status: 'unavailable',
  value: 'unmeasured',
  measuredValue,
  unmeasuredSegments,
  reasons: [reason],
});

const COMPLETE_RUN = {
  ticket: 'MOS-1',
  outcome: { kind: 'PR-READY' },
  telemetry: {
    tokensIn: measured(14_012),
    tokensOut: measured(63),
    tokens: measured(15_020),
    costUsd: measured(0.141),
    iterations: [
      {
        n: 1,
        model: 'model:cursor-agent',
        phase: 'capability-probe',
        tokens: measured(15_000),
        costUsd: measured(0.11),
      },
      { n: 2, model: 'model:cursor-agent', phase: 'fix', tokens: measured(20), costUsd: measured(0.031) },
    ],
    unmeasuredSegments: 0,
    unmeasuredReasons: [],
  },
};

const INCOMPLETE_RUN = {
  ticket: 'MOS-2',
  outcome: { kind: 'FIX-REFUSED' },
  telemetry: {
    tokensIn: unavailable(1_145, 1, 'cursor-agent JSON output omitted usage'),
    tokensOut: unavailable(0, 1, 'cursor-agent JSON output omitted usage'),
    tokens: unavailable(1_145, 1, 'cursor-agent JSON output omitted usage'),
    costUsd: unavailable(0, 1, 'cursor-agent JSON output omitted costUsd'),
    iterations: [],
    unmeasuredSegments: 1,
    unmeasuredReasons: ['cursor-agent JSON output omitted usage'],
  },
};

describe('renderMetric — a partial sum can never look like a total', () => {
  it('prints a measured value plainly', () => {
    expect(renderMetric(measured(1_145))).toBe('1145');
    expect(renderMetric(measured(0.031), ' USD')).toBe('0.031 USD');
  });

  it('prints an unavailable one with `≥` and the segment count, together', () => {
    const text = renderMetric(unavailable(1_145, 2, 'no usage'));
    expect(text).toContain('≥ 1145');
    expect(text).toContain('INCOMPLETE');
    expect(text).toContain('2 segment(s) unmeasured');
  });

  it('refuses to read a record it does not recognise as a number', () => {
    expect(renderMetric(undefined)).toContain('UNREADABLE');
    expect(renderMetric({ status: 'measured' })).toContain('UNREADABLE');
    expect(renderMetric({ value: 'unmeasured' })).toContain('UNKNOWN');
    // The one answer that must never appear for any of the above.
    for (const shape of [undefined, { status: 'measured' }, { value: 'unmeasured' }, {}]) {
      expect(renderMetric(shape)).not.toMatch(/^0/);
    }
  });
});

describe('renderTelemetrySummary — the unmeasured count is not omittable', () => {
  it('leads with COMPLETE and the zero count when every segment was measured', () => {
    const text = renderTelemetrySummary(COMPLETE_RUN.telemetry);
    expect(text).toContain('COMPLETE — 0 unmeasured segments');
    expect(text).toContain('effective tokens: 15020');
    expect(text).toContain('0.141 USD');
    expect(text).toContain('model calls:      2');
    expect(text).toContain('capability-probe');
    expect(text).not.toContain('not measured:');
  });

  it('leads with INCOMPLETE, and prints every reason under the totals', () => {
    const text = renderTelemetrySummary(INCOMPLETE_RUN.telemetry);
    expect(text).toContain('INCOMPLETE — 1 unmeasured segment(s)');
    expect(text).toContain('≥ 1145');
    expect(text).toContain('not measured:');
    expect(text).toContain('cursor-agent JSON output omitted usage');
  });

  it('cannot print a figure without the completeness verdict above it', () => {
    // The regression this whole file exists for: any rendering that shows a
    // number must show the split. Asserted structurally, over both fixtures, so
    // reordering or reformatting the block cannot quietly drop it.
    for (const telemetry of [COMPLETE_RUN.telemetry, INCOMPLETE_RUN.telemetry]) {
      const lines = renderTelemetrySummary(telemetry).split('\n');
      expect(lines[0]).toMatch(/COMPLETE|INCOMPLETE|COMPLETENESS UNKNOWN/);
      const tokenLine = lines.findIndex((l) => l.includes('effective tokens'));
      expect(tokenLine).toBeGreaterThan(0);
    }
  });

  it('says NOT RECORDED — never 0 — for a result carrying no telemetry block', () => {
    const text = renderTelemetrySummary(undefined);
    expect(text).toContain('NOT RECORDED');
    expect(text).toContain('unknown spend, not zero spend');
    expect(text).not.toContain('0 unmeasured');
  });

  it('says NOT RECORDED for an absent call list rather than counting it as zero', () => {
    // `model calls: 0` for a field nobody wrote is blocker 1 at the presentation
    // layer: a confident count derived from an absence.
    const text = renderTelemetrySummary({
      tokens: measured(10),
      unmeasuredSegments: 0,
      unmeasuredReasons: [],
    });
    expect(text).toContain('model calls:      NOT RECORDED');
    expect(text).not.toContain('model calls:      0');
  });

  it('reports a summary with no segment count as COMPLETENESS UNKNOWN', () => {
    const text = renderTelemetrySummary({ tokens: measured(10) });
    expect(text).toContain('COMPLETENESS UNKNOWN');
    // Unknown completeness still prints the missing half, because it is missing.
    expect(text).toContain('not measured:');
  });
});

describe('telemetryOf — finding the block wherever a caller wrapped it', () => {
  it('reads it off the top level', () => {
    expect(telemetryOf(COMPLETE_RUN)).toBe(COMPLETE_RUN.telemetry);
  });

  it('reads it one level down, the shape prepare-pr uses', () => {
    expect(telemetryOf({ result: COMPLETE_RUN })).toBe(COMPLETE_RUN.telemetry);
  });

  it('returns undefined rather than an empty summary when there is none', () => {
    expect(telemetryOf({ outcome: {} })).toBeUndefined();
    expect(telemetryOf('not a document')).toBeUndefined();
  });
});

describe('wcag telemetry', () => {
  it('is documented in the usage text', () => {
    expect(USAGE).toContain('wcag telemetry --input <file>');
  });

  it('exits 0 and prints the totals for a fully measured run', async () => {
    const path = await tmpJson('run.json', COMPLETE_RUN);
    const { io: sink, out } = io();
    expect(await run(['telemetry', '--input', path], sink)).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('COMPLETE — 0 unmeasured segments');
    expect(text).toContain('15020');
  });

  it('exits 1 for an incomplete record — the answer belongs in $?, not only in prose', async () => {
    const path = await tmpJson('run.json', INCOMPLETE_RUN);
    const { io: sink, out } = io();
    expect(await run(['telemetry', '--input', path], sink)).toBe(1);
    expect(out.join('\n')).toContain('INCOMPLETE');
  });

  it('exits 3 when the file carries no telemetry block at all', async () => {
    const path = await tmpJson('run.json', { ticket: 'MOS-3', outcome: { kind: 'NO-KEY' } });
    const { io: sink, err } = io();
    expect(await run(['telemetry', '--input', path], sink)).toBe(3);
    expect(err.join('\n')).toContain('unknown spend, not zero spend');
  });

  it('emits the raw block under --json, unchanged', async () => {
    const path = await tmpJson('run.json', COMPLETE_RUN);
    const { io: sink, out } = io();
    await run(['telemetry', '--input', path, '--json'], sink);
    expect(JSON.parse(out.join('\n'))).toEqual(COMPLETE_RUN.telemetry);
  });

  it('is a usage error without --input', async () => {
    const { io: sink, err } = io();
    expect(await run(['telemetry'], sink)).toBe(2);
    expect(err.join('\n')).toContain('--input');
  });

  it('is a usage error, not a crash, on a file that is not JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wcag-cli-telemetry-'));
    const path = join(dir, 'garbage.json');
    await writeFile(path, 'not json at all', 'utf8');
    const { io: sink, err } = io();
    expect(await run(['telemetry', '--input', path], sink)).toBe(2);
    expect(err.join('\n')).toContain('could not read');
  });
});
