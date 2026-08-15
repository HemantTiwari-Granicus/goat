#!/usr/bin/env node
/**
 * ponytail: one-off calibration helper; not wired into CI — threshold lives in boilerplate.mjs.
 */
import { readFileSync } from 'node:fs';
import {
  BOILERPLATE_EXEMPLARS,
  BOILERPLATE_JACCARD_THRESHOLD,
  similarityToBoilerplate,
  tokenJaccard,
} from '../../scripts/brief/boilerplate.mjs';
import { parseSections } from '../../scripts/brief/lint.mjs';

const REAL_BRIEFS = [
  '/private/tmp/claude-502/-Users-Shared-sv-kubernetes/00145909-4c7d-4278-bc8b-6c9205e86a9a/scratchpad/briefs/C1-telemetry.md',
  '/private/tmp/claude-502/-Users-Shared-sv-kubernetes/00145909-4c7d-4278-bc8b-6c9205e86a9a/scratchpad/briefs/C5-brief-template.md',
  '/private/tmp/claude-502/-Users-Shared-sv-kubernetes/00145909-4c7d-4278-bc8b-6c9205e86a9a/scratchpad/briefs/C6-structured-outputs.md',
  '/private/tmp/claude-502/-Users-Shared-sv-kubernetes/00145909-4c7d-4278-bc8b-6c9205e86a9a/scratchpad/briefs/R1-root-sweep.md',
];

const VARIANTS = [
  {
    name: 'failureMode-exact',
    kind: 'failureMode',
    text: BOILERPLATE_EXEMPLARS.failureMode[0],
    expectBoilerplate: true,
  },
  {
    name: 'failureMode-one-word',
    kind: 'failureMode',
    text:
      'Name the specific way this can quietly pass while being wrong. A pin that passes because it measured nothing. State that an admitted gap beats a fake pass.',
    expectBoilerplate: true,
  },
  {
    name: 'whatNotToDo-exact',
    kind: 'whatNotToDo',
    text: BOILERPLATE_EXEMPLARS.whatNotToDo[0],
    expectBoilerplate: true,
  },
  {
    name: 'whatNotToDo-one-word',
    kind: 'whatNotToDo',
    text: 'Explicit. Include the files another job owns right now — name them explicitly.',
    expectBoilerplate: true,
  },
  {
    name: 'failureMode-bespoke-short',
    kind: 'failureMode',
    text:
      'If the counter never increments when assertions exist, every dashboard shows zero defects forever.',
    expectBoilerplate: false,
  },
];

function maxScore(text, kind) {
  return similarityToBoilerplate(text, BOILERPLATE_EXEMPLARS[kind]).bestScore;
}

console.log(`Threshold: ${BOILERPLATE_JACCARD_THRESHOLD}\n`);

console.log('Real briefs (must stay below threshold):');
let realMax = 0;
for (const path of REAL_BRIEFS) {
  const sections = parseSections(readFileSync(path, 'utf8'));
  const fm = sections.get('## The failure mode I am most worried about') ?? '';
  const wnt = sections.get('## What NOT to do') ?? '';
  const fmScore = maxScore(fm, 'failureMode');
  const wntScore = maxScore(wnt, 'whatNotToDo');
  realMax = Math.max(realMax, fmScore, wntScore);
  console.log(`  ${path.split('/').pop()}: failureMode=${fmScore.toFixed(3)} whatNotToDo=${wntScore.toFixed(3)}`);
}
console.log(`  realMax=${realMax.toFixed(3)}\n`);

console.log('Synthetic variants:');
let caught = 0;
for (const variant of VARIANTS) {
  const { boilerplate, bestScore } = similarityToBoilerplate(
    variant.text,
    BOILERPLATE_EXEMPLARS[variant.kind],
  );
  const ok = boilerplate === variant.expectBoilerplate;
  if (ok && variant.expectBoilerplate) caught += 1;
  console.log(
    `  ${variant.name}: score=${bestScore.toFixed(3)} boilerplate=${boilerplate} expect=${variant.expectBoilerplate} ${ok ? 'OK' : 'MISS'}`,
  );
}
console.log(`\nCaught ${caught} of ${VARIANTS.filter((v) => v.expectBoilerplate).length} boilerplate variants`);
