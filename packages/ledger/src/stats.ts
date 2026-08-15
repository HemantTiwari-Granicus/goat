/**
 * Read-only ledger analytics for `wcag ledger stats`.
 */
import { createLedgerWriter, listLedgerTenants } from './writer.js';
import type { LedgerRecord } from './types.js';

export interface LedgerStats {
  readonly rootDir: string;
  readonly targetRepo: string | null;
  readonly total: number;
  /** Lines that failed to parse, across every tenant scanned (F5). Never fatal. */
  readonly unparseable: number;
  /** Tenant → the 1-indexed line numbers that did not parse, for `records.jsonl`. */
  readonly unparseableByTenant: Readonly<Record<string, readonly number[]>>;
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
  const unparseableByTenant: Record<string, readonly number[]> = {};
  let unparseable = 0;

  const scanTenant = async (tenant: string): Promise<void> => {
    const writer = createLedgerWriter({ rootDir, targetRepo: tenant });
    const detailed = await writer.readAllDetailed();
    records.push(...detailed.records);
    if (detailed.malformed.length > 0) {
      unparseableByTenant[writer.targetRepo] = detailed.malformed.map((m) => m.lineNumber);
      unparseable += detailed.malformed.length;
    }
  };

  if (targetRepo) {
    await scanTenant(targetRepo);
  } else {
    for (const tenant of await listLedgerTenants(rootDir)) await scanTenant(tenant);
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
    unparseable,
    unparseableByTenant,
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
  if (stats.unparseable > 0) {
    // Named, not just counted (F5): a triager needs the file and line to fix
    // it, and "1 bad line" with no location is not actionable.
    const where = Object.entries(stats.unparseableByTenant)
      .flatMap(([tenant, nums]) => nums.map((n) => `${tenant}/records.jsonl:${n}`))
      .join(', ');
    lines.push(`  unparseable: ${stats.unparseable} line(s) — ${where}`);
  }
  return lines.join('\n');
}

function formatBag(bag: Readonly<Record<string, number>>): string[] {
  const keys = Object.keys(bag).sort((a, b) => (bag[b]! - bag[a]!) || (a < b ? -1 : 1));
  if (keys.length === 0) return ['    (none)'];
  return keys.map((k) => `    ${k}: ${bag[k]}`);
}
