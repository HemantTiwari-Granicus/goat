/** Estimates only. Never feed these numbers into provider-reported dollar telemetry. */
export function estimateCodexTokenCost(jsonl, pricing) {
  const totals = { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 };
  let completedTurns = 0;
  for (const line of jsonl.split('\n').filter(line => line.trim())) {
    const event = JSON.parse(line);
    if (event.type !== 'turn.completed') continue;
    const usage = event.usage;
    for (const field of ['input_tokens', 'cached_input_tokens', 'output_tokens']) {
      if (!Number.isSafeInteger(usage?.[field]) || usage[field] < 0) throw new Error(`Unmeasured or invalid ${field}`);
    }
    const writes = usage.cache_write_input_tokens ?? 0;
    if (!Number.isSafeInteger(writes) || writes < 0 || usage.cached_input_tokens + writes > usage.input_tokens) {
      throw new Error('Invalid cached/write token accounting');
    }
    // Codex input_tokens already includes cache reads/writes. Reasoning output
    // is part of output_tokens, so adding either detail again overcounts.
    totals.input += usage.input_tokens - usage.cached_input_tokens - writes;
    totals.cachedInput += usage.cached_input_tokens;
    totals.cacheWrite += writes;
    totals.output += usage.output_tokens;
    completedTurns++;
  }
  if (!completedTurns) throw new Error('No completed Codex turn: cost is unmeasured');
  const cost = rates => Object.entries(totals).reduce((sum, [name, count]) => {
    if (!Number.isFinite(rates?.[name]) || rates[name] < 0) throw new Error(`Missing rate for ${name}`);
    return sum + count * rates[name] / 1_000_000;
  }, 0);
  return {
    status: 'estimated', completedTurns, tokens: totals,
    shortContextUsd: cost(pricing.perMillion),
    conservativeLongContextUsd: cost(pricing.longContextPerMillion),
    model: pricing.model, pricingSource: pricing.source,
    basis: 'API list prices; assumes standard service. Aggregate usage cannot identify per-request context regime. Not a measured subscription charge.',
  };
}
