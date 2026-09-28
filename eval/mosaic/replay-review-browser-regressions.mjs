#!/usr/bin/env node
/** Contained browser regression lane: no historical Mosaic checkout is required. */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseOutput, writeReleaseResult } from '../../scripts/release-contract.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const expectation = JSON.parse(readFileSync(join(here, 'replay-release-expectations.json'), 'utf8'));
const files = [
  'eval/mosaic/test/replay-review.test.mjs',
  'packages/a11y-verify/test/open-destination.test.ts',
  'packages/a11y-verify/test/drawer-focus-candidates.test.ts',
  'packages/a11y-verify/test/dialog-caller-forwarding.test.ts',
  'packages/a11y-verify/test/dialog-cancellation.test.ts',
  'packages/a11y-verify/test/section-navigation.test.ts',
];

const normal = value => value.replace(/\\/g, '/');

export function measureBrowserRegressionTests(report) {
  const assertions = (report?.testResults ?? []).flatMap(file => (file.assertionResults ?? []).map(test => ({
    file: normal(file.name), name: test.fullName, status: test.status,
  })));
  return expectation.cases.map(requirement => {
    // Vitest prefixes the suite/engine but preserves the test title as its
    // final segment. A substring could let an unrelated broader test satisfy a
    // reviewed identity, so require that exact terminal title.
    const matches = assertions.filter(test => test.file.endsWith(`/${requirement.file}`) && test.name.endsWith(requirement.title));
    const measured = matches.length === requirement.count && matches.every(test => test.status === 'passed');
    return {
      id: requirement.id,
      outcome: measured ? 'PASS' : 'INCONCLUSIVE',
      required: true,
      measured,
      falsePass: false,
      details: { file: requirement.file, title: requirement.title, expectedCount: requirement.count, observed: matches.map(test => ({ name: test.name, status: test.status })) },
    };
  });
}

const main = () => {
  const { outputDir } = releaseOutput({ defaultFile: join(root, '.release', 'browser-regressions', 'release-result.json'), fileName: 'release-result.json' });
  const reportPath = join(outputDir, 'vitest.json');
  const result = spawnSync('pnpm', ['exec', 'vitest', 'run', '--maxWorkers=2', '--no-file-parallelism', ...files, '--reporter=json', `--outputFile=${reportPath}`], {
    cwd: root, encoding: 'utf8', env: { ...process.env, CI: '1', NO_COLOR: '1' }, maxBuffer: 64 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  let report;
  try { report = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : null; } catch { report = null; }
  const instrument = writeReleaseResult({ outputDir, instrument: expectation.instrument, cases: measureBrowserRegressionTests(report) });
  const complete = instrument.cases.every(item => item.measured && item.outcome === 'PASS');
  if (result.status !== 0 || !complete) process.exitCode = 1;
};

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) main();
