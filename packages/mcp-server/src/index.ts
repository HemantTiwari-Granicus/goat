/**
 * `@wcag-bot/mcp-server` — the form the bot ships in.
 *
 * Two front ends, one implementation:
 *
 *   operations.ts   classify / submit / compile / verify / run, as plain
 *                   functions. The CLI imports these directly; the MCP tools are
 *                   thin wrappers over the same calls, so a refusal cannot be
 *                   softer on one surface than the other
 *   sessions.ts     the per-ticket retry budget, which has to survive between
 *                   two tool calls without ever handing out a second one
 *   tools.ts        the five tool definitions and the text the host's model
 *                   reads to decide between them
 *   jsonrpc.ts      MCP over stdio, hand-rolled, zero dependencies
 *   server.ts       the `wcag-mcp` binary
 *
 * There is no API client here and there will not be one. The bot runs inside
 * Claude Code and Cursor with no credentials: the host's model classifies, and
 * this package validates what it says (PHASE3 §6).
 *
 * `./server` is a separate entry point so importing the operations does not
 * start, or even load, a protocol server.
 */
export * from './operations.js';
export * from './sessions.js';
export * from './tools.js';
export * from './jsonrpc.js';
export * from './runner-binding.js';
