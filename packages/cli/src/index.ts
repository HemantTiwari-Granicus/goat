/**
 * `@wcag-bot/cli` — the terminal front end.
 *
 * It calls `@wcag-bot/mcp-server`'s operations directly and adds nothing of its
 * own beyond argument parsing and exit codes. That is the whole design: two
 * front ends over one implementation, so a refusal cannot be softer in a
 * terminal than it is in an editor. If a command here needs behaviour the MCP
 * tool does not have, the behaviour belongs in `operations.ts`.
 *
 * The command bodies live in `commands.ts` and are exported so tests can drive
 * them without spawning a process or capturing stdout.
 */
export * from './commands.js';
export * from './telemetry.js';
