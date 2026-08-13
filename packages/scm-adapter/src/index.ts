/**
 * `@wcag-bot/scm-adapter` — step 5, "raise a PR".
 *
 * Turns a `PR-READY` outcome from `@wcag-bot/runner`'s `runTicket` into a
 * branch + commit + PR artifact. Local-only by default (writes a markdown
 * artifact, pushes nothing); real GitHub publishing is opt-in
 * (`publishDraft`, `opts.publish === true`) and always opens a draft.
 *
 * See `README.md` for the full walkthrough and `types.ts` for the shape gap
 * between `@wcag-bot/runner`'s frozen `Outcome` contract and what a PR body
 * needs (ticket title/URL, WCAG SC — neither survives onto `PrReady`).
 */
export * from './types.js';
export * from './errors.js';
export * from './provenance.js';
export * from './branch-name.js';
export * from './render.js';
export * from './artifact.js';
export * from './git.js';
export * from './publish.js';
export * from './process.js';
export * from './cli.js';
