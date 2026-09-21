import { expect, test } from 'vitest';
import { estimateCodexTokenCost } from '../token-cost.mjs';
const pricing = {
  model: 'example', source: 'https://example.com/prices',
  perMillion: { input: 1, cachedInput: 0.1, cacheWrite: 1.25, output: 5 },
  longContextPerMillion: { input: 2, cachedInput: 0.2, cacheWrite: 2.5, output: 7.5 },
};
const line = usage => JSON.stringify({ type: 'turn.completed', usage });
test('counts cached input once and does not add reasoning output twice', () => {
  const result = estimateCodexTokenCost(line({ input_tokens: 1000, cached_input_tokens: 600, cache_write_input_tokens: 100, output_tokens: 100, reasoning_output_tokens: 80 }), pricing);
  expect(result.tokens).toEqual({ input: 300, cachedInput: 600, cacheWrite: 100, output: 100 });
  expect(result.shortContextUsd).toBe(0.000985);
  expect(result.status).toBe('estimated');
});
test('sums completed turns and ignores unrelated events', () => {
  const usage = { input_tokens: 1000, cached_input_tokens: 500, output_tokens: 100 };
  const result = estimateCodexTokenCost('{}\n' + line(usage) + '\n' + line(usage), pricing);
  expect(result.completedTurns).toBe(2);
  expect(result.tokens.input).toBe(1000);
});
test('missing and impossible usage cannot become a zero-dollar success', () => {
  for (const input of ['', '{}', line({ input_tokens: 0 }), line({ input_tokens: 1, cached_input_tokens: 2, output_tokens: 0 })]) {
    expect(() => estimateCodexTokenCost(input, pricing)).toThrow();
  }
});
