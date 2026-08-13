/**
 * §6 metrics projection for the ledger A/B harness.
 *
 * Metrics (LEARNING.md §6):
 *   - first-attempt success rate on model tickets (5192 / 5071 / 4584)
 *   - model calls and wall-clock per solved ticket
 *   - refusal-rediscovery cost (time from trigger to escalation on a repeat refusal)
 *
 * This module is pure: it never runs a ticket and never writes a baseline.
 * Live fields stay `null` / `pending` until a real ledger-on run supplies them.
 */
import { MODEL_TICKETS } from './baselines.mjs';

/**
 * Build the §6 metric frame for one arm (ledger-off or ledger-on).
 *
 * @param {'ledger-off' | 'ledger-on'} mode
 * @param {object} opts
 * @param {ReturnType<import('./baselines.mjs').summarisePhase5Fallback> | null} opts.phase5
 * @param {object | null} opts.live  optional live-run payload
 */
export function buildMetricsArm(mode, { phase5, live = null } = {}) {
  const model = {};
  for (const key of MODEL_TICKETS) {
    const fromPhase5 = phase5?.modelTickets?.[key] ?? null;
    const fromLive = live?.tickets?.[key] ?? null;
    model[key] = {
      outcome: fromLive?.outcome ?? fromPhase5?.outcome ?? null,
      author: fromLive?.author ?? fromPhase5?.author ?? null,
      firstAttemptSuccess: fromLive?.firstAttemptSuccess ?? null,
      modelCalls: fromLive?.modelCalls ?? null,
      wallClockMs: fromLive?.wallClockMs ?? null,
      refusalRediscoveryMs: fromLive?.refusalRediscoveryMs ?? null,
      source: fromLive ? 'live' : fromPhase5 ? 'standing-baseline' : 'missing',
    };
  }

  const withFirstAttempt = Object.values(model).filter((t) => t.firstAttemptSuccess !== null);
  const firstAttemptRate =
    withFirstAttempt.length === 0
      ? null
      : withFirstAttempt.filter((t) => t.firstAttemptSuccess === true).length / withFirstAttempt.length;

  const solvedWithClock = Object.values(model).filter(
    (t) => t.outcome === 'PR-READY' && typeof t.wallClockMs === 'number',
  );
  const meanWallClockMs =
    solvedWithClock.length === 0
      ? null
      : solvedWithClock.reduce((s, t) => s + t.wallClockMs, 0) / solvedWithClock.length;

  const solvedWithCalls = Object.values(model).filter(
    (t) => t.outcome === 'PR-READY' && typeof t.modelCalls === 'number',
  );
  const meanModelCalls =
    solvedWithCalls.length === 0
      ? null
      : solvedWithCalls.reduce((s, t) => s + t.modelCalls, 0) / solvedWithCalls.length;

  return {
    mode,
    modelTickets: model,
    firstAttemptSuccessRate: firstAttemptRate,
    meanModelCallsPerSolved: meanModelCalls,
    meanWallClockMsPerSolved: meanWallClockMs,
    liveDelta: live ? 'measured' : 'pending',
  };
}

/**
 * Diff two arms. With no live ledger-on data every delta is `pending`.
 */
export function compareArms(off, on) {
  const deltas = {};
  for (const key of MODEL_TICKETS) {
    const a = off.modelTickets[key];
    const b = on.modelTickets[key];
    deltas[key] = {
      outcomeOff: a.outcome,
      outcomeOn: b.outcome,
      firstAttemptSuccessDelta:
        a.firstAttemptSuccess === null || b.firstAttemptSuccess === null
          ? 'pending'
          : Number(b.firstAttemptSuccess) - Number(a.firstAttemptSuccess),
      modelCallsDelta:
        a.modelCalls === null || b.modelCalls === null ? 'pending' : b.modelCalls - a.modelCalls,
      wallClockMsDelta:
        a.wallClockMs === null || b.wallClockMs === null
          ? 'pending'
          : b.wallClockMs - a.wallClockMs,
    };
  }
  return {
    firstAttemptSuccessRate: {
      off: off.firstAttemptSuccessRate,
      on: on.firstAttemptSuccessRate,
      delta:
        off.firstAttemptSuccessRate === null || on.firstAttemptSuccessRate === null
          ? 'pending'
          : on.firstAttemptSuccessRate - off.firstAttemptSuccessRate,
    },
    meanModelCallsPerSolved: {
      off: off.meanModelCallsPerSolved,
      on: on.meanModelCallsPerSolved,
      delta:
        off.meanModelCallsPerSolved === null || on.meanModelCallsPerSolved === null
          ? 'pending'
          : on.meanModelCallsPerSolved - off.meanModelCallsPerSolved,
    },
    meanWallClockMsPerSolved: {
      off: off.meanWallClockMsPerSolved,
      on: on.meanWallClockMsPerSolved,
      delta:
        off.meanWallClockMsPerSolved === null || on.meanWallClockMsPerSolved === null
          ? 'pending'
          : on.meanWallClockMsPerSolved - off.meanWallClockMsPerSolved,
    },
    perTicket: deltas,
  };
}
