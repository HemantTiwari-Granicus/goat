/**
 * Typed refusals for the Jira adapter.
 *
 * CLAUDE.md's rule for this package: "Optional with a safe-looking default is
 * a defect smell... refuse loudly with a typed error when it's missing." Every
 * class here is thrown, never swallowed, and never carries a secret value in
 * `message` — auth failures name which environment variable is missing, not
 * its content (there is no content to name: nothing is read until the env is
 * checked).
 */

/** Base for everything this package throws. `code` is stable for callers that switch on it. */
export abstract class JiraAdapterError extends Error {
  abstract readonly code: string;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** `JIRA_TOKEN` / `JIRA_EMAIL` missing or unusable when a transport call was attempted. */
export class JiraAuthError extends JiraAdapterError {
  readonly code = 'JIRA_AUTH_MISSING';
}

/**
 * Required, caller-supplied configuration was absent — a wiring error, not a
 * ticket outcome. Distinct from an escalation: nobody asked a question of
 * Jira yet, so there is nothing here for a triager to act on except fixing
 * the call site.
 */
export class JiraConfigError extends JiraAdapterError {
  readonly code = 'JIRA_CONFIG_MISSING';
}

/** An HTTP call reached Jira and got back a non-OK response. */
export class JiraRequestError extends JiraAdapterError {
  readonly code = 'JIRA_REQUEST_FAILED';
  readonly status: number;
  readonly method: string;
  readonly path: string;

  constructor(message: string, info: { readonly status: number; readonly method: string; readonly path: string }) {
    super(message);
    this.status = info.status;
    this.method = info.method;
    this.path = info.path;
  }
}

/** A requested transition name is not offered by the issue's current workflow state. */
export class JiraTransitionNotFoundError extends JiraAdapterError {
  readonly code = 'JIRA_TRANSITION_NOT_FOUND';
  readonly key: string;
  readonly requested: string;
  readonly available: readonly string[];

  constructor(key: string, requested: string, available: readonly string[]) {
    super(
      `Issue ${key} offers no transition named "${requested}". Available: ${
        available.length > 0 ? available.join(', ') : '(none)'
      }`,
    );
    this.key = key;
    this.requested = requested;
    this.available = available;
  }
}

/** FileJiraTransport: no fixture file for the requested issue key. */
export class JiraNotFoundError extends JiraAdapterError {
  readonly code = 'JIRA_ISSUE_NOT_FOUND';
  readonly key: string;

  constructor(message: string, key: string) {
    super(message);
    this.key = key;
  }
}

/** Raw JSON (from a file or an HTTP response) did not have the shape a Jira issue must have. */
export class JiraMappingError extends JiraAdapterError {
  readonly code = 'JIRA_MALFORMED_ISSUE';
}

/**
 * `FileJiraTransport`'s journal file did not parse as a JSON array of
 * journal entries — round 15 hardening A2: `readJournal` used to do
 * `JSON.parse(raw) as JournalEntry[]` with no shape check at all, so a
 * journal that was hand-edited (or corrupted, or truncated by a crashed
 * write) into anything other than an array made the NEXT `appendJournal`
 * call throw a generic `existing.push is not a function` with no mention of
 * which file was at fault. Named and typed the same way `readIssueFile`
 * already handles the identical class of problem for issue fixtures — one
 * trust boundary (a file on disk) deserves one consistent treatment, not two.
 */
export class JiraJournalCorruptError extends JiraAdapterError {
  readonly code = 'JIRA_JOURNAL_CORRUPT';
  readonly journalPath: string;

  constructor(journalPath: string, detail: string) {
    super(`journal at ${journalPath} is corrupt: ${detail}`);
    this.journalPath = journalPath;
  }
}

/**
 * A write partially completed — thrown when `reportOutcome`'s second step
 * fails after its first step already landed. "A writer that reports success
 * must say what it wrote" applies in reverse here: a writer that THROWS must
 * still say what already happened, or a caller retries a transition that Jira
 * already recorded.
 */
export class JiraPartialWriteError extends JiraAdapterError {
  readonly code = 'JIRA_PARTIAL_WRITE';
  readonly issueKey: string;
  readonly transitioned: { readonly to: string } | null;

  constructor(message: string, info: { readonly issueKey: string; readonly transitioned: { readonly to: string } | null }, options?: { readonly cause?: unknown }) {
    super(message);
    this.issueKey = info.issueKey;
    this.transitioned = info.transitioned;
    if (options?.cause !== undefined) this.cause = options.cause;
  }
}
