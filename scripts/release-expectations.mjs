/**
 * Reviewed release expectations.  These deliberately read immutable retained
 * evidence, never the instrument's normal results.json.  Hash pinning turns a
 * changed evidence transcript into a review event instead of silently moving
 * the release bar.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = 'docs/history/evidence/2026-09-17-fresh-mosaic/preflight/instruments-current';

function frozen(relativePath, sha256) {
  const bytes = readFileSync(join(ROOT, relativePath));
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== sha256) throw new Error(`reviewed release evidence changed: ${relativePath}`);
  return bytes.toString('utf8');
}

/** A parser may change independently of the frozen bytes; pin its result too. */
function assertFrozenContract(instrument, cases, count, outcomes) {
  if (cases.length !== count) throw new Error(`${instrument} reviewed case count changed: ${cases.length} !== ${count}`);
  if (new Set(cases.map(item => item.id)).size !== cases.length) throw new Error(`${instrument} reviewed identities are duplicate`);
  const actual = {};
  for (const item of cases) actual[item.outcome] = (actual[item.outcome] ?? 0) + 1;
  if (JSON.stringify(Object.keys(actual).sort().map(key => [key, actual[key]])) !== JSON.stringify(Object.keys(outcomes).sort().map(key => [key, outcomes[key]]))) {
    throw new Error(`${instrument} reviewed outcome distribution changed`);
  }
  return cases;
}

const PHASE2_KEYS = new Map([
  ['DMSMVR-4569', 'act:97a4e1'],
  ['DMSMVR-4913', 'act:97a4e1'],
  ['DMSMVR-4209', 'pattern:generic-wrapper-has-no-aria-label'],
  ['DMSMVR-4196', 'pattern:bypass-block-skip-link'],
  ['DMSMVR-4195', 'pattern:focus-moves-into-region-on-open'],
  ['DMSMVR-5055', 'pattern:composite-arrow-traversal'],
  ['DMSMVR-5110', 'pattern:composite-arrow-traversal'],
  ['DMSMVR-5192', 'pattern:composite-arrow-boundary'],
  ['DMSMVR-5071', 'pattern:pointer-activation-reaches-target'],
  ['DMSMVR-4584', 'pattern:dialog-focus-management'],
]);

function phase2() {
  // This log was retained at the same preflight as the other three snapshots;
  // it states the reviewed 7 solved / 1 fix-refused / 2 refused contract.
  const text = frozen(`${EVIDENCE}/phase2.txt`, '3a2347764442003e4127e4e4d292a732cba09314d85491c7f6f44e42b1269661');
  const cases = [];
  for (const line of text.split('\n')) {
    const match = line.match(/^(DMSMVR-\d+)\s+\S+\s+(?:FAIL)\s+(?:PASS|-)\s+([A-Z-]+)\s+/);
    if (!match) continue;
    const compileKey = PHASE2_KEYS.get(match[1]);
    if (!compileKey) throw new Error(`unreviewed Phase 2 identity ${match[1]}`);
    cases.push({ id: `${match[1]}:${compileKey}`, outcome: match[2], required: true, measured: true, falsePass: false });
  }
  return { instrument: 'phase2', cases: assertFrozenContract('phase2', cases, 10, { SOLVED: 7, 'FIX-REFUSED': 1, REFUSED: 2 }), source: `${EVIDENCE}/phase2.txt` };
}

function calibration() {
  const cases = JSON.parse(frozen(
    `${EVIDENCE}/calibration-full.fresh-generated.json`,
    'b090e7942a90063c6a30dede90e3ced5c338d53a8b1a5e04c13021d5ff48fc92',
  ));
  const expected = cases.map((result) => ({
    id: `${result.ruleId}:${result.id}`,
    outcome: `${result.expected}:${result.verdict}`,
    required: true,
    measured: result.verdict !== 'ERROR' && result.verdict !== 'REFUSED',
    falsePass: result.expected === 'failed' && result.verdict === 'PASS',
  }));
  return {
    instrument: 'calibrate-full',
    source: `${EVIDENCE}/calibration-full.fresh-generated.json`,
    cases: assertFrozenContract('calibrate-full', expected, 319, { 'passed:FAIL': 9, 'passed:PASS': 98, 'inapplicable:FAIL': 20, 'failed:FAIL': 92, 'inapplicable:INCONCLUSIVE': 52, 'inapplicable:PASS': 18, 'failed:INCONCLUSIVE': 14, 'passed:INCONCLUSIVE': 16 }),
  };
}

function phase4() {
  const text = frozen(`${EVIDENCE}/phase4.txt`, '61c874777d1295317a8aed0e0852d5b64b145c3c3bef1331e53215757c8c4ca1');
  const calibrationCases = JSON.parse(frozen(
    `${EVIDENCE}/calibration-full.fresh-generated.json`,
    'b090e7942a90063c6a30dede90e3ced5c338d53a8b1a5e04c13021d5ff48fc92',
  ));
  let codemod;
  const cases = [];
  for (const line of text.split('\n')) {
    const heading = line.match(/^([a-z][a-z-]+)\s+—\s+ACT /);
    if (heading) codemod = heading[1];
    const row = line.match(/^\s+([a-f0-9]{12})\s+(FAIL|INCONCLUSIVE)\s+(PASS|INCONCLUSIVE|-)\s+([A-Z-]+)/);
    if (!row) continue;
    if (!codemod) throw new Error(`Phase 4 case without transform: ${line}`);
    const matches = calibrationCases.filter((entry) => entry.id.startsWith(row[1]));
    if (matches.length !== 1) throw new Error(`ambiguous frozen Phase 4 id ${row[1]}`);
    cases.push({ id: `${codemod}:${matches[0].id}`, outcome: row[4], required: true, measured: true, falsePass: false });
  }
  return { instrument: 'phase4', cases: assertFrozenContract('phase4', cases, 48, { FIXED: 26, 'ORACLE-ABSTAINS': 10, 'FIXED-RULE-INAPPLICABLE': 8, 'CORRECTLY-REFUSED': 4 }), source: `${EVIDENCE}/phase4.txt` };
}

function phase5() {
  const cases = JSON.parse(frozen(
    `${EVIDENCE}/phase5-results.fresh-generated.json`,
    '00a365b07ee335cc88cfe2647de1834acc03f5ebc15b4ef7a70a1db964df13ec',
  ));
  const expected = cases.map((result) => ({
    id: `${result.key}:${result.specId}`,
    outcome: result.outcome,
    required: true,
    // REGRESSION-NOT-MEASURED is a reviewed, executed conservative refusal:
    // six comparison identities were ambiguous. It is not a missing process
    // result, and is separately pinned as this exact outcome.
    measured: true,
    falsePass: false,
  }));
  return {
    instrument: 'phase5',
    source: `${EVIDENCE}/phase5-results.fresh-generated.json`,
    cases: assertFrozenContract('phase5', expected, 10, { 'PR-READY': 6, 'FIX-REFUSED': 3, 'REGRESSION-NOT-MEASURED': 1 }),
  };
}

function browserRegressions() {
  const source = 'eval/mosaic/replay-release-expectations.json';
  const cases = JSON.parse(frozen(source, 'cae870314fad5c379146142cd81127aa7a01a00ef47778efc8c483b20471e3fa'));
  if (cases.instrument !== 'browser-regressions' || !Array.isArray(cases.cases)) throw new Error('malformed reviewed browser regression expectation');
  return {
    instrument: cases.instrument,
    source,
    cases: assertFrozenContract('browser-regressions', cases.cases.map((result) => ({
      id: result.id,
      outcome: 'PASS',
      required: true,
      measured: true,
      falsePass: false,
      details: { file: result.file, title: result.title, expectedCount: result.count },
    })), 12, { PASS: 12 }),
  };
}

export function reviewedExpectations(instrument) {
  const expectation = ({ phase2, phase4, phase5, 'calibrate-full': calibration, 'browser-regressions': browserRegressions })[instrument];
  if (!expectation) throw new Error(`no reviewed expectation for ${instrument}`);
  const result = expectation();
  if (!result.cases.length) throw new Error(`empty reviewed expectation for ${instrument}`);
  return result;
}
