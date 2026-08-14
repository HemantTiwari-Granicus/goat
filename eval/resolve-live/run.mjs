/**
 * `--resolve-live` arm: resolution rate given a correct key.
 *
 * The phase-5 / phase5-fallback / phase3 harnesses all supply fixture selectors
 * (and often empty `params: {}`), so `resolveParams` never runs the role+name
 * path. Attaching a metric to those default runs would report zero attempts
 * forever while looking green. This arm withholds every caller selector and
 * feeds the adjudicated prose phrases from `eval/phase3/labels.json`, so the
 * resolve stage actually executes.
 *
 * Off by default when reached via `eval/phase5/run.mjs` (no flag → byte-identical
 * phase-5 output). Invoked directly, the flag is still required so a stray run
 * cannot be mistaken for the default path.
 *
 *   node eval/resolve-live/run.mjs --resolve-live
 *   node eval/phase5/run.mjs --resolve-live
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PlaywrightSubstrate } from '@wcag-bot/a11y-verify';
import {
  collectAttempts,
  formatResolutionReport,
  resolveParams,
  summarizeAttempts,
} from '@wcag-bot/runner';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../..');
const BASELINE = join(HERE, '../phase2/fixtures/tickets.html');
const LABELS_PATH = join(HERE, '../phase3/labels.json');

const resolveLive = process.argv.includes('--resolve-live');
if (!resolveLive) {
  console.error(
    'resolve-live arm is OFF by default so existing eval outputs stay byte-identical.\n' +
      'Re-run with --resolve-live to withhold supplied selectors and measure live resolution.',
  );
  process.exit(2);
}

const labels = JSON.parse(readFileSync(LABELS_PATH, 'utf8'));
const BASELINE_URL = pathToFileURL(BASELINE).href;

/**
 * Per-ticket substrate setup, mirrored from phase5. A hidden dialog cannot be
 * resolved by role+name until it is open.
 */
const SETUPS = {
  'DMSMVR-4584': [{ do: 'click', selector: '#t4584-open' }],
};

const tickets = Object.entries(labels.tickets)
  .filter(([, t]) => t.inScope && t.key)
  .map(([key, t]) => {
    const phrases = {};
    for (const [slot, spec] of Object.entries(t.params ?? {})) {
      if (spec.kind === 'count') continue; // answered from the page after the selector resolves
      if (typeof spec.phrase === 'string' && spec.phrase.trim() !== '') {
        phrases[slot] = spec.phrase;
      }
    }
    return {
      key,
      compileKey: t.key,
      phrases,
      setup: SETUPS[key],
    };
  });

const substrate = new PlaywrightSubstrate();
const allAttempts = [];
const perTicket = [];

try {
  for (const t of tickets) {
    const session = await substrate.open({
      substrate: {
        kind: 'page',
        url: BASELINE_URL,
        ...(t.setup ? { setup: t.setup } : {}),
      },
    });
    try {
      // Selectors deliberately omitted: that is the whole arm.
      const resolution = await resolveParams({
        session,
        compileKey: t.compileKey,
        phrases: t.phrases,
        supplied: {},
      });
      const attempts = collectAttempts(
        t.key,
        t.compileKey,
        resolution.params,
        resolution.failures,
      );
      allAttempts.push(...attempts);
      perTicket.push({
        ticket: t.key,
        compileKey: t.compileKey,
        phraseSlots: Object.keys(t.phrases),
        attempts: attempts.map((a) => ({
          slot: a.slot,
          cause: a.cause,
          rawCause: a.rawCause,
          phrase: a.phrase,
        })),
      });
      const causes = attempts.map((a) => `${a.slot}:${a.cause}`).join(', ') || '(no attempts)';
      process.stderr.write(`${t.key.padEnd(13)} ${t.compileKey.padEnd(42)} ${causes}\n`);
    } finally {
      await session.close();
    }
  }
} finally {
  await substrate.dispose();
}

const summary = summarizeAttempts(allAttempts);
console.log('');
console.log(formatResolutionReport(summary));
console.log('');
console.log('Per ticket:');
for (const row of perTicket) {
  console.log(
    `  ${row.ticket} (${row.compileKey}) phrases=[${row.phraseSlots.join(', ') || '—'}]`,
  );
  if (row.attempts.length === 0) {
    console.log('    (no live resolution attempted for this ticket)');
    continue;
  }
  for (const a of row.attempts) {
    const raw = a.rawCause ? ` [raw=${a.rawCause}]` : '';
    console.log(`    ${a.slot}: ${a.cause}${raw}`);
  }
}

// Machine-readable sidecar for SESSION-REPORT / further analysis. Not a frozen
// generation-2 artifact — this arm is the measurement, not a baseline.
const outPath = join(HERE, 'results.json');
writeFileSync(
  outPath,
  JSON.stringify(
    {
      arm: 'resolve-live',
      attempted: summary.attempted,
      resolvedUniquely: summary.resolvedUniquely,
      rate: summary.rate,
      byCause: summary.byCause,
      byKeyFamily: summary.byKeyFamily,
      perTicket,
    },
    null,
    2,
  ),
);
console.log(`\nwrote ${outPath.replace(ROOT + '/', '')}`);
