#!/usr/bin/env node
/** Exact-revision host replay. Test sources are frozen separately from each production checkout. */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BASE = 'd088069214f0b70e2fdd34b506132b81d180d401';
export const REVIEW_CASES = Object.freeze([
  { pr: 1000, ticket: 'MOS-1912', base: BASE, reviewed: 'bc3d05e9172593af69d651d4169741f37a3d033e', corrected: 'bc3d05e9172593af69d651d4169741f37a3d033e',
    tests: ['components/DataView/DataViewTr/DataViewTr.test.tsx'], expected: { base: 'FAIL', reviewed: 'PASS', corrected: 'PASS' },
    hostAssertions: [
      { id: 'selected-true', file: 'components/DataView/DataViewTr/DataViewTr.test.tsx', title: 'should expose aria-selected=true on the row when checkbox selection is enabled and the row is checked', expected: { base: 'failed', reviewed: 'passed', corrected: 'passed' } },
      { id: 'selected-false', file: 'components/DataView/DataViewTr/DataViewTr.test.tsx', title: 'should expose aria-selected=false on the row when checkbox selection is enabled and the row is not checked', expected: { base: 'failed', reviewed: 'passed', corrected: 'passed' } },
      { id: 'selection-disabled', file: 'components/DataView/DataViewTr/DataViewTr.test.tsx', title: 'should not expose aria-selected on the row when checkbox selection is not enabled', expected: { base: 'passed', reviewed: 'passed', corrected: 'passed' } },
    ] },
  { pr: 1001, ticket: 'MOS-1913', base: BASE, reviewed: 'd2d28e722ba4f2e9abfca01dc2e36b70b9d13224', corrected: '8111a5eda20700472f2faa3c953088b53dfc4e84',
    tests: ['components/Form/Form.sectionNavFocus.test.tsx', 'components/Form/Form.sectionIdScoping.test.tsx'], expected: { base: 'FAIL', reviewed: 'FAIL', corrected: 'PASS' },
    hostAssertions: [
      { id: 'unique-ids', file: 'components/Form/Form.sectionIdScoping.test.tsx', title: 'keeps every panel/heading id unique and every aria-controls resolving to exactly one element, even when two Forms share section ids', expected: { base: 'failed', reviewed: 'failed', corrected: 'passed' } },
      { id: 'initial-nav-focus', file: 'components/Form/Form.sectionNavFocus.test.tsx', title: "keeps focus on the nav control before activation is the failing state we're fixing", expected: { base: 'passed', reviewed: 'passed', corrected: 'passed' } },
      { id: 'pointer-heading', file: 'components/Form/Form.sectionNavFocus.test.tsx', title: "moves focus to the target section's heading when a section nav link is activated", expected: { base: 'failed', reviewed: 'failed', corrected: 'passed' } },
      { id: 'enter-heading', file: 'components/Form/Form.sectionNavFocus.test.tsx', title: "moves focus to the target section's heading when a section nav link is activated via the keyboard", expected: { base: 'failed', reviewed: 'passed', corrected: 'passed' } },
      { id: 'space-heading', file: 'components/Form/Form.sectionNavFocus.test.tsx', title: 'moves focus when a section nav link is activated with Space', expected: { base: 'failed', reviewed: 'passed', corrected: 'passed' } },
      { id: 'expand-before-focus', file: 'components/Form/Form.sectionNavFocus.test.tsx', title: 'expands a collapsed section before moving focus to its heading', expected: { base: 'failed', reviewed: 'failed', corrected: 'passed' } },
      { id: 'correct-section', file: 'components/Form/Form.sectionNavFocus.test.tsx', title: 'moves focus to a different heading for each section, matching the activated link', expected: { base: 'failed', reviewed: 'passed', corrected: 'passed' } },
      { id: 'controls-real-panel', file: 'components/Form/Form.sectionNavFocus.test.tsx', title: 'wires each section\'s aria-controls to its own real, unique content id instead of the hardcoded placeholder', expected: { base: 'failed', reviewed: 'failed', corrected: 'passed' } },
    ] },
  { pr: 1002, ticket: 'MOS-1929', base: BASE, reviewed: '1e4af2287c0ee3946999029f203c94f25d0f3558', corrected: '8fa0a3596f544aa596def8a20eb63cd755885458',
    tests: ['components/Dialog/Dialog.test.tsx', 'components/Form/Form.dialog.test.tsx', 'components/Field/FormFieldAddress/FormFieldAddress.test.tsx', 'components/Field/FormFieldMapCoordinates/MapCoordinates.test.tsx'],
    expected: { base: 'FAIL', reviewed: 'FAIL', corrected: 'PASS' },
    hostAssertions: [
      { id: 'dialog-callback', file: 'components/Dialog/Dialog.test.tsx', title: 'should call onClose when the Escape key is pressed', expected: { base: 'failed', reviewed: 'failed', corrected: 'passed' } },
      { id: 'dialog-focus', file: 'components/Dialog/Dialog.test.tsx', title: 'should close and return focus to the invoker when Escape is pressed', expected: { base: 'failed', reviewed: 'passed', corrected: 'passed' } },
      { id: 'form-cancel', file: 'components/Form/Form.dialog.test.tsx', title: 'treats Escape as cancel', expected: { base: 'failed', reviewed: 'failed', corrected: 'passed' } },
      { id: 'address-cancel', file: 'components/Field/FormFieldAddress/FormFieldAddress.test.tsx', title: 'should cancel address removal with Escape and restore focus', expected: { base: 'failed', reviewed: 'failed', corrected: 'passed' } },
      { id: 'coordinates-cancel', file: 'components/Field/FormFieldMapCoordinates/MapCoordinates.test.tsx', title: 'should cancel coordinate removal with Escape and restore focus', expected: { base: 'failed', reviewed: 'failed', corrected: 'passed' } },
    ] },
]);

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (repo, args, options = {}) => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 64 * 1024 * 1024, ...options });

export function summarizeVitest(report, exitCode) {
  const assertions = (report?.testResults ?? []).flatMap(file => (file.assertionResults ?? []).map(test => ({
    file: file.name, name: test.fullName, status: test.status, failures: test.failureMessages,
  })));
  const executed = assertions.filter(a => ['passed', 'failed'].includes(a.status));
  const failed = executed.filter(a => a.status === 'failed');
  // Collection/setup errors are not evidence that the historical product defect
  // reproduced. A suite can contain an expected assertion FAIL and also fail in
  // afterAll; the file-level infrastructure message makes that mixed run
  // INCONCLUSIVE instead of laundering the setup failure into product evidence.
  const executionError = Boolean(report?.numFailedTestSuites && failed.length === 0)
    || (report?.testResults ?? []).some(file => {
      const message = [file?.message, file?.failureMessage]
        .filter(value => typeof value === 'string')
        .join('\n')
        .trim();
      const errors = Array.isArray(file?.errors) && file.errors.length > 0;
      return Boolean(message) || errors || (file.status === 'failed' && !(file.assertionResults ?? []).some(a => a.status === 'failed'));
    });
  const verdict = !executed.length || executionError || exitCode === null ? 'INCONCLUSIVE'
    : failed.length ? 'FAIL' : exitCode === 0 ? 'PASS' : 'INCONCLUSIVE';
  return { verdict, passed: executed.length - failed.length, failed: failed.length, skipped: assertions.length - executed.length, assertions };
}

const regexEscape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A cell is only comparable when every frozen assertion ran exactly once.
 * Keep this separate from its measured verdict: an unexpected PASS is still a
 * measured PASS, but it cannot satisfy the historical expectation matrix.
 */
export function verifyHostAssertionCoverage(item, phase, assertions) {
  const expected = item.hostAssertions.map(requirement => ({ ...requirement, status: requirement.expected[phase] }));
  const measured = expected.map(requirement => {
    const matches = assertions.filter(assertion => assertion.name.endsWith(requirement.title) && assertion.file.replace(/\\/g, '/').endsWith(`/${requirement.file}`));
    return { id: requirement.id, expected: requirement.status, count: matches.length,
      status: matches.length === 1 ? matches[0].status : undefined, name: matches[0]?.name };
  });
  const unexpected = assertions.filter(assertion => ['passed', 'failed'].includes(assertion.status) && !expected.some(requirement =>
    assertion.name.endsWith(requirement.title) && assertion.file.replace(/\\/g, '/').endsWith(`/${requirement.file}`),
  ));
  const complete = measured.every(assertion => assertion.count === 1 && ['passed', 'failed'].includes(assertion.status)) && unexpected.length === 0;
  return { expected: expected.map(({ id, file, title, status }) => ({ id, file, title, status })), measured, unexpected, complete,
    matchesExpected: complete && measured.every(assertion => assertion.status === assertion.expected) };
}

/** The host replay's nine PR × revision cells are an exact matrix, like browser. */
export function verifyHostReplayMatrix(rows, { onlyPr, onlyPhase } = {}) {
  const expected = REVIEW_CASES
    .filter(item => !onlyPr || item.pr === onlyPr)
    .flatMap(item => ['base', 'reviewed', 'corrected']
      .filter(phase => !onlyPhase || phase === onlyPhase)
      .map(phase => ({ pr: item.pr, phase, expected: item.expected[phase] })));
  const key = row => `${row.pr}:${row.phase}`;
  const byKey = new Map(); const duplicates = [];
  for (const row of rows) {
    const rowKey = key(row);
    if (byKey.has(rowKey)) duplicates.push(rowKey); else byKey.set(rowKey, row);
  }
  const missing = expected.filter(row => !byKey.has(key(row))).map(key);
  const unexpected = [...byKey.keys()].filter(rowKey => !expected.some(row => key(row) === rowKey));
  const mismatches = expected.flatMap(row => {
    const observed = byKey.get(key(row));
    return observed && (observed.verdict !== row.expected || observed.expected !== row.expected)
      ? [{ key: key(row), expected: row.expected, verdict: observed.verdict }]
      : [];
  });
  const incompleteCoverage = expected.flatMap(row => {
    const observed = byKey.get(key(row));
    return observed?.assertionCoverage?.complete && observed.assertionCoverage?.matchesExpected
      ? [] : [key(row)];
  });
  return { expected, missing, unexpected, duplicates, mismatches, incompleteCoverage,
    complete: expected.length > 0 && missing.length === 0 && unexpected.length === 0 && duplicates.length === 0 && incompleteCoverage.length === 0,
    matchesExpected: expected.length > 0 && missing.length === 0 && unexpected.length === 0 && duplicates.length === 0 && mismatches.length === 0 && incompleteCoverage.length === 0 };
}

export async function runReplay({ targetRepo, outputDir, onlyPr, onlyPhase }) {
  if (onlyPhase && !['base', 'reviewed', 'corrected'].includes(onlyPhase)) throw new Error(`unknown replay phase: ${onlyPhase}`);
  if (onlyPr && !REVIEW_CASES.some(item => item.pr === onlyPr)) throw new Error(`unknown replay PR: ${onlyPr}`);
  targetRepo = realpathSync(targetRepo);
  outputDir = resolve(outputDir);
  mkdirSync(outputDir, { recursive: true });
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'goat-review-replay-')));
  const moduleRoot = join(targetRepo, 'packages/mosaic/node_modules');
  const vitest = join(moduleRoot, 'vitest/vitest.mjs');
  if (!existsSync(vitest)) throw new Error(`installed Mosaic vitest required: ${vitest}`);
  const installedLockfileSha256 = digest(readFileSync(join(targetRepo, 'pnpm-lock.yaml')));
  const runs = [];
  const worktrees = [];
  const testRoot = 'packages/mosaic/src/__tests__';
  try {
    for (const item of REVIEW_CASES.filter(c => !onlyPr || c.pr === onlyPr)) {
      const harness = join(scratch, `harness-${item.pr}`);
      mkdirSync(harness);
      const archive = join(scratch, `tests-${item.pr}.tar`);
      git(targetRepo, ['archive', '--format=tar', `--output=${archive}`, item.corrected, testRoot]);
      execFileSync('tar', ['-xf', archive, '-C', harness]);
      symlinkSync(moduleRoot, join(harness, 'node_modules'), 'dir');
      const testIdentities = item.tests.map(path => ({ path, sha256: digest(readFileSync(join(harness, testRoot, path))) }));
      const testPattern = item.hostAssertions.map(requirement => regexEscape(requirement.title)).join('|');
      const recipeIdentity = digest(JSON.stringify({ tests: testIdentities, testArchiveSha256: digest(readFileSync(archive)), pattern: testPattern,
        setup: digest(readFileSync(join(harness, testRoot, 'setup.mts'))), runner: digest(readFileSync(fileURLToPath(import.meta.url))) }));
      for (const phase of ['base', 'reviewed', 'corrected'].filter(p => !onlyPhase || p === onlyPhase)) {
        const revision = item[phase];
        const lockfileSha256 = digest(git(targetRepo, ['show', `${revision}:pnpm-lock.yaml`]));
        if (lockfileSha256 !== installedLockfileSha256) throw new Error('historical and dependency-installation lockfiles differ; install matching dependencies before replay');
        const checkout = join(scratch, `pr${item.pr}-${phase}`);
        git(targetRepo, ['worktree', 'add', '--detach', checkout, revision]);
        worktrees.push(checkout);
        symlinkSync(join(targetRepo, 'node_modules'), join(checkout, 'node_modules'), 'dir');
        symlinkSync(moduleRoot, join(checkout, 'packages/mosaic/node_modules'), 'dir');
        const before = git(checkout, ['diff', '--exit-code', 'HEAD', '--', 'packages/mosaic/src'], { encoding: 'utf8' });
        if (before) throw new Error('historical production source unexpectedly dirty');
        const config = join(harness, 'replay.config.mjs');
        const packageRoot = join(checkout, 'packages/mosaic');
        writeFileSync(config, `export default ${JSON.stringify({
          root: harness, resolve: { alias: { '@root': join(packageRoot, 'src') } },
          test: { globals: true, clearMocks: true, environment: 'jsdom',
            setupFiles: [join(harness, testRoot, 'setup.mts')],
            include: item.tests.map(p => `${testRoot}/${p}`),
            maxWorkers: 1, fileParallelism: false, testTimeout: 60000,
            deps: { optimizer: { web: { include: ['vitest-canvas-mock'] } } },
          },
        })};\n`);
        const prefix = `pr${item.pr}-${phase}`;
        const jsonPath = join(outputDir, `${prefix}.vitest.json`);
        const args = [vitest, 'run', '--config', config, '--reporter=verbose', '--reporter=json', `--outputFile.json=${jsonPath}`];
        args.push('--testNamePattern', testPattern);
        const start = new Date().toISOString();
        const execution = spawnSync(process.execPath, args, { cwd: packageRoot, encoding: 'utf8', timeout: 180000,
          env: { ...process.env, TZ: 'UTC', CI: '1', NO_COLOR: '1' }, maxBuffer: 64 * 1024 * 1024 });
        writeFileSync(join(outputDir, `${prefix}.log`), `${execution.stdout ?? ''}\n${execution.stderr ?? ''}\n${execution.error?.stack ?? ''}`);
        const report = existsSync(jsonPath) ? JSON.parse(readFileSync(jsonPath, 'utf8')) : null;
        const result = summarizeVitest(report, execution.status);
        const assertionCoverage = verifyHostAssertionCoverage(item, phase, result.assertions);
        if (!assertionCoverage.complete) result.verdict = 'INCONCLUSIVE';
        git(checkout, ['diff', '--exit-code', 'HEAD', '--', 'packages/mosaic/src']);
        runs.push({ pr: item.pr, ticket: item.ticket, phase, revision,
          sourceTree: git(checkout, ['rev-parse', 'HEAD:packages/mosaic/src'], { encoding: 'utf8' }).trim(),
          sourceFingerprint: digest(git(checkout, ['ls-tree', '-r', 'HEAD', '--', 'packages/mosaic/src'])),
          lockfileSha256, installedLockfileSha256, nodeVersion: process.version,
          vitestVersion: JSON.parse(readFileSync(join(moduleRoot, 'vitest/package.json'), 'utf8')).version,
          recipeIdentity, testSourceRevision: item.corrected, tests: testIdentities, expected: item.expected[phase], assertionCoverage,
          start, finish: new Date().toISOString(), exitCode: execution.status, ...result,
          log: `${prefix}.log`, report: `${prefix}.vitest.json`,
        });
        process.stdout.write(`${prefix} ${result.verdict} (${result.passed} passed, ${result.failed} failed)\n`);
      }
    }
  } finally {
    for (const checkout of worktrees) {
      // Only isolated worktrees created by this invocation are removed; evidence stays in outputDir.
      git(targetRepo, ['worktree', 'remove', '--force', checkout]);
    }
  }
  const matrix = verifyHostReplayMatrix(runs, { onlyPr, onlyPhase });
  writeFileSync(join(outputDir, 'replay-results.json'), `${JSON.stringify({ schemaVersion: 1, method: 'host-test/jsdom/actual-historical-components',
    nativeReader: 'unmeasured', targetRepo, scratch, matrix, runs }, null, 2)}\n`);
  return runs;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const options = Object.fromEntries(process.argv.slice(2).reduce((pairs, argument, i, all) => i % 2 ? pairs : [...pairs, [argument.replace(/^--/, ''), all[i + 1]]], []));
  if (!options['target-repo'] || !options.out) throw new Error('usage: --target-repo <repo> --out <dir> [--pr 1000|1001|1002] [--phase base|reviewed|corrected]');
  const onlyPr = Number(options.pr) || undefined;
  const runs = await runReplay({ targetRepo: options['target-repo'], outputDir: options.out, onlyPr, onlyPhase: options.phase });
  const matrix = verifyHostReplayMatrix(runs, { onlyPr, onlyPhase: options.phase });
  process.exitCode = runs.length && matrix.matchesExpected ? 0 : 1;
}
