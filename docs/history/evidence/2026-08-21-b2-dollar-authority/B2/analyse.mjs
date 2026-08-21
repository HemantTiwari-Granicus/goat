import { readFileSync, readdirSync } from 'node:fs';
const DIR = new URL('./', import.meta.url);
const M = 1e-6;

// List prices per million, checked 2026-08-21 (plan §4). Cache-read = 0.1x input.
// 5-minute cache write = 1.25x input. 1-hour cache write = 2x input.
const LIST = {
  'claude-haiku-4-5-20251001': { in: 1.00, out: 5.00 },
  'claude-haiku-4-5':          { in: 1.00, out: 5.00 },
  'claude-sonnet-5':           { in: 3.00, out: 15.00 },
  'claude-opus-5':             { in: 5.00, out: 25.00 },
};
const INTRO = { ...LIST, 'claude-sonnet-5': { in: 2.00, out: 10.00 } };

function price(schedule, model, u, writeMultiplier) {
  const p = schedule[model];
  if (!p) return null;
  return (
    u.inputTokens * p.in * M +
    u.outputTokens * p.out * M +
    u.cacheReadInputTokens * p.in * 0.1 * M +
    u.cacheCreationInputTokens * p.in * writeMultiplier * M
  );
}

const rows = [];
for (const f of readdirSync(DIR).filter((n) => n.endsWith('.json') && !n.startsWith('cap-')).sort()) {
  const text = readFileSync(new URL(f, DIR), 'utf8').trim();
  if (!text) { console.log(`${f}: EMPTY`); continue; }
  const e = JSON.parse(text);
  rows.push({ tag: f.replace(/\.json$/, ''), e });
}

console.log('## 1. usage vs modelUsage — the gap, per run\n');
console.log('tag                | usage sum | modelUsage sum | gap    | gap %  | models in modelUsage');
console.log('-------------------|-----------|----------------|--------|--------|---------------------');
for (const { tag, e } of rows) {
  const u = e.usage;
  const usageSum = u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;
  let muSum = 0;
  for (const v of Object.values(e.modelUsage)) {
    muSum += v.inputTokens + v.outputTokens + v.cacheReadInputTokens + v.cacheCreationInputTokens;
  }
  const gap = muSum - usageSum;
  const pct = ((gap / usageSum) * 100).toFixed(1);
  console.log(
    `${tag.padEnd(18)} | ${String(usageSum).padStart(9)} | ${String(muSum).padStart(14)} | ${String(gap).padStart(6)} | ${pct.padStart(5)}% | ${Object.keys(e.modelUsage).length} (${Object.keys(e.modelUsage).join(', ')})`,
  );
}

console.log('\n## 2. Does total_cost_usd equal the sum of modelUsage costUSD?\n');
for (const { tag, e } of rows) {
  const sum = Object.values(e.modelUsage).reduce((a, v) => a + v.costUSD, 0);
  const exact = Math.abs(sum - e.total_cost_usd) < 1e-12;
  console.log(`${tag.padEnd(18)} total_cost_usd=${e.total_cost_usd.toFixed(9)}  sum(costUSD)=${sum.toFixed(9)}  ${exact ? 'EXACT' : 'DIFFERS'}`);
}

console.log('\n## 3. Which price schedule reproduces each modelUsage costUSD?\n');
console.log('Candidates: LIST vs INTRO(sonnet), and cache-write multiplier 1.25x (5m) vs 2.0x (1h).\n');
for (const { tag, e } of rows) {
  console.log(`-- ${tag}`);
  for (const [model, v] of Object.entries(e.modelUsage)) {
    const attempts = [
      ['list,1.25x', price(LIST, model, v, 1.25)],
      ['list,2.0x',  price(LIST, model, v, 2.0)],
      ['intro,1.25x', price(INTRO, model, v, 1.25)],
      ['intro,2.0x',  price(INTRO, model, v, 2.0)],
    ].filter(([, x]) => x !== null);
    const hits = attempts.filter(([, x]) => Math.abs(x - v.costUSD) < 5e-9).map(([n]) => n);
    const detail = attempts.map(([n, x]) => `${n}=${x.toFixed(9)}`).join('  ');
    console.log(`   ${model.padEnd(28)} actual=${v.costUSD.toFixed(9)}  ${detail}`);
    console.log(`   ${''.padEnd(28)} -> reproduced by: ${hits.length ? hits.join(', ') : 'NONE'}`);
  }
}

console.log('\n## 4. Cache-entry lifetime actually written (usage.cache_creation)\n');
for (const { tag, e } of rows) {
  const c = e.usage.cache_creation ?? {};
  console.log(`${tag.padEnd(18)} 5m=${String(c.ephemeral_5m_input_tokens ?? 'n/a').padStart(6)}  1h=${String(c.ephemeral_1h_input_tokens ?? 'n/a').padStart(6)}  cache_read=${String(e.usage.cache_read_input_tokens).padStart(6)}`);
}

console.log('\n## 5. Disjointness (ADR 0005 §Why.4) — is any token in two counters?\n');
for (const { tag, e } of rows) {
  const u = e.usage;
  const it = u.usage_iterations ?? u.iterations ?? [];
  const itSum = it.reduce((a, i) => a + i.input_tokens + i.output_tokens + i.cache_read_input_tokens + i.cache_creation_input_tokens, 0);
  const topSum = u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;
  console.log(`${tag.padEnd(18)} in=${String(u.input_tokens).padStart(6)} read=${String(u.cache_read_input_tokens).padStart(6)} write=${String(u.cache_creation_input_tokens).padStart(6)} out=${String(u.output_tokens).padStart(4)} | iterations sum=${itSum} top-level sum=${topSum} ${itSum === topSum ? 'AGREE' : 'DISAGREE'}`);
}

console.log('\n## 6. Blended rate — dollars per million, on each token basis\n');
for (const { tag, e } of rows) {
  const u = e.usage;
  const usageSum = u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;
  let muSum = 0;
  for (const v of Object.values(e.modelUsage)) muSum += v.inputTokens + v.outputTokens + v.cacheReadInputTokens + v.cacheCreationInputTokens;
  console.log(`${tag.padEnd(18)} $/M on usage=${(e.total_cost_usd / usageSum * 1e6).toFixed(3)}   $/M on modelUsage=${(e.total_cost_usd / muSum * 1e6).toFixed(3)}`);
}
