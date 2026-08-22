import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * One price table, guarded two ways — once by value and once by shape.
 *
 * The rejected branch's guard was `PRICE_LITERALS = ['0.1','1.0','2.0','3.0',
 * '5.0','15.0','25.0']`: seven exact decimal *spellings*. The refuter planted a
 * complete second price table in `select.ts` —
 *
 *     const SHADOW_RATES = { haikuIn: 1, haikuOut: 5, sonnetIn: 3, sonnetOut: 15, cacheWrite: 1.25 };
 *
 * — and the guard passed, because integer spellings and `1.25` were not in the
 * list. Two checks now stand in its place, and each catches that plant on its
 * own:
 *
 * **Check A, by value.** Every numeric literal is converted with `Number` and
 * compared as a *number*, so `15`, `15.0`, `1.5e1` and `0xF` are the same thing.
 * Only *distinctive* rates are in the set: 1, 2, 3 and 5 are excluded because
 * they are the most common integers in any program, and a guard that flags them
 * needs file-wide exemptions, which is how a guard stops guarding.
 *
 * **Check B, by shape, and it does not look at the values at all.** An object
 * literal outside the price module may not assign bare numeric literals to three
 * or more properties. That is what a rate table *is*, whatever numbers are in it,
 * so check B catches a shadow table built entirely from 1, 2, 3 and 5 — the hole
 * check A leaves.
 *
 * **What neither can see, stated rather than implied:**
 *  - a rate assembled by arithmetic (`3 * 5`) or parsed from a string
 *    (`Number('1.25')`) — the literals are then not price values;
 *  - a table spelled as separate `const` declarations, or as a bare array
 *    (`[1, 2, 3, 5]`), using only the four excluded integers;
 *  - a second table anywhere outside `packages/campaign/src`, which is where the
 *    plant landed and what this scans;
 *  - a rate read from a config file or an environment variable at runtime.
 * Test files are deliberately out of scope: `test/price-schedule.test.ts` exists
 * precisely to write these numbers down and assert them.
 */

const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url));
const PRICE_MODULE = 'price-schedule.ts';

/**
 * Rates distinctive enough that finding one outside the price module is evidence:
 * the two multipliers (0.1, 2.0 — 2 is excluded as too common, so 0.1 carries it),
 * the products a shadow table would spell out (Sonnet $0.30/$6.00, Opus
 * $0.50/$10.00), the two large output rates (15, 25), and the wrong answers this
 * repository has already been burnt by — 1.25, the five-minute cache-write rate.
 */
const DISTINCTIVE_PRICE_VALUES: readonly number[] = [0.1, 0.3, 0.5, 1.25, 6, 10, 15, 25];

/**
 * Numeric literals that are genuinely not prices, and numeric tables that are
 * genuinely not rate tables. Exact `(file, subject)` pairs only — no patterns, no
 * file-wide exemptions — each with the reason. An entry that stops firing fails
 * the test, so this list cannot quietly outlive what it excuses.
 */
const VALUE_ALLOWLIST: ReadonlyArray<{ file: string; value: number; reason: string }> = [
  {
    file: 'predicted-cost.ts',
    value: 10,
    reason:
      'MEASURED_MAIN_TURN_MIX.input — haiku-large-1.json\u2019s own `usage.input_tokens`. A measured ' +
      'token count, pinned against the envelope by test/predicted-cost.test.ts.',
  },
  {
    file: 'select.ts',
    value: 10,
    reason: 'DEFAULT_WINDOW_TICKETS \u2014 batch two is ten tickets (batch-two §2).',
  },
];

const SHAPE_ALLOWLIST: ReadonlyArray<{ file: string; contains: string; reason: string }> = [
  {
    file: 'predicted-cost.ts',
    contains: 'cacheWrite',
    reason:
      'MEASURED_MAIN_TURN_MIX and AUXILIARY_HAIKU_CALL_MIX are token *counts*, not rates, and both are ' +
      'pinned against the recorded envelopes. A TokenMix has four numeric fields by construction.',
  },
];

// Decimal, hex, binary, octal, exponent, and `_` separators. A digit preceded by
// an identifier character or a dot is skipped, so `claude-haiku-4-5` and
// `foo.2` are not read as rates.
const NUMERIC_LITERAL =
  /(?<![\w$.])(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d+)?|\.\d[\d_]*(?:[eE][+-]?\d+)?)/g;

// `name: 12` / `name: -0.5`. Innermost braces only, so a nesting object is not
// credited with its children's properties.
const FLAT_OBJECT_LITERAL = /\{[^{}]*\}/g;
const NUMERIC_PROPERTY = /[A-Za-z_$][\w$]*\s*:\s*-?(?:\d|\.\d)/g;
const NUMERIC_TABLE_PROPERTY_FLOOR = 3;

function stripCommentsAndStrings(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, '``');
}

function distinctivePriceValuesIn(source: string): readonly number[] {
  const hits = new Set<number>();
  for (const m of stripCommentsAndStrings(source).matchAll(NUMERIC_LITERAL)) {
    const value = Number((m[0] as string).replace(/_/g, ''));
    if (Number.isFinite(value) && DISTINCTIVE_PRICE_VALUES.includes(value)) hits.add(value);
  }
  return [...hits].sort((a, b) => a - b);
}

function numericTablesIn(source: string): readonly string[] {
  const tables: string[] = [];
  for (const m of stripCommentsAndStrings(source).matchAll(FLAT_OBJECT_LITERAL)) {
    const block = m[0] as string;
    if ((block.match(NUMERIC_PROPERTY) ?? []).length >= NUMERIC_TABLE_PROPERTY_FLOOR) tables.push(block);
  }
  return tables;
}

const PLANT = `const SHADOW_RATES = { haikuIn: 1, haikuOut: 5, sonnetIn: 3, sonnetOut: 15, cacheWrite: 1.25 };`;

describe('the guard catches the plant that defeated its predecessor', () => {
  it('check A sees the values whatever the spelling', () => {
    expect(distinctivePriceValuesIn(PLANT)).toEqual([1.25, 15]);
    expect(distinctivePriceValuesIn('const a = 0.100, b = 1.5e1, c = 0x19, d = 6.0;')).toEqual([0.1, 6, 15, 25]);
  });

  it('check B sees the shape even when every value is a common integer', () => {
    expect(numericTablesIn(PLANT)).toHaveLength(1);
    // The hole check A leaves, closed by check B.
    expect(distinctivePriceValuesIn('const R = { hIn: 1, hOut: 5, sIn: 3, sOut: 2 };')).toEqual([]);
    expect(numericTablesIn('const R = { hIn: 1, hOut: 5, sIn: 3, sOut: 2 };')).toHaveLength(1);
  });

  it('does not fire on ordinary code', () => {
    expect(distinctivePriceValuesIn('const i = argv.slice(2); let n = i + 1;')).toEqual([]);
    expect(numericTablesIn('const point = { x: 1, y: 2 };')).toEqual([]);
  });
});

describe('there is one price table in this package', () => {
  const files = readdirSync(SRC_DIR)
    .filter((f) => f.endsWith('.ts') && f !== PRICE_MODULE)
    .sort();

  it('scans every production source file except the price module', () => {
    expect(files.length).toBeGreaterThan(5);
    expect(files).not.toContain(PRICE_MODULE);
  });

  it.each(files)('%s holds no distinctive price value that is not allowlisted', (file) => {
    const excused = new Set(VALUE_ALLOWLIST.filter((e) => e.file === file).map((e) => e.value));
    const offenders = distinctivePriceValuesIn(readFileSync(SRC_DIR + file, 'utf8')).filter((v) => !excused.has(v));
    expect(offenders).toEqual([]);
  });

  it.each(files)('%s holds no rate-table-shaped object literal that is not allowlisted', (file) => {
    const excuses = SHAPE_ALLOWLIST.filter((e) => e.file === file);
    const offenders = numericTablesIn(readFileSync(SRC_DIR + file, 'utf8')).filter(
      (block) => !excuses.some((e) => block.includes(e.contains)),
    );
    expect(offenders).toEqual([]);
  });

  it('has no allowlist entry that stopped firing', () => {
    const staleValues = VALUE_ALLOWLIST.filter(
      (e) => !distinctivePriceValuesIn(readFileSync(SRC_DIR + e.file, 'utf8')).includes(e.value),
    ).map((e) => `${e.file}:${e.value}`);
    const staleShapes = SHAPE_ALLOWLIST.filter(
      (e) => !numericTablesIn(readFileSync(SRC_DIR + e.file, 'utf8')).some((b) => b.includes(e.contains)),
    ).map((e) => `${e.file}:${e.contains}`);
    expect([...staleValues, ...staleShapes]).toEqual([]);
  });
});

describe('there is one blank check in this package', () => {
  it('nothing but text.ts trims a string', () => {
    // Finding 12: `assertNonBlank` existed in three divergent copies, and only one
    // of them handled the invisible codepoints.
    const offenders = readdirSync(SRC_DIR)
      .filter((f) => f.endsWith('.ts') && f !== 'text.ts')
      .filter((f) => /\.trim\(\)/.test(stripCommentsAndStrings(readFileSync(SRC_DIR + f, 'utf8'))));
    expect(offenders).toEqual([]);
  });
});
