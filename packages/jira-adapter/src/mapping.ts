/**
 * `jiraIssueToTicket` — the one place a raw Jira issue becomes the runner's
 * `RunnerTicket`. Deliberately thin: `title`/`body` are passed through, not
 * reinterpreted, because the classifier downstream consumes the ticket's own
 * prose (PHASE3) and a "helpful" rewrite here would be exactly the kind of
 * silent reclassification `wcagSc` cross-checks against in the runner.
 */
import { JiraConfigError } from './errors.js';
import type { JiraIssue } from './issue.js';

// `RunnerTicket` is imported as a type only — this package has no runtime
// dependency on `@wcag-bot/runner` (which pulls in Playwright); the workspace
// dependency exists purely so the compiler can see this shape.
import type { RunnerTicket } from '@wcag-bot/runner';

export interface MapTicketOptions {
  /** The Jira site root used to build the browse link, e.g. `https://jira.granicus.com`. */
  readonly baseUrl: string;
}

/**
 * A WCAG SC reference ("1.4.3", "2.4.11", "4.1.2") anchored near one of the
 * few phrases that actually mean "this number is a success criterion" in
 * Apex's real tickets (see `eval/phase1/tickets/*.json`: `*WCAG criterion:*
 * 4.1.2 …`, `*WCAG criterion:* SC 2.4.3 …`). A bare digit-triplet anywhere in
 * a long description is not safe to treat as an SC — version numbers
 * ("128.0.1"), dates, and measurements all fit the same shape, and PHASE5 §2's
 * rule applies here too: an unresolvable phrase is an omission, never a guess.
 * Checked in this order; first match wins.
 */
const WCAG_SC_PATTERNS: readonly RegExp[] = [
  /wcag[^\d]{0,40}?(\d{1,2}\.\d{1,2}\.\d{1,2})/i,
  /\bsc[\s:]{0,3}(\d{1,2}\.\d{1,2}\.\d{1,2})\b/i,
  /success criterion[^\d]{0,20}(\d{1,2}\.\d{1,2}\.\d{1,2})/i,
];

/** Extracts a WCAG SC reference from free text, or `undefined` when none is confidently present. */
export function extractWcagSc(text: string): string | undefined {
  for (const pattern of WCAG_SC_PATTERNS) {
    const match = pattern.exec(text);
    if (match?.[1]) return match[1];
  }
  return undefined;
}

/**
 * Jira Server/DC exports `\r\n` line endings (verified: all 11 fixtures in
 * `eval/phase1/tickets/`). This is the one normalisation the brief allows —
 * everything else about the wiki markup passes through untouched, because the
 * classifier consumes the ticket's own prose and a rewrite here would corrupt
 * it the same way the Phase 4 codemods corrupted JSX by restating structure
 * they did not own.
 */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n|\r/g, '\n');
}

/** Maps a raw Jira issue to the runner's ticket shape. Never guesses; omits what it cannot state. */
export function jiraIssueToTicket(issue: JiraIssue, options: MapTicketOptions): RunnerTicket {
  if (!options?.baseUrl || options.baseUrl.trim() === '') {
    throw new JiraConfigError(
      'jiraIssueToTicket requires an explicit options.baseUrl — there is no default Jira host, the ' +
        "same rule HttpJiraTransport's constructor follows.",
    );
  }
  const base = options.baseUrl.replace(/\/+$/, '');
  const body = normalizeLineEndings(issue.fields.description ?? '');
  const wcagSc = extractWcagSc(`${issue.fields.summary}\n${body}`);
  return {
    key: issue.key,
    url: `${base}/browse/${issue.key}`,
    title: issue.fields.summary,
    body,
    ...(wcagSc !== undefined ? { wcagSc } : {}),
  };
}
