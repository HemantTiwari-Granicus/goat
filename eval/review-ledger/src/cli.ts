#!/usr/bin/env node
/**
 * `review-ledger` — the binary. Nothing but argv, exit code, and a top-level
 * error handler; everything it can do lives in `commands.ts`.
 */
import { consoleIo, run } from './commands.js';

run(process.argv.slice(2), consoleIo).then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
  },
);
