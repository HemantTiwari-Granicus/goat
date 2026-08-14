#!/usr/bin/env node
/**
 * Row-by-row before/after for the gate-parity re-measure.
 *
 * Standing baselines are read-only inputs. New runs live under this directory.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { summarise } from '../../packages/a11y-verify/scripts/calibration-report.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../..');

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function loadJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

const standing = {
  calibration: join(ROOT, 'packages/act-corpus/data/derived/calibration-full.json'),
  phase2: join(ROOT, 'eval/phase2/results.json'),
  phase5: join(ROOT, 'eval/fix-agent/phase5-fallback-results.json'),
};
const next = {
  calibration: join(HERE, 'calibration-full.json'),
  phase2: join(HERE, 'phase2-results.json'),
  phase5: join(HERE, 'phase5-fallback-results.json'),
};

const standingHashes = Object.fromEntries(
  Object.entries(standing).map(([k, p]) => [k, sha256(p)]),
);

const calBefore = loadJson(standing.calibration);
const calAfter = loadJson(next.calibration);
const p2Before = loadJson(standing.phase2);
const p2After = loadJson(next.phase2);
const p5Before = loadJson(standing.phase5);
const p5After = loadJson(next.phase5);

const calBeforeSum = summarise(calBefore, 1134);
const calAfterSum = summarise(calAfter, 1134);

function phase2Bag(rows) {
  const counts = {};
  for (const r of rows) counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
  return counts;
}

function phase5Bag(rows) {
  const counts = {};
  for (const r of rows) counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
  return counts;
}

const phase2Rows = [];
for (const before of p2Before) {
  const after = p2After.find((r) => r.key === before.key);
  const changed = !after || before.outcome !== after.outcome;
  phase2Rows.push({
    key: before.key,
    compileKey: before.compileKey,
    before: before.outcome,
    after: after?.outcome ?? '(missing)',
    changed,
    cause: changed
      ? after
        ? 'outcome moved after wiring focus-returns-to-invoker into dialog-focus-management'
        : 'row missing from after run'
      : 'unchanged',
  });
}

const phase5Rows = [];
for (const before of p5Before) {
  const after = p5After.find((r) => r.key === before.key);
  const changed = !after || before.outcome !== after.outcome;
  phase5Rows.push({
    key: before.key,
    compileKey: before.compileKey,
    before: before.outcome,
    after: after?.outcome ?? '(missing)',
    changed,
    cause: changed
      ? after
        ? 'outcome moved after wiring focus-returns-to-invoker into dialog-focus-management'
        : 'row missing from after run'
      : 'unchanged',
  });
}

// Calibration: join on testcase id
const calById = new Map(calAfter.map((r) => [r.id, r]));
const calRows = [];
let calChanged = 0;
for (const before of calBefore) {
  const after = calById.get(before.id);
  const beforeV = before.verdict;
  const afterV = after?.verdict;
  const changed = beforeV !== afterV;
  if (changed) calChanged += 1;
  if (changed) {
    calRows.push({
      id: before.id,
      ruleId: before.ruleId,
      expected: before.expected,
      before: beforeV,
      after: afterV ?? '(missing)',
      cause:
        before.expected === 'failed' && afterV === 'PASS'
          ? 'NEW FALSE-PASS — STOP'
          : 'verdict moved after focus-return wiring',
    });
  }
}

const falsePassBefore = calBeforeSum.falsePass.length;
const falsePassAfter = calAfterSum.falsePass.length;

const report = {
  branch: 'fix/focus-return-gap',
  title: 'Focus-return gap re-measure',
  standingHashes,
  afterHashes: Object.fromEntries(Object.entries(next).map(([k, p]) => [k, sha256(p)])),
  standingUntouched: Object.entries(standing).every(([k, p]) => sha256(p) === standingHashes[k]),
  calibration: {
    before: {
      falsePass: falsePassBefore,
      correctlyFailed: calBeforeSum.correctlyFailed.length,
      failedDenom: calBeforeSum.failed.length,
      falseFail: calBeforeSum.falseFail.length,
      correctlyPassed: calBeforeSum.correctlyPassed.length,
    },
    after: {
      falsePass: falsePassAfter,
      correctlyFailed: calAfterSum.correctlyFailed.length,
      failedDenom: calAfterSum.failed.length,
      falseFail: calAfterSum.falseFail.length,
      correctlyPassed: calAfterSum.correctlyPassed.length,
    },
    changedRows: calRows,
    changedCount: calChanged,
  },
  phase2: {
    before: phase2Bag(p2Before),
    after: phase2Bag(p2After),
    rows: phase2Rows,
  },
  phase5Fallback: {
    before: phase5Bag(p5Before),
    after: phase5Bag(p5After),
    rows: phase5Rows,
  },
};

writeFileSync(join(HERE, 'comparison.json'), JSON.stringify(report, null, 2));

// Human table
const lines = [];
lines.push('# Focus-return gap re-measure comparison');
lines.push('');
lines.push(`Branch: ${report.branch}`);
lines.push(`Standing baselines untouched: ${report.standingUntouched}`);
lines.push('');
lines.push('## Calibration');
lines.push('');
lines.push(
  `False-PASS: ${falsePassBefore}/${calBeforeSum.failed.length} → ${falsePassAfter}/${calAfterSum.failed.length}`,
);
lines.push(
  `Correctly FAILed: ${calBeforeSum.correctlyFailed.length} → ${calAfterSum.correctlyFailed.length}`,
);
lines.push(`Changed rows: ${calChanged}`);
lines.push('');
if (calRows.length) {
  lines.push('| id | rule | expected | before | after | cause |');
  lines.push('|---|---|---|---|---|---|');
  for (const r of calRows) {
    lines.push(`| ${r.id} | ${r.ruleId} | ${r.expected} | ${r.before} | ${r.after} | ${r.cause} |`);
  }
} else {
  lines.push('No calibration verdicts moved.');
}
lines.push('');
lines.push('## Phase 2');
lines.push('');
lines.push(`Before: ${JSON.stringify(report.phase2.before)}`);
lines.push(`After:  ${JSON.stringify(report.phase2.after)}`);
lines.push('');
lines.push('| key | compileKey | before | after | cause |');
lines.push('|---|---|---|---|---|');
for (const r of phase2Rows) {
  lines.push(`| ${r.key} | ${r.compileKey} | ${r.before} | ${r.after} | ${r.cause} |`);
}
lines.push('');
lines.push('## Phase5 fallback');
lines.push('');
lines.push(`Before: ${JSON.stringify(report.phase5Fallback.before)}`);
lines.push(`After:  ${JSON.stringify(report.phase5Fallback.after)}`);
lines.push('');
lines.push('| key | compileKey | before | after | cause |');
lines.push('|---|---|---|---|---|');
for (const r of phase5Rows) {
  lines.push(`| ${r.key} | ${r.compileKey} | ${r.before} | ${r.after} | ${r.cause} |`);
}

writeFileSync(join(HERE, 'COMPARISON.md'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
console.log('\nwrote comparison.json and COMPARISON.md');

if (falsePassAfter > 0) {
  console.error(`\nSTOP: false-PASS count is ${falsePassAfter} (must be 0)`);
  process.exit(2);
}
