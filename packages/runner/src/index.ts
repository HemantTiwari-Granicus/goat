/**
 * `@wcag-bot/runner` — the spine.
 *
 * One function, `runTicket`, and the types Tracks B and C build against.
 * PHASE5 §0's twelve steps as ordinary control flow: classify, resolve, compile,
 * open, baseline, scan, fix, scope, verify, vacuity, regression, outcome.
 *
 * The product property this file exists to hold: **only a reproduced baseline,
 * a scoped patch, a PASS, a vacuity guard and a clean G5 produce a patch.**
 * Everything else hands the ticket back with typed evidence.
 */
export * from './types.js';
export * from './resolve.js';
export * from './resolution-metrics.js';
export * from './run.js';
export * from './substrate.js';
export * from './telemetry.js';
