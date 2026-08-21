#!/usr/bin/env node
/**
 * Harvest the ARIA-AT recorded-utterance corpus into a checked-in snapshot.
 *
 * ## What this is, and why it is a different kind of evidence
 *
 * Every other table in this package answers "what string does the reader have
 * for this?" by reading a file the reader ships. This one answers "what did the
 * reader actually say?" by reading what somebody recorded when a real NVDA,
 * JAWS or VoiceOver ran a real page.
 *
 * That distinction is the whole point. Two of the five things a prediction
 * needs — the order the words come in, and what separates them — are simply not
 * in any file JAWS ships. The JAWS re-check said so in its own words: "Nothing
 * here says which side of the text a role word lands on." No further reading
 * settles it. Only an observation does.
 *
 * ## Source
 *
 * `aria-at.w3.org` is the W3C's ARIA-AT test-runner and report site. Its
 * GraphQL API is public and unauthenticated. A finalized test plan report holds
 * one or more *runs*; each run holds test results; each result holds one
 * `output` per scenario, which the schema itself describes as: "the tester will
 * capture the output of the AT, and that output will be used as the basis for
 * the assertions."
 *
 * We already consume the *other* half of ARIA-AT — `@wcag-bot/aria-at-data`
 * holds the assertion statements ("Role 'checkbox' is conveyed"), which are
 * reader-agnostic by construction and are what G4 checks against the tree.
 * This is the results half: reader named, version stamped, words and order
 * intact. The two are complements. Neither substitutes for the other.
 *
 * ## Fail-closed rules, because this is the repo's ten-times-paid defect class
 *
 * A row is DROPPED, never defaulted, when any of these is missing:
 *
 * - the AT version, or the browser version — a recording with no version pin is
 *   not evidence about any reader we name, it is an anecdote;
 * - the output, or an output that renders as nothing — "the tester heard
 *   nothing" and "the tester recorded nothing" are different claims and share
 *   no representation here;
 * - the command — an utterance with no key that produced it cannot be compared
 *   against a prediction, because the order depends on the command: JAWS reads
 *   `W3C website <Link>` when reading the line and `<Link> W3C website` when
 *   quick-navigating to it;
 * - `initiatedByAutomation` being null. Machine-captured and human-transcribed
 *   are different evidence strengths. An unknown one is not quietly filed as
 *   the better of the two.
 *
 * Every drop is COUNTED, by reason, in the snapshot's `dropped` block. A silent
 * truncation reads as "we covered everything" when it did not.
 *
 * The script REFUSES TO EMIT if any of the three readers ends with zero rows,
 * for the same reason `extract-nvda-source.py` refuses rather than writing
 * `[]`: a snapshot of nothing passes every non-empty assertion downstream that
 * was written to catch exactly this.
 *
 * ## What the snapshot is NOT
 *
 * It is a **sample**, not a proof. It can refute a table outright — one
 * recording contradicting a claimed word is decisive. It can confirm only the
 * shapes it covers, which are APG patterns, not arbitrary ticket markup. The
 * absence of a row is never evidence that a reader was silent.
 *
 * ## Usage
 *
 *     node packages/at-vocab/scripts/extract-aria-at-recordings.mjs \
 *       > packages/at-vocab/src/data/aria-at-recordings.snapshot.json
 *
 * The network fetch is never in the test path. `pnpm test` reads the committed
 * snapshot and must stay green with `aria-at.w3.org` unreachable.
 */

import { createHash } from 'node:crypto';

const ENDPOINT = 'https://aria-at.w3.org/api/graphql';
const CONCURRENCY = 4;

/** The three readers this package models. Anything else is counted and dropped. */
const READERS = {
  NVDA: 'nvda',
  JAWS: 'jaws',
  'VoiceOver for macOS': 'voiceover',
};

async function gql(query, variables = {}) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`${ENDPOINT} returned HTTP ${res.status}`);
  const body = await res.json();
  // Partial data alongside errors is the shape that would quietly halve the
  // corpus while still looking like a successful harvest.
  if (body.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(body.errors).slice(0, 800)}`);
  }
  if (!body.data) throw new Error('GraphQL response carried no data');
  return body.data;
}

/**
 * `conflictsLength` and `vendorReviewStatus` are the two fields that decide how
 * much a row is worth, and neither is derivable from the utterance itself.
 *
 * - **conflicts** are scenarios where two testers of the same report recorded
 *   results that disagree. A row drawn from a report with conflicts is still
 *   evidence, but it is contested evidence, and collapsing that into "recorded"
 *   would be exactly the reassuring default this repo keeps paying for.
 * - **vendorReviewStatus** is whether the reader's own vendor — NV Access,
 *   Freedom Scientific, Apple — reviewed and approved the report. A
 *   vendor-approved recording is the strongest tier of evidence available here
 *   without running the reader ourselves.
 */
const LIST_QUERY = `{
  testPlanReports(isFinal: true) {
    id
    at { name }
    browser { name }
    conflictsLength
    vendorReviewStatus
    markedFinalAt
    testPlanVersion { id title versionString }
  }
}`;

const REPORT_QUERY = `query Report($id: ID!) {
  testPlanReport(id: $id) {
    id
    draftTestPlanRuns {
      id
      initiatedByAutomation
      testResults {
        test { title }
        atVersion { name }
        browserVersion { name }
        scenarioResults {
          output
          scenario { commands { text } }
        }
      }
    }
  }
}`;

/** Run `fn` over `items` with a fixed concurrency cap, preserving order. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

// Built from numeric code points rather than literal characters, for the same
// reason `packages/job-report/src/schema.ts` does it: an invisible codepoint
// typed straight into this file would be exactly as unreviewable in a diff as
// the bug it fixes. Same alphabet as that module — this repo has already paid
// for `.trim()` letting eleven invisible codepoints through.
const EXTRA_BLANK = [0x180e, 0x3164, 0x2800].map((cp) => String.fromCodePoint(cp)).join('');
const INVISIBLE = new RegExp(`[\\s\\p{Cf}\\p{Cc}${EXTRA_BLANK}]`, 'gu');

/**
 * True when a recorded output carries something a reader actually said.
 *
 * This only decides emptiness. The stored `output` stays verbatim, control
 * characters included: the U+001D/U+001E pair in JAWS automation captures is
 * the harness's control-type delimiter and is load-bearing data, not noise.
 */
function nonBlank(value) {
  if (typeof value !== 'string') return false;
  return value.replace(INVISIBLE, '') !== '';
}

async function main() {
  const dropped = {
    unmodelledReader: 0,
    noAtVersion: 0,
    noBrowserVersion: 0,
    noOutput: 0,
    noCommand: 0,
    unknownCaptureMode: 0,
  };

  process.stderr.write(`fetching report list from ${ENDPOINT}\n`);
  const list = (await gql(LIST_QUERY)).testPlanReports;
  process.stderr.write(`  ${list.length} finalized reports\n`);

  const meta = new Map();
  const reportIndex = {};
  for (const r of list) {
    meta.set(String(r.id), r);
    reportIndex[String(r.id)] = {
      reader: READERS[r.at?.name] ?? null,
      browser: r.browser?.name ?? null,
      plan: r.testPlanVersion?.title ?? null,
      planVersion: r.testPlanVersion?.versionString ?? null,
      // Nullable on purpose. `conflicts: 0` is a claim that two testers agreed;
      // an absent value is not, and the two must not share a representation.
      conflicts: typeof r.conflictsLength === 'number' ? r.conflictsLength : null,
      vendorReviewStatus: r.vendorReviewStatus ?? null,
      markedFinalAt: r.markedFinalAt ?? null,
    };
  }

  const details = await mapLimit(list, CONCURRENCY, async (r, i) => {
    if (i % 25 === 0) process.stderr.write(`  fetching report ${i + 1}/${list.length}\n`);
    return (await gql(REPORT_QUERY, { id: String(r.id) })).testPlanReport;
  });

  /** key -> row. `n` counts independent observations of an identical row. */
  const rows = new Map();

  for (const report of details) {
    if (!report) continue;
    const head = meta.get(String(report.id));
    if (!head) continue;

    const reader = READERS[head.at?.name];
    if (!reader) {
      dropped.unmodelledReader += 1;
      continue;
    }
    const browser = head.browser?.name ?? null;
    const plan = head.testPlanVersion?.title ?? null;
    const planVersion = head.testPlanVersion?.versionString ?? null;

    for (const run of report.draftTestPlanRuns ?? []) {
      // Required, not inferred: an unknown capture mode is dropped rather than
      // filed as the weaker or the stronger of the two.
      if (typeof run.initiatedByAutomation !== 'boolean') {
        dropped.unknownCaptureMode += (run.testResults ?? []).length;
        continue;
      }
      const capture = run.initiatedByAutomation ? 'automation' : 'human';

      for (const result of run.testResults ?? []) {
        const atVersion = result.atVersion?.name?.trim() || null;
        const browserVersion = result.browserVersion?.name?.trim() || null;
        const test = result.test?.title ?? null;

        for (const sr of result.scenarioResults ?? []) {
          if (!nonBlank(sr?.output)) {
            dropped.noOutput += 1;
            continue;
          }
          const commands = (sr.scenario?.commands ?? [])
            .map((c) => c?.text)
            .filter((t) => typeof t === 'string' && t.length > 0);
          if (commands.length === 0) {
            dropped.noCommand += 1;
            continue;
          }
          if (atVersion === null) {
            dropped.noAtVersion += 1;
            continue;
          }
          if (browserVersion === null) {
            dropped.noBrowserVersion += 1;
            continue;
          }

          const row = {
            reader,
            atVersion,
            browser,
            browserVersion,
            capture,
            plan,
            planVersion,
            test,
            commands,
            // Verbatim. Odd spacing, control characters and line breaks are the
            // data: `pop up button` vs `pop-up button` was a real finding here,
            // and the newlines are the reader's own unit boundaries.
            output: sr.output,
          };
          const key = JSON.stringify([
            row.reader,
            row.atVersion,
            row.browser,
            row.browserVersion,
            row.capture,
            row.plan,
            row.planVersion,
            row.test,
            row.commands,
            row.output,
          ]);
          const existing = rows.get(key);
          if (existing) {
            existing.n += 1;
            if (!existing.reports.includes(report.id)) existing.reports.push(report.id);
          } else {
            rows.set(key, { ...row, n: 1, reports: [report.id] });
          }
        }
      }
    }
  }

  const all = [...rows.values()].sort((a, b) => {
    const k = (r) => `${r.reader} ${r.atVersion} ${r.plan} ${r.test} ${r.output}`;
    const ka = k(a);
    const kb = k(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

  const perReader = {};
  for (const r of all) {
    const p = (perReader[r.reader] ??= {
      rows: 0,
      observations: 0,
      automation: 0,
      human: 0,
      versions: {},
    });
    p.rows += 1;
    p.observations += r.n;
    p[r.capture] += 1;
    p.versions[r.atVersion] = (p.versions[r.atVersion] ?? 0) + 1;
  }

  // Refuse to emit rather than write a snapshot of nothing. A downstream
  // "non-empty per reader" assertion cannot catch an empty snapshot if the
  // extractor is willing to produce one.
  for (const reader of Object.values(READERS)) {
    if (!perReader[reader] || perReader[reader].rows === 0) {
      throw new Error(
        `refusing to emit: zero rows for ${reader}. A snapshot of nothing passes every ` +
          'non-empty assertion downstream that exists to catch exactly this.',
      );
    }
  }

  const digest = createHash('sha256')
    .update(JSON.stringify(all.map((r) => [r.reader, r.atVersion, r.commands, r.output, r.n])))
    .digest('hex');

  const snapshot = {
    generator: 'packages/at-vocab/scripts/extract-aria-at-recordings.mjs',
    endpoint: ENDPOINT,
    harvestedAt: new Date().toISOString().slice(0, 10),
    note:
      'Recorded utterances from W3C ARIA-AT finalized test plan reports. This is a SAMPLE: it ' +
      'can refute a table outright, and can confirm only the APG shapes it covers. The absence ' +
      'of a row is never evidence that a reader was silent.',
    finalizedReports: list.length,
    rowDigestSha256: digest,
    perReader,
    dropped,
    /**
     * Report-level provenance, keyed by the ids each row carries in `reports`.
     * Kept out of the rows so that "was this contested?" and "did the vendor
     * approve it?" are answerable without duplicating both onto 12,000 rows.
     */
    reports: reportIndex,
    rows: all,
  };

  process.stderr.write(
    `\n${all.length} unique rows from ${list.length} reports; dropped ${JSON.stringify(dropped)}\n`,
  );
  process.stdout.write(`${JSON.stringify(snapshot, null, 1)}\n`);
}

main().catch((err) => {
  process.stderr.write(`${err.stack ?? err}\n`);
  process.exitCode = 1;
});
