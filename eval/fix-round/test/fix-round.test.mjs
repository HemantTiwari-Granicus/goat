import { describe, expect, it } from 'vitest';
import { nextInstructions, parseArgs } from '../../../scripts/fix-round.mjs';

const hygiene = (exitCode, transcript = '') => ({
  gate: 'diff hygiene',
  subject: 'repo',
  exitCode,
  transcript,
});
const oracle = (exitCode, transcript = '') => ({
  gate: 'the acceptance oracle',
  subject: 'story: a--b',
  exitCode,
  transcript,
});

describe('parseArgs', () => {
  it('parses a round invocation', () => {
    expect(parseArgs(['--run-dir', '/d', '--round', '2'])).toMatchObject({ runDir: '/d', round: 2 });
  });

  it('parses an init invocation', () => {
    const got = parseArgs([
      '--init', '--run-dir', '/d', '--profile', 'sv-mosaic', '--target-repo', '/t',
      '--baseline-ref', 'abc', '--ticket', 't.json', '--accepted', 'a.json',
    ]);
    expect(got.init).toBe(true);
    expect(got.profile).toBe('sv-mosaic');
  });

  it('refuses an init missing the target repo', () => {
    expect(() =>
      parseArgs(['--init', '--run-dir', '/d', '--profile', 'p', '--baseline-ref', 'r', '--ticket', 't', '--accepted', 'a']),
    ).toThrow(/target-repo/);
  });

  it('refuses a round that is not a positive integer', () => {
    expect(() => parseArgs(['--run-dir', '/d', '--round', '0'])).toThrow(/positive integer/);
  });

  it('refuses a non-positive oracle cap', () => {
    expect(() =>
      parseArgs([
        '--init', '--run-dir', '/d', '--profile', 'p', '--target-repo', '/t',
        '--baseline-ref', 'r', '--ticket', 't', '--accepted', 'a', '--max-oracle-runs', '0',
      ]),
    ).toThrow(/positive integer/);
  });
});

describe('nextInstructions', () => {
  it('names line endings first when the hygiene gate reports churn', () => {
    const got = nextInstructions([
      hygiene(1, 'FAIL  line endings — 1 file(s) disagree with 5a5bad07:'),
      oracle(0),
    ]);
    expect(got[0]).toMatch(/Restore the line endings/);
  });

  it('names a stray artifact when the gate flags one', () => {
    const got = nextInstructions([
      hygiene(1, 'FAIL  stray artifacts — 1 added file(s) are shapes nobody writes on purpose:'),
      oracle(0),
    ]);
    expect(got.some((l) => /stray files/.test(l))).toBe(true);
  });

  // The exit-3 verdict MOS-1850's round 1 got. Round 2's seat read it as a
  // problem with the story and left its component change byte-identical, so the
  // instruction has to name both readings and refuse to choose between them.
  it('holds both readings open on a vacuous baseline', () => {
    const got = nextInstructions([hygiene(0), oracle(3)]).join(' ');
    expect(got).toMatch(/proved\s+nothing about your fix/);
    expect(got).toMatch(/Both are possible at once/);
    expect(got).toMatch(/components the ticket does not name/);
  });

  // The exit-4 verdict. This one IS about the fix, and saying so plainly is what
  // round 3 needed and did not get until a human wrote it by hand.
  it('puts an exit 4 on the fix, not on the harness', () => {
    const got = nextInstructions([hygiene(0), oracle(4)]).join(' ');
    expect(got).toMatch(/about\s+your fix, not the harness/);
    expect(got).toMatch(/verify it against the DOM/);
  });

  it('explains the baseline-arm constraint on an exit 5', () => {
    const got = nextInstructions([hygiene(0), oracle(5)]).join(' ');
    expect(got).toMatch(/only stories that exist on the baseline ref/);
  });

  it('says the oracle did not run when no story was named', () => {
    const got = nextInstructions([hygiene(0)]).join(' ');
    expect(got).toMatch(/did not run the oracle/);
  });

  it('always ends by asking for the report block', () => {
    for (const verdicts of [[hygiene(0), oracle(0)], [hygiene(1, 'FAIL  diff size')], [hygiene(0), oracle(5)]]) {
      expect(nextInstructions(verdicts).at(-1)).toMatch(/REPORT block/);
    }
  });

  it('carries every failing gate, not only the first', () => {
    const got = nextInstructions([
      hygiene(1, 'FAIL  line endings — x\nFAIL  diff size — y\nFAIL  stray artifacts — z'),
      oracle(4),
    ]).join(' ');
    expect(got).toMatch(/line endings/);
    expect(got).toMatch(/inflated by whitespace/);
    expect(got).toMatch(/stray files/);
    expect(got).toMatch(/about\s+your fix/);
  });
});
