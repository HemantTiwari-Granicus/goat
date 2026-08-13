#!/usr/bin/env node
/**
 * `wcag` — the binary.
 *
 * Nothing but argv, exit code, and a top-level error handler. Everything it can
 * do lives in `commands.ts`, and everything `commands.ts` can do lives in
 * `@wcag-bot/mcp-server`'s operations — one implementation, two front ends.
 */
import { consoleIo, run } from './commands.js';

run(process.argv.slice(2), consoleIo).then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
  },
);
