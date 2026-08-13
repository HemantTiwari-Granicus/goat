/**
 * `HttpJiraTransport` — Jira Server/DC REST API v2 over `fetch`.
 *
 * Every credential is read from `process.env` inside the method that needs
 * it, at the moment it needs it. Nothing is read in the constructor, nothing
 * is cached on the instance, nothing is logged. `pnpm build`/`pnpm test`
 * never import this module in a way that calls a network method, and the test
 * suite injects `fetch` so the real global is never reached either.
 */
import { JiraAuthError, JiraConfigError, JiraRequestError, JiraTransitionNotFoundError } from './errors.js';
import { parseJiraIssue, type JiraIssue } from './issue.js';
import type { CommentResult, JiraTransport, TransitionResult } from './transport.js';

export type FetchLike = typeof fetch;

export interface HttpJiraTransportOptions {
  /** The Jira site root, e.g. `https://jira.granicus.com` — no path, no trailing slash required. */
  readonly baseUrl: string;
  /** Injected for tests. Defaults to the global `fetch`. Never called for a missing-auth refusal. */
  readonly fetch?: FetchLike;
}

interface JiraTransitionOption {
  readonly id: string;
  readonly name: string;
}

/** Read fresh on every call — never cached, never defaulted, never logged. */
function buildAuthHeader(env: NodeJS.ProcessEnv): string {
  const token = env['JIRA_TOKEN'];
  const email = env['JIRA_EMAIL'];
  if (email && email.trim() !== '' && token && token.trim() !== '') {
    return `Basic ${Buffer.from(`${email}:${token}`, 'utf8').toString('base64')}`;
  }
  if (token && token.trim() !== '') {
    return `Bearer ${token}`;
  }
  throw new JiraAuthError(
    'Missing Jira credentials. Set JIRA_TOKEN for a Bearer PAT, or JIRA_EMAIL + JIRA_TOKEN for Basic ' +
      'auth. Read from the environment at call time only — there is no default and nothing is cached.',
  );
}

export class HttpJiraTransport implements JiraTransport {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: HttpJiraTransportOptions) {
    if (!options?.baseUrl || options.baseUrl.trim() === '') {
      throw new JiraConfigError(
        'HttpJiraTransport requires an explicit { baseUrl } — there is no default Jira host.',
      );
    }
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetch ?? fetch;
  }

  async getIssue(key: string): Promise<JiraIssue> {
    const raw = await this.request('GET', `/rest/api/2/issue/${encodeURIComponent(key)}`);
    return parseJiraIssue(raw, `${this.baseUrl}/rest/api/2/issue/${key}`);
  }

  async searchIssues(jql: string): Promise<readonly JiraIssue[]> {
    const url = new URL(`${this.baseUrl}/rest/api/2/search`);
    url.searchParams.set('jql', jql);
    const raw = await this.requestUrl('GET', url);
    const body = raw as { issues?: unknown[] } | undefined;
    const issues = Array.isArray(body?.issues) ? body.issues : [];
    return issues.map((one, i) => parseJiraIssue(one, `${url.toString()} (issues[${i}])`));
  }

  async transitionIssue(key: string, transition: string): Promise<TransitionResult> {
    const listPath = `/rest/api/2/issue/${encodeURIComponent(key)}/transitions`;
    const raw = (await this.request('GET', listPath)) as { transitions?: unknown[] } | undefined;
    const options = parseTransitionOptions(raw?.transitions ?? []);
    const match = options.find((o) => o.name.toLowerCase() === transition.toLowerCase());
    if (!match) {
      throw new JiraTransitionNotFoundError(
        key,
        transition,
        options.map((o) => o.name),
      );
    }
    await this.request('POST', listPath, { transition: { id: match.id } });
    // Jira's canonical name, which may differ in case from what was asked for —
    // reporting it, not the caller's string, is the truthful "what was applied".
    return { key, transition: match.name };
  }

  async addComment(key: string, body: string): Promise<CommentResult> {
    const path = `/rest/api/2/issue/${encodeURIComponent(key)}/comment`;
    const raw = (await this.request('POST', path, { body })) as { id?: unknown } | undefined;
    const id = typeof raw?.id === 'string' ? raw.id : undefined;
    // `body` here is the caller's own string, not a round-trip of the response —
    // see CommentResult's doc comment for why.
    return { key, body, ...(id !== undefined ? { id } : {}) };
  }

  private async request(method: 'GET' | 'POST', path: string, jsonBody?: unknown): Promise<unknown> {
    return this.requestUrl(method, new URL(`${this.baseUrl}${path}`), jsonBody);
  }

  private async requestUrl(method: 'GET' | 'POST', url: URL, jsonBody?: unknown): Promise<unknown> {
    const headers: Record<string, string> = {
      Authorization: buildAuthHeader(process.env),
      Accept: 'application/json',
    };
    const init: { method: string; headers: Record<string, string>; body?: string } = { method, headers };
    if (jsonBody !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(jsonBody);
    }
    const res = await this.fetchImpl(url, init);
    if (!res.ok) {
      const snippet = await safeText(res);
      throw new JiraRequestError(
        `Jira request failed: ${method} ${url.pathname} -> ${res.status} ${res.statusText}` +
          (snippet ? ` — ${snippet.slice(0, 500)}` : ''),
        { status: res.status, method, path: url.pathname },
      );
    }
    if (res.status === 204) return undefined;
    const text = await res.text();
    if (text.trim() === '') return undefined;
    return JSON.parse(text) as unknown;
  }
}

function parseTransitionOptions(raw: readonly unknown[]): JiraTransitionOption[] {
  const out: JiraTransitionOption[] = [];
  for (const entry of raw) {
    if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>;
      if (typeof e['id'] === 'string' && typeof e['name'] === 'string') {
        out.push({ id: e['id'], name: e['name'] });
      }
    }
  }
  return out;
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}
