import { describe, expect, it } from 'vitest';
import type { AttemptTelemetry, FixOutcome } from '../src/index.js';
import {
  attemptTelemetryFromFixOutcome,
  effectiveTokens,
  iterationsFromAttemptTelemetry,
  summarizeRunTelemetry,
} from '../src/index.js';

function measuredAttempt(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens: number,
  cacheWriteTokens: number,
  costUsd: number,
): AttemptTelemetry {
  return {
    model,
    rawTokens: {
      status: 'measured',
      value: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens },
    },
    costUsd: { status: 'measured', value: costUsd },
  };
}

describe('effectiveTokens', () => {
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

describe('run telemetry aggregation', () => {
  it('records measured usage exactly when every segment is measured', () => {
    const iterations = iterationsFromAttemptTelemetry([
      measuredAttempt('model:cursor-agent', 12, 3, 0, 5, 0.031),
    ]);
    const summary = summarizeRunTelemetry(iterations);

    expect(summary.tokensIn).toEqual({ status: 'measured', value: 12 });
    expect(summary.tokensOut).toEqual({ status: 'measured', value: 3 });
    expect(summary.tokens).toEqual({ status: 'measured', value: 20 });
    expect(summary.costUsd).toEqual({ status: 'measured', value: 0.031 });
    expect(summary.unmeasuredSegments).toBe(0);
    expect(summary.iterations[0]).toMatchObject({
      n: 1,
      model: 'model:cursor-agent',
      tokens: { status: 'measured', value: 20 },
      costUsd: { status: 'measured', value: 0.031 },
    });
  });

  it('keeps unavailable telemetry typed, never as numeric zero', () => {
    const iterations = iterationsFromAttemptTelemetry([
      {
        model: 'model:cursor-agent',
        rawTokens: {
          status: 'unavailable',
          measuredValue: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
          unmeasuredSegments: 1,
          reasons: ['cursor-agent JSON output omitted usage'],
        },
        costUsd: {
          status: 'unavailable',
          measuredValue: 0,
          unmeasuredSegments: 1,
          reasons: ['cursor-agent JSON output omitted costUsd'],
        },
      },
    ]);
    const summary = summarizeRunTelemetry(iterations);

    expect(summary.tokensIn.status).toBe('unavailable');
    if (summary.tokensIn.status !== 'unavailable') throw new Error('expected unavailable');
    expect(summary.tokensIn.measuredValue).toBe(0);
    expect(summary.tokensIn.unmeasuredSegments).toBe(1);
    expect(summary.tokensIn.reasons.join(' ')).toContain('omitted usage');
    expect(summary.costUsd.status).toBe('unavailable');
    expect(summary.unmeasuredSegments).toBe(1);
  });

  it('reports measured subtotal plus explicit unmeasured segment count on mixed runs', () => {
    const iterations = iterationsFromAttemptTelemetry([
      measuredAttempt('model:cursor-agent', 10, 2, 4, 1, 0.02),
      {
        model: 'model:cursor-agent',
        rawTokens: {
          status: 'unavailable',
          measuredValue: { inputTokens: 5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
          unmeasuredSegments: 1,
          reasons: ['provider did not publish usage for retry call'],
        },
        costUsd: {
          status: 'unavailable',
          measuredValue: 0.01,
          unmeasuredSegments: 1,
          reasons: ['provider did not publish cost_usd'],
        },
      },
    ]);
    const summary = summarizeRunTelemetry(iterations);

    expect(summary.tokensIn).toMatchObject({
      status: 'unavailable',
      measuredValue: 15,
      unmeasuredSegments: 1,
    });
    expect(summary.tokensOut).toMatchObject({
      status: 'unavailable',
      measuredValue: 3,
      unmeasuredSegments: 1,
    });
    expect(summary.tokens).toMatchObject({
      status: 'unavailable',
      measuredValue: 23,
      unmeasuredSegments: 1,
    });
    expect(summary.costUsd).toMatchObject({
      status: 'unavailable',
      measuredValue: 0.03,
      unmeasuredSegments: 1,
    });
    expect(summary.unmeasuredSegments).toBe(1);
  });
});

describe('telemetry source precedence', () => {
  it('prefers attempt-level telemetry when a fixer publishes an attempt chain', () => {
    const attempt = measuredAttempt('model:cursor-agent', 1, 1, 0, 0, 0.01);
    const outcome = {
      ok: true,
      patch: { files: [{ path: 'containers/x.tsx', linesChanged: 1 }], changes: ['x'] },
      telemetry: measuredAttempt('model:cursor-agent', 50, 50, 0, 0, 2),
      attempted: [{ provider: 'model:cursor-agent', outcome: 'patch', detail: 'model:cursor-agent', telemetry: attempt }],
    } as FixOutcome;

    expect(attemptTelemetryFromFixOutcome(outcome)).toEqual([attempt]);
  });

  it('falls back to top-level telemetry for single-provider fixers', () => {
    const telemetry = measuredAttempt('model:cursor-agent', 3, 4, 0, 0, 0.1);
    const outcome = {
      ok: false,
      reason: '[model-timeout] no answer',
      telemetry,
    } as FixOutcome;
    expect(attemptTelemetryFromFixOutcome(outcome)).toEqual([telemetry]);
  });
});
