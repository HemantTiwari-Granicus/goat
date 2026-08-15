/**
 * Summarise persisted runs: per-ticket Wilson intervals, wall-clock distributions,
 * provider identity, and the power implication for a future A/B.
 *
 * Concludes nothing beyond the intervals.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CLASSIFY_TICKET_KEYS,
  MODEL_FIX_TICKET_KEYS,
  CLASSIFY_CONDITION,
} from './tickets.mjs';
import {
  kForWilsonHalfWidth,
  mcnemarDiscordantFloor,
  wallClockDistribution,
  wilsonInterval,
} from './wilson.mjs';

/**
 * @param {string} runsDir
 * @param {string} arm
 * @param {string} ticketKey
 */
function loadRuns(runsDir, arm, ticketKey) {
  const dir = join(runsDir, arm, ticketKey);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => /^\d+\.json$/.test(n))
    .sort()
    .map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')));
}

function summariseTicket(arm, ticketKey, runs) {
  const k = runs.length;
  const x = runs.filter((r) => r.success).length;
  const w = wilsonInterval(x, k);
  const times = runs.map((r) => r.wallClockMs).filter((n) => typeof n === 'number');
  const dist = wallClockDistribution(times);
  const outcomes = {};
  for (const r of runs) {
    const label = arm === 'classify'
      ? r.abstained
        ? `abstain:${r.abstainKey ?? 'unknown'}`
        : r.success
          ? `correct:${r.predictedKey}`
          : r.predictedKey
            ? `wrong:${r.predictedKey}`
            : `status:${r.status}`
      : r.success
        ? `PR-READY:${r.author ?? '?'}`
        : r.outcomeKind ?? r.status ?? 'unknown';
    outcomes[label] = (outcomes[label] ?? 0) + 1;
  }
  return {
    arm,
    ticketKey,
    k,
    successes: x,
    pHat: w ? w.pHat : null,
    wilson95: w ? { low: w.low, high: w.high, z: w.z } : null,
    wallClock: dist,
    outcomes,
    attemptsUsed: runs.map((r) => r.attemptsUsed).filter((n) => n != null),
  };
}

/**
 * Power implication text: no conclusions about capability, only sample-size maths.
 * @param {ReturnType<typeof summariseTicket>[]} rows
 */
function powerImplication(rows) {
  const discordant = mcnemarDiscordantFloor({ or: 4 });
  const withData = rows.filter((r) => r.k > 0 && r.pHat != null);
  const halfWidthTarget = 0.15;
  const kNeeded = withData.map((r) => ({
    ticketKey: r.ticketKey,
    arm: r.arm,
    pHat: r.pHat,
    achievedK: r.k,
    kForHalfWidth015: kForWilsonHalfWidth(r.pHat, halfWidthTarget),
    achievedHalfWidth: r.wilson95 ? (r.wilson95.high - r.wilson95.low) / 2 : null,
  }));

  return {
    reference:
      'CURSOR-TASK / PHASE3 §8: at OR=4, McNemar needs roughly 20 discordant pairs ' +
      '(~100–150 paired tickets; ~60–85 per arm unpaired).',
    mcnemarDiscordantFloorOr4: discordant,
    pairedTicketsPlanningRange: { low: 100, high: 150 },
    unpairedPerArmPlanningRange: { low: 60, high: 85 },
    wilsonHalfWidthTarget: halfWidthTarget,
    perTicketKForHalfWidth: kNeeded,
    note:
      'k listed under kForHalfWidth015 is the replicate count per ticket that would bring the ' +
      'Wilson half-width to ≤ 0.15 at the observed pHat. A future A/B that treats a single draw ' +
      'as truth inherits the width at k=1; the table states what the measured floor implies for ' +
      'replicate count. No claim is made about which arm would win.',
  };
}

/**
 * @param {string} runsDir
 * @param {string} outDir
 */
export function writeReport(runsDir, outDir) {
  const providerPath = join(runsDir, 'provider-identity.json');
  const provider = existsSync(providerPath)
    ? JSON.parse(readFileSync(providerPath, 'utf8'))
    : null;

  const classifyRows = CLASSIFY_TICKET_KEYS.map((key) =>
    summariseTicket('classify', key, loadRuns(runsDir, 'classify', key)),
  );
  const fixRows = MODEL_FIX_TICKET_KEYS.map((key) =>
    summariseTicket('fix', key, loadRuns(runsDir, 'fix', key)),
  );
  const allRows = [...classifyRows, ...fixRows];
  const power = powerImplication(allRows);

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    study: 'I1-variance',
    classifyCondition: CLASSIFY_CONDITION,
    successDefinition: {
      classify:
        'accepted prediction whose key exactly matches eval/phase3/labels.json ground truth; ' +
        'abstention and wrong key are both non-success',
      fix: 'runTicket outcome.kind === PR-READY (same criterion as phase5-fallback)',
    },
    provider,
    classify: classifyRows,
    fix: fixRows,
    powerImplication: power,
  };

  writeFileSync(join(outDir, 'results.json'), JSON.stringify(report, null, 2));

  // Human-readable table to stdout (and a sidecar markdown fragment).
  const lines = [];
  const push = (s = '') => {
    lines.push(s);
    console.log(s);
  };

  push('I1 variance report (intervals only; no capability conclusions)');
  push(`generatedAt: ${report.generatedAt}`);
  push(`classify condition: ${CLASSIFY_CONDITION}`);
  if (provider) {
    push(
      `provider: ${provider.binaryName} version=${provider.version} sha256=${(provider.sha256 ?? '').slice(0, 32)}…`,
    );
  } else {
    push('provider: (not yet captured)');
  }
  push('');
  push(
    'TICKET'.padEnd(14) +
      'ARM'.padEnd(10) +
      'k'.padStart(4) +
      '  x/k'.padStart(8) +
      '  pHat'.padStart(8) +
      '  Wilson95'.padEnd(22) +
      '  medianMs'.padStart(10) +
      '  p10–p90'.padStart(16),
  );
  push('-'.repeat(100));

  for (const r of allRows) {
    const wk = r.wilson95
      ? `[${r.wilson95.low.toFixed(3)}, ${r.wilson95.high.toFixed(3)}]`
      : '(n=0)';
    const p = r.pHat == null ? '   n/a' : r.pHat.toFixed(3).padStart(6);
    const med = r.wallClock.medianMs == null ? 'n/a' : String(Math.round(r.wallClock.medianMs));
    const spread =
      r.wallClock.p10Ms == null
        ? 'n/a'
        : `${Math.round(r.wallClock.p10Ms)}–${Math.round(r.wallClock.p90Ms)}`;
    push(
      r.ticketKey.padEnd(14) +
        r.arm.padEnd(10) +
        String(r.k).padStart(4) +
        `  ${r.successes}/${r.k}`.padStart(8) +
        p.padStart(8) +
        `  ${wk}`.padEnd(22) +
        med.padStart(10) +
        spread.padStart(16),
    );
  }

  push('');
  push('Power implication (sample-size maths only):');
  push(`  McNemar discordant-pair floor at OR=4: ${power.mcnemarDiscordantFloorOr4}`);
  push(
    `  Planning range (task reference): ${power.pairedTicketsPlanningRange.low}–${power.pairedTicketsPlanningRange.high} paired tickets; ` +
      `${power.unpairedPerArmPlanningRange.low}–${power.unpairedPerArmPlanningRange.high} per arm unpaired.`,
  );
  push(`  Wilson half-width target used for k guidance: ${power.wilsonHalfWidthTarget}`);
  for (const row of power.perTicketKForHalfWidth) {
    if (row.achievedK === 0) {
      push(`  ${row.arm} ${row.ticketKey}: no draws yet`);
      continue;
    }
    push(
      `  ${row.arm} ${row.ticketKey}: pHat=${row.pHat.toFixed(3)} achieved k=${row.achievedK} ` +
        `half-width=${row.achievedHalfWidth?.toFixed(3) ?? 'n/a'} ` +
        `k for half-width≤${power.wilsonHalfWidthTarget}: ${row.kForHalfWidth015 ?? '≥10000'}`,
    );
  }
  push('');
  push(power.note);
  push('');
  push(`Wrote ${join(outDir, 'results.json')}`);

  writeFileSync(join(outDir, 'results-table.txt'), lines.join('\n') + '\n');
  return report;
}
