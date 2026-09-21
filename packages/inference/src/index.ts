/**
 * `@wcag-bot/inference` — ticket prose to a compile key, abstain-first.
 *
 * Four pieces, in dependency order:
 *
 *   catalogue.ts  the 39-key namespace (23 act, 13 pattern, 3 abstain) with the
 *                 discriminators that decide between near neighbours
 *   prompt.ts     the classifier prompt, RENDERED from the catalogue — the text
 *                 the MCP tool hands to the host's model
 *   validate.ts   the server-side membership test and the retry budget. The
 *                 only enforcement that exists: MCP tool input schemas are
 *                 descriptive, so nothing checks the model's answer before it
 *                 reaches this code
 *   baseline.ts   the deterministic control, and the only arm CI can pin
 *
 * What is NOT here, deliberately: any API client. The bot runs as an MCP server
 * inside Claude Code and Cursor with no credentials of its own, so the host's
 * model classifies and this package validates.
 */
export * from './catalogue.js';
export * from './validate.js';
export * from './prompt.js';
export * from './client.js';
export * from './baseline.js';
export * from './runner.js';
export * from './parameter-facts.js';
