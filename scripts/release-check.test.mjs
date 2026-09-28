import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runReleaseLane, validateInstrument } from './release-check.mjs';
import { RELEASE_INSTRUMENT_SCHEMA } from './release-contract.mjs';

const expected = { instrument: 'phase2', cases: [{ id: 'ticket:key', outcome: 'SOLVED', required: true, measured: true, falsePass: false }] };
const report = (item) => ({
  schemaVersion: RELEASE_INSTRUMENT_SCHEMA,
  instrument: 'phase2',
  cases: [item],
  denominators: { total: 1, required: 1, measured: item.measured ? 1 : 0, unmeasured: item.measured ? 0 : 1, falsePasses: item.falsePass ? 1 : 0, outcomes: { [item.outcome]: 1 } },
});
const valid = { id: 'ticket:key', outcome: 'SOLVED', required: true, measured: true, falsePass: false, details: { baseline: 'FAIL', after: 'PASS' } };
assert.deepEqual(validateInstrument(report(valid), expected), []);
assert.match(validateInstrument(report({ ...valid, measured: false }), expected).join('\n'), /unmeasured/);
assert.match(validateInstrument(report({ ...valid, falsePass: true }), expected).join('\n'), /false PASS/);
assert.match(validateInstrument({ ...report(valid), cases: [valid, valid] }, expected).join('\n'), /duplicate/);
assert.match(validateInstrument({ ...report(valid), cases: [] }, expected).join('\n'), /missing/);
assert.match(validateInstrument(report({ ...valid, outcome: 1 }), expected).join('\n'), /malformed/);
// Outcome maps are denominators, not ordered evidence. Case identity is checked
// as a map, so object key insertion order cannot turn the same measurement red.
const twoExpected = {
  instrument: 'phase2',
  cases: [
    expected.cases[0],
    { id: 'ticket:refused', outcome: 'FIX-REFUSED', required: true, measured: true, falsePass: false },
  ],
};
const refused = { id: 'ticket:refused', outcome: 'FIX-REFUSED', required: true, measured: true, falsePass: false, details: { baseline: 'FAIL', after: null } };
const twoActual = {
  ...report(valid),
  cases: [valid, refused],
  denominators: { total: 2, required: 2, measured: 2, unmeasured: 0, falsePasses: 0, outcomes: { 'FIX-REFUSED': 1, SOLVED: 1 } },
};
assert.deepEqual(validateInstrument(twoActual, twoExpected), []);
const browserExpected = { instrument: 'browser-regressions', cases: [{ id: 'browser:one', outcome: 'PASS', required: true, measured: true, falsePass: false, details: { file: 'test/a.test.ts', title: 'reviewed case', expectedCount: 1 } }] };
const browserActual = { schemaVersion: RELEASE_INSTRUMENT_SCHEMA, instrument: 'browser-regressions', cases: [{ id: 'browser:one', outcome: 'PASS', required: true, measured: true, falsePass: false, details: { file: 'test/a.test.ts', title: 'reviewed case', expectedCount: 1, observed: [{ name: 'suite reviewed case', status: 'passed' }] } }], denominators: { total: 1, required: 1, measured: 1, unmeasured: 0, falsePasses: 0, outcomes: { PASS: 1 } } };
assert.deepEqual(validateInstrument(browserActual, browserExpected), []);
browserActual.cases[0].details.observed[0].name = 'different test';
assert.match(validateInstrument(browserActual, browserExpected).join('\n'), /invalid browser regression proof/);
const stale = mkdtempSync(join(tmpdir(), 'goat-release-stale-'));
const staleRun = spawnSync(process.execPath, ['scripts/release-check.mjs', '--ci', '--lane', 'phase2', '--out-dir', stale], { encoding: 'utf8' });
assert.equal(staleRun.status, 2);
assert.match(staleRun.stderr, /already exists/);
// Turbo's strict environment must pass the four Vitest pool bounds and the
// offline provider controls to an actual package task, not merely list them in
// its dry-run configuration. It must not pass arbitrary ambient values.
const passThroughEnv = ['VITEST_MAX_THREADS', 'VITEST_MIN_THREADS', 'VITEST_MAX_FORKS', 'VITEST_MIN_FORKS', 'WCAG_BOT_OFFLINE', 'WCAG_BOT_CURSOR_BIN', 'WCAG_BOT_CODEX_BIN', 'WCAG_BOT_CLAUDE_BIN'];
const dry = spawnSync('pnpm', ['exec', 'turbo', 'run', 'test', '--dry=json'], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
assert.equal(dry.status, 0, dry.stderr);
const dryTask = JSON.parse(dry.stdout).tasks.find(task => task.task === 'test');
assert.ok(dryTask);
assert.deepEqual(dryTask.environmentVariables.specified.passThroughEnv, [...passThroughEnv].sort());
const turboFixture = mkdtempSync(join(tmpdir(), 'goat-turbo-env-'));
const fixturePackage = join(turboFixture, 'packages', 'sentinel');
mkdirSync(fixturePackage, { recursive: true });
writeFileSync(join(turboFixture, 'package.json'), JSON.stringify({ name: 'turbo-env-sentinel', private: true, packageManager: 'pnpm@11.21.0' }));
writeFileSync(join(turboFixture, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
writeFileSync(join(turboFixture, 'turbo.json'), JSON.stringify({ $schema: 'https://turborepo.dev/schema.json', tasks: { test: { outputs: [], passThroughEnv } } }));
writeFileSync(join(fixturePackage, 'package.json'), JSON.stringify({ name: 'sentinel', version: '1.0.0', scripts: { test: 'node check-env.mjs' } }));
const sentinels = Object.fromEntries(passThroughEnv.map((name, index) => [name, `release-sentinel-${index}`]));
writeFileSync(join(fixturePackage, 'check-env.mjs'), [
  `const sentinels = ${JSON.stringify(sentinels)};`,
  "for (const [key, value] of Object.entries(sentinels)) if (process.env[key] !== value) throw new Error(`missing ${key}`);",
  "if (process.env.RELEASE_FORBIDDEN_SENTINEL !== undefined) throw new Error('unexpected ambient release variable');",
].join('\n'));
const actualBoundary = spawnSync(join(process.cwd(), 'node_modules', '.bin', 'turbo'), ['run', 'test', '--force', '--concurrency=1', '--cwd', turboFixture], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, ...sentinels, RELEASE_FORBIDDEN_SENTINEL: 'must-not-cross-turbo' } });
assert.equal(actualBoundary.status, 0, `${actualBoundary.stdout}\n${actualBoundary.stderr}`);
// A leader may exit on TERM while a detached descendant ignores it. The lane
// must retain the child PGID and kill it before resolving.
const timeoutOut = mkdtempSync(join(tmpdir(), 'goat-release-timeout-'));
const detachedPgid = join(timeoutOut, 'detached-pgid');
const childSource = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);";
const stubbornTree = [
  "const { spawn } = require('node:child_process'); const { writeFileSync } = require('node:fs');",
  `const child = spawn(process.execPath, ['-e', ${JSON.stringify(childSource)}], { detached: true, stdio: 'ignore' });`,
  'writeFileSync(process.argv[1], String(child.pid)); child.unref();',
  "process.on('SIGTERM', () => process.exit(0));",
  'setInterval(() => {}, 1000);',
].join(' ');
const timedOut = await runReleaseLane('timeout-tree', [process.execPath, '-e', stubbornTree, detachedPgid], process.env, timeoutOut, { timeoutMs: 100, killGraceMs: 100 });
assert.equal(timedOut.status, 'fail');
assert.equal(timedOut.timeout, true);
assert.match(readFileSync(timedOut.raw, 'utf8'), /SIGTERM[\s\S]*SIGKILL/);
assert.throws(() => process.kill(-timedOut.processGroupId, 0), { code: 'ESRCH' });
const detachedGroup = Number(readFileSync(detachedPgid, 'utf8'));
assert.ok(timedOut.processGroupIds.includes(detachedGroup));
assert.throws(() => process.kill(-detachedGroup, 0), { code: 'ESRCH' });
process.stdout.write('release-check negative controls passed\n');
