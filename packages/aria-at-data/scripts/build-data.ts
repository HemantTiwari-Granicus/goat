/**
 * Generates `data/assertions.json` from the vendored ARIA-AT corpus.
 *
 * Run: pnpm --filter @wcag-bot/aria-at-data build:data
 *
 * The generated file is committed. Runtime does zero parsing and zero network —
 * a network dependency inside the oracle would make verdicts non-reproducible,
 * which breaks the eval harness (PLAN.md §7).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AriaAtAssertion,
  Bucket,
  EvidenceSource,
  Priority,
  AssertionSource,
} from '../src/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, '..');

/** Minimal RFC 4180 parser. The corpus has quoted fields containing commas. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f !== ''));
}

function toRecords(text: string): Record<string, string>[] {
  const [header, ...rest] = parseCsv(text);
  if (!header) throw new Error('empty CSV');
  return rest.map((cells) => {
    const rec: Record<string, string> = {};
    header.forEach((h, i) => {
      rec[h] = cells[i] ?? '';
    });
    return rec;
  });
}

/**
 * Kinds that Playwright's ARIA snapshot structurally cannot express, so the
 * evidence must come from CDP instead. Verified against Playwright's
 * `packages/injected/src/ariaSnapshot.ts`: an `AriaNode` carries no value
 * fields and no accessible description, and the description algorithm that
 * exists in `roleUtils.ts` is never called from the snapshot path.
 *
 * Getting this set wrong is silent: the assertion would be routed to a gate
 * that cannot see it and would pass vacuously.
 */
const CDP_ONLY_KINDS = new Set([
  // No value/valuenow/valuetext/min/max on an AriaNode at all.
  'value (valuenow/valuetext)',
  'value (valuetext-over-valuenow / redundancy suppression)',
  'value/content',
  // Accessible description is computed by Playwright but never serialised.
  'relation (describedby)',
  'relation (errormessage/describedby)',
  // Not among the snapshot's rendered properties.
  'property (keyshortcuts)',
  'property (autocomplete)',
  'property (haspopup)',
  'property (orientation)',
  'property (text caret/selection offset)',
]);

function deriveEvidence(bucket: Bucket, kind: string): EvidenceSource {
  switch (bucket) {
    case 'UNSAT':
      return 'none';
    case 'VSR':
      return 'simulator';
    case 'AX_DELTA':
      return 'ax-delta';
    case 'AX_STATIC':
      return CDP_ONLY_KINDS.has(kind) ? 'cdp-ax-tree' : 'aria-snapshot';
  }
}

function assertPriority(v: string): Priority {
  if (v === '1' || v === '2' || v === '3') return Number(v) as Priority;
  throw new Error(`unexpected priority: ${JSON.stringify(v)}`);
}

function assertBucket(v: string): Bucket {
  if (v === 'AX_STATIC' || v === 'AX_DELTA' || v === 'VSR' || v === 'UNSAT') return v;
  throw new Error(`unexpected bucket: ${JSON.stringify(v)}`);
}

function assertSource(v: string): AssertionSource {
  if (v === 'v2_assertions_csv' || v === 'v1_tests_csv_derived') return v;
  throw new Error(`unexpected source: ${JSON.stringify(v)}`);
}

const raw = readFileSync(join(pkgRoot, 'data/raw/classification.csv'), 'utf8');
const records = toRecords(raw);

const assertions: AriaAtAssertion[] = records.map((r) => {
  const bucket = assertBucket(r.bucket ?? '');
  const kind = r.kind ?? '';
  return {
    pattern: r.pattern ?? '',
    assertionId: r.assertionId ?? '',
    priority: assertPriority(r.priority ?? ''),
    statement: r.statement ?? '',
    phrase: r.phrase ?? '',
    refIds: (r.refIds ?? '').split(/\s+/).filter(Boolean),
    source: assertSource(r.source ?? ''),
    bucket,
    kind,
    reason: r.reason ?? '',
    evidence: deriveEvidence(bucket, kind),
  };
});

// Fail loudly rather than emit a corpus that silently lost patterns.
const patterns = [...new Set(assertions.map((a) => a.pattern))].sort();
if (patterns.length !== 40) {
  throw new Error(`expected 40 APG patterns, got ${patterns.length}`);
}
const legacy = new Set(
  assertions.filter((a) => a.source === 'v1_tests_csv_derived').map((a) => a.pattern),
);
if (legacy.size !== 13) {
  throw new Error(
    `expected 13 legacy-schema patterns (no assertions.csv upstream), got ${legacy.size}`,
  );
}

const out = { generatedFrom: 'w3c/aria-at tests/apg', patterns, assertions };
writeFileSync(join(pkgRoot, 'data/assertions.json'), JSON.stringify(out, null, 2) + '\n');

const p1 = assertions.filter((a) => a.priority === 1);
const count = <T extends string>(xs: readonly T[]) =>
  xs.reduce<Record<string, number>>((acc, x) => ({ ...acc, [x]: (acc[x] ?? 0) + 1 }), {});

console.log(`patterns:            ${patterns.length} (${legacy.size} legacy schema)`);
console.log(`assertions:          ${assertions.length}`);
console.log(`priority-1:          ${p1.length}`);
console.log('buckets (P1):       ', count(p1.map((a) => a.bucket)));
console.log('evidence (P1):      ', count(p1.map((a) => a.evidence)));
console.log(
  'UNSAT (P1):         ',
  p1.filter((a) => a.bucket === 'UNSAT').map((a) => `${a.pattern}/${a.assertionId}`),
);
