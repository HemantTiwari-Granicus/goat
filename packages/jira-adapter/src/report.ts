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
import {
  defaultSkillsDir,
  loadSkillCatalog,
  skillsForEscalation,
  type Skill,
  type SkillCatalog,
} from '@wcag-bot/skills';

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
  /**
   * Skills catalog for escalation write-back (LEARNING.md §4). Default: repo
   * `skills/` via `loadSkillCatalog`. Pass `{ dir: '', skills: [] }` to omit.
   */
  readonly skillsCatalog?: SkillCatalog;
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
  const catalog = config.skillsCatalog ?? loadSkillCatalog(defaultSkillsDir());
  const body = renderEscalationComment(outcome, { skillsCatalog: catalog });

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
 * The real threat model (round 15 finding 4 corrected the comment that used
 * to sit here, which claimed the only risk was an embedded newline and that
 * these strings are all developer-authored — both halves proved false by
 * execution): an `Escalation`'s free-text fields are NOT all
 * developer-authored. `EscalationBase.summary`/`action` usually are, but
 * `escalationEvidence()` below serialises every OTHER field a variant
 * carries too, and on the model fixer's path that includes up to 2000
 * characters of the model's own raw reply (`fix-agent/src/provider.ts`'s
 * `truncate()`) — untrusted, and itself shaped by whatever prose the ticket
 * contained. Jira wiki markup has no backslash escape, so nothing here can
 * "escape" a special character the way `\{` would in most languages; the
 * only lever is making sure the LITERAL substrings that open live markup
 * never appear contiguously. Two openers matter in a plain bullet line: `[`
 * (a link `[text|url]` or, worse, a user mention `[~someUser]` that pings a
 * real person from a bot comment) and `{` (any inline macro — `{color}`,
 * `{quote}`, `{anchor}`, …). Neutralised the same way `breakMacroBlockTokens`
 * does inside a {code} block: a zero-width space (U+200B) immediately after
 * the opening character. Visually the rendered text is unchanged — a viewer
 * still sees `[~someUser]` — but the two characters are no longer adjacent
 * in the underlying wiki markup, so Jira's renderer never recognises the
 * construct as a link, mention, or macro.
 */
function wikiInline(value: string): string {
  const oneLine = value.replace(/\r\n|\r|\n/g, ' ').trim();
  return oneLine.replace(/[[{]/g, (opener) => `${opener}\u200B`);
}

/**
 * Defuses ONLY the two macro names that can terminate a `{code}`/`{noformat}`
 * block early — round 15's reproduction: a `{code}` token embedded inside
 * the JSON evidence text closes the surrounding block before the renderer
 * reaches this function's own closing `{code}` line, so everything between
 * the two is parsed as ordinary wiki markup instead of preserved verbatim —
 * live links, `{color}`, and `[~user]` mentions among them.
 *
 * Deliberately narrower than `wikiInline`'s blanket bracket-neutralisation:
 * text embedded in a `{code:json}` block is meant to stay readable AND
 * copy-paste-valid JSON, so this leaves every other `{`/`}`/`[`/`]`
 * character alone (JSON's own structural punctuation, plus any OTHER inline
 * macro name) and defuses only `{code`/`{noformat` (case-insensitive, with
 * or without `:params` — the closing tag is the same bare token as the
 * opener, so both shapes must be caught), the same way: a zero-width space
 * right after the brace. `stableJson`'s own pretty-printing means `{` from
 * JSON's OWN syntax is always immediately followed by a newline or `}`,
 * never by the bare word "code"/"noformat" — so this can only ever match
 * inside a string VALUE's content, never JSON structure itself.
 */
const MACRO_BLOCK_TOKEN = /\{(code|noformat)\b/gi;

function breakMacroBlockTokens(text: string): string {
  return text.replace(MACRO_BLOCK_TOKEN, (_match, name: string) => `{\u200B${name}`);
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

export interface RenderEscalationCommentOptions {
  /** Skills to cite; when omitted, resolve from `skillsCatalog` + outcome keys/text. */
  readonly skills?: readonly Skill[];
  /** Catalog used when `skills` is omitted. Default: repo skills dir. */
  readonly skillsCatalog?: SkillCatalog;
}

/**
 * `kind` + `summary` + `action` is the escalation cause in the triager's own
 * terms (`EscalationBase`'s stated purpose). The `{code:json}` block is the
 * complete evidence record — sorted-key, no timestamps — so nothing is lost
 * to a hand-picked subset of a thirteen-variant union going stale as the
 * runner's escalation types evolve.
 *
 * When the refusal's rule key (or near-miss label in the reason text) has a
 * skill, a `{noformat}` appendix carries that skill's distilled guidance so a
 * human inheriting the ticket is not starting from zero (LEARNING.md §4).
 */
export function renderEscalationComment(
  outcome: Escalation,
  options: RenderEscalationCommentOptions = {},
): string {
  const evidence = escalationEvidence(outcome);
  const skills =
    options.skills ??
    skillsForEscalation(
      {
        compileKey: 'compileKey' in outcome ? outcome.compileKey : null,
        texts: [
          outcome.summary,
          outcome.action,
          'reason' in outcome && typeof outcome.reason === 'string' ? outcome.reason : null,
        ],
      },
      options.skillsCatalog ?? loadSkillCatalog(defaultSkillsDir()),
    );
  const lines: string[] = [
    `h3. WCAG bot escalation — ${outcome.kind}`,
    '',
    `* *Step:* ${outcome.stepIndex} (${outcome.step})`,
    `* *Summary:* ${wikiInline(outcome.summary)}`,
    `* *Action:* ${wikiInline(outcome.action)}`,
    '',
    'h4. Evidence',
    '{code:json}',
    breakMacroBlockTokens(stableJson(evidence).trimEnd()),
    '{code}',
  ];
  const appendix = renderSkillGuidanceAppendix(skills);
  if (appendix) {
    lines.push('', appendix);
  }
  return lines.join('\n');
}

/**
 * Distilled skill guidance for a human triager. Uses `{noformat}` so it cannot
 * collide with the evidence `{code:json}` block's closing token.
 */
export function renderSkillGuidanceAppendix(skills: readonly Skill[]): string {
  if (skills.length === 0) return '';
  const lines: string[] = [
    'h4. Applicable skill guidance',
    '',
    'Prepared knowledge for this rule class (DRAFT skills are not yet human-reviewed).',
    'It does not override the escalation cause above.',
  ];
  for (const skill of skills) {
    lines.push('');
    lines.push(`* *skill:* {{${wikiInline(skill.id)}}} (${wikiInline(skill.reviewStatus)})`);
    lines.push(`* *appliesTo:* {{${wikiInline(skill.appliesTo.ruleKeys.join(', '))}}}`);
    lines.push('{noformat}');
    lines.push(breakMacroBlockTokens(skill.guidance.trim()));
    lines.push('{noformat}');
    if (skill.antiPatterns.length > 0) {
      lines.push('* *antiPatterns:*');
      for (const ap of skill.antiPatterns) {
        lines.push(`** [${wikiInline(ap.id)}] ${wikiInline(ap.summary)}`);
      }
    }
  }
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
