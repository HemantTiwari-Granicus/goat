/**
 * Build a candidate verdict from caller input, filling in the boilerplate
 * (`schemaVersion`, `recordedAt`, a derived `verdictId`) so recording a
 * rejection costs exactly the same as recording an acceptance — the only
 * field whose presence differs between them is `failureMode`, and that
 * difference is the domain, not friction this module adds.
 *
 * This module never supplies `verdict`, `failureMode`, or `reviewer` — those
 * come from the caller (a human) or this function throws.
 */
import { createHash } from 'node:crypto';
import type { ReviewLedger } from './writer.js';
import type { FailureMode, ReviewVerdict, TicketRef, RunRef, PrRef, Verdict } from './types.js';

export interface RecordVerdictInput {
  /** Stable id for this verdict. Derived from ticket+specId+recordedAt when omitted. */
  readonly verdictId?: string;
  /** ISO 8601 UTC. Defaults to now() when omitted. */
  readonly recordedAt?: string;
  readonly ticket: TicketRef;
  readonly run: RunRef;
  readonly pr: PrRef;
  readonly verdict: Verdict;
  /** Required (non-null) for "rejected" / "accepted-with-changes"; must be absent or null for "accepted". */
  readonly failureMode?: FailureMode | null;
  readonly reviewer: string;
  /** May be empty. Defaults to "". */
  readonly notes?: string;
}

/**
 * Fill in the three boilerplate fields (`schemaVersion`, `recordedAt`,
 * `verdictId`) on a raw candidate object when the caller omitted them, e.g. a
 * hand-written JSON file the CLI's `record` command reads.
 *
 * Never fills `verdict`, `failureMode`, or `reviewer` — those come from a
 * human or the write is refused, same as any other missing required field.
 * If `ticket.key` or `run.specId` are themselves missing, `verdictId` is left
 * unfilled so the schema reports the real missing field rather than a
 * derivation built from `undefined`.
 */
export function fillReviewVerdictDefaults(raw: unknown, now: () => Date = () => new Date()): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  const recordedAt = typeof obj['recordedAt'] === 'string' ? obj['recordedAt'] : now().toISOString();
  const ticket = obj['ticket'] as { key?: unknown } | undefined;
  const run = obj['run'] as { specId?: unknown } | undefined;
  const canDerive = typeof ticket?.key === 'string' && typeof run?.specId === 'string';
  const filled: Record<string, unknown> = {
    schemaVersion: 1,
    ...obj,
    recordedAt,
  };
  if (filled['verdictId'] === undefined && canDerive) {
    const verdict = filled['verdict'];
    const reviewer = filled['reviewer'];
    const failureMode = filled['failureMode'];
    if (
      typeof verdict === 'string' &&
      typeof reviewer === 'string' &&
      (failureMode === null || typeof failureMode === 'string')
    ) {
      filled['verdictId'] = deriveVerdictId({
        ticket: { key: ticket!.key as string },
        run: { specId: run!.specId as string },
        recordedAt,
        verdict: verdict as Verdict,
        failureMode: (failureMode ?? null) as FailureMode | null,
        reviewer,
      });
    }
  }
  if (filled['failureMode'] === undefined) filled['failureMode'] = null;
  if (filled['notes'] === undefined) filled['notes'] = '';
  return filled;
}

/**
 * Deterministic given the same inputs — two records that differ in any
 * recorded human judgement (`verdict`, `failureMode`, `reviewer`) get different ids.
 */
export function deriveVerdictId(input: {
  readonly ticket: { readonly key: string };
  readonly run: { readonly specId: string };
  readonly recordedAt: string;
  readonly verdict: Verdict;
  readonly failureMode: FailureMode | null;
  readonly reviewer: string;
}): string {
  const failureModePart = input.failureMode ?? '';
  const digest = createHash('sha256')
    .update(
      `${input.ticket.key}|${input.run.specId}|${input.recordedAt}|${input.verdict}|${failureModePart}|${input.reviewer}`,
    )
    .digest('hex');
  return `${input.ticket.key}-${digest.slice(0, 12)}`;
}

/** Project caller input into a full candidate object. Does not validate — `ReviewLedger#append` does that. */
export function buildReviewVerdictCandidate(
  input: RecordVerdictInput,
  now: () => Date = () => new Date(),
): unknown {
  const recordedAt = input.recordedAt ?? now().toISOString();
  const verdictId =
    input.verdictId ??
    deriveVerdictId({
      ticket: input.ticket,
      run: input.run,
      recordedAt,
      verdict: input.verdict,
      failureMode: input.failureMode ?? null,
      reviewer: input.reviewer,
    });
  return {
    schemaVersion: 1,
    verdictId,
    recordedAt,
    ticket: input.ticket,
    run: input.run,
    pr: input.pr,
    verdict: input.verdict,
    failureMode: input.failureMode ?? null,
    reviewer: input.reviewer,
    notes: input.notes ?? '',
  };
}

/**
 * Build and append in one call. Validation happens inside `ledger.append`;
 * a malformed candidate throws `InvalidReviewVerdictError` and nothing is
 * written.
 */
export async function recordVerdict(
  ledger: Pick<ReviewLedger, 'append'>,
  input: RecordVerdictInput,
  opts: { readonly now?: () => Date } = {},
): Promise<ReviewVerdict> {
  const candidate = buildReviewVerdictCandidate(input, opts.now);
  return ledger.append(candidate);
}
