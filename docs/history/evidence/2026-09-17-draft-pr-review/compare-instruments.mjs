import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (arm, name) => JSON.parse(readFileSync(join(here, arm, `${name}.json`), 'utf8'));
const comparable = row => Object.fromEntries(['key', 'id', 'codemod', 'ruleId', 'outcome', 'baseline', 'fixed', 'before', 'after', 'expected', 'verdict', 'step', 'statuses']
  .filter(key => row[key] !== undefined).map(key => [key, row[key]]));
const comparison = ['phase2', 'phase5', 'phase4', 'act'].map(name => {
  const before = read('baseline', name).map(comparable);
  const after = read('candidate', name).map(comparable);
  const changed = [];
  const identity = row => JSON.stringify([row.codemod ?? row.ruleId ?? '', row.key ?? row.id]);
  for (const rows of [before, after]) {
    if (new Set(rows.map(identity)).size !== rows.length) throw new Error(`${name}: duplicate case identity`);
  }
  for (const key of new Set([...before, ...after].map(identity))) {
    const baseline = before.find(row => identity(row) === key);
    const candidate = after.find(row => identity(row) === key);
    if (JSON.stringify(baseline) !== JSON.stringify(candidate)) changed.push({ key, baseline, candidate });
  }
  return { name, baselineCases: before.length, candidateCases: after.length, changed };
});
writeFileSync(join(here, 'instrument-comparison.json'), JSON.stringify(comparison, null, 2) + '\n');
console.log(JSON.stringify(comparison, null, 2));
if (comparison.some(result => result.changed.length)) process.exitCode = 1;
