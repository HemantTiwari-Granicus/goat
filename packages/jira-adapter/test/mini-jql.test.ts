import { describe, it, expect } from 'vitest';
import { jqlQuote, matchesMiniJql, parseMiniJql } from '../src/mini-jql.js';
import { JiraConfigError } from '../src/errors.js';
import { parseJiraIssue } from '../src/issue.js';

const ISSUE = parseJiraIssue(
  {
    id: '1',
    self: 's',
    key: 'DMSMVR-4569',
    fields: {
      summary: 's',
      description: null,
      labels: ['Apex-Accessibility', 'WCAG'],
      status: { id: '6', name: 'Closed' },
    },
  },
  'test',
);

describe('parseMiniJql / matchesMiniJql', () => {
  it('matches a single quoted equality clause', () => {
    const clauses = parseMiniJql('labels = "Apex-Accessibility"');
    expect(matchesMiniJql(ISSUE, clauses)).toBe(true);
  });

  it('matches an ANDed pair (case-insensitive AND), refuses on any missing clause', () => {
    const clauses = parseMiniJql('labels = "Apex-Accessibility" and status = "Closed"');
    expect(matchesMiniJql(ISSUE, clauses)).toBe(true);
    const wrongStatus = parseMiniJql('labels = "Apex-Accessibility" AND status = "Open"');
    expect(matchesMiniJql(ISSUE, wrongStatus)).toBe(false);
  });

  it('matches an unquoted bareword value', () => {
    const clauses = parseMiniJql('key = DMSMVR-4569');
    expect(matchesMiniJql(ISSUE, clauses)).toBe(true);
  });

  it('matches "in (...)" against any listed value', () => {
    const clauses = parseMiniJql('key in ("DMSMVR-1111", "DMSMVR-4569")');
    expect(matchesMiniJql(ISSUE, clauses)).toBe(true);
    const miss = parseMiniJql('key in ("DMSMVR-1111", "DMSMVR-2222")');
    expect(matchesMiniJql(ISSUE, miss)).toBe(false);
  });

  it('derives "project" from the key prefix', () => {
    expect(matchesMiniJql(ISSUE, parseMiniJql('project = "DMSMVR"'))).toBe(true);
    expect(matchesMiniJql(ISSUE, parseMiniJql('project = "OTHER"'))).toBe(false);
  });

  it('label match is case-sensitive exact membership, not substring', () => {
    expect(matchesMiniJql(ISSUE, parseMiniJql('labels = "Accessibility"'))).toBe(false);
    expect(matchesMiniJql(ISSUE, parseMiniJql('labels = "apex-accessibility"'))).toBe(false);
  });

  it('refuses an empty JQL string', () => {
    expect(() => parseMiniJql('')).toThrow(JiraConfigError);
    expect(() => parseMiniJql('   ')).toThrow(JiraConfigError);
  });

  it('refuses an unsupported field rather than silently matching nothing', () => {
    expect(() => parseMiniJql('assignee = "bob"')).toThrow(JiraConfigError);
  });

  it('refuses OR, since this is a conjunction-only subset', () => {
    expect(() => parseMiniJql('status = "Open" OR status = "Closed"')).toThrow(JiraConfigError);
  });

  it('refuses ORDER BY and other clauses outside the grammar', () => {
    expect(() => parseMiniJql('status = "Closed" ORDER BY key')).toThrow(JiraConfigError);
  });

  it('refuses a JQL function on a supported field — not guessable without a real Jira to ask', () => {
    // "assignee" would already refuse as an unsupported field; use "status" so
    // this test actually exercises the function-shaped-value guard, not the
    // field-name guard.
    expect(() => parseMiniJql('status = currentUser()')).toThrow(JiraConfigError);
  });

  it('refuses a JQL function inside "in (...)" too', () => {
    expect(() => parseMiniJql('key in (currentUser(), "DMSMVR-1")')).toThrow(JiraConfigError);
  });

  it('round-trips jqlQuote through the equality parser', () => {
    const clauses = parseMiniJql(`labels = ${jqlQuote('Apex-Accessibility')}`);
    expect(matchesMiniJql(ISSUE, clauses)).toBe(true);
  });
});
