import { withSpecId, type AssertionSpec, type Scope } from '@wcag-bot/assertion-spec';

/**
 * A minimal, *hash-valid* spec.
 *
 * Built through `withSpecId` rather than by hand, because the fixer refuses a
 * spec whose content hash does not match — the tamper check is on the path, and
 * a test fixture that skipped it would be testing a code path production never
 * takes.
 */
export const SCOPE: Scope = {
  allowedWritePaths: ['containers/**'],
  maxFilesChanged: 15,
  maxLinesChanged: 400,
};

export function makeSpec(over: { scope?: Scope } = {}): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: {
      key: 'DMSMVR-0000',
      url: 'https://jira.example.test/browse/DMSMVR-0000',
      title: 'a fixture ticket',
      body: '',
    },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: 'file:///harness.html', component: 'X', fixture: 'default' },
    target: { selector: '#target' },
    assertions: [
      { kind: 'dom', id: 'a1', selector: '#target', expect: { attributeAbsent: ['aria-label'] } },
    ],
    scope: over.scope ?? SCOPE,
  });
}
