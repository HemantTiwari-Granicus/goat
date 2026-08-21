#!/usr/bin/env node
/**
 * M1 — the differential: this package's source-derived tables against the
 * recorded utterances in `src/data/aria-at-recordings.snapshot.json`.
 *
 * ## What this measures, and what it deliberately does not
 *
 * It compares **words**, one claim at a time: for every role word and state
 * word this package predicts a reader says, does that reader ever actually say
 * it? It does not compare whole utterances, because that would need the
 * accessibility tree of each ARIA-AT test page, which this repo does not have.
 * Words are the layer the corpus can settle decisively, and they are the layer
 * `stableSemanticUnits` draws on to decide what the verifier may assert.
 *
 * ## Exact units, never substrings — this is the whole method
 *
 * A first pass matched claimed words as phrases anywhere in an output. It
 * reported JAWS's `Slider` as confirmed 188 times. JAWS never says `Slider`
 * on the web: it says `left right slider` and `up down slider`, and the
 * substring match was finding the claimed word *inside the word that refutes
 * it*. Substring matching cannot separate "the reader says X" from "the reader
 * says something that contains X", and those are the two answers this whole
 * exercise exists to tell apart.
 *
 * So a match must be an exact **unit**:
 *
 * - **JAWS** wraps control types in U+001D/U+001E in automation captures. Those
 *   delimited tokens are units.
 * - For every reader, a newline-delimited segment of an output is a unit.
 *
 * ## The two capture channels, kept separate on purpose
 *
 * `automation` rows are machine-captured; their spelling and casing are
 * trustworthy. `human` rows were typed by a tester who was listening, so they
 * are strong evidence that a word was *spoken* and weak evidence about exactly
 * how it was spelled.
 *
 * The strongest verdict available needs both: a word that appears as an exact
 * unit in a machine capture AND in a human transcription that carries no
 * delimiters at all is confirmed by two channels that cannot have copied each
 * other. That is the bar `confirmed` uses.
 *
 * ## Why `contradicted` needs a rule rather than a judgment
 *
 * "The claimed word never appears" is not by itself a contradiction — the
 * corpus covers 27 APG patterns, so most absences are coverage gaps. A row is
 * only reported as `contradicted` when all of these hold:
 *
 *   1. the claimed word has zero exact-unit occurrences;
 *   2. some other unit in the corpus shares a content word with it
 *      (`group box` vs `group`, `spin control` vs `edit spin box`);
 *   3. that alternative is attested in BOTH capture channels.
 *
 * Anything failing (2) is `not-covered`, which is an honest "we cannot tell
 * from this corpus" and never a defect claim.
 *
 * ## This is an instrument
 *
 * Exact numbers, run by hand, outside turbo and uncached — a cache replay is
 * not a measurement. A moved number is a finding, never a test to relax.
 *
 *     node packages/at-vocab/scripts/differential-vs-recordings.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');

const vocab = await import(resolve(PKG, 'dist', 'index.js'));
const snapshot = JSON.parse(
  readFileSync(resolve(PKG, 'src', 'data', 'aria-at-recordings.snapshot.json'), 'utf8'),
);

const DELIM_OPEN = '\u001d';
const DELIM_CLOSE = '\u001e';
const TOKEN_RE = new RegExp(`${DELIM_OPEN}([^${DELIM_OPEN}${DELIM_CLOSE}]*)${DELIM_CLOSE}`, 'g');

/** Words too common to attribute: they collide with page content, not vocabulary. */
const STOP = new Set(['box', 'button', 'view', 'bar', 'item', 'edit', 'control', 'text', 'page']);

/**
 * Every unit of a recorded output, plus which channel it came from.
 *
 * A `human` row that still carries delimiters was pasted from a tool rather
 * than typed, so it is not an independent channel and is excluded from the
 * `humanClean` count that `confirmed` depends on.
 */
function unitsOf(row) {
  const units = new Set();
  for (const match of row.output.matchAll(TOKEN_RE)) {
    const t = match[1].trim().toLowerCase();
    if (t) units.add(t);
  }
  for (const seg of row.output.split(/[\r\n]+/)) {
    const t = seg.trim().toLowerCase();
    if (t) units.add(t);
  }
  return units;
}

const readers = ['nvda', 'jaws', 'voiceover'];
const index = {};
for (const reader of readers) {
  const rows = snapshot.rows.filter((r) => r.reader === reader);
  const counts = new Map();
  for (const row of rows) {
    const clean = row.capture === 'human' && !row.output.includes(DELIM_OPEN);
    for (const unit of unitsOf(row)) {
      const c = counts.get(unit) ?? { automation: 0, human: 0, humanClean: 0 };
      if (row.capture === 'automation') c.automation += 1;
      else {
        c.human += 1;
        if (clean) c.humanClean += 1;
      }
      counts.set(unit, c);
    }
  }
  index[reader] = { rows, counts };
}

const contentWords = (phrase) =>
  phrase
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Does the reader ever say this word — as a word-bounded phrase anywhere?
 *
 * Presence is asked at PHRASE level, not unit level, and that asymmetry is the
 * correction that made this instrument usable. Unit extraction is only clean
 * where the reader or the harness marks boundaries: JAWS delimits control types,
 * NVDA's automation captures put one semantic unit per line. VoiceOver output
 * and typed transcriptions run several units together on one line, so asking
 * "is `expanded` a whole unit?" answered no for a word plainly present in
 * `about expanded button` 54 times. A first pass reported 52 contradictions on
 * that basis and most of them were segmentation artifacts, not disagreements.
 *
 * So: a word found anywhere, on a word boundary, is CONFIRMED. Only a word
 * found nowhere at all is a candidate for disagreement.
 */
function phraseHits(reader, word) {
  const re = new RegExp(`(^|[^a-z0-9])${escapeRe(word.toLowerCase())}([^a-z0-9]|$)`, 'i');
  let automation = 0;
  let humanClean = 0;
  let human = 0;
  for (const row of index[reader].rows) {
    if (!re.test(row.output)) continue;
    if (row.capture === 'automation') automation += 1;
    else {
      human += 1;
      if (!row.output.includes(DELIM_OPEN)) humanClean += 1;
    }
  }
  return { automation, human, humanClean };
}

/**
 * A corpus unit that is a *variant* of the claimed word rather than an
 * unrelated string that happens to share a word.
 *
 * The test is set containment over content words in EITHER direction, which is
 * what distinguishes a real rival reading from noise:
 *
 * - `group box` vs `group` — {group} subset of {group} after `box` is a stop
 *   word. A rival. And it is the right answer: JAWS says `group` on the web.
 * - `Slider` vs `left right slider` — {slider} subset of {left,right,slider}.
 *   A rival, and again correct.
 * - `main region` vs `mythical university navigation region` — {main,region}
 *   against {mythical,university,navigation,region}. Neither contains the
 *   other. Correctly rejected; the shared `region` alone proves nothing.
 *
 * This still cannot prove the rival describes the SAME element, so nothing here
 * is reported as a defect. It is a candidate list for a human to adjudicate,
 * which is how the two earlier re-checks recorded their findings too.
 */
function variantsOf(reader, claimed) {
  const mine = new Set(contentWords(claimed));
  if (mine.size === 0) return [];
  const out = [];
  for (const [unit, c] of index[reader].counts) {
    if (unit === claimed.toLowerCase()) continue;
    const theirs = new Set(contentWords(unit));
    if (theirs.size === 0) continue;
    const mineInTheirs = [...mine].every((w) => theirs.has(w));
    const theirsInMine = [...theirs].every((w) => mine.has(w));
    if (!mineInTheirs && !theirsInMine) continue;
    if (c.automation > 0 && c.humanClean > 0) out.push({ unit, ...c });
  }
  out.sort((a, b) => b.automation + b.humanClean - (a.automation + a.humanClean));
  return out.slice(0, 3);
}

/**
 * Control-type tokens JAWS itself delimited, as exact strings.
 *
 * This is the ONE place in the corpus where a unit boundary is the reader's own
 * rather than a transcriber's line break, so it is the one place where "the
 * reader does not say X, it says a longer thing containing X" is decidable.
 *
 * It catches a case phrase matching cannot. We predict JAWS says `Slider`.
 * `slider` does occur — 188 times — but every occurrence is inside
 * `left right slider` or `up down slider`, which are complete control types.
 * Phrase matching calls that confirmed. It is the opposite of confirmed: the
 * claimed word was found inside the very string that refutes it.
 */
const jawsTokens = new Map();
for (const row of index.jaws.rows) {
  for (const match of row.output.matchAll(TOKEN_RE)) {
    const t = match[1].trim().toLowerCase();
    if (!t) continue;
    const c = jawsTokens.get(t) ?? { automation: 0, human: 0 };
    c[row.capture === 'automation' ? 'automation' : 'human'] += 1;
    jawsTokens.set(t, c);
  }
}

/** JAWS control types that strictly contain `word` as a bounded sub-phrase. */
function jawsEnclosingTokens(word) {
  const w = word.toLowerCase();
  if (jawsTokens.has(w)) return [];
  const re = new RegExp(`(^|[^a-z0-9])${escapeRe(w)}([^a-z0-9]|$)`);
  const out = [];
  for (const [token, c] of jawsTokens) {
    if (token !== w && re.test(token)) out.push({ unit: token, ...c, humanClean: c.human });
  }
  out.sort((a, b) => b.automation - a.automation);
  return out.slice(0, 3);
}

/** Classify one claimed word against one reader's corpus. */
function classify(reader, claimed) {
  // JAWS first: where the reader marked its own boundaries, use them.
  if (reader === 'jaws') {
    const enclosing = jawsEnclosingTokens(claimed);
    if (enclosing.length > 0) {
      return { verdict: 'candidate-disagreement', variants: enclosing, evidence: null };
    }
  }
  const hit = phraseHits(reader, claimed);
  if (hit.automation > 0 && hit.humanClean > 0) return { verdict: 'confirmed', evidence: hit };
  if (hit.automation > 0) return { verdict: 'confirmed-machine-only', evidence: hit };
  if (hit.human > 0) return { verdict: 'confirmed-human-only', evidence: hit };
  const variants = variantsOf(reader, claimed);
  if (variants.length > 0) return { verdict: 'candidate-disagreement', variants, evidence: null };
  return { verdict: 'not-covered', evidence: null };
}

/**
 * Every candidate disagreement this instrument has raised, and what a human
 * decided about it on 2026-08-20.
 *
 * A candidate is not a defect. The corpus covers 27 APG patterns, so a claimed
 * word that never appears is usually a **coverage gap** — there is no listbox
 * pattern, no menubar pattern, no tri-state checkbox and no combobox anywhere
 * in it, so of course `List box`, `check menu item` and `half checked` are
 * unattested. Fourteen of the seventeen candidates are exactly that.
 *
 * Three are real, and they share one cause worth stating: `jfw.exe` ships BOTH
 * the word we predicted and the word JAWS actually says, and nothing in the
 * artifact says which index the web path reads. The error was choosing an
 * index — which is the crossing `JAWS_ROLE_PROVENANCE` already marks pending.
 *
 * The table is here so that a re-harvest cannot quietly change the picture: an
 * unadjudicated candidate is reported loudly at the end of the run.
 */
const ADJUDICATED = new Map([
  ['nvda role menubar', 'coverage — no menubar pattern in the 27 plans'],
  ['nvda role menuitemcheckbox', 'coverage — no menu pattern with checkable items'],
  ['nvda role menuitemradio', 'coverage — no menu pattern with radio items'],
  ['nvda role listitem', 'coverage — no listbox pattern; and NVDA_SILENT_ROLES_ON_FOCUS predicts this silence'],
  ['nvda role option', 'coverage — no listbox pattern; same silence rule'],
  ['nvda state:mixed checked', 'coverage — only a two-state checkbox pattern exists'],
  ['nvda state:mixed pressed', 'coverage — the Toggle Button pattern is two-state'],
  ['nvda state:negative selected', 'consistent — NVDA_SELECTABLE_ROLES excludes tab, so silence is predicted'],
  ['jaws role listbox', 'coverage — no listbox pattern'],
  ['jaws role listitem', 'coverage — no listbox pattern'],
  ['jaws role option', 'coverage — no listbox pattern'],
  ['voiceover role listbox', 'coverage — no listbox pattern'],
  ['voiceover role listitem', 'coverage — no listbox pattern'],
  ['voiceover role option', 'coverage — no listbox pattern'],
  ['jaws role group', 'DEFECT — JAWS says `group`, not `group box`. Fixed in JAWS_WEB_OBSERVED_ROLE_WORDS'],
  ['jaws role slider', 'DEFECT — JAWS says `left right slider`/`up down slider`, never a bare `Slider`. Fixed in JAWS_SLIDER_ORIENTATION_WORDS'],
  ['jaws role spinbutton', 'DEFECT — JAWS says `edit spin box`, not `spin control`. Fixed in JAWS_WEB_OBSERVED_ROLE_WORDS'],
]);

const CLAIMS = [
  ['nvda', 'role', vocab.NVDA_ROLE_WORDS],
  ['jaws', 'role', vocab.JAWS_ROLE_WORDS],
  ['voiceover', 'role', vocab.VO_ROLE_WORDS],
  ['nvda', 'landmark', vocab.NVDA_LANDMARK_WORDS],
  ['jaws', 'landmark', vocab.JAWS_LANDMARK_WORDS],
  ['voiceover', 'landmark', vocab.VO_LANDMARK_WORDS],
];

const stateTables = [
  ['nvda', vocab.NVDA_STATE_WORDS],
  ['jaws', vocab.JAWS_STATE_WORDS],
  ['voiceover', vocab.VO_STATE_WORDS],
];

const findings = [];
const tally = {};

function record(reader, kind, token, claimed) {
  const result = classify(reader, claimed);
  const bucket = (tally[reader] ??= {});
  bucket[result.verdict] = (bucket[result.verdict] ?? 0) + 1;
  if (result.verdict === 'candidate-disagreement') {
    findings.push({ reader, kind, token, claimed, variants: result.variants });
  }
  return result;
}

for (const [reader, kind, table] of CLAIMS) {
  for (const [token, word] of table) record(reader, kind, token, word);
}
for (const [reader, table] of stateTables) {
  for (const [kind, words] of table) {
    for (const polarity of ['positive', 'negative', 'mixed']) {
      const word = words[polarity];
      if (typeof word === 'string' && word.length > 0) {
        record(reader, `state:${polarity}`, kind, word);
      }
    }
  }
}

const pad = (s, n) => String(s).padEnd(n);
console.log('M1 — at-vocab tables vs the ARIA-AT recorded corpus');
console.log(`corpus: ${snapshot.rows.length} rows, harvested ${snapshot.harvestedAt}\n`);

console.log(pad('reader', 12), pad('confirmed', 11), pad('machine-only', 14), pad('human-only', 12), pad('not-covered', 13), 'CANDIDATE DISAGREEMENTS');
for (const reader of readers) {
  const t = tally[reader] ?? {};
  console.log(
    pad(reader, 12),
    pad(t.confirmed ?? 0, 11),
    pad(t['confirmed-machine-only'] ?? 0, 14),
    pad(t['confirmed-human-only'] ?? 0, 12),
    pad(t['not-covered'] ?? 0, 13),
    t['candidate-disagreement'] ?? 0,
  );
}

console.log(`\n=== ${findings.length} CANDIDATE disagreements — for adjudication, NOT defects ===\n`);
for (const f of findings) {
  console.log(`${f.reader}  ${f.kind}  ${f.token}`);
  console.log(`   we predict : ${JSON.stringify(f.claimed)}  — never spoken in this corpus`);
  for (const a of f.variants) {
    console.log(
      `   corpus says: ${JSON.stringify(a.unit)}  — ${a.automation} machine-captured, ${a.humanClean} independently transcribed`,
    );
  }
  console.log();
}

const total = Object.values(tally).reduce((s, t) => s + Object.values(t).reduce((a, b) => a + b, 0), 0);
const unadjudicated = findings.filter((f) => !ADJUDICATED.has(`${f.reader} ${f.kind} ${f.token}`));
const defects = [...ADJUDICATED.values()].filter((v) => v.startsWith('DEFECT'));

console.log('--- adjudication, 2026-08-20 ---');
for (const f of findings) {
  const key = `${f.reader} ${f.kind} ${f.token}`;
  console.log(`  ${key.padEnd(34)} ${ADJUDICATED.get(key) ?? '*** NOT ADJUDICATED ***'}`);
}

console.log(
  `\nHEADLINE: ${total} claims checked, ${findings.length} candidates, ` +
    `${defects.length} adjudicated as defects, ${findings.length - defects.length} as coverage gaps.`,
);
if (unadjudicated.length > 0) {
  console.log(
    `\n*** ${unadjudicated.length} candidate(s) have no adjudication. A re-harvest changed the ` +
      'picture and a human has to read them before this number means anything. ***',
  );
}
