/**
 * Refusal precedent (LEARNING.md §2).
 *
 * A recurring ticket the bot escalated before should escalate immediately with
 * the precedent linked — after a fresh baseline check only (the page may have
 * changed). Selection is pure; the fixer/CLI refuses after baseline has FAIL'd.
 */
import type { LedgerRecord } from './types.js';
import { replayRecordId } from './replay.js';

/** Causes that count as a refusal precedent (not a post-apply gate death). */
export const REFUSAL_PRECEDENT_CAUSES: ReadonlySet<string> = new Set([
  'FIX-REFUSED',
  'GATE0-REFUSED',
  'NO-KEY',
  'UNRESOLVABLE-SELECTOR',
  'CRITERION-MISMATCH',
]);

export interface RefusalPrecedent {
  readonly record: LedgerRecord;
  readonly recordId: string;
  /** One line for the Jira / FIX-REFUSED reason (adapter already renders evidence). */
  readonly linkLine: string;
}

export function selectRefusalPrecedent(
  records: readonly LedgerRecord[],
  opts: {
    readonly ticket: string;
    readonly ruleKey: string;
  },
): RefusalPrecedent | null {
  const ticket = opts.ticket.trim();
  const ruleKey = opts.ruleKey.trim();
  if (!ticket || !ruleKey) return null;

  const matches = records
    .filter(
      (r) =>
        r.ticket === ticket &&
        r.outcome === 'ESCALATED' &&
        r.ruleKey === ruleKey &&
        typeof r.escalationCause === 'string' &&
        REFUSAL_PRECEDENT_CAUSES.has(r.escalationCause),
    )
    .slice()
    .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : a.recordedAt > b.recordedAt ? -1 : 0));

  const record = matches[0];
  if (!record) return null;
  const recordId = replayRecordId(record);
  return {
    record,
    recordId,
    linkLine:
      `refusal precedent ${recordId}: previously escalated as ${record.escalationCause} ` +
      `at ${record.recordedAt}` +
      (record.provenance ? ` (then: ${record.provenance})` : ''),
  };
}
