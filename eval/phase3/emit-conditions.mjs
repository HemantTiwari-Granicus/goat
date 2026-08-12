/**
 * Materialise the two measurement conditions as ticket directories.
 *
 * `strip.mjs` owns the contamination rules and `packages/inference` is
 * deliberately condition-agnostic (it records the label and never interprets
 * it), so something has to write the two corpora to disk. This is that seam,
 * and it is the only place the two halves meet.
 *
 *   node eval/phase3/emit-conditions.mjs [--out <dir>]
 *
 * Writes <dir>/full/<KEY>.json and <dir>/prose/<KEY>.json, each
 * `{ key, summary, description }` — the shape the inference runner reads.
 */
import { writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conditionText } from './strip.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TICKETS = join(HERE, '../phase1/tickets');

const args = process.argv.slice(2);
const outArg = args.find((a) => a.startsWith('--out='));
const OUT = outArg ? resolve(outArg.split('=').slice(1).join('=')) : join(HERE, '.conditions');

const keys = readdirSync(TICKETS)
  .filter((n) => n.endsWith('.json'))
  .map((n) => n.replace(/\.json$/, ''))
  .sort();

for (const condition of ['full', 'prose']) {
  const dir = join(OUT, condition);
  mkdirSync(dir, { recursive: true });
  for (const key of keys) {
    const t = conditionText(key, condition);
    writeFileSync(
      join(dir, `${key}.json`),
      JSON.stringify({ key: t.key, summary: t.summary, description: t.description }, null, 2),
    );
  }
  console.log(`${condition}: ${keys.length} tickets → ${dir}`);
}

// The invariant worth stating out loud: for the five tickets no rule touches,
// the two conditions must be byte-identical. If that ever stops being true a
// stripper bug is silently rewriting raw prose, and every `prose` number moves
// for a reason nobody would look for.
let identical = 0;
for (const key of keys) {
  if (conditionText(key, 'full').description === conditionText(key, 'prose').description) identical++;
}
console.log(`\n${identical} of ${keys.length} tickets are identical across conditions.`);
console.log('The contamination contrast is measured on the other ' + (keys.length - identical) + '.');
