/**
 * Read-only ledger analytics for `wcag ledger stats`.
 */
import { createLedgerWriter, listLedgerTenants } from './writer.js';
import type { LedgerRecord } from './types.js';

export interface LedgerStats {
  readonly rootDir: string;
  readonly targetRepo: string | null;
  readonly total: number;
  readonly byOutcome: Readonly<Record<string, number>>;
  readonly byRuleKey: Readonly<Record<string, number>>;
  readonly byProvenance: Readonly<Record<string, number>>;
  readonly byEscalationCause: Readonly<Record<string, number>>;
}

export async function collectLedgerStats(
  rootDir: string,
  targetRepo?: string,
): Promise<LedgerStats> {
  const records: LedgerRecord[] = [];
  if (targetRepo) {
    records.push(...(await createLedgerWriter({ rootDir, targetRepo }).readAll()));
  } else {
    for (const tenant of await listLedgerTenants(rootDir)) {
      records.push(...(await createLedgerWriter({ rootDir, targetRepo: tenant }).readAll()));
    }
  }

  const byOutcome: Record<string, number> = {};
  const byRuleKey: Record<string, number> = {};
  const byProvenance: Record<string, number> = {};
  const byEscalationCause: Record<string, number> = {};

  for (const r of records) {
    bump(byOutcome, r.outcome);
    bump(byRuleKey, r.ruleKey ?? '(none)');
    bump(byProvenance, r.provenance ?? '(none)');
    if (r.escalationCause) bump(byEscalationCause, r.escalationCause);
  }

  return {
    rootDir,
    targetRepo: targetRepo ?? null,
    total: records.length,
    byOutcome,
    byRuleKey,
    byProvenance,
    byEscalationCause,
  };
}

function bump(bag: Record<string, number>, key: string): void {
  bag[key] = (bag[key] ?? 0) + 1;
}

export function formatLedgerStats(stats: LedgerStats): string {
  const lines = [
    `ledger stats: ${stats.total} record(s)` +
      (stats.targetRepo ? ` in ${stats.targetRepo}` : ' (all tenants)'),
    `  root: ${stats.rootDir}`,
    '  by outcome:',
    ...formatBag(stats.byOutcome),
    '  by ruleKey:',
    ...formatBag(stats.byRuleKey),
    '  by provenance:',
    ...formatBag(stats.byProvenance),
  ];
  if (Object.keys(stats.byEscalationCause).length > 0) {
    lines.push('  by escalationCause:', ...formatBag(stats.byEscalationCause));
  }
  return lines.join('\n');
}

function formatBag(bag: Readonly<Record<string, number>>): string[] {
  const keys = Object.keys(bag).sort((a, b) => (bag[b]! - bag[a]!) || (a < b ? -1 : 1));
  if (keys.length === 0) return ['    (none)'];
  return keys.map((k) => `    ${k}: ${bag[k]}`);
}
