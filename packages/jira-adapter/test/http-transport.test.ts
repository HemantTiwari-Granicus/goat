/**
 * Every test here injects `fetch` — `HttpJiraTransport` never sees the real
 * global, and there is no `fetch` call anywhere in this file's fixtures that
 * could reach a network even by accident.
 */
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { HttpJiraTransport, type FetchLike } from '../src/http-transport.js';
import { JiraAuthError, JiraRequestError, JiraTransitionNotFoundError } from '../src/errors.js';

interface FakeResponse {
  readonly status: number;
  readonly statusText?: string;
  readonly json?: unknown;
  readonly text?: string;
}

interface RecordedCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string | undefined;
}

function fakeFetch(responses: readonly FakeResponse[]): { fetchImpl: FetchLike; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  let i = 0;
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const url = input instanceof URL ? input.toString() : String(input);
    const headers: Record<string, string> = {};
    if (init?.headers) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) headers[k] = v;
    }
    calls.push({ url, method: init?.method ?? 'GET', headers, body: init?.body as string | undefined });
    const r = responses[i++];
    if (!r) throw new Error(`fakeFetch: no response queued for call ${i}`);
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      statusText: r.statusText ?? '',
      text: async () => (r.text !== undefined ? r.text : r.json !== undefined ? JSON.stringify(r.json) : ''),
    } as unknown as Response;
  }) as FetchLike;
  return { fetchImpl, calls };
}

const ISSUE_JSON = {
  id: '1476350',
  self: 'https://jira.granicus.com/rest/api/2/issue/1476350',
  key: 'DMSMVR-4569',
  fields: {
    summary: 'No label',
    description: null,
    labels: ['WCAG'],
    status: { id: '6', name: 'Closed' },
  },
};

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  delete process.env['JIRA_TOKEN'];
  delete process.env['JIRA_EMAIL'];
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe('HttpJiraTransport — construction', () => {
  it('refuses an empty/missing baseUrl', () => {
    expect(() => new HttpJiraTransport({ baseUrl: '' })).toThrow();
  });

  it('does not touch process.env at construction — no credential is read until a call is made', () => {
    // No JIRA_TOKEN/JIRA_EMAIL set (beforeEach cleared them); construction must not throw.
    expect(() => new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com' })).not.toThrow();
  });
});

describe('HttpJiraTransport — auth resolution, read at call time', () => {
  it('refuses with JiraAuthError when neither JIRA_TOKEN nor JIRA_EMAIL is set, and never calls fetch', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, json: ISSUE_JSON }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    await expect(transport.getIssue('DMSMVR-4569')).rejects.toThrow(JiraAuthError);
    expect(calls).toHaveLength(0);
  });

  it('uses a Bearer token when only JIRA_TOKEN is set', async () => {
    process.env['JIRA_TOKEN'] = 'pat-test-value';
    const { fetchImpl, calls } = fakeFetch([{ status: 200, json: ISSUE_JSON }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    await transport.getIssue('DMSMVR-4569');
    expect(calls[0]!.headers['Authorization']).toMatch(/^Bearer /);
  });

  it('uses Basic auth (base64 email:token) when JIRA_EMAIL and JIRA_TOKEN are both set', async () => {
    process.env['JIRA_EMAIL'] = 'bot@example.com';
    process.env['JIRA_TOKEN'] = 'pat-test-value';
    const { fetchImpl, calls } = fakeFetch([{ status: 200, json: ISSUE_JSON }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    await transport.getIssue('DMSMVR-4569');
    expect(calls[0]!.headers['Authorization']).toMatch(/^Basic /);
  });

  it('re-reads the environment on every call rather than caching the first result', async () => {
    process.env['JIRA_TOKEN'] = 'pat-test-value';
    const { fetchImpl, calls } = fakeFetch([{ status: 200, json: ISSUE_JSON }, { status: 200, json: ISSUE_JSON }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    await transport.getIssue('DMSMVR-4569');
    expect(calls[0]!.headers['Authorization']).toMatch(/^Bearer /);

    process.env['JIRA_EMAIL'] = 'bot@example.com';
    await transport.getIssue('DMSMVR-4569');
    expect(calls[1]!.headers['Authorization']).toMatch(/^Basic /);
  });
});

describe('HttpJiraTransport — request shaping (URL, headers minus secret values, body)', () => {
  beforeEach(() => {
    process.env['JIRA_TOKEN'] = 'pat-test-value';
  });

  it('getIssue: GET /rest/api/2/issue/<key>, Accept: application/json, no body', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, json: ISSUE_JSON }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    const issue = await transport.getIssue('DMSMVR-4569');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.url).toBe('https://jira.granicus.com/rest/api/2/issue/DMSMVR-4569');
    expect(calls[0]!.headers['Accept']).toBe('application/json');
    expect(calls[0]!.headers['Content-Type']).toBeUndefined();
    expect(calls[0]!.body).toBeUndefined();
    expect(issue.key).toBe('DMSMVR-4569');
  });

  it('getIssue: encodes a key with special characters into the path', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, json: { ...ISSUE_JSON, key: 'A B' } }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    await transport.getIssue('A B');
    expect(calls[0]!.url).toBe('https://jira.granicus.com/rest/api/2/issue/A%20B');
  });

  it('searchIssues: GET /rest/api/2/search?jql=<encoded>, parses {issues:[...]}', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, json: { issues: [ISSUE_JSON] } }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    const issues = await transport.searchIssues('labels = "Apex-Accessibility" AND status = "Closed"');
    expect(calls[0]!.method).toBe('GET');
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/rest/api/2/search');
    expect(url.searchParams.get('jql')).toBe('labels = "Apex-Accessibility" AND status = "Closed"');
    expect(issues).toHaveLength(1);
    expect(issues[0]!.key).toBe('DMSMVR-4569');
  });

  it('searchIssues: an empty/missing "issues" array maps to zero results, not a throw', async () => {
    const { fetchImpl } = fakeFetch([{ status: 200, json: {} }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    const issues = await transport.searchIssues('status = "Closed"');
    expect(issues).toEqual([]);
  });

  it('addComment: POST .../comment with {body}, Content-Type json, and returns exactly the body sent', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 201, json: { id: 'c-1', body: 'ignored round-trip' } }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    const result = await transport.addComment('DMSMVR-4569', 'h3. Escalated\n* one\n* two');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toBe('https://jira.granicus.com/rest/api/2/issue/DMSMVR-4569/comment');
    expect(calls[0]!.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(calls[0]!.body!)).toEqual({ body: 'h3. Escalated\n* one\n* two' });
    // The RESULT echoes what was SENT, not the (deliberately different) mocked response body.
    expect(result).toEqual({ key: 'DMSMVR-4569', body: 'h3. Escalated\n* one\n* two', id: 'c-1' });
  });

  it('addComment: works even when the response carries no id', async () => {
    const { fetchImpl } = fakeFetch([{ status: 204 }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    const result = await transport.addComment('DMSMVR-4569', 'text');
    expect(result).toEqual({ key: 'DMSMVR-4569', body: 'text' });
    expect('id' in result).toBe(false);
  });

  it('transitionIssue: GETs the transitions list, then POSTs the matched id, returns Jira\'s canonical name', async () => {
    const { fetchImpl, calls } = fakeFetch([
      {
        status: 200,
        json: {
          transitions: [
            { id: '11', name: 'In Progress' },
            { id: '21', name: 'Needs Human Review' },
          ],
        },
      },
      { status: 204 },
    ]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    // Deliberately different case from Jira's own "Needs Human Review".
    const result = await transport.transitionIssue('DMSMVR-4569', 'needs human review');
    expect(calls).toHaveLength(2);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.url).toBe('https://jira.granicus.com/rest/api/2/issue/DMSMVR-4569/transitions');
    expect(calls[1]!.method).toBe('POST');
    expect(calls[1]!.url).toBe('https://jira.granicus.com/rest/api/2/issue/DMSMVR-4569/transitions');
    expect(JSON.parse(calls[1]!.body!)).toEqual({ transition: { id: '21' } });
    // Truthful "what was applied": Jira's own casing, not the caller's.
    expect(result).toEqual({ key: 'DMSMVR-4569', transition: 'Needs Human Review' });
  });

  it('transitionIssue: refuses with JiraTransitionNotFoundError when the name is not offered, and never POSTs', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, json: { transitions: [{ id: '11', name: 'In Progress' }] } }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    await expect(transport.transitionIssue('DMSMVR-4569', 'Nonexistent Transition')).rejects.toThrow(
      JiraTransitionNotFoundError,
    );
    expect(calls).toHaveLength(1); // only the GET — no blind POST on a guess
  });
});

describe('HttpJiraTransport — HTTP failure handling', () => {
  beforeEach(() => {
    process.env['JIRA_TOKEN'] = 'pat-test-value-should-not-leak';
  });

  it('a non-OK response throws JiraRequestError carrying status/method/path', async () => {
    const { fetchImpl } = fakeFetch([{ status: 404, statusText: 'Not Found', text: '{"errorMessages":["No issue"]}' }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    const err: JiraRequestError = await transport.getIssue('DMSMVR-9999').catch((e) => e);
    expect(err).toBeInstanceOf(JiraRequestError);
    expect(err.status).toBe(404);
    expect(err.method).toBe('GET');
    expect(err.path).toBe('/rest/api/2/issue/DMSMVR-9999');
  });

  it('never includes the auth token value in a thrown error message', async () => {
    const { fetchImpl } = fakeFetch([{ status: 500, statusText: 'Server Error', text: 'boom' }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    const err: Error = await transport.getIssue('DMSMVR-4569').catch((e) => e);
    expect(err.message).not.toContain('pat-test-value-should-not-leak');
  });

  it('a malformed issue in the response body is refused (JiraMappingError), not passed through', async () => {
    const { fetchImpl } = fakeFetch([{ status: 200, json: { key: 'DMSMVR-1' /* no fields */ } }]);
    const transport = new HttpJiraTransport({ baseUrl: 'https://jira.granicus.com', fetch: fetchImpl });
    await expect(transport.getIssue('DMSMVR-1')).rejects.toThrow();
  });
});
