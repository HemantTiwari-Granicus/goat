/**
 * `preparePullRequest` — pure, deterministic rendering from a `PR-READY`
 * outcome's own evidence. No filesystem, no git, no network, no wall-clock.
 * Two calls with the same `(outcome, opts)` produce byte-identical output —
 * tested directly in `test/render.test.ts` — which is what makes a PR body a
 * reliable diff surface rather than timing noise (CLAUDE.md's own finding
 * about `eval/phase5/run.mjs`'s `results.json` applies here just as much).
 *
 * Determinism discipline: every `Record`/object this file reads
 * (`params`, `gates`, `detail`) is iterated through `Object.entries` and
 * **sorted before rendering** — never trusted to iterate in the order the
 * runner happened to build it in.
 */
import { BranchNameError, InvariantViolationError, OutcomeNotReadyError } from './errors.js';
import { deriveBranchName, ruleSlug } from './branch-name.js';
import { classifyProvenance, type ProvenanceInfo } from './provenance.js';
import type {
  AssertionEvidence,
  Outcome,
  PatchFile,
  PrReady,
  PreparePullRequestOptions,
  PreparedPullRequest,
  ResolvedParam,
  ResolvedParams,
  Scope,
  ScopeEvidence,
  TestHookReference,
  TicketMeta,
} from './types.js';

/**
 * Reconstruct a `Scope` from the `ScopeEvidence` a `PR-READY` outcome already
 * carries, for `createFixBranch`'s `scope` option — see `types.ts` for why
 * that field exists at all. `deniedWritePaths` is intentionally omitted
 * rather than copied: `checkScope` applies `DEFAULT_DENIED_WRITE_PATHS` the
 * same way when it is absent, which is exactly the behaviour the runner's own
 * `checkScope` call already exercised to produce this evidence.
 */
export function scopeFromEvidence(evidence: ScopeEvidence): Scope {
  return {
    allowedWritePaths: [...evidence.allowedWritePaths],
    maxFilesChanged: evidence.maxFilesChanged,
    maxLinesChanged: evidence.maxLinesChanged,
  };
}

export function preparePullRequest(
  outcome: Outcome,
  opts: PreparePullRequestOptions,
): PreparedPullRequest {
  if (outcome.kind !== 'PR-READY') {
    throw new OutcomeNotReadyError(outcome);
  }
  assertInvariants(outcome);

  const ticket = opts.ticket;
  if (!ticket || typeof ticket.key !== 'string' || ticket.key.trim() === '') {
    throw new BranchNameError('opts.ticket.key is required and must be a non-empty string');
  }

  const provenance = classifyProvenance(outcome.patch);
  const branchName = deriveBranchName(ticket.key, outcome.compileKey);

  return {
    branchName,
    commitMessage: renderCommitMessage(outcome, ticket, provenance),
    title: renderTitle(ticket, outcome.compileKey),
    body: renderBody(outcome, ticket, provenance),
  };
}

/**
 * The three equalities a `PR-READY` outcome is documented to guarantee
 * (PHASE5 §0 step 12; `packages/runner/src/run.ts`'s own top comment: "Only
 * `PASS` + vacuity-guarded + G5-clean produces a patch"). Cheap checks on
 * evidence the runner already computed — not a re-derivation of G5, `verify`,
 * or `checkScope`'s own logic — kept as a last-line backstop because this
 * value is about to become a real, mergeable-looking PR.
 */
function assertInvariants(outcome: PrReady): void {
  if (outcome.baseline.verdict !== 'FAIL') {
    throw new InvariantViolationError(
      `baseline.verdict is ${outcome.baseline.verdict}, expected FAIL — a PR-READY outcome should only ` +
        `exist when the baseline reproduced the ticket's defect`,
    );
  }
  if (outcome.fixed.verdict !== 'PASS') {
    throw new InvariantViolationError(`fixed.verdict is ${outcome.fixed.verdict}, expected PASS`);
  }
  if (outcome.vacuity.verdict !== 'FAIL') {
    throw new InvariantViolationError(
      `vacuity.verdict is ${outcome.vacuity.verdict}, expected FAIL — the unpatched substrate must ` +
        `still reproduce the defect, or the PASS above was not caused by this fix`,
    );
  }
  if (!outcome.scope.ok) {
    throw new InvariantViolationError(
      `scope.ok is false (${outcome.scope.reasons.join('; ')}) — a PR-READY outcome should never carry ` +
        `a refused write-boundary check`,
    );
  }
}

/* ------------------------------------------------------------------------- *
 * Title / commit message
 * ------------------------------------------------------------------------- */

function nonEmpty(s: string | undefined): string | undefined {
  const t = s?.trim();
  return t ? t : undefined;
}

/** Documented cap (round 15 finding 5) for a single-line, ticket-derived field this package renders. */
const MAX_SUBJECT_LENGTH = 200;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;

/**
 * `ticket.title` is untrusted, ticket-authored prose (a Jira issue's own
 * free-text summary), and it reaches two contexts that must stay a single
 * line: the PR title, handed to `gh pr create --title` as one argv element
 * (`publish.ts`), and the commit message's subject line. Round 15 reproduced
 * an embedded newline riding straight through both unmodified — a raw
 * `\n`/`\r\n` splits either into extra "lines" the caller never wrote, and
 * in the commit message that means forging fake trailers below the real
 * ones. Collapsed here to one safe line: every whitespace run (including
 * `\r\n`) becomes a single space, C0/C1 control characters are stripped
 * outright (they carry no word-boundary meaning, so collapsing them to a
 * space would be wrong), the result is trimmed, and capped at
 * `MAX_SUBJECT_LENGTH` with a single-character ellipsis so a pathological
 * ticket title cannot blow up either rendered line. Applied to the whole
 * computed subject regardless of source (ticket-authored or this package's
 * own fallback text) rather than branching on where it came from — a no-op
 * on already-clean text either way.
 */
function sanitizeSubject(value: string): string {
  const stripped = value.replace(CONTROL_CHARS, '');
  const collapsed = stripped.replace(/\s+/g, ' ').trim();
  return collapsed.length > MAX_SUBJECT_LENGTH ? `${collapsed.slice(0, MAX_SUBJECT_LENGTH - 1)}…` : collapsed;
}

/**
 * `ticket.url` is untrusted ticket-authored data reaching markdown link
 * syntax and a commit-trailer's parenthetical text. Round 15 reproduced a
 * `javascript:` URL rendering as a live, clickable link in the PR body. Only
 * an absolute, PARSEABLE http/https URL is ever used; anything else (a
 * non-URL string, a `javascript:`/`data:`/`vbscript:` scheme, a
 * protocol-relative `//host/path`) returns `undefined` so the caller falls
 * back to plain text — the raw string is never echoed either way, safe or
 * not. Returning `parsed.href` rather than the original string matters too:
 * it is the URL parser's own canonical re-serialisation, which is what keeps
 * a raw newline or space embedded in an otherwise-valid URL from reaching
 * the rendered output unescaped.
 */
function safeHttpUrl(url: string | undefined): string | undefined {
  const trimmed = url?.trim();
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }
  return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : undefined;
}

function renderTitle(ticket: TicketMeta, compileKey: string): string {
  const subject = sanitizeSubject(nonEmpty(ticket.title) ?? `apply ${compileKey}`);
  return `WCAG fix: ${ticket.key} — ${subject}`;
}

function renderCommitMessage(outcome: PrReady, ticket: TicketMeta, provenance: ProvenanceInfo): string {
  const subject = sanitizeSubject(nonEmpty(ticket.title) ?? outcome.compileKey);
  const changes = outcome.patch.changes.length
    ? outcome.patch.changes.map((c) => `- ${c}`).join('\n')
    : '- (the fixer reported no change descriptions)';
  const safeUrl = safeHttpUrl(ticket.url);
  const trailers = [
    `Ticket: ${ticket.key}${safeUrl ? ` (${safeUrl})` : ''}`,
    `Rule: ${outcome.compileKey}`,
    `Spec: ${outcome.specId}`,
    `Provenance: ${provenance.raw ?? 'not recorded (treated as model-authored)'}`,
  ].join('\n');
  return `fix(a11y): ${ticket.key} (${ruleSlug(outcome.compileKey)})\n\n${subject}\n\n${changes}\n\n${trailers}\n`;
}

/* ------------------------------------------------------------------------- *
 * Body
 * ------------------------------------------------------------------------- */

function renderBody(outcome: PrReady, ticket: TicketMeta, provenance: ProvenanceInfo): string {
  const sections = [
    `> **Provenance:** ${provenance.label}`,
    renderSummary(outcome, ticket),
    renderWhatChanged(outcome),
    renderFiles(outcome),
    renderVerification(outcome),
    renderRevertProof(outcome),
    renderRegression(outcome),
    renderResolvedParams(outcome.params),
    renderTestHooks(outcome),
    renderWarnings(outcome),
    footer(outcome),
  ];
  return `${sections.join('\n\n')}\n`;
}

function renderSummary(outcome: PrReady, ticket: TicketMeta): string {
  // Round 15 finding 5: a `javascript:` (or any other non-http(s)) ticket.url
  // must never become a live markdown link target — safeHttpUrl() refuses
  // anything that is not an absolute, parseable http/https URL, and the
  // fallback is the bare key text, never the raw url string either way.
  const safeUrl = safeHttpUrl(ticket.url);
  const linkedKey = safeUrl ? `[${ticket.key}](${safeUrl})` : ticket.key;
  const titlePart = nonEmpty(ticket.title) ? `: ${ticket.title}` : '';
  const lines = [
    `Opened automatically by the WCAG fix bot for **${linkedKey}**${titlePart}.`,
    '',
    `- **Rule:** ${codeSpan(outcome.compileKey)}`,
    `- **WCAG SC (ticket):** ${nonEmpty(ticket.wcagSc) ?? '_not recorded on the ticket_'}`,
    `- **Spec:** ${codeSpan(outcome.specId)}`,
  ];
  return lines.join('\n');
}

function renderWhatChanged(outcome: PrReady): string {
  // Round 15 finding 7: `outcome.patch.changes` can be model-authored text
  // (an AI fixer's own free-text description of what it did) — untrusted the
  // same way ticket prose is. Each line goes through the SAME codeSpan()
  // helper already used for compileKey/specId/file paths below, so a
  // `{color}` token, a `[text](url)` link, or any other markdown special
  // renders as inert text inside a code span rather than live markup —
  // codeSpan() already escapes an embedded backtick by widening the fence,
  // so this reuses one neutralisation mechanism rather than inventing a
  // second one.
  const changes = outcome.patch.changes.length
    ? outcome.patch.changes.map((c) => `- ${codeSpan(c)}`).join('\n')
    : '_(the fixer reported no change descriptions)_';
  return `## What changed\n\n${changes}`;
}

function renderFiles(outcome: PrReady): string {
  const table = renderFilesTable(outcome.patch.files);
  const scope = outcome.scope;
  const boundary =
    `Write boundary: **${scope.ok ? 'satisfied' : 'VIOLATED'}** — allowed: ` +
    `${scope.allowedWritePaths.map(codeSpan).join(', ')}; limits: up to ${scope.maxFilesChanged} file(s), ` +
    `${scope.maxLinesChanged} line(s) changed.`;
  const violations = scope.reasons.length ? `\n\n${scope.reasons.map((r) => `- ${r}`).join('\n')}` : '';
  return `## Files\n\n${table}\n\n${boundary}${violations}`;
}

function renderFilesTable(files: readonly PatchFile[]): string {
  if (files.length === 0) return '_(no files listed)_';
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const header = '| File | Lines changed |\n|---|---|';
  const rows = sorted.map((f) => `| ${codeSpan(f.path)} | ${f.linesChanged} |`);
  return [header, ...rows].join('\n');
}

function renderVerification(outcome: PrReady): string {
  const table = renderAssertionsTable(outcome.baseline.assertions, outcome.fixed.assertions);
  const gates = renderGates(outcome.fixed.gates);
  return (
    `## Verification\n\n` +
    `Baseline **FAILed**; the same spec (${codeSpan(outcome.specId)}) verified against the fix ` +
    `**PASSed**.\n\n${table}\n\n**Gates:** ${gates}`
  );
}

function pairAssertions(
  before: readonly AssertionEvidence[],
  after: readonly AssertionEvidence[],
): readonly {
  readonly id: string;
  readonly before: AssertionEvidence | undefined;
  readonly after: AssertionEvidence | undefined;
}[] {
  const beforeById = new Map(before.map((a) => [a.id, a] as const));
  const afterById = new Map(after.map((a) => [a.id, a] as const));
  const ids = new Set<string>([...beforeById.keys(), ...afterById.keys()]);
  return [...ids].sort().map((id) => ({ id, before: beforeById.get(id), after: afterById.get(id) }));
}

function renderAssertionsTable(before: readonly AssertionEvidence[], after: readonly AssertionEvidence[]): string {
  const pairs = pairAssertions(before, after);
  if (pairs.length === 0) return '_(no target assertions recorded)_';
  const header = '| Assertion | Before (baseline) | After (fixed) |\n|---|---|---|';
  const rows = pairs.map(
    (p) => `| ${codeSpan(p.id)} | ${p.before?.status ?? '_missing_'} | ${p.after?.status ?? '_missing_'} |`,
  );
  return [header, ...rows].join('\n');
}

function renderGates(gates: Readonly<Partial<Record<string, string>>>): string {
  const entries = Object.entries(gates).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (entries.length === 0) return '_(no gate evidence)_';
  return entries.map(([id, status]) => `${id} ${status ?? 'missing'}`).join(', ');
}

/**
 * "The revert proof". `PR-READY` cannot say whether `vacuity` came from an
 * actual revert-and-reapply (`deps.revertPatch`, single-instance substrate)
 * or from a separately-scanned never-patched baseline — both collapse to the
 * same `VerdictEvidence` shape by the time the outcome exists, and this
 * package does not overclaim which one happened.
 */
function renderRevertProof(outcome: PrReady): string {
  const rows = renderAssertionsList(outcome.vacuity.assertions);
  return (
    `## Revert proof (vacuity guard)\n\n` +
    `With the fix taken away, the substrate was re-verified: **${outcome.vacuity.verdict}**. This is what ` +
    `proves the PASS above was caused by this fix, and not by a spec that asserts nothing.\n\n${rows}`
  );
}

function renderAssertionsList(assertions: readonly AssertionEvidence[]): string {
  if (assertions.length === 0) return '_(no assertions recorded)_';
  return [...assertions]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((a) => {
      const detail = a.actual !== undefined ? ` — actual: ${stableJson(a.actual)}` : '';
      const reason = a.reason ? ` (${a.reason})` : '';
      return `- ${codeSpan(a.id)}: ${a.status}${detail}${reason}`;
    })
    .join('\n');
}

function renderRegression(outcome: PrReady): string {
  const r = outcome.regression;
  const scopeLabel =
    r.intendedScope === null ? '_null — nothing exempted; every new violation anywhere counts_' : codeSpan(r.intendedScope);
  const count = regressionElementCountLine(r.detail);
  const rows = renderAssertionsList(r.assertions);
  return (
    `## Regression check (G5)\n\n` +
    `- Status: **${r.status}** (measured: ${r.measured})\n` +
    `- Intended scope (exempt from the check): ${scopeLabel}\n` +
    (count ? `${count}\n` : '') +
    `\n${rows}`
  );
}

function regressionElementCountLine(detail: Readonly<Record<string, unknown>>): string | undefined {
  const outside = detail['outsideElements'];
  const total = detail['totalElements'];
  if (typeof outside === 'number' && typeof total === 'number') {
    return `- Watched ${outside} of ${total} element(s) outside the intended change.`;
  }
  return undefined;
}

function renderResolvedParams(params: ResolvedParams): string {
  const entries = Object.values(params).sort((a, b) => (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0));
  if (entries.length === 0) return '## Resolved parameters\n\n_(none)_';
  return `## Resolved parameters\n\n${entries.map(renderResolvedParam).join('\n')}`;
}

function renderResolvedParam(p: ResolvedParam): string {
  const value = typeof p.value === 'number' ? String(p.value) : codeSpan(String(p.value));
  const provenance =
    p.source === 'substrate'
      ? `resolved from the phrase ${p.phrase ? JSON.stringify(p.phrase) : '(unspecified)'} against the ` +
        `live substrate${p.evidence ? ` — ${p.evidence}` : ''}`
      : 'caller-supplied';
  return `- **${p.slot}** (${p.kind}) = ${value} — ${provenance}`;
}

function renderTestHooks(outcome: PrReady): string {
  const th = outcome.testHooks;
  if (!th.checked) {
    return `## Test hooks\n\n**NOT CHECKED** — ${th.note}`;
  }
  const refs = th.references.length ? `\n\n${renderTestHookRefs(th.references)}` : '';
  return `## Test hooks\n\n${th.note}${refs}`;
}

function renderTestHookRefs(refs: readonly TestHookReference[]): string {
  return [...refs]
    .sort((a, b) => (a.file === b.file ? (a.line ?? 0) - (b.line ?? 0) : a.file < b.file ? -1 : 1))
    .map((r) => `- ${codeSpan(`${r.file}${r.line ? `:${r.line}` : ''}`)} — ${codeSpan(r.hook)}: ${r.detail}`)
    .join('\n');
}

function renderWarnings(outcome: PrReady): string {
  if (outcome.warnings.length === 0) return '## Warnings\n\n_none_';
  return `## Warnings\n\n${outcome.warnings.map((w) => `- ${w}`).join('\n')}`;
}

function footer(outcome: PrReady): string {
  const substrateNote = outcome.patch.patchedSubstrateUrl
    ? ` Patched substrate observed at \`${outcome.patch.patchedSubstrateUrl}\`.`
    : '';
  return (
    `---\n` +
    `Generated deterministically by \`@wcag-bot/scm-adapter\` from spec ${codeSpan(outcome.specId)}. ` +
    `This bot never auto-merges — every patch, codemod or model, lands as a PR for human review.${substrateNote}`
  );
}

/* ------------------------------------------------------------------------- *
 * Small formatting utilities
 * ------------------------------------------------------------------------- */

/** Inline code span that stays correct even when the content itself contains a backtick. */
function codeSpan(s: string): string {
  if (!s.includes('`')) return `\`${s}\``;
  const fence = s.includes('``') ? '```' : '``';
  return `${fence} ${s} ${fence}`;
}

/**
 * Canonical (sorted-key) JSON — deterministic regardless of the property
 * insertion order of whatever produced `value`. Independent of, but the same
 * idea as, `@wcag-bot/assertion-spec`'s private `canonical()`: a small
 * generic utility, not a restatement of any domain rule this package must
 * import instead.
 */
function stableJson(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') {
    try {
      return JSON.stringify(value) ?? String(value);
    } catch {
      return String(value);
    }
  }
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
}
