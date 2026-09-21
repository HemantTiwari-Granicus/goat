import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, openSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [repoArg, outArg] = process.argv.slice(2);
if (!repoArg || !outArg) throw new Error('usage: node run-instruments.mjs <repo> <output-directory>');
const repo = resolve(repoArg);
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const instruments = [
  ['phase2', 'eval/phase2/run.mjs', 'eval/phase2/results.json'],
  ['phase5', 'eval/phase5/run.mjs', 'eval/phase5/results.json'],
  ['phase4', 'eval/phase4/verify-transforms.mjs', 'eval/phase4/results.json'],
  ['act', 'packages/a11y-verify/scripts/calibrate-full.mjs', 'packages/act-corpus/data/derived/calibration-full.json'],
];
const outcomes = [];
for (const [name, script, generated] of instruments) {
  const file = join(repo, generated);
  const original = existsSync(file) ? readFileSync(file) : undefined;
  const log = openSync(join(out, `${name}.log`), 'w');
  const started = Date.now();
  try {
    const exit = await new Promise((resolveExit, reject) => {
      const child = spawn(process.execPath, [script], { cwd: repo, stdio: ['ignore', log, log],
        env: { ...process.env, RUN_CURSOR_INTEGRATION: '', WCAG_PROVIDER: '' } });
      child.once('error', reject);
      child.once('exit', (code, signal) => resolveExit({ code, signal }));
    });
    if (existsSync(file)) writeFileSync(join(out, `${name}.json`), readFileSync(file));
    outcomes.push({ name, script, ...exit, elapsedMs: Date.now() - started });
    console.log(JSON.stringify(outcomes.at(-1)));
  } finally {
    closeSync(log);
    if (original !== undefined) writeFileSync(file, original);
    writeFileSync(join(out, 'executions.json'), JSON.stringify(outcomes, null, 2) + '\n');
  }
}
