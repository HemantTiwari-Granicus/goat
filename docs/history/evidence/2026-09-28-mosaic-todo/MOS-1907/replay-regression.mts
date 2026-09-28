import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareRegressionScans } from '../../../../../packages/a11y-verify/src/gates/regression.ts';

const dir = dirname(fileURLToPath(import.meta.url));
const read = (name: string) => JSON.parse(readFileSync(resolve(dir, name), 'utf8'));
const result = compareRegressionScans(read('base-regression-scan.json'), read('candidate-regression-scan.json'));
const ambiguities = result.newIncomplete.filter(f => f.reason === 'identity-ambiguous');
const summary = {
  measured: result.measured,
  regressed: result.regressed,
  newFindings: result.newFindings.length,
  identityAmbiguities: ambiguities.length,
  identityAmbiguitiesByRule: Object.fromEntries([...new Set(ambiguities.map(f => f.ruleId))]
    .map(rule => [rule, ambiguities.filter(f => f.ruleId === rule).length])),
  otherIncomplete: result.newIncomplete.filter(f => f.reason !== 'identity-ambiguous').length,
  baselineLimitations: result.baselineLimitations.length,
  granularity: result.granularity,
};
writeFileSync(resolve(dir, 'replay-regression-result.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(summary);
