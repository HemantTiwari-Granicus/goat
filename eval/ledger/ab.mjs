#!/usr/bin/env node
/**
 * Ledger A/B harness (LEARNING.md §6 / CURSOR-TASK L1 commit 1).
 *
 * Runs the comparison instrument for ledger-on vs ledger-off on the SAME
 * tickets, with ledger presence the only variable.
 *
 * Commit-1 rule: this file (and eval/ledger/) must contain NO retrieval and
 * NO exemplar-injection code. Those land in later commits. The harness exists
 * first so later deltas are measured against a fixed instrument, not vibes.
 *
 * Ledger-off numbers are the standing baselines (phase-2 7/2/1, phase5-fallback
 * 10/10). This script READS them and never regenerates or "updates" them. A
 * moved standing number is a finding: exit non-zero and print the mismatch.
 *
 * Live ledger-on / model-path deltas need cursor-agent + network. Without them
 * the harness stays deterministic: it validates the instrument, prints the
 * ledger-off arm, and records "live delta pending" with the exact command.
 *
 * Usage:
 *   node eval/ledger/ab.mjs
 *   node eval/ledger/ab.mjs --live-on <path-to-ledger-on-results.json>
 *
 * Live run (when model access exists; do not fake):
 *   # 1) ledger-off (already pinned; do not regenerate results.json)
 *   # 2) ledger-on, same tickets:
 *   WCAG_BOT_LEDGER=$PWD/ledger WCAG_BOT_TARGET_REPO=apex \
 *     node eval/fix-agent/phase5-fallback.mjs --write-ledger-on eval/ledger/results/ledger-on.json
 *   node eval/ledger/ab.mjs --live-on eval/ledger/results/ledger-on.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLedgerOffBaselines, MODEL_TICKETS } from './baselines.mjs';
import { buildMetricsArm, compareArms } from './metrics.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'results');

function parseArgs(argv) {
  const out = { liveOn: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--live-on') {
      out.liveOn = argv[++i];
      if (!out.liveOn) throw new Error('--live-on requires a path');
    } else if (a === '--help' || a === '-h') {
      out.help = true;
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return out;
}

function loadLiveOn(path) {
  const abs = resolve(path);
  if (!existsSync(abs)) {
    throw new Error(`--live-on file missing: ${abs}`);
  }
  const raw = JSON.parse(readFileSync(abs, 'utf8'));
  // Accept either { tickets: { KEY: {...} } } or a flat array like phase5 results.
  if (Array.isArray(raw)) {
    const tickets = {};
    for (const row of raw) {
      if (!row?.key) continue;
      tickets[row.key] = {
        outcome: row.outcome ?? null,
        author: row.author ?? null,
        firstAttemptSuccess: row.firstAttemptSuccess ?? null,
        modelCalls: row.modelCalls ?? null,
        wallClockMs: row.wallClockMs ?? null,
        refusalRediscoveryMs: row.refusalRediscoveryMs ?? null,
      };
    }
    return { tickets, source: abs };
  }
  if (raw && typeof raw === 'object' && raw.tickets && typeof raw.tickets === 'object') {
    return { tickets: raw.tickets, source: abs };
  }
  throw new Error(`--live-on JSON must be an array of ticket rows or { tickets: {…} }`);
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(`Usage: node eval/ledger/ab.mjs [--live-on <ledger-on-results.json>]
Ledger-off baselines are pinned (phase-2 7/2/1, phase5-fallback 10/10) and never rewritten.
Live delta pending without --live-on from a real model run.`);
  process.exit(0);
}

const offBaselines = loadLedgerOffBaselines();
if (!offBaselines.intact) {
  console.error(
    JSON.stringify(
      {
        finding:
          'Standing ledger-off baseline moved. Do NOT regenerate it. Investigate the diff.',
        phase2: {
          headline: offBaselines.phase2.headline,
          expected: offBaselines.phase2.expectedHeadline,
          sha256: offBaselines.phase2.sha256,
        },
        phase5Fallback: {
          headline: offBaselines.phase5Fallback.headline,
          expected: offBaselines.phase5Fallback.expectedHeadline,
          sha256: offBaselines.phase5Fallback.sha256,
        },
      },
      null,
      2,
    ),
  );
  process.exit(2);
}

const live = args.liveOn ? loadLiveOn(args.liveOn) : null;

const offMetrics = buildMetricsArm('ledger-off', {
  phase5: offBaselines.phase5Fallback,
  live: null,
});
const onMetrics = buildMetricsArm('ledger-on', {
  phase5: null,
  live: live,
});
const comparison = compareArms(offMetrics, onMetrics);

const report = {
  generatedNote: live
    ? 'Ledger-on arm loaded from --live-on. Standing ledger-off baselines unchanged.'
    : 'Prompt/instrument-only A/B. Live model first-attempt / wall-clock / refusal-rediscovery deltas require cursor-agent — live delta pending.',
  modelTickets: [...MODEL_TICKETS],
  ledgerOff: {
    ...offBaselines,
    metrics: offMetrics,
  },
  ledgerOn: {
    mode: 'ledger-on',
    source: live?.source ?? null,
    liveDelta: live ? 'measured' : 'pending',
    metrics: onMetrics,
  },
  comparison,
  liveCommand: [
    'WCAG_BOT_LEDGER=$PWD/ledger WCAG_BOT_TARGET_REPO=apex \\',
    '  node eval/fix-agent/phase5-fallback.mjs',
    '# then record per-ticket firstAttemptSuccess / modelCalls / wallClockMs into',
    '# eval/ledger/results/ledger-on.json and re-run:',
    'node eval/ledger/ab.mjs --live-on eval/ledger/results/ledger-on.json',
  ].join('\n'),
  invariants: {
    noRetrievalInThisCommit: true,
    noExemplarInjectionInThisCommit: true,
    standingBaselinesNeverRewritten: true,
    verificationNeverReadsLedger: true,
  },
};

mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, 'ab.json');
writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');

console.log(JSON.stringify(report, null, 2));
console.log(`\nwrote ${outPath}`);
if (!live) {
  console.log('live delta pending: same tickets, ledger the only variable; see report.liveCommand');
}
