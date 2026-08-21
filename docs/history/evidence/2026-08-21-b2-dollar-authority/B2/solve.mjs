import { readFileSync, readdirSync } from 'node:fs';
const DIR = new URL('./', import.meta.url);

const runs = readdirSync(DIR).filter(n => n.endsWith('.json') && !n.startsWith('cap-')).sort().map(f => {
  const t = readFileSync(new URL(f, DIR), 'utf8').trim();
  return { tag: f.replace(/\.json$/, ''), e: JSON.parse(t) };
});

// Collect per-model observations: (in, out, read, write) -> costUSD.
const byModel = new Map();
for (const { tag, e } of runs) {
  for (const [model, v] of Object.entries(e.modelUsage)) {
    if (!byModel.has(model)) byModel.set(model, []);
    byModel.get(model).push({
      tag, in: v.inputTokens, out: v.outputTokens,
      read: v.cacheReadInputTokens, write: v.cacheCreationInputTokens, cost: v.costUSD,
    });
  }
}

console.log('## Solve for the cache rates, taking input/output rates as given\n');
console.log('For each model, pick two observations that differ in (read, write) and solve the 2x2.');
console.log('If the fitted rates land on round multiples of the input rate, the schedule is identified.\n');

for (const [model, obs] of byModel) {
  // Published input/output rates to test as the "given".
  const candidates = model.startsWith('claude-sonnet')
    ? [['list', 3.0, 15.0], ['intro', 2.0, 10.0]]
    : [['list', 1.0, 5.0]];

  for (const [label, inRate, outRate] of candidates) {
    // Residual after charging input+output at the given rates -> must be read+write spend.
    const rows = obs.map(o => ({
      ...o,
      residual: o.cost - (o.in * inRate + o.out * outRate) * 1e-6,
    }));
    // Find a pair with an invertible 2x2 [read, write].
    let solved = null;
    for (let i = 0; i < rows.length && !solved; i++) {
      for (let j = i + 1; j < rows.length && !solved; j++) {
        const a = rows[i], b = rows[j];
        const det = a.read * b.write - a.write * b.read;
        if (Math.abs(det) < 1e-6) continue;
        const readRate = (a.residual * b.write - a.write * b.residual) / det * 1e6;
        const writeRate = (a.read * b.residual - a.residual * b.read) / det * 1e6;
        solved = { pair: [a.tag, b.tag], readRate, writeRate };
      }
    }
    console.log(`-- ${model}  (assuming ${label}: input $${inRate}/M, output $${outRate}/M)`);
    if (!solved) {
      // Single-unknown case: only writes present.
      const withWrite = rows.filter(r => r.write > 0 && r.read === 0);
      if (withWrite.length) {
        for (const r of withWrite) {
          const wr = r.residual / r.write * 1e6;
          console.log(`   ${r.tag}: write rate = $${wr.toFixed(4)}/M = ${(wr / inRate).toFixed(4)}x input`);
        }
      }
      const noCache = rows.filter(r => r.write === 0 && r.read === 0);
      for (const r of noCache) {
        console.log(`   ${r.tag}: no cache; residual = $${r.residual.toExponential(3)} (must be ~0) ${Math.abs(r.residual) < 5e-9 ? 'OK' : 'MISMATCH'}`);
      }
      console.log('');
      continue;
    }
    const { pair, readRate, writeRate } = solved;
    console.log(`   from ${pair.join(' + ')}:`);
    console.log(`     cache READ  = $${readRate.toFixed(4)}/M = ${(readRate / inRate).toFixed(4)}x input`);
    console.log(`     cache WRITE = $${writeRate.toFixed(4)}/M = ${(writeRate / inRate).toFixed(4)}x input`);
    // Cross-check the fitted rates against every observation for this model.
    let worst = 0;
    for (const r of rows) {
      const pred = (r.in * inRate + r.out * outRate + r.read * readRate + r.write * writeRate) * 1e-6;
      worst = Math.max(worst, Math.abs(pred - r.cost));
    }
    console.log(`     max residual across all ${rows.length} observation(s): $${worst.toExponential(3)} ${worst < 5e-9 ? '-> FITS' : '-> DOES NOT FIT'}`);
    console.log('');
  }
}

console.log('## The auxiliary model call — what `usage` cannot see\n');
console.log('tag                | --model asked for            | models actually billed | auxiliary haiku in/out');
console.log('-------------------|------------------------------|------------------------|-----------------------');
for (const { tag, e } of runs) {
  const asked = tag.startsWith('sonnet') ? 'claude-sonnet-5' : 'claude-haiku-4-5-20251001';
  const main = e.usage;
  const models = Object.keys(e.modelUsage);
  // The auxiliary spend = modelUsage minus what `usage` (the main turn) reports.
  let auxIn = 0, auxOut = 0;
  for (const [m, v] of Object.entries(e.modelUsage)) {
    if (m === asked) { auxIn += v.inputTokens - main.input_tokens; auxOut += v.outputTokens - main.output_tokens; }
    else { auxIn += v.inputTokens; auxOut += v.outputTokens; }
  }
  console.log(`${tag.padEnd(18)} | ${asked.padEnd(28)} | ${String(models.length).padEnd(22)} | ${auxIn} in / ${auxOut} out`);
}

console.log('\n## Prompt size vs auxiliary spend\n');
console.log('small prompt = 41 chars, large prompt = 40,285 chars.');
