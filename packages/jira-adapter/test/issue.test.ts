import { describe, it, expect } from 'vitest';
import { parseJiraIssue, toJiraRawRef } from '../src/issue.js';
import { JiraMappingError } from '../src/errors.js';

const VALID = {
  id: '1476350',
  self: 'https://jira.granicus.com/rest/api/2/issue/1476350',
  key: 'DMSMVR-4569',
  fields: {
    summary: 'No label',
    description: 'Some *bold* wiki text',
    labels: ['Apex-Accessibility', 'WCAG'],
    status: { id: '6', name: 'Closed', statusCategory: { id: 3, key: 'done', name: 'Done' } },
    issuetype: { id: '7', name: 'Story' },
  },
};

describe('parseJiraIssue', () => {
  it('accepts a well-formed issue and preserves the fields this package reads', () => {
    const issue = parseJiraIssue(VALID, 'test');
    expect(issue.key).toBe('DMSMVR-4569');
    expect(issue.id).toBe('1476350');
    expect(issue.fields.summary).toBe('No label');
    expect(issue.fields.description).toBe('Some *bold* wiki text');
    expect(issue.fields.labels).toEqual(['Apex-Accessibility', 'WCAG']);
    expect(issue.fields.status.name).toBe('Closed');
  });

  it('accepts a null description — Jira allows a genuinely empty one', () => {
    const issue = parseJiraIssue({ ...VALID, fields: { ...VALID.fields, description: null } }, 'test');
    expect(issue.fields.description).toBeNull();
  });

  it('accepts an issue with no labels and no issuetype — DMSMVR-4913 shape', () => {
    const { labels: _labels, issuetype: _issuetype, ...rest } = VALID.fields;
    const issue = parseJiraIssue({ ...VALID, fields: rest }, 'test');
    expect(issue.fields.labels).toBeUndefined();
    expect(issue.fields.issuetype).toBeUndefined();
  });

  it.each([
    ['not an object', 'null root', null],
    ['not an object', 'array root', []],
    ['missing key', 'no key', { ...VALID, key: undefined }],
    ['missing id', 'no id', { ...VALID, id: undefined }],
    ['missing self', 'no self', { ...VALID, self: undefined }],
    ['missing fields', 'no fields', { ...VALID, fields: undefined }],
    ['missing summary', 'no summary', { ...VALID, fields: { ...VALID.fields, summary: undefined } }],
    [
      'wrong-typed description',
      'numeric description',
      { ...VALID, fields: { ...VALID.fields, description: 42 } },
    ],
    ['missing status', 'no status', { ...VALID, fields: { ...VALID.fields, status: undefined } }],
    [
      'wrong-typed status name',
      'numeric status.name',
      { ...VALID, fields: { ...VALID.fields, status: { id: '6', name: 6 } } },
    ],
    [
      'wrong-typed labels',
      'non-string label entries',
      { ...VALID, fields: { ...VALID.fields, labels: [1, 2] } },
    ],
  ])('refuses %s (%s) with a typed JiraMappingError, never a guess', (_desc, _name, malformed) => {
    expect(() => parseJiraIssue(malformed, 'test-source')).toThrow(JiraMappingError);
    try {
      parseJiraIssue(malformed, 'test-source');
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(JiraMappingError);
      expect((err as JiraMappingError).message).toContain('test-source');
    }
  });
});

describe('toJiraRawRef', () => {
  it('extracts a pointer, not the full issue', () => {
    const issue = parseJiraIssue(VALID, 'test');
    const ref = toJiraRawRef(issue);
    expect(ref).toEqual({ key: 'DMSMVR-4569', id: '1476350', self: VALID.self });
    expect(Object.keys(ref).sort()).toEqual(['id', 'key', 'self']);
  });
});
