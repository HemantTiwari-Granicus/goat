#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOfflineGuardedEnvironment, runReleaseLane } from '../../../../../../scripts/release-check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const commands = {
  'firefox-smoke': ['node', 'docs/history/evidence/2026-09-25-firefox-resumption/probe.mjs', 'child'],
  'firefox-isolated': ['node', 'docs/history/evidence/2026-09-25-firefox-resumption/probe.mjs', 'child'],
  build: ['pnpm', 'exec', 'turbo', 'run', 'build', '--force', '--concurrency=2'],
  'source-typecheck': ['pnpm', 'exec', 'turbo', 'run', 'typecheck', '--force', '--concurrency=2'],
  'test-typecheck': ['pnpm', 'run', 'typecheck:test'],
  'exact-engine': ['pnpm', '--filter', '@wcag-bot/a11y-verify', 'exec', 'vitest', 'run',
    'test/adversarial-round12.test.ts', '--testNamePattern',
    'does not hand back a firefox-labelled session running on chromium',
    '--maxWorkers=2', '--minWorkers=1'],
  'tab-delivery': ['pnpm', '--filter', '@wcag-bot/a11y-verify', 'exec', 'vitest', 'run',
    'test/engine-tab-delivery.test.ts', '--maxWorkers=2', '--minWorkers=1'],
};

const lane = process.argv[2];
const attempt = process.argv[3] ?? '01';
const context = process.argv[4] ?? 'sandbox';
if (!Object.hasOwn(commands, lane) || !/^\d{2}$/.test(attempt) || !['sandbox', 'host'].includes(context)) {
  process.stderr.write('usage: node run.mjs firefox-smoke|firefox-isolated|build|source-typecheck|test-typecheck|exact-engine|tab-delivery [two-digit attempt] [sandbox|host]\n');
  process.exit(2);
}
const outDir = join(here, `${lane}-${attempt}`);
if (existsSync(outDir)) {
  process.stderr.write(`refusing to reuse evidence directory ${outDir}\n`);
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const { env } = createOfflineGuardedEnvironment({ outDir });
const isolatedData = lane === 'firefox-isolated' ? {
  appData: join(outDir, 'app-data'),
  localAppData: join(outDir, 'local-app-data'),
} : null;
if (isolatedData) {
  mkdirSync(isolatedData.appData, { recursive: true });
  mkdirSync(isolatedData.localAppData, { recursive: true });
  env.MOZ_APP_DATA = isolatedData.appData;
  env.MOZ_LOCAL_APP_DATA = isolatedData.localAppData;
}
const startedAt = new Date();
const bounds = lane.startsWith('firefox-') ? { timeoutMs: 45_000, killGraceMs: 2_000 }
  : lane === 'exact-engine' ? { timeoutMs: 210_000, killGraceMs: 5_000 }
  : lane === 'tab-delivery' ? { timeoutMs: 300_000, killGraceMs: 5_000 }
  : {};
const result = await runReleaseLane(lane, commands[lane], env, outDir, bounds);
const finishedAt = new Date();
const record = {
  command: commands[lane],
  executionContext: context === 'host' ? 'approved host execution' : 'Codex workspace-write sandbox',
  providerPolicy: 'createOfflineGuardedEnvironment from scripts/release-check.mjs',
  processPolicy: 'runReleaseLane from scripts/release-check.mjs',
  ...(isolatedData ? { firefoxAppDataOverride: isolatedData } : {}),
  startedAt: startedAt.toISOString(),
  finishedAt: finishedAt.toISOString(),
  elapsedMs: finishedAt.getTime() - startedAt.getTime(),
  ...result,
};
writeFileSync(join(outDir, 'result.json'), `${JSON.stringify(record, null, 2)}\n`);
process.stdout.write(`\nverification ${lane}: ${result.status}; evidence ${outDir}\n`);
if (result.status !== 'pass') process.exitCode = 1;
