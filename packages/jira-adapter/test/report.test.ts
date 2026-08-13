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
    // S1: refusal whose compileKey has skills cites them for the human.
    expect(result.comment.body).toContain('Applicable skill guidance');
    expect(result.comment.body).toContain('composite-widget-keyboard');
    expect(result.comment.body).toContain('dialog-modal-focus');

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

  it('cites skills for a compileKey that has them, and for a near-miss label in the reason', () => {
    const refused = renderEscalationComment(FIX_REFUSED);
    expect(refused).toContain('h4. Applicable skill guidance');
    expect(refused).toContain('composite-widget-keyboard');
    expect(refused).toContain('{noformat}');

    const live: Escalation = {
      ...NO_KEY,
      reason: 'no-key: sc-4.1.3-status-messages (toast never announced)',
      summary: 'Status toast is never announced to the screen reader.',
    };
    const liveText = renderEscalationComment(live);
    expect(liveText).toContain('live-regions-announcements');
    expect(liveText).toMatch(/role=status|aria-live/);

    const empty = renderEscalationComment(FIX_REFUSED, {
      skillsCatalog: { dir: '', skills: [] },
    });
    expect(empty).not.toContain('Applicable skill guidance');
  });
});

/**
 * Round 15 finding 4. The old comment on `wikiInline` claimed the only risk
 * was an embedded newline and that these strings are all developer-authored
 * — both proved false by execution: a `{code}` token inside escalation
 * evidence terminates the Jira code block early, and on the model fixer's
 * path the `reason` field carries up to 2000 characters of the model's own
 * raw reply (untrusted, shaped by ticket prose).
 */
describe('renderEscalationComment — round 15 finding 4: {code} block cannot be terminated early by embedded evidence', () => {
  const BREAKOUT_PAYLOAD =
    'refuses: composite already binds keydown {code} then [Click here|http://evil.example/phish] ' +
    'and [~admin] gets pinged, plus {color:red}INJECTED{color}';

  /** Everything between this function's OWN opening/closing {code} lines — never trusts a single indexOf. */
  function codeBlockOf(text: string): string {
    const openMarker = '{code:json}\n';
    const openIdx = text.indexOf(openMarker);
    const closeIdx = text.lastIndexOf('{code}');
    expect(openIdx).toBeGreaterThanOrEqual(0);
    expect(closeIdx).toBeGreaterThan(openIdx);
    return text.slice(openIdx + openMarker.length, closeIdx);
  }

  it('the round-15 payload verbatim: zero characters render outside the block, no live link, no live mention', () => {
    const withBreakout: Escalation = { ...FIX_REFUSED, reason: BREAKOUT_PAYLOAD };
    const text = renderEscalationComment(withBreakout);
    const insideBlock = codeBlockOf(text);

    // No un-neutralised {code or {noformat token survives inside the block —
    // the ONLY two occurrences of the literal 6-character token in the WHOLE
    // comment are the deliberate opening/closing lines this function writes
    // itself (asserted by codeBlockOf() above finding exactly one closing
    // marker at the very end).
    expect(insideBlock).not.toMatch(/\{code\b/i);
    expect(insideBlock).not.toMatch(/\{noformat\b/i);

    // The payload's link/mention/color text is still THERE (breakMacroBlockTokens
    // is deliberately narrower than wikiInline — it only defuses the block
    // terminator) but it never left the one contiguous, still-open code
    // block, so none of it is live: "zero characters render outside the
    // block" is exactly the property that a code block, once not prematurely
    // closed, preserves its content verbatim rather than parsing it as wiki
    // markup.
    expect(insideBlock).toContain('[Click here|http://evil.example/phish]');
    expect(insideBlock).toContain('[~admin]');
    expect(insideBlock).toContain('{color:red}INJECTED{color}');

    // Round-trips back to the exact original payload once the zero-width
    // markers are stripped — proving nothing but the {code} token itself was
    // touched.
    const restored = insideBlock.replace(/\u200B/g, '');
    const parsed = JSON.parse(restored) as { reason: string };
    expect(parsed.reason).toBe(BREAKOUT_PAYLOAD);
  });

  it.each([
    '{code}',
    '{CODE}',
    '{Code:xml}',
    '{code:title=x|borderStyle=solid}',
    '{noformat}',
    '{NoFormat}',
    '{NOFORMAT:nopanel=true}',
  ])('property sweep: breaks the macro token %s wherever it appears, case-insensitively and with or without params', (token) => {
    const withToken: Escalation = { ...FIX_REFUSED, reason: `before ${token} after` };
    const text = renderEscalationComment(withToken);
    const insideBlock = codeBlockOf(text);
    expect(insideBlock).not.toMatch(/\{code\b/i);
    expect(insideBlock).not.toMatch(/\{noformat\b/i);
    // The token's own name and params are still present — just no longer contiguous with the opening brace.
    expect(insideBlock.replace(/\u200B/g, '')).toContain(token);
  });

  it('two renders of the same breakout payload are byte-identical', () => {
    const a = renderEscalationComment({ ...FIX_REFUSED, reason: BREAKOUT_PAYLOAD });
    const b = renderEscalationComment({ ...FIX_REFUSED, reason: BREAKOUT_PAYLOAD });
    expect(a).toBe(b);
  });

  it('a clean payload with no macro tokens is completely unaffected (no stray zero-width markers)', () => {
    const text = renderEscalationComment(FIX_REFUSED);
    expect(text).not.toContain('\u200B');
  });
});

describe('renderEscalationComment — round 15 finding 4: inline link/mention/macro openers are neutralised in summary/action', () => {
  it('neutralises a [~user] mention, a [text|url] link, and a {color} macro — visually unchanged, syntactically inert', () => {
    const dangerousSummary = 'ping [~admin] and click [here|http://evil.example] then {color:red}see{color}';
    const dangerous: Escalation = { ...FIX_REFUSED, summary: dangerousSummary };
    const text = renderEscalationComment(dangerous);

    // Syntactically inert: the exact live-markup-triggering substrings are gone...
    expect(text).not.toContain('[~admin]');
    expect(text).not.toContain('[here|http://evil.example]');
    expect(text).not.toContain('{color:red}');

    // ...but visually unchanged: stripping the invisible marker recovers the
    // original text exactly, on the labelled Summary line.
    const summaryLine = text.split('\n').find((l) => l.startsWith('* *Summary:*')) ?? '';
    expect(summaryLine.replace(/\u200B/g, '')).toBe(`* *Summary:* ${dangerousSummary}`);
  });

  it.each(['[~user]', '[text|http://evil.example]', '{color:red}x{color}', '{quote}x{quote}', '{anchor:x}', '[unterminated', '{unterminated'])(
    'property sweep: every [ and { opener in %s gets a zero-width space right after it',
    (payload) => {
      const withPayload: Escalation = { ...FIX_REFUSED, summary: payload };
      const text = renderEscalationComment(withPayload);
      const summaryLine = text.split('\n').find((l) => l.startsWith('* *Summary:*')) ?? '';
      const openerCount = (payload.match(/[[{]/g) ?? []).length;
      const neutralisedCount = (summaryLine.match(/[[{]\u200B/g) ?? []).length;
      expect(neutralisedCount).toBe(openerCount);
      expect(summaryLine.replace(/\u200B/g, '')).toBe(`* *Summary:* ${payload}`);
    },
  );

  it('two renders of the same dangerous summary are byte-identical', () => {
    const dangerous: Escalation = { ...FIX_REFUSED, summary: 'ping [~admin] {color:red}x{color}' };
    expect(renderEscalationComment(dangerous)).toBe(renderEscalationComment({ ...dangerous }));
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

/**
 * Round 15 finding 7 (Jira half): `outcome.patch.changes` can be
 * model-authored text (an AI fixer's own free-text description of what it
 * did) — untrusted the same way ticket prose is. Fixed through the SAME
 * hardened `wikiInline` finding 4 already routes every change line through
 * (`report.ts`'s `for (const change of outcome.patch.changes) lines.push(\`*
 * ${wikiInline(change)}\`)`), so this is a regression test proving that wire,
 * not a second mechanism.
 */
describe('renderPrReadyComment — round 15 finding 7: model-authored patch.changes render as inert text, not live markup', () => {
  it('neutralises a {color} macro, a [~mention], and a backtick in a change description', () => {
    const payload = 'looks {color:red}dangerous{color} and pings [~admin] plus a ` backtick';
    const withChange: PrReady = { ...PR_READY, patch: { ...PR_READY.patch, changes: [payload] } };
    const text = renderPrReadyComment(withChange, { branch: 'b' });

    expect(text).not.toContain('{color:red}');
    expect(text).not.toContain('[~admin]');

    const changeLine = text.split('\n').find((l) => l.startsWith('* ') && l.includes('dangerous'));
    expect(changeLine).toBeDefined();
    expect((changeLine ?? '').replace(/\u200B/g, '')).toBe(`* ${payload}`);
  });

  it('two renders of the same payload are byte-identical', () => {
    const payload = '{color}x{color} [~user] `y`';
    const a = renderPrReadyComment({ ...PR_READY, patch: { ...PR_READY.patch, changes: [payload] } }, { branch: 'b' });
    const b = renderPrReadyComment({ ...PR_READY, patch: { ...PR_READY.patch, changes: [payload] } }, { branch: 'b' });
    expect(a).toBe(b);
  });
});
