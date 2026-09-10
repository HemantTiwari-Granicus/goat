#!/usr/bin/env node
/**
 * Offline, report-scoped comparisons of recorded speech by command sequence.
 * These are investigation candidates, not causal effects or verification verdicts:
 * the harvested corpus lacks subject IDs, setup state, settings and event timing.
 * Never import this instrument from the verifier's runtime.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const READERS = ['nvda', 'jaws', 'voiceover'];
const IDENTITY = ['reader', 'atVersion', 'browser', 'browserVersion', 'plan', 'planVersion', 'test'];
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const hasVisibleOutput = (value) => typeof value === 'string'
  && value.replace(/[\p{C}\p{Z}\s\u2800\u3164]/gu, '').length > 0;
const sorted = (values) => [...values].sort();

export function analyzeCommandEffects(snapshot) {
  if (!Array.isArray(snapshot?.rows) || snapshot.rows.length === 0) {
    throw new Error('A nonempty recording corpus is required; absence is not silence.');
  }
  const groups = new Map();
  const counts = Object.fromEntries(READERS.map((reader) => [reader, {
    automationRows: 0, eligibleRows: 0, excludedIdentityRows: 0,
    groups: 0, multipleCommandGroups: 0, differentOutputGroups: 0,
    sameCommandVariationGroups: 0,
  }]));
  const exclusions = [];
  let humanRows = 0;

  snapshot.rows.forEach((row, rowIndex) => {
    if (!row || !READERS.includes(row.reader)) throw new Error(`Unknown reader at row ${rowIndex}`);
    if (!['human', 'automation'].includes(row.capture)) throw new Error(`Unknown capture at row ${rowIndex}`);
    if (row.capture === 'human') { humanRows++; return; }
    const count = counts[row.reader];
    count.automationRows++;
    if (!hasVisibleOutput(row.output) || !Array.isArray(row.commands) || !row.commands.length
      || !row.commands.every(nonempty)) throw new Error(`Missing output/commands at row ${rowIndex}`);

    const missing = IDENTITY.filter((key) => !nonempty(row[key]));
    if (!Array.isArray(row.reports) || !row.reports.length || !row.reports.every(nonempty)) missing.push('reports');
    if (missing.length) {
      count.excludedIdentityRows++;
      exclusions.push({ rowIndex, missing });
      return;
    }
    count.eligibleRows++;
    // Deduplicated rows can cite multiple reports. Keep each report separate, and
    // never treat row.n (which was aggregated across reports) as a sample weight.
    for (const report of new Set(row.reports)) {
      const meta = snapshot.reports?.[report];
      if (!meta || ['reader', 'browser', 'plan', 'planVersion'].some((key) => meta[key] !== row[key])) {
        throw new Error(`Missing or inconsistent report ${report} at row ${rowIndex}`);
      }
      const identity = { report, ...Object.fromEntries(IDENTITY.map((key) => [key, row[key]])) };
      const key = JSON.stringify(identity);
      if (!groups.has(key)) groups.set(key, { identity, commands: new Map() });
      const group = groups.get(key);
      const commandKey = JSON.stringify(row.commands);
      if (!group.commands.has(commandKey)) group.commands.set(commandKey, new Map());
      const outputs = group.commands.get(commandKey);
      if (!outputs.has(row.output)) outputs.set(row.output, []);
      outputs.get(row.output).push(rowIndex);
    }
  });

  const candidates = [];
  for (const [key, group] of [...groups].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    const count = counts[group.identity.reader];
    count.groups++;
    const commands = [...group.commands].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    const multipleCommands = commands.length > 1;
    // Compare whole sets, so repeated, conflicting outputs remain visible.
    const signatures = new Set(commands.map(([, outputs]) => JSON.stringify(sorted(outputs.keys()))));
    const differentOutputs = multipleCommands && signatures.size > 1;
    const sameCommandVariation = commands.some(([, outputs]) => outputs.size > 1);
    if (multipleCommands) count.multipleCommandGroups++;
    if (differentOutputs) count.differentOutputGroups++;
    if (sameCommandVariation) count.sameCommandVariationGroups++;
    if (!differentOutputs && !sameCommandVariation) continue;
    candidates.push({
      id: createHash('sha256').update(key).digest('hex'),
      ...group.identity,
      differentOutputs, sameCommandVariation,
      observations: commands.map(([commandKey, outputs]) => ({
        commands: JSON.parse(commandKey),
        outputs: sorted(outputs.keys()).map((output) => ({ output, rowIndexes: outputs.get(output) })),
      })),
    });
  }
  return {
    schemaVersion: 1,
    kind: 'command-comparison-candidates',
    corpusRows: snapshot.rows.length, humanRowsExcluded: humanRows,
    counts, exclusions, candidates,
    limitations: [
      'Output differences are exact raw-text differences, including punctuation, whitespace and capture delimiters.',
      'Same report/test title does not prove identical subjects, setup, prior state or reader settings.',
      'Commands retain mode annotations and sequence order; comparisons are candidates, not isolated causal effects.',
      'Missing recordings cannot establish silence; aggregated repetition counts are not independent trials.',
      'This instrument produces no PASS, accuracy estimate or runtime model promotion.',
    ],
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = process.argv[2] ?? fileURLToPath(new URL('../src/data/aria-at-recordings.snapshot.json', import.meta.url));
  const bytes = readFileSync(path);
  const report = analyzeCommandEffects(JSON.parse(bytes.toString('utf8')));
  process.stdout.write(JSON.stringify({
    generator: 'packages/at-vocab/scripts/analyze-command-effects.mjs',
    corpusSha256: createHash('sha256').update(bytes).digest('hex'),
    ...report,
  }, null, 2) + '\n');
}
