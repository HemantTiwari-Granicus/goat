#!/usr/bin/env node
/**
 * Binary override used by offline release checks.  Real provider binaries are
 * refused at their spawn boundary, even when a developer's shell exports
 * provider, API, or binary settings. Tests may opt into a checked fixture by
 * setting WCAG_BOT_OFFLINE_FIXTURE_BIN; that fixture receives the provider's
 * original arguments and is the only permitted child process.
 */
import { spawnSync } from 'node:child_process';

if (process.env.WCAG_BOT_OFFLINE !== '1') {
  process.stderr.write('offline-provider-guard: offline mode is required\n');
  process.exit(2);
}

const fixture = process.env.WCAG_BOT_OFFLINE_FIXTURE_BIN;
if (fixture) {
  let fixtureArgs = [];
  if (process.env.WCAG_BOT_OFFLINE_FIXTURE_ARGS) {
    try {
      fixtureArgs = JSON.parse(process.env.WCAG_BOT_OFFLINE_FIXTURE_ARGS);
      if (!Array.isArray(fixtureArgs) || fixtureArgs.some((arg) => typeof arg !== 'string')) throw new Error('not a string array');
    } catch (error) {
      process.stderr.write(`offline-provider-guard: invalid fixture args: ${error.message}\n`);
      process.exit(2);
    }
  }
  const result = spawnSync(fixture, [...fixtureArgs, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env });
  if (result.error) {
    process.stderr.write(`offline-provider-guard: fixture failed to start: ${result.error.message}\n`);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
}

process.stderr.write(
  'offline-provider-guard: rejected provider spawn; offline checks require an explicit fixture\n',
);
process.exit(78);
