/**
 * A minimal, deliberately incomplete JQL subset for `FileJiraTransport`.
 *
 * This is NOT a JQL engine. `HttpJiraTransport.searchIssues` hands the JQL
 * string to real Jira, which is the only correct interpreter of it.
 * `FileJiraTransport` has no server to ask, and `pullActionable` builds a JQL
 * string even for the file-backed demo (so a caller can point the same
 * `{label, status}` config at either transport) — so something here has to
 * read it back. The honest choice, given this repo's rule against guessing,
 * is a narrow grammar that refuses anything outside it rather than silently
 * matching nothing (a false-empty result) or everything (a false-positive
 * pull):
 *
 *   <clause> ::= <field> "=" <value> | <field> "in" "(" <value> ("," <value>)* ")"
 *   <field>  ::= labels | status | key | project   (case-insensitive)
 *   <value>  ::= "quoted string" | bareword-with-no-spaces
 *   <jql>    ::= <clause> ("AND" <clause>)*         (case-insensitive AND)
 *
 * No OR, no parentheses beyond `in (...)`, no ORDER BY, no functions
 * (`currentUser()` etc). Anything outside this throws `JiraConfigError` —
 * refuse loudly rather than guess, same rule as everywhere else in this
 * package.
 */
import { JiraConfigError } from './errors.js';
import type { JiraIssue } from './issue.js';

export type MiniJqlField = 'labels' | 'status' | 'key' | 'project';

export type MiniJqlClause =
  | { readonly field: MiniJqlField; readonly op: 'eq'; readonly value: string }
  | { readonly field: MiniJqlField; readonly op: 'in'; readonly values: readonly string[] };

const SUPPORTED_FIELDS: readonly MiniJqlField[] = ['labels', 'status', 'key', 'project'];

const CLAUSE_EQ = /^(\w+)\s*=\s*(?:"([^"]*)"|(\S+))$/;
const CLAUSE_IN = /^(\w+)\s+in\s*\(\s*(.+?)\s*\)$/i;

/** Quotes a value for the builder side (`pullActionable`'s `{label, status}` shorthand). */
export function jqlQuote(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

export function parseMiniJql(jql: string): readonly MiniJqlClause[] {
  const trimmed = jql.trim();
  if (trimmed === '') {
    throw new JiraConfigError('Empty JQL string passed to FileJiraTransport.searchIssues.');
  }
  return trimmed.split(/\s+AND\s+/i).map((part) => parseClause(part.trim(), jql));
}

export function matchesMiniJql(issue: JiraIssue, clauses: readonly MiniJqlClause[]): boolean {
  return clauses.every((clause) => matchesClause(issue, clause));
}

/** `word(...)`, unquoted — a JQL function call (`currentUser()` etc). Never a literal value. */
const FUNCTION_SHAPED = /^\w+\(.*\)$/;

function parseClause(part: string, wholeJql: string): MiniJqlClause {
  const eq = CLAUSE_EQ.exec(part);
  if (eq) {
    const field = toField(eq[1]!, part, wholeJql);
    const value = eq[2] !== undefined ? eq[2] : eq[3]!;
    assertNotFunctionShaped(value, part, wholeJql);
    return { field, op: 'eq', value };
  }
  const inMatch = CLAUSE_IN.exec(part);
  if (inMatch) {
    const field = toField(inMatch[1]!, part, wholeJql);
    const values = inMatch[2]!.split(',').map((v) => unquote(v.trim()));
    for (const value of values) assertNotFunctionShaped(value, part, wholeJql);
    return { field, op: 'in', values };
  }
  throw new JiraConfigError(
    `FileJiraTransport understands only "<field> = "<value>"" or "<field> in (<value>, ...)" clauses, ` +
      `ANDed together, field one of ${SUPPORTED_FIELDS.join('/')}. Could not parse clause "${part}" in ` +
      `JQL "${wholeJql}". This is a demo/test subset, not a JQL engine — use HttpJiraTransport against ` +
      'real Jira for anything richer.',
  );
}

function toField(raw: string, part: string, wholeJql: string): MiniJqlField {
  const lower = raw.toLowerCase();
  if ((SUPPORTED_FIELDS as readonly string[]).includes(lower)) return lower as MiniJqlField;
  throw new JiraConfigError(
    `FileJiraTransport's JQL subset supports fields ${SUPPORTED_FIELDS.join('/')} only; got "${raw}" ` +
      `in clause "${part}" (JQL "${wholeJql}").`,
  );
}

function unquote(value: string): string {
  return value.startsWith('"') && value.endsWith('"') && value.length >= 2 ? value.slice(1, -1) : value;
}

function assertNotFunctionShaped(value: string, part: string, wholeJql: string): void {
  if (FUNCTION_SHAPED.test(value)) {
    throw new JiraConfigError(
      `FileJiraTransport's JQL subset has no query functions (there is no live Jira here to evaluate ` +
        `them against) — got "${value}" in clause "${part}" (JQL "${wholeJql}"). Resolve it to a literal ` +
        'value before passing the JQL in.',
    );
  }
}

function matchesClause(issue: JiraIssue, clause: MiniJqlClause): boolean {
  const actual = fieldValues(issue, clause.field);
  return clause.op === 'eq' ? actual.includes(clause.value) : clause.values.some((v) => actual.includes(v));
}

function fieldValues(issue: JiraIssue, field: MiniJqlField): readonly string[] {
  switch (field) {
    case 'labels':
      return issue.fields.labels ?? [];
    case 'status':
      return [issue.fields.status.name];
    case 'key':
      return [issue.key];
    case 'project':
      // Jira keys are PROJECT-NUMBER; no separate project field is stored on
      // the fixture shape, so this is derived from the key rather than guessed.
      return [issue.key.split('-')[0] ?? ''];
  }
}
