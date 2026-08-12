/**
 * Download the ACT test-case HTML files so calibration runs offline.
 *
 * A calibration that fetches over the network is not reproducible, and the
 * corpus is the pin for every verifier-version comparison (ARCHITECTURE §8).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const corpus = join(here, '../../act-corpus/data');
const outDir = join(corpus, 'cases');
mkdirSync(outDir, { recursive: true });

const { testcases } = JSON.parse(readFileSync(join(corpus, 'raw/testcases.json'), 'utf8'));
console.log(`cases: ${testcases.length}`);

const CONCURRENCY = 12;
let done = 0;
let fetched = 0;
let failed = 0;

async function one(tc) {
  const dest = join(outDir, `${tc.testcaseId}.html`);
  if (existsSync(dest)) {
    done++;
    return;
  }
  try {
    const res = await fetch(tc.url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    writeFileSync(dest, await res.text());
    fetched++;
  } catch (err) {
    failed++;
    console.error(`FAIL ${tc.testcaseId} ${tc.url}: ${err.message}`);
  }
  done++;
  if (done % 100 === 0) console.log(`  ${done}/${testcases.length}`);
}

const queue = [...testcases];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) await one(queue.shift());
  }),
);

console.log(`done: ${done} | newly fetched: ${fetched} | failed: ${failed}`);
