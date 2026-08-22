/**
 * `@wcag-bot/campaign` — the batch-two scorecard and the dollar beside it.
 *
 * Batch two runs ten mosaic tickets one at a time and every ticket leaves a
 * **scorecard row**: a frozen prediction, a predicted dollar with its
 * provenance, a measured dollar, cap events, effective tokens by stage, and an
 * accounting status. This package prices and records. It calls no model, opens
 * no socket and never reaches Jira — the only input is a local backlog file.
 *
 * The plans are `docs/plans/2026-08-21-ten-ticket-dollar-budget.md` §2 step 3
 * and §6, and `docs/plans/2026-08-15-batch-two-headless.md` §5 and §3.2.
 */

export * from './errors.js';
export * from './text.js';
export * from './difficulty.js';
export * from './price-schedule.js';
export * from './prediction.js';
export * from './predicted-cost.js';
export * from './scorecard.js';
export * from './cli-commands.js';
export * from './checklist.js';
export * from './select.js';
export * from './cli.js';
