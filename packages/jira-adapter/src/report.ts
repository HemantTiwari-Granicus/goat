/**
 * `reportOutcome` — the refusal write-back path.
 *
 * THE RULE FROM THE HANDOFF: refusals MUST transition the ticket back with a
 * comment, or everything the bot declines sits silently in "In Progress" and
 * the board rots. This is the only place in the package that turns a
 * `RunResult`'s `outcome` into a Jira write — every non-PR-READY outcome
 * (thirteen typed escalation kinds, `packages/runner/src/types.ts`)
 * transitions to `config.refusedTransition` and comments with the cause and
 * its evidence; a `PR-READY` outcome comments with the branch/PR reference
 * the caller supplies (the runner's `PrReady` carries no PR reference of its
 * own — opening the PR is the SCM adapter's job, not this one's).
 */
import { JiraConfigError, JiraPartialWriteError } from './errors.js';
import { stableJson } from './stable-json.js';
import type { CommentResult, JiraTransport } from './transport.js';
import type { Escalation, Outcome, PrReady } from '@wcag-bot/runner';

/** The branch/PR reference — supplied by whatever opened the PR, never derived here. */
export interface PrReference {
  readonly branch: string;
  readonly url?: string;
  /** Optional one-line human summary, included verbatim (line-collapsed) in the comment. */
  readonly summary?: string;
}

export interface ReportOutcomeConfig {
  /** Transition applied for every non-PR-READY outcome. No default — see CLAUDE.md's "six fields" rule. */
  readonly refusedTransition: string;
  /** Transition applied for a PR-READY outcome, only if supplied. Omitting it means "comment only". */
  readonly solvedTransition?: string;
  /** Required when `outcome.kind === 'PR-READY'`; ignored otherwise. */
  readonly pr?: PrReference;
}

/** "A writer that reports success must say what it wrote" — exactly what was transitioned and posted. */
export interface ReportOutcomeResult {
  readonly issueKey: string;
  readonly transitioned: { readonly to: string } | null;
  readonly comment: { readonly body: string };
}

// Two overloads so a caller who has already narrowed to `PrReady` (e.g. via
// the runner's own `isPrReady`) is statically required to supply `config.pr`;
// a caller forwarding the raw `Outcome` union is checked at runtime instead,
// inside `reportOutcome` itself, below.
export function reportOutcome(
  transport: JiraTransport,
  issueKey: string,
  outcome: PrReady,
  config: ReportOutcomeConfig & { readonly pr: PrReference },
): Promise<ReportOutcomeResult>;
export function reportOutcome(
  transport: JiraTransport,
  issueKey: string,
  outcome: Outcome,
  config: ReportOutcomeConfig,
): Promise<ReportOutcomeResult>;
export async function reportOutcome(
  transport: JiraTransport,
  issueKey: string,
  outcome: Outcome,
  config: ReportOutcomeConfig,
): Promise<ReportOutcomeResult> {
  if (!config?.refusedTransition || config.refusedTransition.trim() === '') {
    throw new JiraConfigError('reportOutcome requires config.refusedTransition (explicit — no default).');
  }
  if (outcome.kind === 'PR-READY') {
    return reportPrReady(transport, issueKey, outcome, config);
  }
  return reportEscalation(transport, issueKey, outcome, config);
}

async function reportPrReady(
  transport: JiraTransport,
  issueKey: string,
  outcome: PrReady,
  config: ReportOutcomeConfig,
): Promise<ReportOutcomeResult> {
  if (!config.pr) {
    throw new JiraConfigError(
      `reportOutcome requires config.pr for a PR-READY outcome on ${issueKey} — the runner's PrReady ` +
        'outcome carries no PR reference itself; the caller that opened the PR must supply the branch/URL.',
    );
  }
  const body = renderPrReadyComment(outcome, config.pr);

  let comment: CommentResult;
  try {
    comment = await transport.addComment(issueKey, body);
  } catch (err) {
    throw new JiraPartialWriteError(
      `reportOutcome: addComment failed for ${issueKey} (PR-READY); nothing was written.`,
      { issueKey, transitioned: null },
      { cause: err },
    );
  }

  let transitioned: { readonly to: string } | null = null;
  if (config.solvedTransition) {
    try {
      const t = await transport.transitionIssue(issueKey, config.solvedTransition);
      transitioned = { to: t.transition };
    } catch (err) {
      throw new JiraPartialWriteError(
        `reportOutcome: comment posted for ${issueKey} but transitionIssue("${config.solvedTransition}") ` +
          'failed — the PR reference is on the ticket; the status was not moved.',
        { issueKey, transitioned: null },
        { cause: err },
      );
    }
  }
  return { issueKey, transitioned, comment: { body: comment.body } };
}

async function reportEscalation(
  transport: JiraTransport,
  issueKey: string,
  outcome: Escalation,
  config: ReportOutcomeConfig,
): Promise<ReportOutcomeResult> {
  const body = renderEscalationComment(outcome);

  let transitioned: { readonly to: string };
  try {
    const t = await transport.transitionIssue(issueKey, config.refusedTransition);
    transitioned = { to: t.transition };
  } catch (err) {
    throw new JiraPartialWriteError(
      `reportOutcome: transitionIssue("${config.refusedTransition}") failed for ${issueKey} (${outcome.kind}); ` +
        'no comment was posted either.',
      { issueKey, transitioned: null },
      { cause: err },
    );
  }

  let comment: CommentResult;
  try {
    comment = await transport.addComment(issueKey, body);
  } catch (err) {
    throw new JiraPartialWriteError(
      `reportOutcome: transitioned ${issueKey} to "${transitioned.to}" but addComment failed — the ticket ` +
        'is off the board with no reason attached. Retry the comment; do not retry the transition.',
      { issueKey, transitioned },
      { cause: err },
    );
  }
  return { issueKey, transitioned, comment: { body: comment.body } };
}

/* ------------------------------------------------------------------------- *
 * Rendering — deterministic Jira wiki markup
 * ------------------------------------------------------------------------- */

/**
 * Collapses embedded newlines in a single-line field. The one real
 * injection-shaped risk for splicing bot-authored evidence strings into a
 * bullet list is a value containing its own `\n`, which could otherwise open
 * a new heading/list/macro the renderer never intended. Full wiki-markup
 * escaping has no clean universal form (Jira wiki markup has no backslash
 * escape), and these strings are developer-authored (`EscalationBase.summary`
 * etc.), not attacker-controlled ticket text — so this is the one guard that
 * is both necessary and sufficient here.
 */
function wikiInline(value: string): string {
  return value.replace(/\r\n|\r|\n/g, ' ').trim();
}

const ESCALATION_BASE_KEYS: ReadonlySet<string> = new Set(['kind', 'step', 'stepIndex', 'summary', 'action']);

/** Every field an `Escalation` variant carries beyond the common base — generic, so it needs no per-kind case. */
function escalationEvidence(outcome: Escalation): Record<string, unknown> {
  const evidence: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(outcome as unknown as Record<string, unknown>)) {
    if (!ESCALATION_BASE_KEYS.has(key)) evidence[key] = value;
  }
  return evidence;
}

/**
 * `kind` + `summary` + `action` is the escalation cause in the triager's own
 * terms (`EscalationBase`'s stated purpose). The `{code:json}` block is the
 * complete evidence record — sorted-key, no timestamps — so nothing is lost
 * to a hand-picked subset of a thirteen-variant union going stale as the
 * runner's escalation types evolve.
 */
export function renderEscalationComment(outcome: Escalation): string {
  const evidence = escalationEvidence(outcome);
  const lines: string[] = [
    `h3. WCAG bot escalation — ${outcome.kind}`,
    '',
    `* *Step:* ${outcome.stepIndex} (${outcome.step})`,
    `* *Summary:* ${wikiInline(outcome.summary)}`,
    `* *Action:* ${wikiInline(outcome.action)}`,
    '',
    'h4. Evidence',
    '{code:json}',
    stableJson(evidence).trimEnd(),
    '{code}',
  ];
  return lines.join('\n');
}

export function renderPrReadyComment(outcome: PrReady, pr: PrReference): string {
  const lines: string[] = [
    'h3. WCAG bot — fix ready for review',
    '',
    `* *Branch:* {{${wikiInline(pr.branch)}}}`,
    `* *PR:* ${pr.url ? wikiInline(pr.url) : 'not yet opened'}`,
  ];
  if (pr.summary) lines.push(`* *Summary:* ${wikiInline(pr.summary)}`);
  lines.push(
    `* *Compile key:* {{${wikiInline(outcome.compileKey)}}}`,
    `* *Spec:* {{${wikiInline(outcome.specId)}}}`,
    '',
    'h4. Changes',
  );
  if (outcome.patch.changes.length === 0) {
    lines.push('* (no changes recorded)');
  } else {
    for (const change of outcome.patch.changes) lines.push(`* ${wikiInline(change)}`);
  }
  if (outcome.warnings.length > 0) {
    lines.push('', 'h4. Warnings');
    for (const warning of outcome.warnings) lines.push(`* ${wikiInline(warning)}`);
  }
  return lines.join('\n');
}
