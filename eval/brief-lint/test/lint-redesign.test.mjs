/**
 * Tests for the redesigned brief lint: the grounding channel, the padding-proof
 * echo channel, the placeholder shapes the playbook actually writes, the
 * call-order bug, and the content checks the first version never made.
 *
 * Every number asserted here was measured, not chosen. Where a number moves,
 * that is a finding about the lint, not a test to relax.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BOILERPLATE_EXEMPLARS,
  BOILERPLATE_JACCARD_THRESHOLD,
  FROZEN_EXEMPLARS,
  deriveExemplars,
  readPlaybook,
  tokenJaccard,
  windowedJaccard,
} from '../../scripts/brief/boilerplate.mjs';
import { measureGrounding } from '../../scripts/brief/grounding.mjs';
import { buildContext, lintBrief, parseSections, sectionKey } from '../../scripts/brief/lint.mjs';
import { findPlaceholders, hasSurvivingPlaceholder } from '../../scripts/brief/placeholders.mjs';
import { main as checkBriefMain } from '../../scripts/check-brief.mjs';
import {
  LAZY_CALIBRATION,
  PADDING,
  VERBOSE_FILLER,
  paddingAttacks,
} from '../fixtures/lazy-calibration.mjs';
import { LAZY_HOLDOUT } from '../fixtures/lazy-holdout.mjs';
import { REAL_BRIEFS, REAL_BRIEF_DIR, attackAllContexts, withSection } from '../calibrate.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(__dirname, '..', 'fixtures');
const GOOD = readFileSync(join(FIXTURES, 'good-brief.md'), 'utf8');

const FM_HEADING = 'The failure mode I am most worried about';
const WNT_HEADING = 'What NOT to do';

/**
 * @param {string} brief
 * @returns {string[]}
 */
function errorsOf(brief) {
  const result = lintBrief(brief);
  return result.ok ? [] : result.errors;
}

describe('required sections carry a content check (blocker 3)', () => {
  const blanked = ['Situation', 'What to build', 'Gates — all must pass', 'Standing rules', 'Deliverable'];

  for (const heading of blanked) {
    it(`fails when ${heading} is whitespace-only`, () => {
      const bad = withSection(GOOD, heading, '   \n\t\n   ');
      const errors = errorsOf(bad);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.includes(heading.split(' —')[0]))).toBe(true);
    });
  }

  it('fails when all five previously-unchecked sections are whitespace-only at once', () => {
    let bad = GOOD;
    for (const heading of blanked) bad = withSection(bad, heading, '   \n   ');
    // Measured before the fix: this exact input returned { ok: true }.
    expect(lintBrief(bad).ok).toBe(false);
    // Five empty sections, plus a sixth: with Situation and What-to-build gone
    // there is no ticket vocabulary left to ground the failure mode against, so
    // grounding fails closed rather than passing for lack of evidence.
    expect(errorsOf(bad).length).toBe(6);
    expect(errorsOf(bad).filter((e) => e.includes('has no content')).length).toBe(5);
    expect(errorsOf(bad).some((e) => e.includes('not grounded'))).toBe(true);
  });

  it('fails a one-word Situation', () => {
    expect(errorsOf(withSection(GOOD, 'Situation', 'Context.')).length).toBeGreaterThan(0);
  });
});

describe('detection is call-order independent (blocker 4)', () => {
  const bad = withSection(GOOD, 'Situation', 'Ground it in <the file you are told to change>.');

  it('returns the same verdict on repeated calls with the same input', () => {
    const verdicts = [lintBrief(bad).ok, lintBrief(bad).ok, lintBrief(bad).ok];
    // Measured before the fix: [false, true, false] — shared /g regex lastIndex.
    expect(verdicts).toEqual([false, false, false]);
  });

  it('placeholder detection is stable across repeated calls', () => {
    const text = 'A brief with a {{slot}} left in it.';
    expect([
      hasSurvivingPlaceholder(text),
      hasSurvivingPlaceholder(text),
      hasSurvivingPlaceholder(text),
    ]).toEqual([true, true, true]);
  });

  it('lints several bad files in one process and fails every one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'brief-lint-'));
    /** @type {string[]} */
    const paths = [];
    for (let i = 0; i < 4; i += 1) {
      const path = join(dir, `bad-${i}.md`);
      writeFileSync(path, withSection(GOOD, 'Situation', `Ground it in <slot${i}>.`), 'utf8');
      paths.push(path);
    }

    /** @type {string[]} */
    const out = [];
    const stderr = process.stderr.write.bind(process.stderr);
    const stdout = process.stdout.write.bind(process.stdout);
    // @ts-expect-error - test double
    process.stderr.write = (chunk) => {
      out.push(String(chunk));
      return true;
    };
    // @ts-expect-error - test double
    process.stdout.write = (chunk) => {
      out.push(String(chunk));
      return true;
    };
    let code;
    try {
      code = checkBriefMain(paths);
    } finally {
      process.stderr.write = stderr;
      process.stdout.write = stdout;
    }
    const text = out.join('');
    // Measured before the fix: the second file reported "ok" in the same process.
    expect(code).toBe(1);
    expect(text.match(/FAIL/g)?.length).toBe(4);
    expect(text).not.toContain(': ok');
  });

  it('lints every real brief in one process and passes every one', () => {
    const paths = REAL_BRIEFS.map((name) => join(REAL_BRIEF_DIR, name));
    const out = [];
    const stdout = process.stdout.write.bind(process.stdout);
    // @ts-expect-error - test double
    process.stdout.write = (chunk) => {
      out.push(String(chunk));
      return true;
    };
    let code;
    try {
      code = checkBriefMain(paths);
    } finally {
      process.stdout.write = stdout;
    }
    expect(code).toBe(0);
    expect(out.join('').match(/: ok/g)?.length).toBe(REAL_BRIEFS.length);
  });
});

describe('placeholder shapes the playbook actually writes (blocker 5)', () => {
  const caught = [
    ['playbook angle sentence', '<Explicit. Include the files another job owns right now — name them.>'],
    ['playbook multi-line guidance', '<THE most important section. Name the way this passes while wrong.>'],
    ['bracketed TODO', 'The fear here is [TODO: fill this in] and nothing else.'],
    ['bracketed TBD', 'Ownership fences: [TBD].'],
    ['literal ellipsis slot', 'Left as <...> by the renderer.'],
    ['single token slot', 'Ground it in <slug> first.'],
    ['mustache slot', 'Ground it in {{situation}} first.'],
    ['mustache slot inside backticks', 'The renderer left `{{failureMode}}` in place.'],
  ];

  for (const [name, text] of caught) {
    it(`flags ${name}`, () => {
      expect(findPlaceholders(text).length).toBeGreaterThan(0);
    });
  }

  const allowed = [
    ['a TypeScript generic in prose', 'The seam returns Array<string> today.'],
    ['a comparison', 'Fails when a < b and the count is wrong.'],
    ['an autolink', 'See <https://example.com/spec> for the wording.'],
    ['a backticked format description', 'An unsubstituted `<...>` or `<slug>` must be rejected.'],
    ['an angle command template in a fenced block', '```\nnode scripts/check-brief.mjs <each of the four real briefs>\n```'],
    ['prose about placeholders', 'A placeholder token survived rendering.'],
    ['an arrow', 'The state moves from open -> closed, never < back.'],
  ];

  for (const [name, text] of allowed) {
    it(`does not flag ${name}`, () => {
      expect(findPlaceholders(text)).toEqual([]);
    });
  }

  it('rejects a brief left as the playbook’s unedited guidance', () => {
    const unedited = withSection(
      withSection(GOOD, WNT_HEADING, `<${FROZEN_EXEMPLARS.whatNotToDo[0]}>`),
      FM_HEADING,
      `<${FROZEN_EXEMPLARS.failureMode[0]}>`,
    );
    const errors = errorsOf(unedited);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.toLowerCase().includes('placeholder'))).toBe(true);
  });

  it('keeps every real brief free of placeholder false positives', () => {
    for (const name of REAL_BRIEFS) {
      const brief = readFileSync(join(REAL_BRIEF_DIR, name), 'utf8');
      expect({ name, hits: findPlaceholders(brief) }).toEqual({ name, hits: [] });
    }
  });
});

describe('heading and title matching is tolerant, not loose (advisory 8)', () => {
  const accepted = [
    ['lowercase heading', (b) => b.replace('## Situation', '## situation')],
    ['uppercase heading', (b) => b.replace('## Situation', '## SITUATION')],
    ['extra spacing', (b) => b.replace('## Situation', '##   Situation')],
    ['gates without the qualifier', (b) => b.replace('## Gates — all must pass', '## Gates')],
    ['gates with a colon qualifier', (b) => b.replace('## Gates — all must pass', '## Gates: all must pass')],
    ['gates with a hyphen qualifier', (b) => b.replace('## Gates — all must pass', '## Gates - all must pass')],
    ['hyphen title', (b) => b.replace('# T1 — Example ticket', '# T1 - Example ticket')],
    ['colon title', (b) => b.replace('# T1 — Example ticket', '# T1: Example ticket')],
    ['en-dash title', (b) => b.replace('# T1 — Example ticket', '# T1 – Example ticket')],
  ];

  for (const [name, mutate] of accepted) {
    it(`accepts ${name}`, () => {
      expect(lintBrief(mutate(GOOD))).toEqual({ ok: true });
    });
  }

  it('still rejects a differently-named section', () => {
    const errors = errorsOf(GOOD.replace('## What NOT to do', '## What NOT to skip'));
    expect(errors.some((e) => e.includes('## What NOT to do'))).toBe(true);
  });

  it('still rejects a title with no separator', () => {
    const errors = errorsOf(GOOD.replace('# T1 — Example ticket', '# Example ticket'));
    expect(errors.some((e) => e.includes('Title line'))).toBe(true);
  });

  it('canonicalizes headings without swallowing the head', () => {
    expect(sectionKey('##  GATES — all must pass')).toBe('gates');
    expect(sectionKey('## What NOT to do')).toBe('what not to do');
    expect(sectionKey('## What NOT to skip')).toBe('what not to skip');
  });

  it('ignores ## lines inside fenced code blocks', () => {
    const withFence = withSection(GOOD, 'Gates — all must pass', '```\n## Situation\npnpm test\n```');
    expect(lintBrief(withFence)).toEqual({ ok: true });
  });
});

describe('exemplars are derived from the playbook, not hand-copied (advisory 7)', () => {
  it('finds the playbook', () => {
    expect(readPlaybook()).not.toBeNull();
  });

  it('derives exactly the frozen exemplars — this test fails when the playbook drifts', () => {
    const playbook = readPlaybook();
    expect(playbook).not.toBeNull();
    expect(deriveExemplars(/** @type {string} */ (playbook))).toEqual(FROZEN_EXEMPLARS);
  });

  it('uses the derived exemplars at runtime', () => {
    expect(BOILERPLATE_EXEMPLARS).toEqual(FROZEN_EXEMPLARS);
  });
});

describe('echo channel survives padding', () => {
  const boilerplate = FROZEN_EXEMPLARS.failureMode[0];

  it('scores a verbatim echo 1.000 alone', () => {
    expect(tokenJaccard(boilerplate, boilerplate)).toBe(1);
  });

  it('whole-section Jaccard collapses under padding — the measured hole', () => {
    const padded = `${PADDING}\n\n${boilerplate}\n\n${PADDING}`;
    // 1.000 bare, 0.297 padded: the old whole-section-only channel accepted it.
    expect(Number(tokenJaccard(padded, boilerplate).toFixed(3))).toBe(0.297);
    expect(tokenJaccard(padded, boilerplate)).toBeLessThan(BOILERPLATE_JACCARD_THRESHOLD);
  });

  it('windowed Jaccard is invariant to padding', () => {
    for (const attack of paddingAttacks(boilerplate)) {
      expect(windowedJaccard(attack.text, boilerplate)).toBe(1);
    }
  });

  it('rejects every padding placement inside a real brief', () => {
    for (const attack of paddingAttacks(boilerplate)) {
      const { passedIn } = attackAllContexts('failureMode', attack.text);
      expect({ attack: attack.name, passedIn }).toEqual({ attack: attack.name, passedIn: [] });
    }
  });

  // Was `max whole 0.110, max windowed 0.213` over the four-brief corpus. Both
  // maxima are taken over the corpus, so losing three briefs can only lower
  // them. A lower number here is corpus loss, not a better lint.
  it('leaves the real briefs far below the threshold: max whole 0.098, max windowed 0.149', () => {
    let maxWhole = 0;
    let maxWindow = 0;
    for (const name of REAL_BRIEFS) {
      const sections = parseSections(readFileSync(join(REAL_BRIEF_DIR, name), 'utf8'));
      for (const [kind, heading] of [
        ['failureMode', FM_HEADING],
        ['whatNotToDo', WNT_HEADING],
      ]) {
        const body = sections.get(heading.toLowerCase()) ?? '';
        for (const exemplar of BOILERPLATE_EXEMPLARS[kind]) {
          maxWhole = Math.max(maxWhole, tokenJaccard(body, exemplar));
          maxWindow = Math.max(maxWindow, windowedJaccard(body, exemplar));
        }
      }
    }
    expect(Number(maxWhole.toFixed(3))).toBe(0.098);
    expect(Number(maxWindow.toFixed(3))).toBe(0.149);
  });
});

describe('grounding channel', () => {
  // Was 0.129 over the four hand-written briefs. It fell rather than rose
  // because the surviving C5 is the *rendered* brief, not the hand-typed one
  // that set the old floor — a reconstruction, and slightly less grounded.
  //
  // 0.114 -> 0.091 later the same day, when the brief template gained the
  // D-culture standing rules. Density is measured against a context built from
  // the whole brief, so a longer standing-rules block enlarges the denominator
  // without adding ticket vocabulary. The lint did not change; the corpus did.
  it('measures every real bespoke section at density 0.091 or above', () => {
    let minDensity = 1;
    for (const name of REAL_BRIEFS) {
      const sections = parseSections(readFileSync(join(REAL_BRIEF_DIR, name), 'utf8'));
      const context = buildContext(sections);
      for (const heading of [FM_HEADING, WNT_HEADING]) {
        const grounding = measureGrounding(sections.get(heading.toLowerCase()) ?? '', context);
        expect(grounding.ok).toBe(true);
        minDensity = Math.min(minDensity, grounding.density);
      }
    }
    expect(Number(minDensity.toFixed(3))).toBe(0.091);
  });

  it('scores the 150-word generic filler at density 0.025 — below every real section', () => {
    const sections = parseSections(readFileSync(join(REAL_BRIEF_DIR, REAL_BRIEFS[0]), 'utf8'));
    const grounding = measureGrounding(VERBOSE_FILLER, buildContext(sections));
    expect(Number(grounding.density.toFixed(3))).toBe(0.025);
    expect(grounding.ok).toBe(false);
  });

  it('is not defeated by adding filler: padding a grounded section lowers its score', () => {
    const sections = parseSections(readFileSync(join(REAL_BRIEF_DIR, REAL_BRIEFS[0]), 'utf8'));
    const context = buildContext(sections);
    const real = sections.get(FM_HEADING.toLowerCase()) ?? '';
    const bare = measureGrounding(real, context);
    const padded = measureGrounding(`${real}\n\n${VERBOSE_FILLER}\n\n${PADDING}`, context);
    expect(padded.density).toBeLessThan(bare.density);
  });

  it('rejects the verbose filler in both bespoke fields, in every real ticket context', () => {
    for (const kind of ['failureMode', 'whatNotToDo']) {
      const { passedIn } = attackAllContexts(kind, VERBOSE_FILLER);
      expect({ kind, passedIn }).toEqual({ kind, passedIn: [] });
    }
  });

  it('rejects a What-NOT-to-do that names no file', () => {
    const bad = withSection(GOOD, WNT_HEADING, '- Do not do anything that is out of scope here.');
    expect(errorsOf(bad).some((e) => e.includes('names no file'))).toBe(true);
  });
});

describe('the renderer still satisfies the strengthened lint', () => {
  it('renders C5 from template input and passes', async () => {
    const { c5Input } = await import('../../scripts/brief/examples/c5-input.mjs');
    const { renderBrief } = await import('../../scripts/brief/render.mjs');
    expect(lintBrief(renderBrief(c5Input))).toEqual({ ok: true });
  });
});

describe('lazy sections: calibration set (tuned against — proves nothing alone)', () => {
  it('rejects all 15 calibration lines in all 4 real ticket contexts', () => {
    /** @type {string[]} */
    const survivors = [];
    for (const entry of LAZY_CALIBRATION) {
      const { passedIn } = attackAllContexts(entry.kind, entry.text);
      if (passedIn.length > 0) survivors.push(`${entry.name} (${passedIn.join(', ')})`);
    }
    expect(LAZY_CALIBRATION.length).toBe(15);
    expect(survivors).toEqual([]);
  });
});

describe('lazy sections: held-out set (the only honest number)', () => {
  /**
   * Measured once, after every threshold was frozen: **10 of 12 sections
   * rejected in all four ticket contexts, 46 of 48 (section, context) pairs**.
   * These numbers are pinned. If one moves, that is a finding about the lint —
   * re-tuning against this set would destroy the only out-of-sample evidence
   * there is.
   *
   * **Re-pinned 2026-08-21 to 12/12 and 12/12, and that is worse, not better.**
   * Three of the four ticket contexts were lost with the briefs that defined
   * them (`fixtures/real/README.md`). "Caught in *every* context" is a trivial
   * bar when there is one context, so the score rose while the evidence
   * shrank. The two survivors below did not get fixed — they became
   * unobservable. Do not compare 12/12 against the 10/12 above: they are
   * different measurements, and only the first one is out-of-sample in any
   * meaningful way. Restoring a multi-brief corpus is what makes this number
   * mean something again.
   */
  it('catches 12 of 12 held-out sections in every context and 12 of 12 pairs', () => {
    let caughtEverywhere = 0;
    let pairsCaught = 0;
    /** @type {string[]} */
    const survivors = [];
    for (const entry of LAZY_HOLDOUT) {
      const { caughtIn, passedIn } = attackAllContexts(entry.kind, entry.text);
      pairsCaught += caughtIn.length;
      if (passedIn.length === 0) caughtEverywhere += 1;
      else survivors.push(entry.name);
    }
    expect(LAZY_HOLDOUT.length).toBe(12);
    expect(caughtEverywhere).toBe(12);
    expect(pairsCaught).toBe(REAL_BRIEFS.length * LAZY_HOLDOUT.length);
    // The four-context run left two survivors: 'h4-med-edge-cases' and
    // 'h8-med-unstated-assumptions', medium-length generic failure-mode prose
    // that cleared the density floor on incidental common words —
    // "input/reach/think" and "elsewhere/trust/work". 47 words each, 3
    // grounded types against a requirement of 3. That hole is still open. The
    // empty list below is the one-context view of it, not its repair.
    expect(survivors.sort()).toEqual([]);
  });

  it('catches every held-out What-NOT-to-do section — the file-naming contract holds', () => {
    for (const entry of LAZY_HOLDOUT.filter((e) => e.kind === 'whatNotToDo')) {
      const { passedIn } = attackAllContexts(entry.kind, entry.text);
      expect({ name: entry.name, passedIn }).toEqual({ name: entry.name, passedIn: [] });
    }
  });
});
