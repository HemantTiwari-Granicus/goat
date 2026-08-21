/**
 * The ARIA-AT recorded-utterance corpus — shape, fail-closed invariants, and
 * the pin that keeps it out of the runtime.
 *
 * `src/data/aria-at-recordings.snapshot.json` is produced by
 * `scripts/extract-aria-at-recordings.mjs` from the public, unauthenticated
 * GraphQL API at `aria-at.w3.org`. It is the first evidence in this package
 * that is an **observation** rather than a reading: every other table answers
 * "what string does the reader ship?" by opening a file the reader ships, and
 * this one answers "what did the reader actually say?".
 *
 * That matters because two of the five things a prediction needs — the order
 * the words come in, and what separates them — are not in any file JAWS ships.
 * The JAWS re-check said so directly: "Nothing here says which side of the text
 * a role word lands on." Only an observation settles it.
 *
 * **What this suite is for.** The extractor already refuses to emit a snapshot
 * with an empty reader. That guard lives in the script, so it protects the day
 * the script runs and nothing afterwards. These tests protect the committed
 * bytes: a hand-edited snapshot, a truncated one, or one whose rows no longer
 * satisfy the drop rules fails `pnpm test`.
 *
 * **Deliberately offline.** The corpus is read from disk, never fetched.
 * `pnpm test` must stay green with `aria-at.w3.org` unreachable.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, '..', 'src');
const SNAPSHOT_PATH = resolve(SRC, 'data', 'aria-at-recordings.snapshot.json');

type Capture = 'automation' | 'human';

interface Row {
  reader: string;
  atVersion: string;
  browser: string | null;
  browserVersion: string;
  capture: Capture;
  plan: string | null;
  planVersion: string | null;
  test: string | null;
  commands: string[];
  output: string;
  n: number;
  reports: string[];
}

interface ReportMeta {
  reader: string | null;
  browser: string | null;
  plan: string | null;
  planVersion: string | null;
  conflicts: number | null;
  vendorReviewStatus: string | null;
  markedFinalAt: string | null;
}

interface Snapshot {
  generator: string;
  endpoint: string;
  harvestedAt: string;
  finalizedReports: number;
  rowDigestSha256: string;
  perReader: Record<
    string,
    { rows: number; observations: number; automation: number; human: number; versions: Record<string, number> }
  >;
  dropped: Record<string, number>;
  reports: Record<string, ReportMeta>;
  rows: Row[];
}

const snapshot = JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8')) as Snapshot;

/** The three readers this package models. A fourth appearing is a finding. */
const READERS = ['nvda', 'jaws', 'voiceover'] as const;

/**
 * Measured on the 2026-08-20 harvest. These are **pins, not targets**: a moved
 * number is a finding about the upstream corpus and gets read before it gets
 * updated. Re-harvesting adds reports over time, so these are floors — but a
 * floor of zero would be no pin at all, which is the whole lesson of
 * `aggregateMetrics([])` reporting a confident zero.
 */
const MEASURED = {
  rows: 12432,
  finalizedReports: 252,
  perReader: {
    jaws: { rows: 4940, automation: 1108 },
    nvda: { rows: 3799, automation: 1671 },
    voiceover: { rows: 3693, automation: 1005 },
  },
} as const;

describe('the corpus is present, and is not a snapshot of nothing', () => {
  it('carries rows for every reader this package models', () => {
    for (const reader of READERS) {
      const rows = snapshot.rows.filter((r) => r.reader === reader);
      expect(rows.length, `zero recorded utterances for ${reader}`).toBeGreaterThan(0);
    }
  });

  it('holds no reader outside the three modelled ones', () => {
    const found = [...new Set(snapshot.rows.map((r) => r.reader))].sort();
    expect(found).toEqual([...READERS].sort());
  });

  it('matches the measured harvest, at or above the pinned floors', () => {
    expect(snapshot.rows.length).toBeGreaterThanOrEqual(MEASURED.rows);
    expect(snapshot.finalizedReports).toBeGreaterThanOrEqual(MEASURED.finalizedReports);
    for (const [reader, pinned] of Object.entries(MEASURED.perReader)) {
      const actual = snapshot.perReader[reader];
      expect(actual, `no perReader block for ${reader}`).toBeDefined();
      expect(actual!.rows).toBeGreaterThanOrEqual(pinned.rows);
      expect(actual!.automation).toBeGreaterThanOrEqual(pinned.automation);
    }
  });

  it('has a perReader summary that agrees with the rows it summarises', () => {
    // Without this, `perReader` could keep reporting thousands of rows over an
    // emptied `rows` array — a summary that outlives its data is the same
    // defect shape as a metric aggregated over zero inputs.
    for (const reader of READERS) {
      const rows = snapshot.rows.filter((r) => r.reader === reader);
      expect(snapshot.perReader[reader]!.rows).toBe(rows.length);
      expect(snapshot.perReader[reader]!.observations).toBe(
        rows.reduce((sum, r) => sum + r.n, 0),
      );
      expect(snapshot.perReader[reader]!.automation).toBe(
        rows.filter((r) => r.capture === 'automation').length,
      );
      expect(snapshot.perReader[reader]!.human).toBe(
        rows.filter((r) => r.capture === 'human').length,
      );
    }
  });
});

describe('every row satisfies the rules the extractor drops on', () => {
  // The extractor drops a row missing any of these. It runs once, by hand. The
  // committed bytes are what every consumer actually reads, so the invariants
  // are asserted here too rather than trusted to have held at harvest time.

  it('carries a non-empty AT version and browser version', () => {
    const bad = snapshot.rows.filter(
      (r) => typeof r.atVersion !== 'string' || r.atVersion === '' || typeof r.browserVersion !== 'string' || r.browserVersion === '',
    );
    expect(bad.slice(0, 3), `${bad.length} rows have no version pin`).toEqual([]);
  });

  it('carries an output that renders as something', () => {
    // Same alphabet as `packages/job-report/src/schema.ts`: `.trim()` alone
    // lets eleven invisible codepoints through. Control characters are NOT
    // stripped from storage — U+001D/U+001E delimit control types in JAWS
    // automation captures — they are only ignored when deciding emptiness.
    const extra = [0x180e, 0x3164, 0x2800].map((cp) => String.fromCodePoint(cp)).join('');
    const invisible = new RegExp(`[\\s\\p{Cf}\\p{Cc}${extra}]`, 'gu');
    const bad = snapshot.rows.filter((r) => r.output.replace(invisible, '') === '');
    expect(bad.slice(0, 3), `${bad.length} rows record an output that says nothing`).toEqual([]);
  });

  it('carries at least one command, because order depends on the command', () => {
    // This is not bookkeeping. JAWS says `W3C website <Link>` when reading the
    // line and `<Link> W3C website` when quick-navigating to the same link. An
    // utterance with no key that produced it cannot be compared to a
    // prediction at all.
    const bad = snapshot.rows.filter((r) => !Array.isArray(r.commands) || r.commands.length === 0);
    expect(bad.slice(0, 3), `${bad.length} rows have no command`).toEqual([]);
  });

  it('records a known capture mode on every row', () => {
    // `automation` and `human` are different evidence strengths. There is no
    // third value and no default: an unknown mode was dropped at harvest.
    const bad = snapshot.rows.filter((r) => r.capture !== 'automation' && r.capture !== 'human');
    expect(bad.slice(0, 3), `${bad.length} rows have an unknown capture mode`).toEqual([]);
  });

  it('counts at least one observation per row', () => {
    const bad = snapshot.rows.filter((r) => !Number.isInteger(r.n) || r.n < 1);
    expect(bad.slice(0, 3)).toEqual([]);
  });
});

describe('provenance is traceable and nothing was dropped silently', () => {
  it('resolves every report id a row cites', () => {
    const unknown = new Set<string>();
    for (const row of snapshot.rows) {
      for (const id of row.reports) {
        if (!(id in snapshot.reports)) unknown.add(id);
      }
    }
    expect([...unknown], 'rows cite report ids that are not in the reports index').toEqual([]);
  });

  it('names every drop reason with a count, so a future harvest cannot truncate quietly', () => {
    const reasons = [
      'unmodelledReader',
      'noAtVersion',
      'noBrowserVersion',
      'noOutput',
      'noCommand',
      'unknownCaptureMode',
    ];
    for (const reason of reasons) {
      expect(typeof snapshot.dropped[reason], `dropped.${reason} is not a number`).toBe('number');
    }
  });

  it('has a row digest that matches the rows it ships with', () => {
    // Tamper-evidence, and the reason it is over a projection rather than the
    // whole file: adding a field to the snapshot should not invalidate the
    // recorded utterances, but editing one of them must.
    const digest = createHash('sha256')
      .update(
        JSON.stringify(snapshot.rows.map((r) => [r.reader, r.atVersion, r.commands, r.output, r.n])),
      )
      .digest('hex');
    expect(digest).toBe(snapshot.rowDigestSha256);
  });

  it('records where it came from, so "we recorded this" is a checkable claim', () => {
    expect(snapshot.endpoint).toBe('https://aria-at.w3.org/api/graphql');
    expect(snapshot.generator).toBe('packages/at-vocab/scripts/extract-aria-at-recordings.mjs');
    expect(snapshot.harvestedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('the corpus informs the tables — it is never read at runtime', () => {
  /**
   * **This pin replaced a stricter one, and the swap is the record of M1.**
   *
   * Until 2026-08-20 this asserted that no module under `src/` mentioned the
   * corpus at all, pinning M0's exit: harvested, committed, consumed by
   * nothing. The differential (`scripts/differential-vs-recordings.mjs`) has
   * now run, three JAWS role words were found wrong, and `data/jaws.ts` carries
   * the corrections with the corpus named as their provenance. So the old pin
   * fired, correctly, and is retired here on purpose rather than deleted
   * quietly.
   *
   * What replaces it is narrower but still load-bearing: **no module may
   * `import` the snapshot.** Naming it in a provenance string is how a finding
   * cites its evidence, and is exactly what should happen. Loading 12,432 rows
   * and matching against them at runtime is a different thing entirely — it
   * would make predictions depend on whichever utterances happened to be
   * harvested, turn a re-harvest into a silent behaviour change, and skip the
   * human adjudication that separated three real defects from fourteen
   * coverage gaps.
   */
  it('no module under src/ imports the recordings snapshot', () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = resolve(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith('.ts')) {
          const text = readFileSync(path, 'utf8');
          // An import or require of the snapshot, as opposed to naming it in prose.
          if (/(?:from|import|require)\s*\(?\s*['"][^'"]*aria-at-recordings[^'"]*['"]/.test(text)) {
            offenders.push(path.slice(SRC.length + 1));
          }
        }
      }
    };
    walk(SRC);
    expect(
      offenders,
      'a module imports the corpus — predictions must come from adjudicated tables, not row matching',
    ).toEqual([]);
  });

  it('the JAWS corrections M1 produced are present and cite the corpus', () => {
    // The other half of the swap. The old pin proved nothing consumed the
    // corpus; this proves something did, so a silent revert of the M1 findings
    // fails the build too.
    const jaws = readFileSync(resolve(SRC, 'data', 'jaws.ts'), 'utf8');
    expect(jaws).toContain('JAWS_WEB_OBSERVED_ROLE_WORDS');
    expect(jaws).toContain('aria-at-recordings.snapshot.json');
  });
});
