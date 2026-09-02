/**
 * The instrument's own tests — **and the thing under test is a zero.**
 *
 * `aggregateMetrics([])` returned `measured(0)`, so a `FixOutcome` carrying no
 * telemetry produced `costUsd: {status:'measured', value:0}` beside
 * `unmeasuredSegments: 0`: a total actively asserting that nothing was missing
 * from it, for a run nobody had published a single number about. Every test
 * here that asserts `unavailable` is red on that build, and the ones asserting
 * `measured(0)` are the other half — the repair must not make a *declared* zero
 * unavailable too, or the aggregate can never be complete and the honest answer
 * becomes unreadable noise.
 */
import { describe, expect, it } from 'vitest';
import type { AttemptTelemetry, FixOutcome, ModelCallTelemetry } from '../src/index.js';
import {
  FIXER_PUBLISHED_NO_TELEMETRY,
  NOTHING_RECORDED_REASON,
  effectiveTokens,
  iterationsFromAttemptTelemetry,
  measuredInvocationTelemetry,
  noModelCallsTelemetry,
  sumInvocationTelemetry,
  summarizeRunTelemetry,
  telemetryInputFromClassifier,
  telemetryInputFromFixOutcome,
  unavailableInvocationTelemetry,
  unavailableRawTokens,
  unrecordedRunTelemetry,
  UNMEASURED,
} from '../src/index.js';

function call(
  phase: string,
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens: number,
  cacheWriteTokens: number,
  costUsd: number,
): ModelCallTelemetry {
  return {
    model: 'model:cursor-agent',
    phase,
    rawTokens: {
      status: 'measured',
      value: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens },
    },
    costUsd: { status: 'measured', value: costUsd },
  };
}

function attempt(...calls: readonly ModelCallTelemetry[]): AttemptTelemetry {
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let costUsd = 0;
  for (const c of calls) {
    if (c.rawTokens.status === 'measured') {
      inputTokens += c.rawTokens.value.inputTokens;
      outputTokens += c.rawTokens.value.outputTokens;
      cacheReadTokens += c.rawTokens.value.cacheReadTokens;
      cacheWriteTokens += c.rawTokens.value.cacheWriteTokens;
    }
    if (c.costUsd.status === 'measured') costUsd += c.costUsd.value;
  }
  return {
    model: 'model:cursor-agent',
    invocations: calls.length,
    calls: [...calls],
    rawTokens: {
      status: 'measured',
      value: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens },
    },
    costUsd: { status: 'measured', value: costUsd },
  };
}

const unavailableAttempt = (reason: string, invocations = 1): AttemptTelemetry => ({
  model: 'model:cursor-agent',
  invocations,
  calls: [],
  rawTokens: {
    status: 'unavailable',
    value: {
      inputTokens: 'unmeasured',
      outputTokens: 'unmeasured',
      cacheReadTokens: 'unmeasured',
      cacheWriteTokens: 'unmeasured',
    },
    measuredValue: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    unmeasuredSegments: 1,
    reasons: [reason],
  },
  costUsd: {
    status: 'unavailable',
    value: 'unmeasured',
    measuredValue: 0,
    unmeasuredSegments: 1,
    reasons: [reason],
  },
});

const summarize = (outcome: FixOutcome) =>
  summarizeRunTelemetry(telemetryInputFromFixOutcome(outcome));

const PATCH: FixOutcome = {
  ok: true,
  patch: { files: [{ path: 'containers/x.tsx', linesChanged: 1 }], changes: ['x'] },
};

describe('effectiveTokens — ADR 0005, unchanged', () => {
  it('is the raw sum of all four primitive counters', () => {
    expect(
      effectiveTokens({
        inputTokens: 100,
        outputTokens: 40,
        cacheReadTokens: 1_000,
        cacheWriteTokens: 5,
      }),
    ).toBe(1_145);
  });
});

describe('BLOCKER 1 — an empty metric set is unavailable, never a measured zero', () => {
  it('refuses to total a run nobody published anything about', () => {
    const summary = summarizeRunTelemetry({
      iterations: [],
      unmeasured: [],
      zeroCallDeclarations: 0,
    });

    for (const metric of [summary.tokensIn, summary.tokensOut, summary.tokens, summary.costUsd]) {
      expect(metric.status).toBe('unavailable');
      if (metric.status !== 'unavailable') throw new Error('expected unavailable');
      expect(metric.value).toBe('unmeasured');
      expect(metric.measuredValue).toBe(0);
      expect(metric.unmeasuredSegments).toBe(1);
    }
    expect(summary.unmeasuredSegments).toBe(1);
    expect(summary.unmeasuredReasons).toContain(NOTHING_RECORDED_REASON);
  });

  it('still totals a DECLARED zero as measured zero — the repair is not "everything is unknown"', () => {
    const summary = summarizeRunTelemetry({
      iterations: [],
      unmeasured: [],
      zeroCallDeclarations: 1,
    });

    expect(summary.tokens).toEqual({ status: 'measured', value: 0 });
    expect(summary.costUsd).toEqual({ status: 'measured', value: 0 });
    expect(summary.unmeasuredSegments).toBe(0);
    expect(summary.unmeasuredReasons).toEqual([]);
  });

  it('turns a telemetry-less FixOutcome into an unmeasured segment, not a zero', () => {
    const summary = summarize(PATCH);

    expect(summary.costUsd.status).toBe('unavailable');
    expect(summary.tokens.status).toBe('unavailable');
    expect(summary.unmeasuredSegments).toBe(1);
    expect(summary.unmeasuredReasons).toContain(FIXER_PUBLISHED_NO_TELEMETRY);
  });

  it('accepts a deterministic fixer’s zero-call CLAIM as a real zero', () => {
    const summary = summarize({ ...PATCH, telemetry: noModelCallsTelemetry('codemod') });

    expect(summary.tokens).toEqual({ status: 'measured', value: 0 });
    expect(summary.costUsd).toEqual({ status: 'measured', value: 0 });
    expect(summary.unmeasuredSegments).toBe(0);
  });

  it('keeps silent attempts visible even when the OUTER record published (the branch next door)', () => {
    // The chain says two providers ran and neither published. The outcome
    // carries one record. Nothing states that record covers both, so the total
    // is a subtotal — reading it as complete is blocker 1 one branch away.
    const summary = summarize({
      ...PATCH,
      telemetry: attempt(call('fix', 10, 2, 0, 0, 0.02)),
      attempted: [
        { provider: 'codemod', outcome: 'refused', detail: 'no-transform' },
        { provider: 'model:cursor-agent', outcome: 'patch', detail: 'model:cursor-agent' },
      ],
    });

    expect(summary.tokens.status).toBe('unavailable');
    if (summary.tokens.status !== 'unavailable') throw new Error('expected unavailable');
    expect(summary.tokens.measuredValue).toBe(12);
    expect(summary.unmeasuredSegments).toBe(2);
    expect(summary.unmeasuredReasons.join(' ')).toContain('codemod');
  });

  it('refuses a contradictory zero: invocations 0 while carrying numbers no row records', () => {
    const summary = summarize({
      ...PATCH,
      telemetry: {
        model: 'model:cursor-agent',
        invocations: 0,
        calls: [],
        rawTokens: {
          status: 'measured',
          value: { inputTokens: 900, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
        },
        costUsd: { status: 'measured', value: 0.4 },
      },
    });

    expect(summary.tokens.status).toBe('unavailable');
    expect(summary.unmeasuredSegments).toBe(1);
    expect(summary.unmeasuredReasons.join(' ')).toContain('invocations: 0');
  });

  it('adds the silent attempts to the segments a chain already had, never over them', () => {
    // Two different absences in one chain: one attempt said nothing at all, and
    // the one that did speak contradicted itself. Both must survive to the
    // total — an `unmeasured:` assignment that *replaced* rather than appended
    // silently discarded whichever came first.
    const summary = summarize({
      ...PATCH,
      attempted: [
        { provider: 'codemod', outcome: 'refused', detail: 'no-transform' },
        {
          provider: 'model:cursor-agent',
          outcome: 'patch',
          detail: 'model:cursor-agent',
          telemetry: {
            model: 'model:cursor-agent',
            invocations: 0,
            calls: [],
            rawTokens: {
              status: 'measured',
              value: { inputTokens: 700, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0 },
            },
            costUsd: { status: 'measured', value: 0.3 },
          },
        },
      ],
    });

    expect(summary.unmeasuredSegments).toBe(2);
    const reasons = summary.unmeasuredReasons.join(' | ');
    expect(reasons).toContain('published no telemetry for its attempt');
    expect(reasons).toContain('invocations: 0');
  });

  it('names the run unrecorded when a caller says so outright', () => {
    const summary = unrecordedRunTelemetry('the fixer threw at step 7');

    expect(summary.costUsd.status).toBe('unavailable');
    expect(summary.unmeasuredSegments).toBe(1);
    expect(summary.unmeasuredReasons).toEqual(['the fixer threw at step 7']);
  });
});

describe('ADVISORY 8 — a persisted unavailable cannot be read as zero', () => {
  it('survives JSON round-tripping as a string sentinel, so `?? 0` cannot fire', () => {
    const summary = summarizeRunTelemetry({
      iterations: [],
      unmeasured: [{ reason: 'nobody measured this' }],
      zeroCallDeclarations: 0,
    });
    const persisted = JSON.parse(JSON.stringify(summary)) as {
      costUsd: { value?: number | string };
    };

    // The naive consumer, written out. It must NOT produce a number.
    const naive = persisted.costUsd.value ?? 0;
    expect(naive).toBe('unmeasured');
    expect(typeof naive).not.toBe('number');
    expect(Number.isNaN(Number(naive))).toBe(true);
  });
});

describe('SERIOUS 3 — `n` numbers model calls, not providers', () => {
  it('emits one row per call, numbered across the whole run', () => {
    const rows = iterationsFromAttemptTelemetry([
      attempt(call('capability-probe', 14_000, 60, 900, 40, 0.11), call('fix', 12, 3, 0, 5, 0.031)),
    ]);

    expect(rows.map((r) => r.n)).toEqual([1, 2]);
    expect(rows.map((r) => r.phase)).toEqual(['capability-probe', 'fix']);
    expect(rows[0]?.tokens).toEqual({ status: 'measured', value: 15_000 });
    expect(rows[1]?.tokens).toEqual({ status: 'measured', value: 20 });
  });

  it('continues the numbering across attempts rather than restarting it', () => {
    const rows = iterationsFromAttemptTelemetry([
      attempt(call('fix', 1, 1, 0, 0, 0.01)),
      attempt(call('fix', 2, 2, 0, 0, 0.02), call('fix-retry', 3, 3, 0, 0, 0.03)),
    ]);

    expect(rows.map((r) => r.n)).toEqual([1, 2, 3]);
  });

  it('summarises a producer that published totals without a breakdown, and says so', () => {
    const rows = iterationsFromAttemptTelemetry([
      { ...attempt(call('fix', 5, 5, 0, 0, 0.05)), calls: [], invocations: 2 },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.phase).toContain('2 call(s), no per-call breakdown');
    expect(rows[0]?.tokens).toEqual({ status: 'measured', value: 10 });
  });
});

describe('aggregation across measured and unmeasured segments', () => {
  it('records measured usage exactly when every segment is measured', () => {
    const summary = summarizeRunTelemetry(
      telemetryInputFromFixOutcome({ ...PATCH, telemetry: attempt(call('fix', 12, 3, 0, 5, 0.031)) }),
    );

    expect(summary.tokensIn).toEqual({ status: 'measured', value: 12 });
    expect(summary.tokensOut).toEqual({ status: 'measured', value: 3 });
    expect(summary.tokens).toEqual({ status: 'measured', value: 20 });
    expect(summary.costUsd).toEqual({ status: 'measured', value: 0.031 });
    expect(summary.unmeasuredSegments).toBe(0);
    expect(summary.unmeasuredReasons).toEqual([]);
  });

  it('keeps unavailable telemetry typed, never as numeric zero', () => {
    const summary = summarize({
      ...PATCH,
      telemetry: unavailableAttempt('cursor-agent JSON output omitted usage'),
    });

    expect(summary.tokensIn.status).toBe('unavailable');
    if (summary.tokensIn.status !== 'unavailable') throw new Error('expected unavailable');
    expect(summary.tokensIn.measuredValue).toBe(0);
    expect(summary.tokensIn.unmeasuredSegments).toBe(1);
    expect(summary.tokensIn.reasons.join(' ')).toContain('omitted usage');
    expect(summary.unmeasuredSegments).toBe(1);
  });

  it('reports a measured subtotal beside the count of what is missing from it', () => {
    const summary = summarizeRunTelemetry({
      iterations: iterationsFromAttemptTelemetry([attempt(call('fix', 10, 2, 4, 1, 0.02))]),
      unmeasured: [{ reason: 'step 1 ran an injected classifier' }],
      zeroCallDeclarations: 0,
    });

    expect(summary.tokens).toMatchObject({
      status: 'unavailable',
      measuredValue: 17,
      unmeasuredSegments: 1,
    });
    expect(summary.costUsd).toMatchObject({ status: 'unavailable', measuredValue: 0.02 });
    expect(summary.unmeasuredReasons).toContain('step 1 ran an injected classifier');
  });

  it('holds the invariant the type claims: reasons are empty IFF the count is zero', () => {
    for (const input of [
      { iterations: [], unmeasured: [], zeroCallDeclarations: 0 },
      { iterations: [], unmeasured: [], zeroCallDeclarations: 2 },
      { iterations: [], unmeasured: [{ reason: 'a' }], zeroCallDeclarations: 1 },
      {
        iterations: iterationsFromAttemptTelemetry([attempt(call('fix', 1, 1, 0, 0, 0.1))]),
        unmeasured: [],
        zeroCallDeclarations: 0,
      },
      {
        iterations: iterationsFromAttemptTelemetry([unavailableAttempt('no usage')]),
        unmeasured: [],
        zeroCallDeclarations: 0,
      },
    ]) {
      const summary = summarizeRunTelemetry(input);
      expect(summary.unmeasuredReasons.length === 0).toBe(summary.unmeasuredSegments === 0);
    }
  });
});

describe('summing two invocations — unmeasured is contagious, never a partial total', () => {
  it('adds two measured calls', () => {
    const total = sumInvocationTelemetry(
      measuredInvocationTelemetry(
        { inputTokens: 10, outputTokens: 2, cacheReadTokens: 1, cacheWriteTokens: 0 },
        0.01,
      ),
      measuredInvocationTelemetry(
        { inputTokens: 5, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 4 },
        0.02,
      ),
    );

    expect(total.rawTokens).toEqual({
      status: 'measured',
      value: { inputTokens: 15, outputTokens: 5, cacheReadTokens: 1, cacheWriteTokens: 4 },
    });
    expect(total.costUsd).toEqual({ status: 'measured', value: 0.03 });
  });

  it('refuses to present attempt 1 + attempt 2 as a total when attempt 1 went unaccounted', () => {
    // The retry is where this bites: the first reply was unreadable so the
    // second turn was bought, and treating the first attempt's missing usage as
    // `0` would report the second attempt's numbers wearing the word "total".
    const total = sumInvocationTelemetry(
      unavailableInvocationTelemetry('attempt 1: the envelope omitted usage'),
      measuredInvocationTelemetry(
        { inputTokens: 900, outputTokens: 30, cacheReadTokens: 0, cacheWriteTokens: 0 },
        0.4,
      ),
    );

    expect(total.costUsd.status).toBe('unavailable');
    if (total.costUsd.status !== 'unavailable') throw new Error('expected unavailable');
    expect(total.costUsd.value).toBe('unmeasured');
    expect(total.costUsd.measuredValue).toBe(0.4);
    expect(total.costUsd.unmeasuredSegments).toBe(1);
    expect(total.costUsd.reasons).toEqual(['attempt 1: the envelope omitted usage']);

    expect(total.rawTokens.status).toBe('unavailable');
    if (total.rawTokens.status !== 'unavailable') throw new Error('expected unavailable');
    expect(total.rawTokens.value).toEqual({
      inputTokens: 'unmeasured',
      outputTokens: 'unmeasured',
      cacheReadTokens: 'unmeasured',
      cacheWriteTokens: 'unmeasured',
    });
    expect(total.rawTokens.measuredValue).toEqual({
      inputTokens: 900,
      outputTokens: 30,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    expect(total.rawTokens.unmeasuredSegments).toBe(1);
  });

  it('counts both absences when neither attempt was accounted', () => {
    const total = sumInvocationTelemetry(
      unavailableInvocationTelemetry('attempt 1: no usage'),
      unavailableInvocationTelemetry('attempt 2: no usage'),
    );

    if (total.costUsd.status !== 'unavailable') throw new Error('expected unavailable');
    expect(total.costUsd.unmeasuredSegments).toBe(2);
    expect(total.costUsd.reasons).toEqual(['attempt 1: no usage', 'attempt 2: no usage']);
  });
});

describe('step 1 accounting — `ClassifierAccounting` into run totals', () => {
  it('takes a zero-call CLAIM as a real zero, the way a deterministic fixer’s is taken', () => {
    const summary = summarizeRunTelemetry(telemetryInputFromClassifier({ kind: 'no-model-call' }));

    expect(summary.costUsd).toEqual({ status: 'measured', value: 0 });
    expect(summary.unmeasuredSegments).toBe(0);
    expect(summary.iterations).toEqual([]);
  });

  it('refuses a contradictory classifier: model calls reported while claiming none happened', () => {
    const summary = summarizeRunTelemetry(
      telemetryInputFromClassifier({
        kind: 'model-calls',
        model: 'model:cursor-agent',
        invocations: 0,
        telemetry: measuredInvocationTelemetry(
          { inputTokens: 700, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0 },
          0.3,
        ),
      }),
    );

    expect(summary.costUsd.status).toBe('unavailable');
    expect(summary.unmeasuredSegments).toBe(1);
    expect(summary.unmeasuredReasons.join(' ')).toContain('invocations: 0');
  });
});

describe('telemetry source precedence', () => {
  it('prefers attempt-level telemetry when a fixer publishes an attempt chain', () => {
    const perAttempt = attempt(call('fix', 1, 1, 0, 0, 0.01));
    const summary = summarize({
      ...PATCH,
      telemetry: attempt(call('fix', 50, 50, 0, 0, 2)),
      attempted: [
        {
          provider: 'model:cursor-agent',
          outcome: 'patch',
          detail: 'model:cursor-agent',
          telemetry: perAttempt,
        },
      ],
    });

    expect(summary.tokens).toEqual({ status: 'measured', value: 2 });
    expect(summary.costUsd).toEqual({ status: 'measured', value: 0.01 });
  });

  it('falls back to top-level telemetry for single-provider fixers', () => {
    const summary = summarize({
      ok: false,
      reason: '[model-timeout] no answer',
      telemetry: attempt(call('fix', 3, 4, 0, 0, 0.1)),
    });

    expect(summary.tokens).toEqual({ status: 'measured', value: 7 });
    expect(summary.costUsd).toEqual({ status: 'measured', value: 0.1 });
    expect(summary.unmeasuredSegments).toBe(0);
  });

  it('sums a real fallback chain: a codemod that spent nothing, then a model that did', () => {
    const summary = summarize({
      ...PATCH,
      attempted: [
        {
          provider: 'codemod',
          outcome: 'refused',
          detail: 'existing-behaviour',
          telemetry: noModelCallsTelemetry('codemod'),
        },
        {
          provider: 'model:cursor-agent',
          outcome: 'patch',
          detail: 'model:cursor-agent',
          telemetry: attempt(call('fix', 100, 20, 5, 0, 0.5)),
        },
      ],
    });

    expect(summary.tokens).toEqual({ status: 'measured', value: 125 });
    expect(summary.costUsd).toEqual({ status: 'measured', value: 0.5 });
    expect(summary.unmeasuredSegments).toBe(0);
    expect(summary.iterations).toHaveLength(1);
  });
});

/**
 * **`unavailable` with `unmeasuredSegments: 0` was read as a measured total.**
 *
 * Found by the B4 refutation on 2026-08-21 and carried unreproduced on the
 * roadmap until B3 gave the aggregator a second caller. This is the
 * reproduction the fix was owed.
 *
 * `aggregateMetrics` decided its own status from a **counter** rather than from
 * the statuses it had just read:
 *
 *     if (unmeasuredSegments === 0) return measured(measuredValue);
 *
 * So an `unavailable` row whose counter happened to be 0 had its
 * `measuredValue` — a subtotal — added in and then relabelled `measured`. The
 * word "unavailable" was right there in the input and the reader did not look
 * at it.
 *
 * A 0 is reachable through the package's own exported surface:
 * `unavailableRawTokens(subtotal, 0, [...])` is a legal call, its signature
 * takes the count from the caller, and `metricFromRaw` passes that count
 * straight through. It is the same family as every "optional, with a
 * safe-looking default" entry in CLAUDE.md — the reassuring answer inferred
 * from a field that was never a claim about status.
 */
describe('an unavailable value is unavailable whatever its segment count says', () => {
  /** One row whose tokens are explicitly unavailable, with a zero count. */
  const rowWithZeroCount = () => ({
    calls: [],
    invocations: 1,
    model: 'claude-haiku-4-5-20251001',
    rawTokens: unavailableRawTokens(
      { inputTokens: 400, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
      0,
      ['the provider published a subtotal and did not say how many calls it covers'],
    ),
    costUsd: { status: 'measured' as const, value: 0.02 },
  });

  it('does not relabel a subtotal as a total', () => {
    const summary = summarizeRunTelemetry({
      iterations: iterationsFromAttemptTelemetry([rowWithZeroCount()]),
      unmeasured: [],
      zeroCallDeclarations: 0,
    });
    expect(summary.tokens.status).toBe('unavailable');
    expect(summary.tokensIn.status).toBe('unavailable');
  });

  it('reports at least one unmeasured segment, so the reasons are not orphaned', () => {
    const summary = summarizeRunTelemetry({
      iterations: iterationsFromAttemptTelemetry([rowWithZeroCount()]),
      unmeasured: [],
      zeroCallDeclarations: 0,
    });
    // types.ts: reasons are empty **iff** unmeasuredSegments is 0. A total with
    // reasons and a zero count is a report nobody can act on.
    expect(summary.unmeasuredSegments).toBeGreaterThanOrEqual(1);
    expect(summary.unmeasuredReasons.length).toBeGreaterThanOrEqual(1);
    expect(summary.unmeasuredReasons.join(' ')).toContain('how many calls it covers');
  });

  it('is contagious across a fold, same as any other unavailable', () => {
    const spent = sumInvocationTelemetry(
      {
        rawTokens: { status: 'measured', value: { inputTokens: 10, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0 } },
        costUsd: { status: 'measured', value: 0.01 },
      },
      {
        rawTokens: { status: 'measured', value: { inputTokens: 5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } },
        costUsd: {
          status: 'unavailable',
          value: UNMEASURED,
          measuredValue: 0.03,
          unmeasuredSegments: 0,
          reasons: ['a cost with no call count behind it'],
        },
      },
    );
    expect(spent.costUsd.status).toBe('unavailable');
  });

  /**
   * The other half, and the repair must not break it: a *declared* zero stays
   * measured. "Nobody made a call" and "nobody recorded the calls" are
   * different claims and only the first is a number.
   */
  it('still lets a declared zero be a measured zero', () => {
    const summary = summarizeRunTelemetry({ iterations: [], unmeasured: [], zeroCallDeclarations: 1 });
    expect(summary.tokens).toEqual({ status: 'measured', value: 0 });
    expect(summary.unmeasuredSegments).toBe(0);
    expect(summary.unmeasuredReasons).toEqual([]);
  });
});
