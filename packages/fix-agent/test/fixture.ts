/**
 * A hash-valid spec and a `FixRequest`, built the way production builds them.
 *
 * `withSpecId` rather than a hand-written hash, for the reason
 * `@wcag-bot/codemod`'s fixture gives: the tamper check is on the path, so a
 * fixture that skipped it would test a code path production never takes.
 */
import { withSpecId, type AssertionSpec, type Scope } from '@wcag-bot/assertion-spec';
import type { FixRequest, VerdictEvidence } from '@wcag-bot/runner';

export const SCOPE: Scope = {
  allowedWritePaths: ['containers/**'],
  maxFilesChanged: 2,
  maxLinesChanged: 40,
};

export const SOURCE_REL = 'containers/react/src/fixtures/tickets.html';

export function makeSpec(over: { scope?: Scope } = {}): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: {
      key: 'DMSMVR-5192',
      url: 'https://jira.example.test/browse/DMSMVR-5192',
      title: 'ArrowDown on last nav item escapes the nav',
      body: 'Arrow Down on the last main nav item moves focus to the page content.',
    },
    criterion: { wcagSc: '2.4.3', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: 'file:///harness.html',
      component: 'DMSMVR-5192',
      fixture: 'default',
    },
    target: { selector: '#t5192-nav' },
    assertions: [
      {
        kind: 'behavior',
        id: 'boundary',
        scenario: 'arrow-key-stays-within-composite',
        params: { composite: '#t5192-nav' },
      },
    ],
    scope: over.scope ?? SCOPE,
  });
}

export const BASELINE: VerdictEvidence = {
  verdict: 'FAIL',
  specId: 'unused-in-these-tests',
  url: 'file:///harness.html',
  assertions: [
    {
      id: 'boundary',
      status: 'fail',
      expected: 'focus stays inside #t5192-nav',
      actual: 'focus moved to #t5192-content',
      reason: 'ArrowDown at the last item left the composite',
    },
    { id: 'unrelated', status: 'pass' },
  ],
  reasons: ['G6 arrow-key-stays-within-composite: focus escaped to #t5192-content'],
  gates: { G6: 'fail' },
  durationMs: 0,
};

export function makeRequest(over: Partial<FixRequest> = {}): FixRequest {
  const spec = over.spec ?? makeSpec();
  return {
    ticket: {
      key: 'DMSMVR-5192',
      url: 'https://jira.example.test/browse/DMSMVR-5192',
      title: 'ArrowDown on last nav item escapes the nav',
      body: 'Arrow Down on the last main nav item moves focus to the page content.',
      wcagSc: '2.4.3',
    },
    spec,
    compileKey: 'pattern:composite-arrow-boundary',
    params: {
      composite: { slot: 'composite', kind: 'selector', value: '#t5192-nav', source: 'caller' },
    },
    baseline: BASELINE,
    ...over,
  };
}

/** The source the model is shown, small enough to reason about in a test. */
export const SOURCE_TEXT = [
  '<ul id="t5192-nav">',
  '  <li><a href="#n1" tabindex="0">Home</a></li>',
  '  <li><a href="#n2" tabindex="-1">Menu Display</a></li>',
  '</ul>',
  '<script>',
  "  if (next >= items.length) { document.getElementById('t5192-content').focus(); return; }",
  '</script>',
  '',
].join('\n');

/** The same file, byte-for-byte, with CRLF endings. */
export const SOURCE_TEXT_CRLF = SOURCE_TEXT.split('\n').join('\r\n');

/** A well-formed reply for `SOURCE_TEXT`, holding the boundary. */
export function replyFixing(content: string, changes = ['hold the boundary at the last nav item']): string {
  return [
    '```wcag-patch',
    JSON.stringify({ changes, files: [{ path: SOURCE_REL, content }] }, null, 2),
    '```',
  ].join('\n');
}

export const FIXED_TEXT = SOURCE_TEXT.replace(
  "  if (next >= items.length) { document.getElementById('t5192-content').focus(); return; }",
  '  if (next >= items.length) { return; }',
);
