/**
 * Download the shared assets ACT test cases reference.
 *
 * Cases load absolute paths like `/test-assets/focusable-no-keyboard-trap/keyboard.js`.
 * Under `file://` those silently 404, so the very behaviour under test — the trap
 * script, the focus stylesheet — never loads and the page is measured in a state
 * the corpus never intended. 20% of the compiled cases are affected, in both
 * directions, which makes the calibration number meaningless without this.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const corpus = join(here, '../../act-corpus/data');
const casesDir = join(corpus, 'cases');
const assetsRoot = join(corpus, 'test-assets');

const refs = new Set();
for (const file of readdirSync(casesDir)) {
  const html = readFileSync(join(casesDir, file), 'utf8');
  for (const m of html.matchAll(/["'(](\/test-assets\/[^"')\s>]+)/g)) refs.add(m[1]);
}
console.log(`distinct assets referenced: ${refs.size}`);

let ok = 0;
let missing = 0;
const queue = [...refs];

async function one(path) {
  const dest = join(corpus, path.replace(/^\//, ''));
  if (existsSync(dest)) {
    ok++;
    return;
  }
  const url = `https://act-rules.github.io${path}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    ok++;
  } catch (err) {
    missing++;
    console.error(`  MISS ${path}: ${err.message}`);
  }
}

await Promise.all(
  Array.from({ length: 10 }, async () => {
    while (queue.length) await one(queue.shift());
  }),
);
console.log(`assets available: ${ok} · unavailable: ${missing}`);
console.log(`root: ${assetsRoot}`);
