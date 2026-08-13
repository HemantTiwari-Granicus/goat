import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { FileJiraTransport } from '../src/file-transport.js';
import { renderEscalationComment, renderPrReadyComment, reportOutcome } from '../src/report.js';
import { JiraConfigError, JiraPartialWriteError } from '../src/errors.js';
import type { JiraTransport } from '../src/transport.js';
import type { Escalation, PrReady } from '@wcag-bot/runner';

function verdict(overrides: Record<string, unknown> = {}) {
  return {
    verdict: 'FAIL' as const,
    specId: 'spec-1',
    url: 'https://harness.example.com/iframe.html?id=x',
    assertions: [],
    reasons: ['button-name: fail'],
    gates: {},
    durationMs: 12,
    ...overrides,
  };
}

const FIX_REFUSED: Escalation = {
  kind: 'FIX-REFUSED',
  step: 'fix',
  stepIndex: 7,
  summary: 'The composite already binds keydown; an additive transform cannot repair existing logic.',
  action: 'Escalate to a human — this is a repair, not a missing-behaviour fix.',
  compileKey: 'pattern:composite-arrow-boundary',
  reason: 'apply-roving-tabindex refuses: composite already binds keydown',
  baseline: verdict({ verdict: 'FAIL' }),
};

const NO_KEY: Escalation = {
  kind: 'NO-KEY',
  step: 'classify',
  stepIndex: 1,
  summary: 'The classifier abstained: too vague to compile.',
  action: 'A human names the WCAG rule or pattern this ticket is about.',
  reason: 'abstain:too-vague',
  code: 'too-vague',
};

const PR_READY: PrReady = {
  kind: 'PR-READY',
  compileKey: 'act:97a4e1',
  specId: 'spec-42',
  params: {},
  patch: {
    files: [{ path: 'containers/react/src/fixtures/tickets.html', linesChanged: 3 }],
    changes: ['Added aria-label="Add Note" to the Notes "+" button.'],
  },
  baseline: verdict({ verdict: 'FAIL' }),
  fixed: verdict({ verdict: 'PASS', reasons: [] }),
  vacuity: verdict({ verdict: 'FAIL' }),
  regression: {
    measured: true,
    status: 'pass',
    intendedScope: '#t4569',
    assertions: [],
    detail: {},
    regression: null,
  },
  scope: {
    ok: true,
    files: [{ path: 'containers/react/src/fixtures/tickets.html', linesChanged: 3 }],
    violations: [],
    reasons: [],
    allowedWritePaths: ['containers/**'],
    maxFilesChanged: 15,
    maxLinesChanged: 400,
  },
  testHooks: { checked: true, references: [], note: 'no test-hook selectors touched' },
  warnings: [],
};

let dir: string;
let journalPath: string;
let transport: FileJiraTransport;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'jira-adapter-report-test-'));
  await mkdir(join(dir, 'issues'), { recursive: true });
  await writeFile(
    join(dir, 'issues', 'DMSMVR-5192.json'),
    JSON.stringify({
      id: '1',
      self: 'https://jira.granicus.com/rest/api/2/issue/1',
      key: 'DMSMVR-5192',
      fields: { summary: 'x', description: null, status: { id: '3', name: 'In Progress' } },
    }),
    'utf8',
  );
  journalPath = join(dir, 'journal.json');
  transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('reportOutcome — config requirements, no silent defaults', () => {
  it('refuses when refusedTransition is missing', async () => {
    // @ts-expect-error — exercising the runtime guard for a non-TS caller
    await expect(reportOutcome(transport, 'DMSMVR-5192', NO_KEY, {})).rejects.toThrow(JiraConfigError);
  });

  it('refuses a PR-READY outcome when config.pr is missing', async () => {
    await expect(
      // @ts-expect-error — pr is statically required for a PrReady outcome; exercising the runtime guard too
      reportOutcome(transport, 'DMSMVR-5192', PR_READY, { refusedTransition: 'Needs Human Review' }),
    ).rejects.toThrow(JiraConfigError);
  });
});

describe('reportOutcome — escalation path (every non-PR-READY outcome)', () => {
  it('transitions to refusedTransition AND comments with the cause — the HANDOFF rule', async () => {
    const result = await reportOutcome(transport, 'DMSMVR-5192', FIX_REFUSED, {
      refusedTransition: 'Needs Human Review',
    });
    expect(result.transitioned).toEqual({ to: 'Needs Human Review' });
    expect(result.comment.body).toContain('FIX-REFUSED');
    expect(result.comment.body).toContain('The composite already binds keydown');

    const journal = JSON.parse(await readFile(journalPath, 'utf8'));
    expect(journal).toEqual([
      { op: 'transition', key: 'DMSMVR-5192', transition: 'Needs Human Review' },
      { op: 'comment', key: 'DMSMVR-5192', body: result.comment.body },
    ]);
  });

  it('works for every escalation kind, not just FIX-REFUSED — generic evidence rendering', async () => {
    const result = await reportOutcome(transport, 'DMSMVR-5192', NO_KEY, { refusedTransition: 'Needs Human Review' });
    expect(result.comment.body).toContain('NO-KEY');
    expect(result.comment.body).toContain('abstain:too-vague');
  });

  it('does not comment at all when the transition fails, and says so in the thrown error', async () => {
    const spy: JiraTransport = {
      getIssue: vi.fn(),
      searchIssues: vi.fn(),
      transitionIssue: vi.fn().mockRejectedValue(new Error('workflow rejected it')),
      addComment: vi.fn(),
    };
    const err: JiraPartialWriteError = await reportOutcome(spy, 'DMSMVR-5192', FIX_REFUSED, {
      refusedTransition: 'Needs Human Review',
    }).catch((e) => e);
    expect(err).toBeInstanceOf(JiraPartialWriteError);
    expect(err.transitioned).toBeNull();
    expect(spy.addComment).not.toHaveBeenCalled();
  });

  it('reports the completed transition in the thrown error when the FOLLOWING comment fails', async () => {
    const spy: JiraTransport = {
      getIssue: vi.fn(),
      searchIssues: vi.fn(),
      transitionIssue: vi.fn().mockResolvedValue({ key: 'DMSMVR-5192', transition: 'Needs Human Review' }),
      addComment: vi.fn().mockRejectedValue(new Error('Jira 500')),
    };
    const err: JiraPartialWriteError = await reportOutcome(spy, 'DMSMVR-5192', FIX_REFUSED, {
      refusedTransition: 'Needs Human Review',
    }).catch((e) => e);
    expect(err).toBeInstanceOf(JiraPartialWriteError);
    // The write that DID land must still be reported — this is the whole point.
    expect(err.transitioned).toEqual({ to: 'Needs Human Review' });
  });
});

describe('reportOutcome — PR-READY path', () => {
  it('comments with the branch/PR reference and does not transition when solvedTransition is omitted', async () => {
    const result = await reportOutcome(transport, 'DMSMVR-5192', PR_READY, {
      refusedTransition: 'Needs Human Review',
      pr: { branch: 'ws/jira-adapter', url: 'https://github.com/example/apex/pull/42' },
    });
    expect(result.transitioned).toBeNull();
    expect(result.comment.body).toContain('ws/jira-adapter');
    expect(result.comment.body).toContain('https://github.com/example/apex/pull/42');
    expect(result.comment.body).toContain('act:97a4e1');

    const journal = JSON.parse(await readFile(journalPath, 'utf8'));
    expect(journal).toEqual([{ op: 'comment', key: 'DMSMVR-5192', body: result.comment.body }]);
  });

  it('also transitions when solvedTransition IS supplied', async () => {
    const result = await reportOutcome(transport, 'DMSMVR-5192', PR_READY, {
      refusedTransition: 'Needs Human Review',
      solvedTransition: 'Ready for Review',
      pr: { branch: 'ws/jira-adapter' },
    });
    expect(result.transitioned).toEqual({ to: 'Ready for Review' });
    expect(result.comment.body).toContain('not yet opened'); // no pr.url supplied
  });

  it('includes patch.changes as the visible summary of what was fixed', async () => {
    const result = await reportOutcome(transport, 'DMSMVR-5192', PR_READY, {
      refusedTransition: 'x',
      pr: { branch: 'ws/jira-adapter' },
    });
    expect(result.comment.body).toContain('Added aria-label="Add Note"');
  });
});

describe('renderEscalationComment — determinism and content', () => {
  it('is a pure function: the same outcome renders byte-identically every time', () => {
    expect(renderEscalationComment(FIX_REFUSED)).toBe(renderEscalationComment(FIX_REFUSED));
  });

  it('includes step/summary/action as labelled lines, and the kind-specific fields as sorted-key JSON', () => {
    const text = renderEscalationComment(FIX_REFUSED);
    expect(text).toContain('* *Step:* 7 (fix)');
    expect(text).toContain('{code:json}');
    expect(text).toContain('{code}');
    const jsonBlock = text.slice(text.indexOf('{code:json}') + '{code:json}\n'.length, text.lastIndexOf('{code}')).trim();
    const parsed = JSON.parse(jsonBlock);
    expect(parsed).toMatchObject({ compileKey: 'pattern:composite-arrow-boundary', reason: expect.any(String) });
    // Never restates the common fields inside the evidence block — they're already the labelled lines above.
    expect(parsed.summary).toBeUndefined();
    expect(parsed.action).toBeUndefined();
    expect(parsed.kind).toBeUndefined();
  });

  it('collapses an embedded newline in a free-text field rather than let it inject a new block', () => {
    const withNewline: Escalation = { ...NO_KEY, summary: 'line one\nh1. INJECTED\n* fake bullet' };
    const text = renderEscalationComment(withNewline);
    expect(text).not.toContain('\nh1. INJECTED');
    expect(text).toContain('line one h1. INJECTED * fake bullet');
  });

  it('never throws for a minimal escalation shape (NO-KEY) or a maximal one (FIX_REFUSED)', () => {
    expect(() => renderEscalationComment(NO_KEY)).not.toThrow();
    expect(() => renderEscalationComment(FIX_REFUSED)).not.toThrow();
  });
});

describe('renderPrReadyComment — determinism and content', () => {
  it('is a pure function: the same (outcome, pr) renders byte-identically every time', () => {
    const pr = { branch: 'ws/jira-adapter', url: 'https://example.com/pr/1' };
    expect(renderPrReadyComment(PR_READY, pr)).toBe(renderPrReadyComment(PR_READY, pr));
  });

  it('omits the Warnings section when there are none, includes it when there are', () => {
    const clean = renderPrReadyComment(PR_READY, { branch: 'b' });
    expect(clean).not.toContain('Warnings');
    const withWarning = renderPrReadyComment({ ...PR_READY, warnings: ['house style: 3 aria-label, 1 VisuallyHidden'] }, { branch: 'b' });
    expect(withWarning).toContain('Warnings');
    expect(withWarning).toContain('house style: 3 aria-label, 1 VisuallyHidden');
  });

  it('renders "(no changes recorded)" rather than an empty section for an empty changes list', () => {
    const text = renderPrReadyComment({ ...PR_READY, patch: { ...PR_READY.patch, changes: [] } }, { branch: 'b' });
    expect(text).toContain('(no changes recorded)');
  });
});
