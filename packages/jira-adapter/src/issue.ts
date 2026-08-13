/**
 * The raw Jira REST API v2 issue shape, and the minimum validation to trust
 * it — whether it arrived from a file on disk or an HTTP response, neither of
 * which is more trustworthy than the other.
 *
 * Modelled off the 11 real exports in `eval/phase1/tickets/*.json` (Jira
 * Server/DC, `jira.granicus.com`), not the Jira Cloud schema — Cloud's issue
 * shape differs (e.g. `renderedFields`, ADF descriptions). This package
 * targets Server/DC per the brief.
 */
import { JiraMappingError } from './errors.js';

/** Deliberately loose: only the fields this package reads are typed. */
export interface JiraStatus {
  readonly id: string;
  readonly name: string;
  readonly statusCategory?: {
    readonly id?: number;
    readonly key?: string;
    readonly name?: string;
  };
}

export interface JiraIssueType {
  readonly id?: string;
  readonly name?: string;
}

export interface JiraIssueFields {
  readonly summary: string;
  /** Jira allows a genuinely empty description; never guess text for it. */
  readonly description: string | null;
  readonly labels?: readonly string[];
  readonly status: JiraStatus;
  readonly issuetype?: JiraIssueType;
}

export interface JiraIssue {
  readonly id: string;
  readonly key: string;
  readonly self: string;
  readonly fields: JiraIssueFields;
}

/**
 * A pointer to a raw issue, not the issue itself — `pullActionable` and
 * `bin/pull` both hand this back alongside the mapped `RunnerTicket` so a
 * caller (or a triager) can go back to the source without the adapter
 * re-serialising the full `fields` payload into every result.
 */
export interface JiraRawRef {
  readonly key: string;
  readonly id: string;
  readonly self: string;
}

export function toJiraRawRef(issue: JiraIssue): JiraRawRef {
  return { key: issue.key, id: issue.id, self: issue.self };
}

/**
 * Validates the minimum shape this package depends on. Thrown, not returned —
 * malformed data from a file or an API response is an infrastructure fault,
 * the same category `SUBSTRATE-UNAVAILABLE` occupies in the runner, not a
 * ticket outcome.
 *
 * `source` is a file path or URL, included in the error for triage. It is
 * never a secret — Jira issue *locations* are not credentials.
 */
export function parseJiraIssue(raw: unknown, source: string): JiraIssue {
  const fail = (why: string): never => {
    throw new JiraMappingError(`Malformed Jira issue from ${source}: ${why}`);
  };
  if (raw === null || typeof raw !== 'object') return fail('not a JSON object');
  const obj = raw as Record<string, unknown>;

  const id = obj['id'];
  if (typeof id !== 'string' || id.length === 0) return fail('"id" is missing or not a string');

  const key = obj['key'];
  if (typeof key !== 'string' || key.length === 0) return fail('"key" is missing or not a string');

  const self = obj['self'];
  if (typeof self !== 'string' || self.length === 0) return fail('"self" is missing or not a string');

  const fields = obj['fields'];
  if (fields === null || typeof fields !== 'object') return fail('"fields" is missing or not an object');
  const f = fields as Record<string, unknown>;

  const summary = f['summary'];
  if (typeof summary !== 'string') return fail('"fields.summary" is missing or not a string');

  const description = f['description'];
  if (description !== null && typeof description !== 'string') {
    return fail('"fields.description" must be a string or null');
  }

  const status = f['status'];
  if (status === null || typeof status !== 'object') return fail('"fields.status" is missing or not an object');
  const st = status as Record<string, unknown>;
  const statusId = st['id'];
  const statusName = st['name'];
  if (typeof statusId !== 'string' || typeof statusName !== 'string') {
    return fail('"fields.status.id" / "fields.status.name" must be strings');
  }

  const rawLabels = f['labels'];
  if (rawLabels !== undefined && (!Array.isArray(rawLabels) || rawLabels.some((l) => typeof l !== 'string'))) {
    return fail('"fields.labels" must be an array of strings when present');
  }

  const rawIssuetype = f['issuetype'];
  if (rawIssuetype !== undefined && (rawIssuetype === null || typeof rawIssuetype !== 'object')) {
    return fail('"fields.issuetype" must be an object when present');
  }

  const statusCategoryRaw = st['statusCategory'];
  const statusCategory =
    statusCategoryRaw !== null && typeof statusCategoryRaw === 'object'
      ? (statusCategoryRaw as Record<string, unknown>)
      : undefined;

  return {
    id,
    key,
    self,
    fields: {
      summary,
      description: description ?? null,
      ...(rawLabels !== undefined ? { labels: rawLabels as readonly string[] } : {}),
      status: {
        id: statusId,
        name: statusName,
        ...(statusCategory
          ? {
              statusCategory: {
                ...(typeof statusCategory['id'] === 'number' ? { id: statusCategory['id'] as number } : {}),
                ...(typeof statusCategory['key'] === 'string' ? { key: statusCategory['key'] as string } : {}),
                ...(typeof statusCategory['name'] === 'string' ? { name: statusCategory['name'] as string } : {}),
              },
            }
          : {}),
      },
      ...(rawIssuetype !== undefined
        ? {
            issuetype: {
              ...(typeof (rawIssuetype as Record<string, unknown>)['id'] === 'string'
                ? { id: (rawIssuetype as Record<string, unknown>)['id'] as string }
                : {}),
              ...(typeof (rawIssuetype as Record<string, unknown>)['name'] === 'string'
                ? { name: (rawIssuetype as Record<string, unknown>)['name'] as string }
                : {}),
            },
          }
        : {}),
    },
  };
}
