/**
 * Load recall sections for classification / fix prompts when the ledger is on.
 * Read-only. Absent store → empty sections (callers treat as no injection).
 */
import { createLedgerWriter } from './writer.js';
import {
  selectClassificationExemplars,
  selectFixExemplars,
  type RetrieveQuery,
} from './retrieve.js';
import {
  renderClassificationExemplars,
  renderFixExemplarsUnderBudget,
} from './exemplars.js';

export async function loadClassificationExemplarsSection(opts: {
  readonly rootDir: string;
  readonly targetRepo: string;
  readonly ruleKey?: string | null;
  readonly currentSpecHash?: string | null;
}): Promise<{ readonly section: string; readonly tickets: readonly string[] }> {
  const writer = createLedgerWriter({
    rootDir: opts.rootDir,
    targetRepo: opts.targetRepo,
  });
  const records = await writer.readAll();
  const hits = selectClassificationExemplars(records, {
    ...(opts.ruleKey !== undefined ? { ruleKey: opts.ruleKey } : {}),
    ...(opts.currentSpecHash !== undefined ? { currentSpecHash: opts.currentSpecHash } : {}),
  });
  return {
    section: renderClassificationExemplars(hits),
    tickets: hits.map((h) => h.record.ticket),
  };
}

export async function loadFixExemplarsSection(opts: {
  readonly rootDir: string;
  readonly targetRepo: string;
  readonly query: RetrieveQuery;
  readonly budgetBytes: number;
}): Promise<{ readonly section: string; readonly tickets: readonly string[] }> {
  const writer = createLedgerWriter({
    rootDir: opts.rootDir,
    targetRepo: opts.targetRepo,
  });
  const records = await writer.readAll();
  const hits = selectFixExemplars(records, opts.query);
  const rendered = renderFixExemplarsUnderBudget(hits, opts.budgetBytes);
  return {
    section: rendered.section,
    tickets: rendered.includedTickets,
  };
}
