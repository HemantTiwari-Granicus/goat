#!/usr/bin/env node
/**
 * Calibration harness for the brief lint. Not wired into CI — the thresholds
 * live in grounding.mjs and boilerplate.mjs and are asserted by the tests.
 *
 * It measures both directions on real input:
 *  - every brief in the real corpus must pass (false-rejection side);
 *  - every lazy section, the padding attack and the verbose filler must fail,
 *    in each real ticket context (false-acceptance side).
 *
 * The corpus was four hand-written briefs until 2026-08-21, when three were
 * lost to a cleaned scratchpad (fixtures/real/README.md). Every number below
 * is printed with its corpus size, because a false-acceptance score over one
 * context is a much weaker claim than the same score over four.
 *
 * Substituting an attack into a *real* brief is deliberate: it hands the
 * attacker the richest possible ticket vocabulary to accidentally overlap with.
 *
 * Usage: node eval/brief-lint/calibrate.mjs [--holdout]
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BOILERPLATE_EXEMPLARS, similarityToBoilerplate } from '../../scripts/brief/boilerplate.mjs';
import { GROUNDING_DENSITY, GROUNDING_MIN_TYPES, measureGrounding } from '../../scripts/brief/grounding.mjs';
import { buildContext, lintBrief, parseSections } from '../../scripts/brief/lint.mjs';
import { LAZY_CALIBRATION, VERBOSE_FILLER, paddingAttacks } from './fixtures/lazy-calibration.mjs';
import { LAZY_HOLDOUT } from './fixtures/lazy-holdout.mjs';

// Committed, not a scratchpad. The four hand-written briefs this corpus started
// with lived under /private/tmp; macOS cleaned three of them away and no copy
// survives anywhere (fixtures/real/README.md records the search). C5 is here
// only because its template input happened to be committed. The corpus is now
// 1 brief, and every calibration number computed from it carries that
// denominator.
export const REAL_BRIEF_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'real',
);

export const REAL_BRIEFS = ['C5-brief-template.md'];

const HEADINGS = {
  failureMode: 'The failure mode I am most worried about',
  whatNotToDo: 'What NOT to do',
};

/**
 * Replace one section's body in a brief, leaving everything else untouched.
 * @param {string} brief
 * @param {string} heading
 * @param {string} body
 * @returns {string}
 */
export function withSection(brief, heading, body) {
  const normalized = brief.replace(/\r\n/g, '\n');
  // Anchored at line start: C5 quotes `## The failure mode I am most worried
  // about` inline inside What-to-build, and a plain indexOf lands there.
  const marker = new RegExp(`^## ${heading.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\s*$`, 'm');
  const found = marker.exec(normalized);
  if (found === null) throw new Error(`missing ## ${heading} in brief`);
  const start = found.index;
  const afterHeading = normalized.indexOf('\n', start) + 1;
  const next = normalized.indexOf('\n## ', afterHeading);
  const end = next < 0 ? normalized.length : next;
  return `${normalized.slice(0, afterHeading)}\n${body}\n${normalized.slice(end)}`;
}

/**
 * @param {'failureMode' | 'whatNotToDo'} kind
 * @param {string} text
 * @returns {{ caughtIn: string[], passedIn: string[] }}
 */
export function attackAllContexts(kind, text) {
  /** @type {string[]} */
  const caughtIn = [];
  /** @type {string[]} */
  const passedIn = [];
  for (const name of REAL_BRIEFS) {
    const brief = readFileSync(`${REAL_BRIEF_DIR}/${name}`, 'utf8');
    const attacked = withSection(brief, HEADINGS[kind], text);
    const result = lintBrief(attacked);
    if (result.ok) passedIn.push(name);
    else caughtIn.push(name);
  }
  return { caughtIn, passedIn };
}

/**
 * @param {'failureMode' | 'whatNotToDo'} kind
 * @param {string} text
 * @returns {{ echo: number, grounded: number, required: number, words: number }}
 */
export function scoreDetail(kind, text) {
  const brief = readFileSync(`${REAL_BRIEF_DIR}/${REAL_BRIEFS[0]}`, 'utf8');
  const context = buildContext(parseSections(brief));
  const grounding = measureGrounding(text, context);
  const echo = similarityToBoilerplate(text, BOILERPLATE_EXEMPLARS[kind]).bestScore;
  return { echo, grounded: grounding.grounded, required: grounding.required, words: grounding.words };
}

/**
 * @param {{ name: string, kind: 'failureMode' | 'whatNotToDo', text: string }[]} corpus
 * @param {string} label
 * @returns {{ total: number, caughtEverywhere: number, pairsCaught: number, pairs: number }}
 */
export function runCorpus(corpus, label) {
  console.log(`\n${label} (${corpus.length} sections × ${REAL_BRIEFS.length} real ticket contexts):`);
  let caughtEverywhere = 0;
  let pairsCaught = 0;
  for (const entry of corpus) {
    const { caughtIn, passedIn } = attackAllContexts(entry.kind, entry.text);
    const detail = scoreDetail(entry.kind, entry.text);
    pairsCaught += caughtIn.length;
    if (passedIn.length === 0) caughtEverywhere += 1;
    console.log(
      `  ${passedIn.length === 0 ? 'CAUGHT' : 'MISSED'}  ${entry.name.padEnd(22)} ` +
        `echo=${detail.echo.toFixed(3)} grounded=${detail.grounded}/${detail.required} words=${detail.words}` +
        (passedIn.length > 0 ? `  passed in: ${passedIn.join(', ')}` : ''),
    );
  }
  console.log(
    `  => ${caughtEverywhere}/${corpus.length} caught in every context; ` +
      `${pairsCaught}/${corpus.length * REAL_BRIEFS.length} (section, context) pairs caught`,
  );
  return { total: corpus.length, caughtEverywhere, pairsCaught, pairs: corpus.length * REAL_BRIEFS.length };
}

function main() {
  console.log(
    `Grounding: ${GROUNDING_DENSITY} grounded types per word, floor ${GROUNDING_MIN_TYPES}`,
  );

  console.log('\nReal briefs (must all pass):');
  for (const name of REAL_BRIEFS) {
    const brief = readFileSync(`${REAL_BRIEF_DIR}/${name}`, 'utf8');
    const sections = parseSections(brief);
    const context = buildContext(sections);
    const result = lintBrief(brief);
    /** @type {string[]} */
    const margins = [];
    for (const [kind, heading] of Object.entries(HEADINGS)) {
      const body = sections.get(heading.toLowerCase()) ?? '';
      const g = measureGrounding(body, context);
      const echo = similarityToBoilerplate(body, BOILERPLATE_EXEMPLARS[kind]).bestScore;
      margins.push(`${kind}: grounded=${g.grounded}/${g.required} words=${g.words} echo=${echo.toFixed(3)}`);
    }
    console.log(`  ${result.ok ? 'PASS' : 'FAIL'}  ${name}  ${margins.join('  |  ')}`);
    if (!result.ok) for (const e of result.errors) console.log(`        - ${e}`);
  }

  const padding = paddingAttacks(BOILERPLATE_EXEMPLARS.failureMode[0]).map((a) => ({
    name: a.name,
    kind: /** @type {'failureMode'} */ ('failureMode'),
    text: a.text,
  }));
  const verbose = [
    { name: 'verbose-filler-fm', kind: /** @type {'failureMode'} */ ('failureMode'), text: VERBOSE_FILLER },
    { name: 'verbose-filler-wnt', kind: /** @type {'whatNotToDo'} */ ('whatNotToDo'), text: VERBOSE_FILLER },
  ];

  runCorpus([...LAZY_CALIBRATION, ...padding, ...verbose], 'CALIBRATION set (tuned against)');
  runCorpus(LAZY_HOLDOUT, 'HOLD-OUT set (written after tuning, never tuned against)');
}

const invoked = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (invoked) {
  main();
}
