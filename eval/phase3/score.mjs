/**
 * The Phase 3 metric (docs/plans/phase3.md section 4).
 *
 * Reads a predictions file and `labels.json`, and emits precision, recall,
 * abstention and param-slot agreement - for as many (arm, condition) pairs as
 * you hand it, printed side by side.
 *
 * THIS FILE CONTAINS NO CLASSIFIER LOGIC. It never opens a ticket, never sees
 * a description, and has no notion of a keyword. Predictions arrive as JSON on
 * disk. Its correctness does not depend on who produced them, which is the only
 * way a scorer can be evidence about the thing it scores.
 *
 * Reporting a number without its condition is the failure mode this file exists
 * to prevent, so every number printed here carries its arm and its condition,
 * and the CLI refuses a prediction argument that does not name both.
 *
 *   node eval/phase3/score.mjs baseline:full=preds/baseline.full.json \
 *                              baseline:prose=preds/baseline.prose.json \
 *                              model:full=preds/model.full.json \
 *                              model:prose=preds/model.prose.json
 *
 *   node eval/phase3/score.mjs --self-test     # prove the instrument works
 *
 * Predictions file format - an object keyed by ticket:
 *
 *   {
 *     "DMSMVR-5192": { "key": "pattern:composite-arrow-boundary",
 *                      "params": { "composite": "the main navigation" } },
 *     "DMSMVR-4584": { "abstained": true, "reason": "cannot tell trap from entry" }
 *   }
 *
 * Optional per-ticket: `fixtureSelectors: { slot: "#css" }`, reported ONLY under
 * the labelled upper bound (docs/plans/phase3.md section 3 level 3) and never mixed in.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_LABELS = join(HERE, 'labels.json');
export const CONDITIONS = ['full', 'prose'];

/**
 * The threshold at which a param phrase counts as agreement. Arbitrary, and
 * named so that it can be argued with. `meanF1` is reported alongside every
 * agreement count precisely so no conclusion rests on this constant.
 */
export const PARAM_AGREEMENT_THRESHOLD = 0.5;

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------
export function loadLabels(path = DEFAULT_LABELS) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const inScope = [];
  const outOfScope = [];
  for (const [key, t] of Object.entries(raw.tickets)) (t.inScope ? inScope : outOfScope).push(key);
  const keySpace = [...Object.keys(raw.keySpace.act ?? {}), ...Object.keys(raw.keySpace.pattern ?? {})].sort();
  return { raw, tickets: raw.tickets, inScope: inScope.sort(), outOfScope: outOfScope.sort(), keySpace };
}

// ---------------------------------------------------------------------------
// Param-phrase agreement (docs/plans/phase3.md section 3 level 2)
// ---------------------------------------------------------------------------
const STOP = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'for', 'to', 'and', 'or', 'its', 'with',
  'that', 'this', 'at', 'by', 'is', 'are', 'it', 'as', 'from', 'into',
]);

export function tokens(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t));
}

/** Token-set F1. Symmetric, order-free, and it does not reward padding. */
export function tokenF1(a, b) {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const t of A) if (B.has(t)) hit++;
  if (!hit) return 0;
  const p = hit / A.size;
  const r = hit / B.size;
  return (2 * p * r) / (p + r);
}

/**
 * Best agreement between a predicted phrase and the frozen ground-truth phrase
 * or any of its adjudicated variants. A `count` slot is decided numerically
 * when both sides are numbers, because "2" and "two" agreeing by luck of
 * tokenisation is not a measurement.
 */
export function scoreSlot(slotSpec, predicted) {
  if (predicted === undefined || predicted === null || String(predicted).trim() === '') {
    return { filled: false, f1: 0, agreed: false, matched: null };
  }
  const candidates = [slotSpec.phrase, ...(slotSpec.accepted ?? [])];
  if (slotSpec.kind === 'count') {
    const p = Number(String(predicted).trim());
    const g = Number(String(slotSpec.phrase).trim());
    if (Number.isFinite(p) && Number.isFinite(g)) {
      return { filled: true, f1: p === g ? 1 : 0, agreed: p === g, matched: p === g ? slotSpec.phrase : null };
    }
  }
  let best = 0;
  let matched = null;
  for (const c of candidates) {
    const f = tokenF1(predicted, c);
    if (f > best) {
      best = f;
      matched = c;
    }
  }
  return { filled: true, f1: best, agreed: best >= PARAM_AGREEMENT_THRESHOLD, matched };
}

// ---------------------------------------------------------------------------
// Scoring one (arm, condition)
// ---------------------------------------------------------------------------
/**
 * Three disjoint buckets per in-scope ticket, and every ticket lands in exactly
 * one:
 *
 *   emitted   - a key was produced and stands as an answer
 *   abstained - the arm declined, explicitly
 *   missing   - no entry in the file at all
 *
 * `missing` is separated from `abstained` on purpose. Both cost recall equally,
 * but a silent gap is a harness bug wearing an abstention's clothes, and a run
 * that scores 100% precision on two tickets because eight fell out of the file
 * must be readable as such.
 */
export function score({ labels, predictions, arm, condition }) {
  const rows = [];
  const abstentions = [];
  const malformed = [];
  const outOfScopeEmissions = [];
  const unknownTickets = [];

  for (const key of Object.keys(predictions)) {
    if (labels.inScope.includes(key)) continue;
    if (labels.outOfScope.includes(key)) {
      const p = predictions[key];
      if (p && !p.abstained && p.key) outOfScopeEmissions.push({ ticket: key, key: p.key });
    } else {
      unknownTickets.push(key);
    }
  }

  for (const ticket of labels.inScope) {
    const label = labels.tickets[ticket];
    const p = predictions[ticket];
    const row = { ticket, actual: label.key, predicted: null, verdict: null, note: '' };

    if (p === undefined) {
      row.verdict = 'MISSING';
      row.note = 'no entry in predictions file';
      abstentions.push({ ticket, reason: '(no entry in predictions file)', kind: 'missing' });
      rows.push(row);
      continue;
    }
    if (typeof p !== 'object' || p === null || Array.isArray(p)) {
      malformed.push({ ticket, why: 'entry is not an object' });
      row.verdict = 'MISSING';
      row.note = 'malformed entry';
      abstentions.push({ ticket, reason: '(malformed entry)', kind: 'missing' });
      rows.push(row);
      continue;
    }

    const hasKey = typeof p.key === 'string' && p.key.trim() !== '';
    if (p.abstained === true) {
      if (hasKey) malformed.push({ ticket, why: 'abstained:true AND a key - counted as an abstention' });
      const reason = typeof p.reason === 'string' && p.reason.trim() ? p.reason.trim() : null;
      if (!reason) malformed.push({ ticket, why: 'abstained with no reason - docs/plans/phase3.md section 4 requires one' });
      row.verdict = 'ABSTAIN';
      row.note = reason ?? '(no reason given)';
      abstentions.push({ ticket, reason: reason ?? '(no reason given)', kind: 'abstained' });
      rows.push(row);
      continue;
    }
    if (!hasKey) {
      malformed.push({ ticket, why: 'neither a key nor abstained:true' });
      row.verdict = 'ABSTAIN';
      row.note = '(no key, no abstention - malformed)';
      abstentions.push({ ticket, reason: '(no key, no abstention - malformed)', kind: 'abstained' });
      rows.push(row);
      continue;
    }

    row.predicted = p.key;
    if (p.key === label.key) {
      row.verdict = 'CORRECT';
    } else if (!labels.keySpace.includes(p.key)) {
      row.verdict = 'WRONG';
      row.note = 'key is not in the key space';
      row.wrongKind = 'unknown-key';
    } else if ((label.acknowledgedAlternateKeys ?? []).includes(p.key)) {
      row.verdict = 'WRONG';
      row.note = 'acknowledged alternate reading - see labels.json ambiguity';
      row.wrongKind = 'acknowledged-alternate';
    } else {
      row.verdict = 'WRONG';
      row.wrongKind = 'other';
    }
    rows.push(row);
  }

  const emitted = rows.filter((r) => r.verdict === 'CORRECT' || r.verdict === 'WRONG');
  const correct = rows.filter((r) => r.verdict === 'CORRECT');
  const wrong = rows.filter((r) => r.verdict === 'WRONG');
  const abstained = rows.filter((r) => r.verdict === 'ABSTAIN');
  const missing = rows.filter((r) => r.verdict === 'MISSING');
  const n = labels.inScope.length;

  // ---- params, on correctly-keyed tickets only ----------------------------
  // A wrong key does not define which slots were required, so there is nothing
  // to score against. Reported separately and NEVER folded into the key number.
  const paramRows = [];
  for (const r of correct) {
    const label = labels.tickets[r.ticket];
    const pred = predictions[r.ticket]?.params ?? {};
    for (const [slot, spec] of Object.entries(label.params ?? {})) {
      paramRows.push({ ticket: r.ticket, slot, groundTruth: spec.phrase, predicted: pred[slot] ?? null, ...scoreSlot(spec, pred[slot]) });
    }
  }
  const slotsRequired = paramRows.length;
  const slotsFilled = paramRows.filter((p) => p.filled).length;
  const slotsAgreed = paramRows.filter((p) => p.agreed).length;
  const meanF1 = slotsRequired ? paramRows.reduce((s, p) => s + p.f1, 0) / slotsRequired : null;

  // ---- fixture selectors: the labelled upper bound, NOT EVIDENCE ----------
  const selectorRows = [];
  for (const ticket of labels.inScope) {
    const supplied = predictions[ticket]?.fixtureSelectors;
    if (!supplied) continue;
    const truth = labels.tickets[ticket].fixtureSelectorsOptimisticUpperBound ?? {};
    for (const [slot, sel] of Object.entries(supplied)) {
      selectorRows.push({ ticket, slot, predicted: sel, truth: truth[slot] ?? null, exact: String(sel) === String(truth[slot]) });
    }
  }

  return {
    arm,
    condition,
    n,
    rows,
    counts: {
      emitted: emitted.length,
      correct: correct.length,
      wrong: wrong.length,
      abstained: abstained.length,
      missing: missing.length,
    },
    wrongBreakdown: {
      other: wrong.filter((r) => r.wrongKind === 'other').length,
      acknowledgedAlternate: wrong.filter((r) => r.wrongKind === 'acknowledged-alternate').length,
      unknownKey: wrong.filter((r) => r.wrongKind === 'unknown-key').length,
    },
    // n/a, never 1.0 and never 0.0. A system that emitted nothing has no
    // precision, and printing either extreme invites reading it as a score.
    precision: emitted.length ? correct.length / emitted.length : null,
    recall: correct.length / n,
    abstentionRate: (abstained.length + missing.length) / n,
    abstentions,
    malformed,
    outOfScopeEmissions,
    unknownTickets,
    params: { rows: paramRows, slotsRequired, slotsFilled, slotsAgreed, meanF1 },
    fixtureSelectors: {
      rows: selectorRows,
      exact: selectorRows.filter((r) => r.exact).length,
      total: selectorRows.length,
    },
  };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
const pct = (v) => (v === null ? '  n/a ' : (v * 100).toFixed(1).padStart(5) + '%');
const w = (s, n) => String(s).padEnd(n);
const rule = (n = 104) => '='.repeat(n);

export function printReport(results, labels) {
  console.log(rule());
  console.log('PHASE 3 - ticket prose -> compile key. Precision is the gate (docs/plans/phase3.md section 4).');
  console.log(rule());
  console.log(`\nIn scope: ${labels.inScope.length} tickets. Out of scope: ${labels.outOfScope.join(', ') || '(none)'}.`);
  console.log('A run with 4 correct and 6 abstentions beats one with 7 correct and 3 wrong.\n');

  // ---- side by side --------------------------------------------------------
  console.log(rule());
  console.log('SIDE BY SIDE - every number carries its arm AND its condition');
  console.log(rule());
  console.log(`${w('ARM', 14)}${w('CONDITION', 11)}${w('EMIT', 6)}${w('CORR', 6)}${w('WRONG', 7)}${w('ABST', 6)}${w('MISS', 6)}${w('PRECISION', 11)}${w('RECALL', 9)}ABSTAIN`);
  console.log('-'.repeat(104));
  for (const r of results) {
    console.log(
      `${w(r.arm, 14)}${w(r.condition, 11)}${w(r.counts.emitted, 6)}${w(r.counts.correct, 6)}${w(r.counts.wrong, 7)}` +
        `${w(r.counts.abstained, 6)}${w(r.counts.missing, 6)}${w(pct(r.precision), 11)}${w(pct(r.recall), 9)}${pct(r.abstentionRate)}`,
    );
  }

  // The gap between conditions IS the finding (docs/plans/phase3.md section 2).
  const byArm = new Map();
  for (const r of results) {
    if (!byArm.has(r.arm)) byArm.set(r.arm, {});
    byArm.get(r.arm)[r.condition] = r;
  }
  const gaps = [...byArm.entries()].filter(([, c]) => c.full && c.prose);
  if (gaps.length) {
    console.log('\nfull -> prose gap (a large gap says the system works on TRIAGED tickets, not raw ones,');
    console.log('which changes who has to be in the loop):');
    for (const [arm, c] of gaps) {
      const dp = c.full.precision === null || c.prose.precision === null ? null : c.prose.precision - c.full.precision;
      const dr = c.prose.recall - c.full.recall;
      console.log(`  ${w(arm, 14)} precision ${dp === null ? ' n/a' : (dp >= 0 ? '+' : '') + (dp * 100).toFixed(1) + '%'}   recall ${(dr >= 0 ? '+' : '') + (dr * 100).toFixed(1)}%`);
    }
  }

  // ---- per arm -------------------------------------------------------------
  for (const r of results) {
    console.log('\n' + rule());
    console.log(`${r.arm.toUpperCase()} / ${r.condition.toUpperCase()}`);
    console.log(rule());
    console.log(`${w('TICKET', 15)}${w('ACTUAL', 42)}${w('PREDICTED', 42)}VERDICT`);
    console.log('-'.repeat(104));
    for (const row of r.rows) {
      console.log(`${w(row.ticket, 15)}${w(row.actual, 42)}${w(row.predicted ?? '-', 42)}${row.verdict}`);
      if (row.note) console.log(`${' '.repeat(15)}  ^ ${row.note}`);
    }

    console.log(
      `\n  precision ${pct(r.precision)}  (${r.counts.correct}/${r.counts.emitted} keys emitted)   ` +
        `recall ${pct(r.recall)}  (${r.counts.correct}/${r.n})   ` +
        `abstention ${pct(r.abstentionRate)}  (${r.counts.abstained + r.counts.missing}/${r.n})`,
    );
    if (r.counts.wrong) {
      const b = r.wrongBreakdown;
      console.log(`  wrong keys: ${b.other} plain, ${b.acknowledgedAlternate} acknowledged-alternate, ${b.unknownKey} outside the key space`);
    }

    if (r.abstentions.length) {
      console.log('\n  Abstentions, with reasons:');
      for (const a of r.abstentions) console.log(`    ${w(a.ticket, 15)}[${a.kind}] ${a.reason}`);
    }

    // ---- params, scored separately and never summed in --------------------
    console.log('\n  PARAM SLOTS (scored separately - never summed into the key number)');
    if (!r.params.slotsRequired) {
      console.log('    no correctly-keyed tickets, so no slots are defined to score');
    } else {
      console.log(
        `    slots required ${r.params.slotsRequired}   filled ${r.params.slotsFilled}   ` +
          `agreed ${r.params.slotsAgreed}   mean token-F1 ${r.params.meanF1.toFixed(3)}   ` +
          `(agreement threshold ${PARAM_AGREEMENT_THRESHOLD})`,
      );
      for (const p of r.params.rows) {
        console.log(`      ${w(p.ticket, 14)}${w(p.slot, 12)}f1=${p.f1.toFixed(2)} ${p.agreed ? 'agree' : 'DIFFER'}`);
        console.log(`        truth: ${JSON.stringify(p.groundTruth)}`);
        console.log(`        pred : ${JSON.stringify(p.predicted)}`);
      }
    }

    if (r.fixtureSelectors.total) {
      console.log('\n  FIXTURE SELECTORS - OPTIMISTIC UPPER BOUND, NOT EVIDENCE (docs/plans/phase3.md section 3 level 3)');
      console.log(`    exact matches ${r.fixtureSelectors.exact}/${r.fixtureSelectors.total}. The fixture ids are guessable`);
      console.log('    from the ticket key (#t5110-nav <- DMSMVR-5110), so this measures string arithmetic.');
    }

    if (r.malformed.length) {
      console.log('\n  MALFORMED ENTRIES (the file, not the arm):');
      for (const m of r.malformed) console.log(`    ${w(m.ticket, 15)}${m.why}`);
    }
    if (r.outOfScopeEmissions.length) {
      console.log('\n  OUT-OF-SCOPE EMISSIONS (excluded from every number above):');
      for (const o of r.outOfScopeEmissions) console.log(`    ${w(o.ticket, 15)}${o.key}  <- confidently classified a non-a11y ticket`);
    }
    if (r.unknownTickets.length) {
      console.log(`\n  UNKNOWN TICKET KEYS IN FILE (ignored): ${r.unknownTickets.join(', ')}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------
/**
 * A scorer nobody tested is not an instrument.
 *
 * The fixtures below are derived from `labels.json` ONLY - never from ticket
 * text - so this is a fixture generator, not a classifier. Every fixture is
 * WRITTEN TO DISK and then read back through the ordinary CLI path, so what is
 * proven is the path the real measurement uses, not a shortcut around it.
 */
function buildSelfTestFixtures(labels) {
  const wrongKeyFor = (ticket) => labels.keySpace.find((k) => k !== labels.tickets[ticket].key);
  const perfectEntry = (ticket) => {
    const l = labels.tickets[ticket];
    const params = {};
    for (const [slot, spec] of Object.entries(l.params ?? {})) params[slot] = spec.phrase;
    return { key: l.key, params };
  };

  const perfect = {};
  const allWrong = {};
  const allAbstain = {};
  const fourCorrectSixAbstain = {};
  const sevenCorrectThreeWrong = {};
  const halfMissing = {};
  const rightKeyWrongParams = {};
  const pathological = {};

  labels.inScope.forEach((ticket, i) => {
    perfect[ticket] = perfectEntry(ticket);
    allWrong[ticket] = { key: wrongKeyFor(ticket), params: {} };
    allAbstain[ticket] = { abstained: true, reason: 'synthetic: declines everything' };
    fourCorrectSixAbstain[ticket] = i < 4 ? perfectEntry(ticket) : { abstained: true, reason: 'synthetic: low confidence' };
    sevenCorrectThreeWrong[ticket] = i < 7 ? perfectEntry(ticket) : { key: wrongKeyFor(ticket), params: {} };
    if (i < 5) halfMissing[ticket] = perfectEntry(ticket);
    // Right key, every slot filled with the same irrelevant phrase. Proves the
    // param score can FAIL, and that failing it moves neither precision nor
    // recall - the "never summed in" rule, made testable.
    const filled = {};
    for (const slot of Object.keys(labels.tickets[ticket].params ?? {})) filled[slot] = 'the footer copyright notice';
    rightKeyWrongParams[ticket] = { key: labels.tickets[ticket].key, params: filled };
  });

  // One of each structural hazard, so the diagnostics are exercised too.
  const [t0, t1, t2, t3] = labels.inScope;
  pathological[t0] = { key: 'act:does-not-exist' };
  pathological[t1] = { abstained: true };
  pathological[t2] = { params: { composite: 'something' } };
  pathological[t3] = { abstained: true, key: labels.tickets[t3].key, reason: 'both at once' };
  for (const oos of labels.outOfScope) pathological[oos] = { key: 'act:97a4e1' };
  pathological['DMSMVR-9999'] = { key: 'act:97a4e1' };

  return {
    perfect,
    'all-wrong': allWrong,
    'all-abstain': allAbstain,
    'four-correct-six-abstain': fourCorrectSixAbstain,
    'seven-correct-three-wrong': sevenCorrectThreeWrong,
    'half-missing': halfMissing,
    'right-key-wrong-params': rightKeyWrongParams,
    pathological,
  };
}

function selfTest(labelsPath) {
  const labels = loadLabels(labelsPath);
  const dir = join(HERE, '.selftest');
  mkdirSync(dir, { recursive: true });

  const fixtures = buildSelfTestFixtures(labels);
  const scored = {};
  for (const [name, preds] of Object.entries(fixtures)) {
    const file = join(dir, `${name}.json`);
    writeFileSync(file, JSON.stringify(preds, null, 2));
    // Read back from disk deliberately: the scorer must be exercised through
    // the same file-reading path the real measurement uses.
    scored[name] = score({
      labels,
      predictions: JSON.parse(readFileSync(file, 'utf8')),
      arm: name,
      condition: 'full',
    });
  }

  const n = labels.inScope.length;
  const near = (a, b) => a !== null && Math.abs(a - b) < 1e-9;
  const checks = [
    ['n is 10 in-scope tickets', n === 10, `n=${n}`],
    ['perfect: precision 1.000', near(scored.perfect.precision, 1), pct(scored.perfect.precision)],
    ['perfect: recall 1.000', near(scored.perfect.recall, 1), pct(scored.perfect.recall)],
    ['perfect: abstention 0.000', near(scored.perfect.abstentionRate, 0), pct(scored.perfect.abstentionRate)],
    ['perfect: every param slot agrees', scored.perfect.params.slotsAgreed === scored.perfect.params.slotsRequired, `${scored.perfect.params.slotsAgreed}/${scored.perfect.params.slotsRequired}`],
    ['perfect: mean param F1 is 1.000', near(scored.perfect.params.meanF1, 1), String(scored.perfect.params.meanF1)],
    ['all-wrong: precision 0.000', near(scored['all-wrong'].precision, 0), pct(scored['all-wrong'].precision)],
    ['all-wrong: recall 0.000', near(scored['all-wrong'].recall, 0), pct(scored['all-wrong'].recall)],
    ['all-wrong: abstention 0.000', near(scored['all-wrong'].abstentionRate, 0), pct(scored['all-wrong'].abstentionRate)],
    ['all-wrong: no params scored (no correct keys)', scored['all-wrong'].params.slotsRequired === 0, String(scored['all-wrong'].params.slotsRequired)],
    ['all-abstain: precision is n/a, NOT 0 and NOT 1', scored['all-abstain'].precision === null, String(scored['all-abstain'].precision)],
    ['all-abstain: recall 0.000', near(scored['all-abstain'].recall, 0), pct(scored['all-abstain'].recall)],
    ['all-abstain: abstention 1.000', near(scored['all-abstain'].abstentionRate, 1), pct(scored['all-abstain'].abstentionRate)],
    ['all-abstain: every abstention carries a reason', scored['all-abstain'].abstentions.every((a) => a.reason && !a.reason.startsWith('(no reason')), 'ok'],
    ['4-correct/6-abstain: precision 1.000', near(scored['four-correct-six-abstain'].precision, 1), pct(scored['four-correct-six-abstain'].precision)],
    ['4-correct/6-abstain: recall 0.400', near(scored['four-correct-six-abstain'].recall, 0.4), pct(scored['four-correct-six-abstain'].recall)],
    ['4-correct/6-abstain: abstention 0.600', near(scored['four-correct-six-abstain'].abstentionRate, 0.6), pct(scored['four-correct-six-abstain'].abstentionRate)],
    ['7-correct/3-wrong: precision 0.700', near(scored['seven-correct-three-wrong'].precision, 0.7), pct(scored['seven-correct-three-wrong'].precision)],
    ['7-correct/3-wrong: recall 0.700', near(scored['seven-correct-three-wrong'].recall, 0.7), pct(scored['seven-correct-three-wrong'].recall)],
    [
      'docs/plans/phase3.md section 4 ordering: 4-correct/6-abstain OUTRANKS 7-correct/3-wrong on precision',
      scored['four-correct-six-abstain'].precision > scored['seven-correct-three-wrong'].precision,
      `${pct(scored['four-correct-six-abstain'].precision)} > ${pct(scored['seven-correct-three-wrong'].precision)}`,
    ],
    ['half-missing: 5 counted as MISSING, not silently dropped', scored['half-missing'].counts.missing === 5, String(scored['half-missing'].counts.missing)],
    ['half-missing: precision still 1.000 (missing does not fake a wrong)', near(scored['half-missing'].precision, 1), pct(scored['half-missing'].precision)],
    ['half-missing: recall 0.500 (missing costs recall)', near(scored['half-missing'].recall, 0.5), pct(scored['half-missing'].recall)],
    ['all-wrong: none of the 10 lands on an acknowledged alternate', scored['all-wrong'].wrongBreakdown.other === 10, `other=${scored['all-wrong'].wrongBreakdown.other}`],
    ['right-key/wrong-params: precision and recall untouched at 1.000', near(scored['right-key-wrong-params'].precision, 1) && near(scored['right-key-wrong-params'].recall, 1), 'unmoved'],
    ['right-key/wrong-params: every slot FILLED', scored['right-key-wrong-params'].params.slotsFilled === scored['right-key-wrong-params'].params.slotsRequired, `${scored['right-key-wrong-params'].params.slotsFilled}/${scored['right-key-wrong-params'].params.slotsRequired}`],
    ['right-key/wrong-params: zero slots AGREE - the param metric can fail', scored['right-key-wrong-params'].params.slotsAgreed === 0, `agreed=${scored['right-key-wrong-params'].params.slotsAgreed}`],
    ['right-key/wrong-params: mean param F1 below 0.2', scored['right-key-wrong-params'].params.meanF1 < 0.2, scored['right-key-wrong-params'].params.meanF1.toFixed(3)],
    ['pathological: a key outside the key space is WRONG, not ignored', scored.pathological.wrongBreakdown.unknownKey === 1, String(scored.pathological.wrongBreakdown.unknownKey)],
    ['pathological: abstain-with-no-reason is flagged malformed', scored.pathological.malformed.some((m) => /no reason/.test(m.why)), 'flagged'],
    ['pathological: entry with neither key nor abstained is flagged', scored.pathological.malformed.some((m) => /neither/.test(m.why)), 'flagged'],
    ['pathological: abstained:true WITH a key counts as abstention and is flagged', scored.pathological.malformed.some((m) => /abstained:true AND a key/.test(m.why)) && scored.pathological.rows.find((r) => r.ticket === labels.inScope[3]).verdict === 'ABSTAIN', 'flagged'],
    ['pathological: a key emitted for the out-of-scope ticket moves no number', scored.pathological.outOfScopeEmissions.length === labels.outOfScope.length && scored.pathological.counts.emitted + scored.pathological.counts.abstained + scored.pathological.counts.missing === n, 'isolated'],
    ['pathological: an unknown ticket key in the file is reported, not scored', scored.pathological.unknownTickets.includes('DMSMVR-9999'), 'reported'],
    ['every ticket lands in exactly one bucket, in every fixture', Object.values(scored).every((s) => s.counts.emitted + s.counts.abstained + s.counts.missing === n), 'disjoint'],
  ];

  console.log(rule());
  console.log('SELF-TEST - synthetic predictions written to eval/phase3/.selftest/ and scored through the CLI path');
  console.log(rule());
  let failed = 0;
  for (const [name, ok, actual] of checks) {
    if (!ok) failed++;
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${w(name, 78)} ${actual}`);
  }
  console.log('-'.repeat(104));
  console.log(`${checks.length - failed}/${checks.length} checks passed.`);
  if (failed) {
    console.log('\nThe scorer is wrong. Nothing measured with it means anything until this is green.');
    process.exitCode = 1;
    return;
  }

  console.log('\nAnd the same three fixtures rendered the way a real run would print them:\n');
  printReport([scored.perfect, scored['all-wrong'], scored['all-abstain']], labels);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
const USAGE = `
usage:
  node eval/phase3/score.mjs <arm>:<condition>=<predictions.json> [...]
  node eval/phase3/score.mjs --self-test

options:
  --labels=<path>   default eval/phase3/labels.json
  --json            machine-readable output

<condition> must be one of: ${CONDITIONS.join(', ')}. It is mandatory. Reporting a
number without its condition is the failure mode this file exists to prevent.
`;

export const isMain = (url) => process.argv[1] && fileURLToPath(url) === resolve(process.argv[1]);

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    if (!hit) return undefined;
    return hit.includes('=') ? hit.split('=').slice(1).join('=') : true;
  };
  const labelsPath = typeof flag('labels') === 'string' ? flag('labels') : DEFAULT_LABELS;

  if (flag('self-test') === true) {
    selfTest(labelsPath);
  } else {
    const specs = args.filter((a) => !a.startsWith('--'));
    if (!specs.length) {
      console.log(USAGE);
      process.exitCode = 2;
    } else {
      const labels = loadLabels(labelsPath);
      const results = [];
      for (const spec of specs) {
        const m = /^([^:=]+):([^:=]+)=(.+)$/.exec(spec);
        if (!m) {
          console.error(`bad argument ${JSON.stringify(spec)} - expected <arm>:<condition>=<path>`);
          process.exitCode = 2;
          break;
        }
        const [, arm, condition, path] = m;
        if (!CONDITIONS.includes(condition)) {
          console.error(`unknown condition ${JSON.stringify(condition)} in ${JSON.stringify(spec)} - expected one of ${CONDITIONS.join(', ')}`);
          process.exitCode = 2;
          break;
        }
        results.push(score({ labels, predictions: JSON.parse(readFileSync(path, 'utf8')), arm, condition }));
      }
      if (process.exitCode !== 2) {
        if (flag('json') === true) console.log(JSON.stringify(results, null, 2));
        else printReport(results, labels);
      }
    }
  }
}
