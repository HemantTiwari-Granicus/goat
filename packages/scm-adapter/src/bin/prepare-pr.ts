#!/usr/bin/env node
/**
 * `wcag-prepare-pr` — the binary. Nothing but argv, exit code, and a
 * top-level error handler; everything else lives in `../cli.ts`, mirroring
 * `packages/cli`'s own `cli.ts`/`commands.ts` split (tests drive `runCli`
 * directly with a fake `Io` rather than spawning a process and grepping
 * stdout).
 */
import { consoleIo, runCli } from '../cli.js';

runCli(process.argv.slice(2), consoleIo).then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
  },
);
