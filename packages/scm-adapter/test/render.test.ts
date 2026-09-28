import { checkScope } from '@wcag-bot/assertion-spec';
import { describe, expect, it } from 'vitest';
import { BranchNameError, InvariantViolationError, OutcomeNotReadyError } from '../src/errors.js';
import { preparePullRequest, scopeFromEvidence } from '../src/render.js';
import type { PreparePullRequestOptions } from '../src/types.js';
import { makeEscalation, makePrReady } from './fixtures.js';

const TICKET = { key: 'DMSMVR-4569', title: 'Notes "+" button has no label', url: 'https://jira.example/DMSMVR-4569', wcagSc: '4.1.2' };
const opts = (over: Partial<PreparePullRequestOptions['ticket']> = {}): PreparePullRequestOptions => ({
  ticket: { ...TICKET, ...over },
});

describe('preparePullRequest — determinism', () => {
  it('two calls with the same outcome + opts produce byte-identical output', () => {
    const outcome = makePrReady();
    const a = preparePullRequest(outcome, opts());
    const b = preparePullRequest(makePrReady(), opts()); // a fresh, structurally-equal object, not the same reference
    expect(a).toEqual(b);
    expect(a.body).toBe(b.body);
    expect(a.commitMessage).toBe(b.commitMessage);
    expect(a.title).toBe(b.title);
    expect(a.branchName).toBe(b.branchName);
  });

  it('is independent of object key insertion order in params/gates', () => {
    const withGatesA = makePrReady({
      fixed: { ...makePrReady().fixed, gates: { G8: 'pass', G1: 'pass', G2a: 'pass' } },
    });
    const withGatesB = makePrReady({
      fixed: { ...makePrReady().fixed, gates: { G1: 'pass', G2a: 'pass', G8: 'pass' } },
    });
    expect(preparePullRequest(withGatesA, opts()).body).toBe(preparePullRequest(withGatesB, opts()).body);
  });

  it('branch name matches the brief\'s own example exactly', () => {
    const prepared = preparePullRequest(makePrReady(), opts());
    expect(prepared.branchName).toBe('wcag/DMSMVR-4569-97a4e1');
  });
});

describe('preparePullRequest — refusal on non-PR-READY outcomes', () => {
  it('throws OutcomeNotReadyError, typed, carrying the escalation', () => {
    const escalation = makeEscalation();
    let caught: unknown;
    try {
      preparePullRequest(escalation, opts());
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(OutcomeNotReadyError);
    const e = caught as OutcomeNotReadyError;
    expect(e.code).toBe('OUTCOME_NOT_READY');
    expect(e.kind).toBe('FIX-REFUSED');
    expect(e.escalation).toBe(escalation);
    expect(e.message).toMatch(/FIX-REFUSED/);
  });

  it.each(['NO-KEY', 'UNRESOLVABLE-SELECTOR', 'GATE0-REFUSED', 'BASELINE-DID-NOT-REPRODUCE', 'REGRESSION-DETECTED'] as const)(
    'refuses a %s escalation the same way',
    (kind) => {
      const escalation = makeEscalation({ kind });
      expect(() => preparePullRequest(escalation, opts())).toThrow(OutcomeNotReadyError);
    },
  );

  it('never derives a branch name or renders a body for an escalation', () => {
    // If this ever stopped throwing, deriveBranchName would receive an
    // escalation's compileKey (which may be undefined on some variants) —
    // asserting the throw is what keeps that failure mode from existing.
    const escalation = makeEscalation({ kind: 'NO-KEY', reason: 'no classifier' });
    expect(() => preparePullRequest(escalation, opts())).toThrow(OutcomeNotReadyError);
  });
});

describe('preparePullRequest — invariant checks on a PR-READY outcome', () => {
  it('refuses when baseline.verdict is not FAIL', () => {
    const bad = makePrReady({ baseline: { ...makePrReady().baseline, verdict: 'PASS' } });
    expect(() => preparePullRequest(bad, opts())).toThrow(InvariantViolationError);
  });

  it('refuses when fixed.verdict is not PASS', () => {
    const bad = makePrReady({ fixed: { ...makePrReady().fixed, verdict: 'FAIL' } });
    expect(() => preparePullRequest(bad, opts())).toThrow(InvariantViolationError);
  });

  it('refuses when vacuity.verdict is not FAIL', () => {
    const bad = makePrReady({ vacuity: { ...makePrReady().vacuity, verdict: 'PASS' } });
    expect(() => preparePullRequest(bad, opts())).toThrow(InvariantViolationError);
  });

  it('refuses when scope.ok is false', () => {
    const bad = makePrReady({ scope: { ...makePrReady().scope, ok: false, reasons: ['x is outside the allow list'] } });
    expect(() => preparePullRequest(bad, opts())).toThrow(InvariantViolationError);
  });
});

describe('preparePullRequest — opts.ticket is required config, not optional-with-a-default', () => {
  it('refuses an empty ticket key', () => {
    expect(() => preparePullRequest(makePrReady(), opts({ key: '' }))).toThrow(BranchNameError);
  });

  it('refuses a whitespace-only ticket key', () => {
    expect(() => preparePullRequest(makePrReady(), opts({ key: '   ' }))).toThrow(BranchNameError);
  });

  it('refuses a missing opts.ticket entirely rather than defaulting', () => {
    const badOpts = {} as unknown as PreparePullRequestOptions;
    expect(() => preparePullRequest(makePrReady(), badOpts)).toThrow(BranchNameError);
  });
});

describe('preparePullRequest — body content', () => {
  it('renders the ticket key, title, url and WCAG SC', () => {
    const { body } = preparePullRequest(makePrReady(), opts());
    expect(body).toContain('DMSMVR-4569');
    expect(body).toContain('Notes "+" button has no label');
    expect(body).toContain('https://jira.example/DMSMVR-4569');
    expect(body).toContain('4.1.2');
  });

  it('states explicitly when the ticket has no WCAG SC, rather than omitting the line', () => {
    const ticket = { ...opts().ticket };
    delete ticket.wcagSc;
    const { body } = preparePullRequest(makePrReady(), { ticket });
    expect(body).toContain('_not recorded on the ticket_');
  });

  it('renders provenance prominently, and absent provenance as model-authored (the safe side)', () => {
    const { body } = preparePullRequest(makePrReady(), opts());
    const firstLine = body.split('\n')[0];
    expect(firstLine).toContain('Provenance');
    expect(body).toMatch(/model-authored/);
  });

  it('renders a codemod: provenance verbatim and marks it NOT model-authored', () => {
    const withProvenance = makePrReady({ patch: { ...makePrReady().patch, ...({ provenance: 'codemod:name-card-icon-buttons' } as object) } });
    const { body } = preparePullRequest(withProvenance, opts());
    expect(body).toContain('codemod:name-card-icon-buttons');
    expect(body).not.toMatch(/not recorded/);
  });

  it('pairs baseline (before) and fixed (after) assertion status by id', () => {
    const { body } = preparePullRequest(makePrReady(), opts());
    expect(body).toMatch(/name-not-empty.*\|.*fail.*\|.*pass/);
  });

  it('lists gates sorted by id', () => {
    const { body } = preparePullRequest(makePrReady(), opts());
    const gatesLine = body.split('\n').find((l) => l.startsWith('**Gates:**'));
    expect(gatesLine).toBeDefined();
    expect(gatesLine).toBe('**Gates:** G1 pass, G2a pass, G2b pass, G8 pass');
  });

  it('states the revert proof (vacuity) verdict and that it FAILed', () => {
    const { body } = preparePullRequest(makePrReady(), opts());
    expect(body).toContain('Revert proof');
    expect(body).toMatch(/\*\*FAIL\*\*/);
  });

  it('reports the G5 element count from regression.detail', () => {
    const { body } = preparePullRequest(makePrReady(), opts());
    expect(body).toContain('Watched 42 of 50 element(s)');
  });

  it('reports the intended scope, or explicitly "nothing exempted" for null', () => {
    const nullScope = makePrReady({ regression: { ...makePrReady().regression, intendedScope: null } });
    const { body } = preparePullRequest(nullScope, opts());
    expect(body).toMatch(/nothing exempted/);
  });

  it('lists changed files with their line counts', () => {
    const { body } = preparePullRequest(makePrReady(), opts());
    expect(body).toContain('containers/react/src/fixtures/tickets.html');
    expect(body).toMatch(/\|\s*4\s*\|/);
  });

  it('shows "_none_" for empty warnings and lists real ones verbatim', () => {
    const clean = preparePullRequest(makePrReady(), opts());
    expect(clean.body).toContain('## Warnings\n\n_none_');

    const warned = makePrReady({ warnings: ['t4569 was resolved from the phrase "the + button" against the live substrate'] });
    const withWarnings = preparePullRequest(warned, opts());
    expect(withWarnings.body).toContain('t4569 was resolved from the phrase');
  });

  it('states NOT CHECKED for test hooks when checked is false, never "no references found"', () => {
    const unchecked = makePrReady({ testHooks: { checked: false, references: [], note: 'no test-hook scanner was injected' } });
    const { body } = preparePullRequest(unchecked, opts());
    expect(body).toContain('NOT CHECKED');
    expect(body).not.toMatch(/no references found/);
  });

  /**
   * Three states, not two — `packages/runner/src/run.ts`'s `scanTestHooks`
   * produces all three and this package must not read any two of them alike:
   *
   *   checked, references.length > 0   "here is what would break"
   *   checked, references.length === 0 "a real scan ran and found nothing"
   *   !checked                         "nobody looked" — reason required
   *
   * Collapsing "checked and none" into "not checked" would read a clean scan
   * as a skipped one; collapsing "not checked" into "none" is the specific
   * lie CLAUDE.md names ("nothing found" and "nobody looked" must not read
   * alike) and is what the single pre-existing test above already guarded for
   * the generic case. These three make the guard exhaustive rather than
   * one-sided, and the model-authored case below is the realistic shape —
   * `@wcag-bot/fix-agent`'s `findTestReferences` (`loadable.ts`) throwing,
   * which is exactly what `scanTestHooks`'s `catch` folds into `note` — not
   * an invented string.
   */
  describe('test hooks — the three states stay distinct', () => {
    it('checked-and-found: renders the reference list, and is not mistaken for NOT CHECKED', () => {
      const checkedFound = makePrReady({
        testHooks: {
          checked: true,
          references: [
            {
              file: 'containers/test-ui/src/pages/NutshellContent.ts',
              line: 42,
              hook: 'aria-label="record-title"',
              detail: 'breaks this selector',
            },
          ],
          note: '1 test reference(s) would have to change in lockstep',
        },
      });
      const { body } = preparePullRequest(checkedFound, opts());
      expect(body).not.toContain('NOT CHECKED');
      expect(body).toContain('1 test reference(s) would have to change in lockstep');
      expect(body).toContain('containers/test-ui/src/pages/NutshellContent.ts:42');
      expect(body).toContain('aria-label="record-title"');
      expect(body).toContain('breaks this selector');
    });

    it('checked-and-none: a real scan that found nothing renders distinctly from NOT CHECKED', () => {
      const checkedNone = makePrReady({
        testHooks: {
          checked: true,
          references: [],
          note: 'no test locates an element by a string this patch changes',
        },
      });
      const { body } = preparePullRequest(checkedNone, opts());
      expect(body).not.toContain('NOT CHECKED');
      expect(body).toContain('no test locates an element by a string this patch changes');
    });

    it('a model-authored patch plainly says test references were not scanned and selectors may need lockstep updates', () => {
      // The real shape: @wcag-bot/fix-agent's findTestReferences (loadable.ts)
      // deliberately throws on a model-authored patch rather than returning
      // [], and packages/runner's scanTestHooks catches exactly that throw and
      // folds its message into `note` verbatim — this is that message, not an
      // invented one.
      const modelAuthoredUnscanned = makePrReady({
        patch: { ...makePrReady().patch, ...({ provenance: 'model:cursor-agent' } as object) },
        testHooks: {
          checked: false,
          references: [],
          note:
            'the test-hook scanner threw, so nothing was checked: model:cursor-agent authored this patch as ' +
            'whole-file replacements, so there is no attribute-level record to scan test files against. ' +
            'Reporting zero references would say "nothing depends on this change" from a scan that never ran ' +
            '— and 5 of 10 real fixes had to update a Playwright selector in lockstep. Review the diff for ' +
            'changed `aria-label`, `data-testid` and accessible-name strings by hand.',
        },
      });
      const { body } = preparePullRequest(modelAuthoredUnscanned, opts());

      // Plainly, not merely technically: the bolded label a reviewer cannot
      // skim past, plus the propagated reason — never silently downgraded to
      // "no references found" (this package's own render.ts must not shorten
      // or paraphrase the note away).
      expect(body).toContain('## Test hooks');
      expect(body).toContain('**NOT CHECKED**');
      expect(body).toMatch(/scan(?:ner)? threw|scan that never ran/i);
      expect(body).toMatch(/lockstep/i);
      expect(body).toMatch(/selector/i);
      expect(body).not.toMatch(/no references found/i);
      expect(body).not.toContain('no test locates an element by a string this patch changes');
    });
  });
});

describe('preparePullRequest — commit message', () => {
  it('is a short subject line plus a body, never a single giant line', () => {
    const { commitMessage } = preparePullRequest(makePrReady(), opts());
    const subject = commitMessage.split('\n')[0] ?? '';
    expect(subject.length).toBeLessThan(80);
    expect(subject).toContain('DMSMVR-4569');
    expect(commitMessage).toContain('Spec:');
    expect(commitMessage).toContain('Rule: act:97a4e1');
  });
});

/**
 * Round 15 finding 5: `ticket.title` is untrusted ticket-authored prose
 * (reproduced with an embedded newline riding straight through to `gh pr
 * create --title`'s argv element and to the commit message's subject line),
 * and `ticket.url` was rendered as a markdown link target with no scheme
 * check (`javascript:` reproduced as a live link). branch-name.ts already
 * sanitised the SAME untrusted ticket for branch names; render.ts did not.
 */
describe('preparePullRequest — round 15 finding 5: ticket.title/url sanitisation', () => {
  it('collapses an embedded newline (incl. \\r\\n) in ticket.title to a single line in BOTH the title and the commit subject', () => {
    const { title, commitMessage } = preparePullRequest(makePrReady(), opts({ title: 'line one\nline two\r\nline three' }));
    expect(title).not.toMatch(/[\r\n]/);
    expect(title).toContain('line one line two line three');
    expect(commitMessage).not.toMatch(/line one\r?\n/);
    expect(commitMessage).toContain('line one line two line three');
  });

  it('strips C0 control characters from ticket.title rather than collapsing them to a space', () => {
    const { title } = preparePullRequest(makePrReady(), opts({ title: 'evil\x00\x07\x1btitle' }));
    // eslint-disable-next-line no-control-regex
    expect(title).not.toMatch(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/);
    expect(title).toContain('eviltitle'); // stripped outright, not turned into a space
  });

  it('caps an overlong ticket.title at 200 characters with an ellipsis, in both the title and the commit subject', () => {
    const long = 'x'.repeat(250);
    const { title, commitMessage } = preparePullRequest(makePrReady(), opts({ title: long }));

    const subjectInTitle = title.replace(/^WCAG fix: [^—]+— /, '');
    expect(subjectInTitle.length).toBe(200);
    expect(subjectInTitle.endsWith('…')).toBe(true);
    expect(subjectInTitle).not.toBe(long);

    const commitSubject = commitMessage.split('\n')[2] ?? '';
    expect(commitSubject.length).toBe(200);
    expect(commitSubject.endsWith('…')).toBe(true);
  });

  it('a short, clean ticket.title is unaffected — no truncation, no trailing ellipsis', () => {
    const { title } = preparePullRequest(makePrReady(), opts());
    expect(title).toBe('WCAG fix: DMSMVR-4569 — Notes "+" button has no label');
  });

  it('renders a javascript: ticket.url as no link at all — bare key text, never the raw url string', () => {
    const { body } = preparePullRequest(makePrReady(), opts({ url: 'javascript:alert(document.cookie)' }));
    expect(body).not.toContain('javascript:');
    expect(body).not.toMatch(/\[DMSMVR-4569\]\(/);
    expect(body).toContain('DMSMVR-4569');
  });

  it.each(['data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', '//evil.example/path', 'not a url at all'])(
    'refuses %s the same way — no link, no raw string anywhere in the body',
    (badUrl) => {
      const { body } = preparePullRequest(makePrReady(), opts({ url: badUrl }));
      expect(body).not.toContain(badUrl);
      expect(body).not.toMatch(/\[DMSMVR-4569\]\(/);
    },
  );

  it('still links a real https ticket.url, canonically re-serialised', () => {
    const { body } = preparePullRequest(makePrReady(), opts({ url: 'https://jira.example/DMSMVR-4569' }));
    expect(body).toContain('[DMSMVR-4569](https://jira.example/DMSMVR-4569)');
  });

  it('omits the URL from the commit-message trailer (never the raw string) when it is not a safe http(s) URL', () => {
    const { commitMessage } = preparePullRequest(makePrReady(), opts({ url: 'javascript:alert(1)' }));
    expect(commitMessage).not.toContain('javascript:');
    expect(commitMessage).toMatch(/Ticket: DMSMVR-4569\n/);
  });

  it('keeps a safe https URL in the commit-message trailer', () => {
    const { commitMessage } = preparePullRequest(makePrReady(), opts({ url: 'https://jira.example/DMSMVR-4569' }));
    expect(commitMessage).toContain('Ticket: DMSMVR-4569 (https://jira.example/DMSMVR-4569)');
  });
});

/**
 * Round 15 finding 7 (scm-adapter half): `outcome.patch.changes` can be
 * model-authored (an AI fixer's own free-text description), the same
 * untrusted-content shape as the Jira side's `report.ts:221` — fixed there
 * through the hardened `wikiInline`; fixed here by reusing `codeSpan()` (the
 * SAME helper already used for compileKey/specId/paths) so a `{color}`
 * token, a markdown link, or a stray backtick renders as inert text inside a
 * code span rather than live markup.
 */
describe('preparePullRequest — round 15 finding 7: model-authored patch.changes render as inert text, not live markup', () => {
  it('neutralises a {color} macro, a markdown link, and a backtick — all inside one widened code span', () => {
    const payload = 'looks {color:red}dangerous{color} and links to [click me](javascript:alert(1)) plus a ` backtick';
    const outcome = makePrReady({ patch: { ...makePrReady().patch, changes: [payload] } });
    const { body } = preparePullRequest(outcome, opts());

    const whatChanged = body.slice(body.indexOf('## What changed'), body.indexOf('## Files'));
    // The payload contains exactly one backtick, so codeSpan() must widen the
    // fence to a double backtick (with padding spaces) rather than let the
    // payload's own backtick close the span early — proving the WHOLE
    // payload (macro token, link, and all) sits inside ONE contiguous span.
    expect(whatChanged).toContain('- `` ' + payload + ' ``');
    // Never rendered as a plain, un-fenced line either.
    expect(whatChanged).not.toContain('- ' + payload + '\n');
  });

  it('a payload with no backtick gets the plain single-backtick span', () => {
    const payload = 'added {color:red}an aria-label{color} and a [fake link](javascript:x)';
    const outcome = makePrReady({ patch: { ...makePrReady().patch, changes: [payload] } });
    const { body } = preparePullRequest(outcome, opts());
    expect(body).toContain('- `' + payload + '`');
  });

  it('two backticks already in the payload widen the fence to three', () => {
    const payload = 'has ``two adjacent backticks`` in it';
    const outcome = makePrReady({ patch: { ...makePrReady().patch, changes: [payload] } });
    const { body } = preparePullRequest(outcome, opts());
    expect(body).toContain('- ``` ' + payload + ' ```');
  });

  it('renders multiple change lines, each independently wrapped', () => {
    const outcome = makePrReady({
      patch: { ...makePrReady().patch, changes: ['{color}one{color}', '[two](javascript:x)', 'plain three'] },
    });
    const { body } = preparePullRequest(outcome, opts());
    expect(body).toContain('- `{color}one{color}`');
    expect(body).toContain('- `[two](javascript:x)`');
    expect(body).toContain('- `plain three`');
  });

  it('two renders of the same payload are byte-identical (determinism holds under neutralisation too)', () => {
    const payload = 'x {color}y{color} [a](b) ` backtick';
    const a = preparePullRequest(makePrReady({ patch: { ...makePrReady().patch, changes: [payload] } }), opts());
    const b = preparePullRequest(makePrReady({ patch: { ...makePrReady().patch, changes: [payload] } }), opts());
    expect(a.body).toBe(b.body);
  });
});

describe('scopeFromEvidence', () => {
  it('reconstructs a Scope that checkScope accepts for files within the evidence\'s own allow list', () => {
    const ready = makePrReady();
    const scope = scopeFromEvidence(ready.scope);
    const result = checkScope(scope, ready.patch.files);
    expect(result.ok).toBe(true);
  });

  it('reconstructs a Scope that still refuses a file outside the allow list', () => {
    const ready = makePrReady();
    const scope = scopeFromEvidence(ready.scope);
    const result = checkScope(scope, [{ path: 'packages/a11y-verify/src/verdict.ts', linesChanged: 1 }]);
    expect(result.ok).toBe(false);
  });

  it('carries the numeric limits through unchanged', () => {
    const ready = makePrReady();
    const scope = scopeFromEvidence(ready.scope);
    expect(scope.maxFilesChanged).toBe(ready.scope.maxFilesChanged);
    expect(scope.maxLinesChanged).toBe(ready.scope.maxLinesChanged);
    expect(scope.allowedWritePaths).toEqual(ready.scope.allowedWritePaths);
  });
});
