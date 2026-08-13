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
    const { body } = preparePullRequest(makePrReady(), opts({ wcagSc: undefined }));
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
