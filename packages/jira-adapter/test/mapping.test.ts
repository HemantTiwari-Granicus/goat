/**
 * Fixture provenance: `test/fixtures/jira-issues/DMSMVR-{4569,4209,4584}.json`
 * are byte-for-byte copies of `eval/phase1/tickets/DMSMVR-{4569,4209,4584}.json`
 * as of commit 6b07bff2e9cc3f9516a6740fbcba60789da7026e (real Jira Server/DC
 * exports from jira.granicus.com, `wcag-fix-bot` repo, `eval/phase1/measure.mjs`).
 * Chosen as "3 representative": 4569 has a WCAG SC stated twice ("*WCAG
 * criterion:* 4.1.2 …" and a second, unrelated "…satisfies 4.1.2" later in
 * the body) plus a wiki table and a `{code:javascript}` block; 4209 has NO
 * stated WCAG SC (a negative case) plus a `{code:java}` block and bullet
 * lists; 4584 states its SC as "SC 2.4.3" (the "SC " prefix form) plus a
 * numbered list and nested `{{monospace}}` runs. Together they exercise the
 * markup variety and both branches of `extractWcagSc` without copying all 11.
 *
 * The second describe block below iterates all 11 ORIGINALS directly from
 * `eval/phase1/tickets/`, per the brief, so the sweep is never stale relative
 * to the copies.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { extractWcagSc, jiraIssueToTicket, normalizeLineEndings } from '../src/mapping.js';
import { parseJiraIssue } from '../src/issue.js';
import { JiraConfigError } from '../src/errors.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(HERE, 'fixtures/jira-issues');
const ORIGINALS_DIR = join(HERE, '../../../eval/phase1/tickets');
const BASE_URL = 'https://jira.granicus.com';

function loadFixture(key: string) {
  const raw = JSON.parse(readFileSync(join(FIXTURES_DIR, `${key}.json`), 'utf8'));
  return parseJiraIssue(raw, key);
}

describe('jiraIssueToTicket — copied fixtures', () => {
  it('DMSMVR-4569: maps key/url/title verbatim and extracts the FIRST of two SC mentions', () => {
    const ticket = jiraIssueToTicket(loadFixture('DMSMVR-4569'), { baseUrl: BASE_URL });
    expect(ticket.key).toBe('DMSMVR-4569');
    expect(ticket.url).toBe('https://jira.granicus.com/browse/DMSMVR-4569');
    expect(ticket.title).toBe('[High] Screen Reader - Notes "+" No Label');
    expect(ticket.wcagSc).toBe('4.1.2');
    // Markup passes through unmangled: the wiki table and code block survive.
    expect(ticket.body).toContain('|| File || Card || Suggested label ||');
    expect(ticket.body).toContain('{code:javascript}');
    // \r\n normalised to \n, and no \r survives anywhere.
    expect(ticket.body).not.toContain('\r');
    expect(ticket.body).toContain('\n');
  });

  it('DMSMVR-4209: no stated WCAG SC — wcagSc is omitted, not guessed', () => {
    const ticket = jiraIssueToTicket(loadFixture('DMSMVR-4209'), { baseUrl: BASE_URL });
    expect(ticket.wcagSc).toBeUndefined();
    expect('wcagSc' in ticket).toBe(false);
    expect(ticket.body).toContain('{code:java}');
  });

  it('DMSMVR-4584: extracts the "SC 2.4.3" form', () => {
    const ticket = jiraIssueToTicket(loadFixture('DMSMVR-4584'), { baseUrl: BASE_URL });
    expect(ticket.wcagSc).toBe('2.4.3');
    // The numbered implementation list survives verbatim.
    expect(ticket.body).toContain('# Add a global');
  });

  it('a null description maps to an empty body string, never null — RunnerTicket.body is required', () => {
    const issue = parseJiraIssue(
      {
        id: '1',
        self: 's',
        key: 'X-1',
        fields: { summary: 'no body here', description: null, status: { id: '1', name: 'Open' } },
      },
      'test',
    );
    const ticket = jiraIssueToTicket(issue, { baseUrl: BASE_URL });
    expect(ticket.body).toBe('');
  });

  it('strips a trailing slash from baseUrl so the browse link has exactly one', () => {
    const ticket = jiraIssueToTicket(loadFixture('DMSMVR-4209'), { baseUrl: 'https://jira.granicus.com/' });
    expect(ticket.url).toBe('https://jira.granicus.com/browse/DMSMVR-4209');
  });

  it('refuses with a typed error when baseUrl is missing — no default Jira host', () => {
    const issue = loadFixture('DMSMVR-4209');
    // @ts-expect-error — exercising the runtime guard for a non-TS caller
    expect(() => jiraIssueToTicket(issue, {})).toThrow(JiraConfigError);
    expect(() => jiraIssueToTicket(issue, { baseUrl: '' })).toThrow(JiraConfigError);
  });
});

describe('jiraIssueToTicket — all 11 real fixtures, from the source of truth', () => {
  const files = readdirSync(ORIGINALS_DIR).filter((f) => f.endsWith('.json')).sort();

  it('found all 11 fixtures — a guard on the guard, so a moved/renamed corpus fails loudly here first', () => {
    expect(files).toHaveLength(11);
  });

  it.each(files)('maps %s without throwing, with a required-field-complete RunnerTicket', (file) => {
    const raw = JSON.parse(readFileSync(join(ORIGINALS_DIR, file), 'utf8'));
    const issue = parseJiraIssue(raw, file);
    const ticket = jiraIssueToTicket(issue, { baseUrl: BASE_URL });
    expect(ticket.key).toBe(issue.key);
    expect(typeof ticket.url).toBe('string');
    expect(() => new URL(ticket.url)).not.toThrow();
    expect(typeof ticket.title).toBe('string');
    expect(ticket.title.length).toBeGreaterThan(0);
    expect(typeof ticket.body).toBe('string');
    if (ticket.wcagSc !== undefined) expect(ticket.wcagSc).toMatch(/^\d{1,2}\.\d{1,2}\.\d{1,2}$/);
  });

  it('extracts a WCAG SC on exactly the 3 fixtures known to state one', () => {
    const withSc: string[] = [];
    for (const file of files) {
      const raw = JSON.parse(readFileSync(join(ORIGINALS_DIR, file), 'utf8'));
      const issue = parseJiraIssue(raw, file);
      const ticket = jiraIssueToTicket(issue, { baseUrl: BASE_URL });
      if (ticket.wcagSc !== undefined) withSc.push(`${issue.key}:${ticket.wcagSc}`);
    }
    // Measured directly against the corpus (see this file's header comment for
    // how): DMSMVR-4196 ("2.4.1"), DMSMVR-4569 ("4.1.2"), DMSMVR-4584 ("2.4.3").
    // A move here is a finding — either the corpus changed or the extractor did.
    expect(withSc.sort()).toEqual(['DMSMVR-4196:2.4.1', 'DMSMVR-4569:4.1.2', 'DMSMVR-4584:2.4.3']);
  });
});

describe('extractWcagSc', () => {
  it('finds a bare "WCAG criterion:" number', () => {
    expect(extractWcagSc('Some text. *WCAG criterion:* 4.1.2 Name, Role, Value')).toBe('4.1.2');
  });

  it('finds an "SC 2.4.3" form', () => {
    expect(extractWcagSc('*WCAG criterion:* SC 2.4.3 Focus Order')).toBe('2.4.3');
  });

  it('finds a "success criterion" spelled-out form', () => {
    expect(extractWcagSc('This concerns success criterion 1.4.3 (contrast).')).toBe('1.4.3');
  });

  it('supports two-digit SC numbers (e.g. 2.4.11, added in WCAG 2.2)', () => {
    expect(extractWcagSc('*WCAG criterion:* 2.4.11 Focus Appearance')).toBe('2.4.11');
  });

  it('takes the first match when a document restates the number later', () => {
    expect(extractWcagSc('*WCAG criterion:* 4.1.2 Name. ...both satisfy 4.1.2 as noted.')).toBe('4.1.2');
  });

  it('does not match a bare digit-triplet with no WCAG/SC/criterion anchor nearby', () => {
    // The shape a version string or timestamp could take — must not false-positive.
    expect(extractWcagSc('Tested on Chrome 128.0.1 and confirmed working.')).toBeUndefined();
  });

  it('does not match plain prose with no SC mentioned at all', () => {
    expect(extractWcagSc('Arrow Up and Arrow Down keys do not work in the search overlay.')).toBeUndefined();
  });

  it('does not match across an unrelated "WCAG" label mention far from any number', () => {
    expect(extractWcagSc('Labels: WCAG, Apex-Accessibility. See the attached recording for repro steps.')).toBe(
      undefined,
    );
  });

  it('returns undefined on empty text', () => {
    expect(extractWcagSc('')).toBeUndefined();
  });
});

describe('normalizeLineEndings', () => {
  it('converts CRLF to LF', () => {
    expect(normalizeLineEndings('a\r\nb\r\nc')).toBe('a\nb\nc');
  });

  it('converts a lone CR to LF', () => {
    expect(normalizeLineEndings('a\rb')).toBe('a\nb');
  });

  it('leaves LF-only text untouched', () => {
    expect(normalizeLineEndings('a\nb\nc')).toBe('a\nb\nc');
  });
});
