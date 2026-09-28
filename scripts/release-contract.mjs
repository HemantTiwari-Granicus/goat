/**
 * The small, stable interchange format between an uncached measurement
 * instrument and the release gate.  Instrument-specific result files remain
 * useful for people; this file makes the release decision auditable without
 * scraping their prose.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const RELEASE_INSTRUMENT_SCHEMA = 'wcag-bot.release-instrument/v1';

function fail(message) {
  throw new Error(`release instrument: ${message}`);
}

/**
 * Parse the common output option.  Existing callers that use GATE_PARITY_OUT
 * keep their exact result-file behaviour; new callers should use --out-dir.
 */
export function releaseOutput({ argv = process.argv.slice(2), defaultFile, legacyEnv = 'GATE_PARITY_OUT', fileName = 'results.json' }) {
  let outDir;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--out-dir') {
      if (outDir !== undefined || !argv[index + 1] || argv[index + 1].startsWith('--')) fail('--out-dir needs one directory');
      outDir = argv[++index];
    } else if (arg.startsWith('--out-dir=')) {
      if (outDir !== undefined || !arg.slice('--out-dir='.length)) fail('--out-dir needs one directory');
      outDir = arg.slice('--out-dir='.length);
    }
  }

  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    return { outputDir: outDir, outputFile: join(outDir, fileName) };
  }
  const outputFile = process.env[legacyEnv] || defaultFile;
  mkdirSync(dirname(outputFile), { recursive: true });
  return { outputDir: dirname(outputFile), outputFile };
}

export function writeReleaseResult({ outputDir, instrument, cases }) {
  if (!instrument || !Array.isArray(cases)) fail('instrument and cases are required');
  const seen = new Set();
  const normalised = cases.map((item) => {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) fail('every case needs a non-empty id');
    if (seen.has(item.id)) fail(`duplicate case id ${item.id}`);
    seen.add(item.id);
    if (typeof item.outcome !== 'string' || !item.outcome) fail(`case ${item.id} needs an outcome`);
    if (typeof item.required !== 'boolean' || typeof item.measured !== 'boolean') fail(`case ${item.id} needs required and measured booleans`);
    if (typeof item.falsePass !== 'boolean') fail(`case ${item.id} needs falsePass`);
    return {
      id: item.id,
      outcome: item.outcome,
      required: item.required,
      measured: item.measured,
      falsePass: item.falsePass,
      ...(item.details === undefined ? {} : { details: item.details }),
    };
  }).sort((left, right) => left.id.localeCompare(right.id));

  const outcomes = {};
  for (const item of normalised) outcomes[item.outcome] = (outcomes[item.outcome] ?? 0) + 1;
  const denominators = {
    total: normalised.length,
    required: normalised.filter((item) => item.required).length,
    measured: normalised.filter((item) => item.measured).length,
    unmeasured: normalised.filter((item) => item.required && !item.measured).length,
    falsePasses: normalised.filter((item) => item.falsePass).length,
    outcomes,
  };
  const result = { schemaVersion: RELEASE_INSTRUMENT_SCHEMA, instrument, cases: normalised, denominators };
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, 'release-result.json'), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}
