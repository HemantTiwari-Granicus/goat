#!/usr/bin/env node
/**
 * `wcag-jira-pull` — the binary. Nothing but argv, exit code, and a
 * top-level error handler; everything else lives in `pull-cli.ts`. Same
 * split as `packages/cli/src/cli.ts` vs `commands.ts`.
 */
import { consolePullIo, runPullCli } from './pull-cli.js';

runPullCli(process.argv.slice(2), consolePullIo).then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
  },
);
