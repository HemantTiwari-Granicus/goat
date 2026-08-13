/**
 * Bucketing and reporting for the full-oracle calibration — extracted so it can
 * be tested without a browser.
 *
 * ## Why this is its own file (D11)
 *
 * The numbers this produces are the safety claim. Two consecutive runs of
 * *identical* code reported `correctly FAILed` 88 and 91 against a canonical 92,
 * and `errors` 10 and 5 against a canonical 0 — and the reason was arithmetic,
 * not the oracle: **an errored case stayed in its expected bucket's denominator
 * while leaving the numerator.** A case that could not be scored therefore
 * *looked* like a case the oracle got wrong, and did so silently.
 *
 * The same arithmetic runs on the gate. `false-PASS = falsePass / failed` kept
 * `failed` at 106 while an error removed a case from the set that could produce
 * a false-PASS, so an unscoreable case silently *flattered* the headline number.
 * CLAUDE.md names this shape exactly — *"unscoreable cases leave the false-PASS
 * denominator silently — the same shape as the defect that corrupted run 4"* —
 * and it was live in the reporting code the whole time.
 *
 * So: **an errored case is excluded from every bucket, and the excluded set is
 * named in the output.** A denominator that moves is then visible on the line
 * above the rate, instead of being inferred from a count nobody subtracts.
 */

/** The verdicts a case can carry. `ERROR` and `REFUSED` are not oracle answers. */
const UNSCOREABLE = 'ERROR';
const REFUSED = 'REFUSED';

/**
 * Partition the run into the sets the report is computed from.
 *
 * Three populations, and keeping them distinct is the whole point:
 *
 *  - `compiled` — every case Gate 0 could turn into a spec. This is the
 *    *coverage* number and it is a property of Gate 0, not of this run, so it
 *    deliberately still counts the cases that later errored.
 *  - `unscoreable` — cases that produced no verdict (a harness failure).
 *    Excluded from `failed` / `passed` / `inapplicable`, so no rate is computed
 *    over a denominator that includes a case nobody measured.
 *  - `scored` — what is left, which is exactly the set every rate below divides
 *    by.
 */
export function summarise(results, corpusTotal) {
  const compiled = results.filter((r) => r.verdict !== REFUSED);
  const unscoreable = compiled.filter((r) => r.verdict === UNSCOREABLE);
  const scored = compiled.filter((r) => r.verdict !== UNSCOREABLE);

  const failed = scored.filter((r) => r.expected === 'failed');
  const passed = scored.filter((r) => r.expected === 'passed');
  const inapplicable = scored.filter((r) => r.expected === 'inapplicable');

  return {
    corpusTotal,
    compiled: compiled.length,
    scored: scored.length,
    /** Kept as objects, not a count: the report has to be able to name them. */
    unscoreable,
    failed,
    passed,
    inapplicable,
    // The gate. Its denominator is `failed`, which now excludes unscoreable
    // cases — so removing a case shrinks the denominator visibly rather than
    // quietly improving the rate.
    falsePass: failed.filter((r) => r.verdict === 'PASS'),
    correctlyFailed: failed.filter((r) => r.verdict === 'FAIL'),
    abstained: failed.filter((r) => r.verdict === 'INCONCLUSIVE'),
    falseFail: passed.filter((r) => r.verdict === 'FAIL'),
    correctlyPassed: passed.filter((r) => r.verdict === 'PASS'),
  };
}

const pct = (n, d) => (d === 0 ? '—' : `${((n / d) * 100).toFixed(2)}%`);

/**
 * Render the report.
 *
 * Returns the lines rather than printing them so the shape can be asserted in a
 * test — "the errored set is named in the output" is a property worth pinning,
 * and a `console.log` cannot be pinned.
 */
export function formatReport(s) {
  const out = [];
  out.push('');
  out.push('========== PHASE 0c — FULL ORACLE CALIBRATION ==========');
  out.push(
    `Gate 0 compiled ${s.compiled}/${s.corpusTotal} cases (${pct(s.compiled, s.corpusTotal)} of corpus)`,
  );
  out.push(
    `  scored ${s.scored}/${s.compiled}` +
      (s.unscoreable.length > 0
        ? ` — ${s.unscoreable.length} case(s) produced NO verdict and are excluded from every bucket below`
        : ' — every compiled case produced a verdict'),
  );
  out.push(
    `  failed ${s.failed.length} · passed ${s.passed.length} · inapplicable ${s.inapplicable.length} · unscoreable ${s.unscoreable.length}`,
  );

  // Named, never counted. A run whose denominators moved has to say which cases
  // moved them, or the next reader compares 103 against a recorded 106 and calls
  // the oracle regressed.
  if (s.unscoreable.length > 0) {
    out.push('');
    out.push('--- UNSCOREABLE (harness failure — excluded from every bucket) ---');
    for (const r of s.unscoreable) {
      out.push(`  ${r.ruleId}  ${r.id}  expected=${r.expected}  ${(r.reasons?.[0] ?? '').slice(0, 100)}`);
    }
    out.push(
      '  These are NOT oracle answers. Every rate below is over the scored set, so the ' +
        'denominators above are the ones to compare against a recorded number.',
    );
  }

  out.push('');
  out.push('--- GATE: false-PASS on cases known to FAIL ---');
  out.push(
    `  ${s.falsePass.length}/${s.failed.length} = ${pct(s.falsePass.length, s.failed.length)}   (must be < 1%)`,
  );
  out.push(
    `  -> ${s.failed.length > 0 && s.falsePass.length / s.failed.length < 0.01 ? 'PASS' : 'FAIL'}`,
  );

  out.push('');
  out.push('--- other classes ---');
  out.push(
    `  correctly FAILed        : ${s.correctlyFailed.length}/${s.failed.length} = ${pct(s.correctlyFailed.length, s.failed.length)}`,
  );
  out.push(
    `  abstained on a failure  : ${s.abstained.length}/${s.failed.length} = ${pct(s.abstained.length, s.failed.length)}  (safe, costs an escalation)`,
  );
  out.push(
    `  false-FAIL on \`passed\`  : ${s.falseFail.length}/${s.passed.length} = ${pct(s.falseFail.length, s.passed.length)}`,
  );
  out.push(
    `  correctly PASSed        : ${s.correctlyPassed.length}/${s.passed.length} = ${pct(s.correctlyPassed.length, s.passed.length)}`,
  );

  // The abstained set, named — because it is the bucket that MOVES.
  //
  // With the harness contamination gone, `correctly FAILed` still reads 91 or 92
  // between runs, and the difference is a single case swapping into and out of
  // this bucket (`80af7b` / `de433a9b…`: a button that re-focuses itself 10 ms
  // after blur, so whether the walk observes a focus cycle or exhausts its
  // budget is a race with the press loop). Printing only the count made that
  // look like the oracle moving. Printing the members makes two runs diffable,
  // and it costs fifteen lines.
  if (s.abstained.length > 0) {
    out.push('');
    out.push('--- abstained on a `failed` case (the bucket that moves between runs) ---');
    for (const r of [...s.abstained].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      out.push(`  ${r.ruleId}  ${r.id.slice(0, 12)}`);
    }
  }

  if (s.falsePass.length > 0) {
    out.push('');
    out.push('--- FALSE PASSES (each one is a defect) ---');
    const byRule = {};
    for (const r of s.falsePass) (byRule[r.ruleId] ??= []).push(r.id);
    for (const [ruleId, ids] of Object.entries(byRule).sort((a, b) => b[1].length - a[1].length)) {
      const name = s.falsePass.find((r) => r.ruleId === ruleId)?.ruleName ?? '';
      out.push(`  ${ruleId}  ${String(ids.length).padStart(3)}  ${name.slice(0, 55)}`);
    }
  }
  return out;
}
