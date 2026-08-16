/**
 * Wilson score interval for a binomial proportion, and small distribution helpers.
 *
 * Pure math. No model. `--self-test` proves the instrument before any live draw.
 *
 *   node eval/variance/wilson.mjs --self-test
 */
import { fileURLToPath } from 'node:url';

/** Two-sided z for 95% coverage (normal approx). Named so the constant is arguable. */
export const Z_95 = 1.959963984540054;

/**
 * Wilson score interval for x successes in n trials.
 * @param {number} x
 * @param {number} n
 * @param {number} [z=Z_95]
 * @returns {{ n: number, x: number, pHat: number, low: number, high: number, z: number } | null}
 */
export function wilsonInterval(x, n, z = Z_95) {
  if (!Number.isInteger(n) || n < 0 || !Number.isInteger(x) || x < 0 || x > n) {
    throw new Error(`wilsonInterval: need 0 ≤ x ≤ n integers, got x=${x} n=${n}`);
  }
  if (n === 0) return null;
  const p = x / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
  return {
    n,
    x,
    pHat: p,
    low: Math.max(0, centre - margin),
    high: Math.min(1, centre + margin),
    z,
  };
}

/** @param {readonly number[]} xs */
export function median(xs) {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

/** @param {readonly number[]} xs */
export function percentile(xs, p) {
  if (xs.length === 0) return null;
  if (p < 0 || p > 1) throw new Error(`percentile p must be in [0,1], got ${p}`);
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 1) return s[0];
  const idx = (s.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return s[lo];
  const w = idx - lo;
  return s[lo] * (1 - w) + s[hi] * w;
}

/**
 * Wall-clock distribution: median and spread (p10 / p90), never a single number.
 * @param {readonly number[]} ms
 */
export function wallClockDistribution(ms) {
  if (ms.length === 0) {
    return { n: 0, medianMs: null, p10Ms: null, p90Ms: null, minMs: null, maxMs: null };
  }
  return {
    n: ms.length,
    medianMs: median(ms),
    p10Ms: percentile(ms, 0.1),
    p90Ms: percentile(ms, 0.9),
    minMs: Math.min(...ms),
    maxMs: Math.max(...ms),
  };
}

/**
 * McNemar discordant-pair count needed for a two-sided test at alpha, given OR.
 * Reference formula used by PHASE3 §8 / CURSOR-TASK: OR=4 ≈ 20 discordant pairs.
 *
 * Approx: n_d ≈ (z_{α/2} + z_{1-β})² · ((OR+1)/(OR-1))²
 * (Connor-style normal approximation for the discordant table).
 *
 * @param {{ or?: number, alpha?: number, power?: number }} [opts]
 */
export function mcnemarDiscordantFloor(opts = {}) {
  const or = opts.or ?? 4;
  const power = opts.power ?? 0.8;
  const zA = Z_95; // two-sided 0.05
  const zB = power === 0.8 ? 0.8416212335729143 : Z_95;
  const num = (zA + zB) ** 2;
  const ratio = (or + 1) / (or - 1);
  return Math.ceil(num * ratio * ratio);
}

/**
 * Given observed success rate p at sample size k, how large would k need to be
 * for the Wilson half-width to fall at or below `maxHalfWidth`.
 * Brute search: the closed form is messy and this is a planning number.
 *
 * @param {number} pHat observed proportion in [0,1]
 * @param {number} maxHalfWidth
 * @param {number} [z=Z_95]
 */
export function kForWilsonHalfWidth(pHat, maxHalfWidth, z = Z_95) {
  if (maxHalfWidth <= 0 || maxHalfWidth >= 0.5) {
    throw new Error(`maxHalfWidth must be in (0, 0.5), got ${maxHalfWidth}`);
  }
  const p = Math.min(1, Math.max(0, pHat));
  for (let n = 1; n <= 10_000; n++) {
    const x = Math.round(p * n);
    const w = wilsonInterval(x, n, z);
    if (w && (w.high - w.low) / 2 <= maxHalfWidth) return n;
  }
  return null;
}

function assertClose(actual, expected, eps, label) {
  if (Math.abs(actual - expected) > eps) {
    throw new Error(`${label}: expected ${expected}, got ${actual}`);
  }
}

function selfTest() {
  // Classic check: 9/10 → roughly [0.60, 0.98] (PHASE3 §8).
  const nineOfTen = wilsonInterval(9, 10);
  assertClose(nineOfTen.pHat, 0.9, 1e-12, '9/10 pHat');
  assertClose(nineOfTen.low, 0.59584, 5e-3, '9/10 low');
  assertClose(nineOfTen.high, 0.98214, 5e-3, '9/10 high');

  const tenOfTen = wilsonInterval(10, 10);
  assertClose(tenOfTen.low, 0.72247, 5e-3, '10/10 low');
  assertClose(tenOfTen.high, 1.0, 1e-12, '10/10 high');

  const zeroOfTen = wilsonInterval(0, 10);
  assertClose(zeroOfTen.low, 0.0, 1e-12, '0/10 low');
  assertClose(zeroOfTen.high, 0.27753, 5e-3, '0/10 high');

  if (wilsonInterval(0, 0) !== null) throw new Error('n=0 must return null');

  const dist = wallClockDistribution([100, 200, 300, 400, 500]);
  assertClose(dist.medianMs, 300, 1e-9, 'median');
  assertClose(dist.p10Ms, 140, 1, 'p10');
  assertClose(dist.p90Ms, 460, 1, 'p90');

  const floor = mcnemarDiscordantFloor({ or: 4 });
  // Task cites "~20"; this approx lands near there.
  if (floor < 15 || floor > 30) {
    throw new Error(`McNemar OR=4 floor expected ~20, got ${floor}`);
  }

  const k = kForWilsonHalfWidth(0.9, 0.15);
  if (k === null || k < 10) throw new Error(`kForWilsonHalfWidth(0.9, 0.15) unexpected: ${k}`);

  console.log('wilson.mjs self-test: ok');
  console.log(`  9/10 Wilson 95%: [${nineOfTen.low.toFixed(4)}, ${nineOfTen.high.toFixed(4)}]`);
  console.log(`  McNemar OR=4 discordant floor: ${floor}`);
  console.log(`  k for half-width ≤ 0.15 at p=0.9: ${k}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--self-test')) selfTest();
}
