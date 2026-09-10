#!/usr/bin/env node
// Campaign-only diagnostic runner. It uses the production acceptance API and
// the same persisted three-run budget as scripts/fix-oracle.mjs, while keeping
// the complete arm/regression payload that the text CLI does not print.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  createDefaultDeps,
  parseCliArgs,
  runAcceptance,
} from '../../../../../../eval/mosaic/lib.mjs';
import {
  readSpent,
  writeSpent,
} from '../../../../../../scripts/fix-oracle.mjs';

const runDir = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const maxRuns = 3;
const spent = readSpent(runDir);
if (spent >= maxRuns) {
  throw new Error(`oracle run cap spent: ${spent} of ${maxRuns}`);
}

const attempt = spent + 1;
writeSpent(runDir, attempt);

const opts = parseCliArgs([
  '--target-repo',
  '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10',
  '--story',
  'components-form--validators',
  '--spec',
  join(process.cwd(), 'docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/spec.json'),
  '--baseline-ref',
  'd088069214f0b70e2fdd34b506132b81d180d401',
  '--port',
  '10021',
]);

const logs = [];
const deps = createDefaultDeps({
  log(message) {
    const line = String(message);
    logs.push(line);
    process.stderr.write(`${line}\n`);
  },
});

const startedAt = new Date().toISOString();
const result = await runAcceptance(opts, deps);
const completedAt = new Date().toISOString();
const payload = {
  schema: 'wcag.mosaic.raw-acceptance-diagnostic/v1',
  attempt,
  maxRuns,
  startedAt,
  completedAt,
  opts,
  result,
  logs,
};
const out = join(runDir, `oracle-${String(attempt).padStart(2, '0')}-raw.json`);
writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ attempt, code: result.code, message: result.message, out })}\n`);
process.exitCode = result.code;
