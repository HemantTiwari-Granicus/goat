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
import { selectAntiExemplars, renderAntiExemplarsUnderBudget } from './anti.js';
import { selectReplayCandidate } from './replay.js';
import { selectRefusalPrecedent, type RefusalPrecedent } from './precedent.js';
import type { LedgerRecord } from './types.js';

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

export async function loadAntiExemplarsSection(opts: {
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
  const hits = selectAntiExemplars(records, opts.query);
  const rendered = renderAntiExemplarsUnderBudget(hits, opts.budgetBytes);
  return {
    section: rendered.section,
    tickets: rendered.includedTickets,
  };
}

/** Load every L2 recall artefact for one fix attempt (read-only). */
export async function loadL2Recall(opts: {
  readonly rootDir: string;
  readonly targetRepo: string;
  readonly ticket: string;
  readonly query: RetrieveQuery;
  readonly antiBudgetBytes: number;
  readonly exemplarBudgetBytes: number;
}): Promise<{
  readonly records: readonly LedgerRecord[];
  readonly replay: ReturnType<typeof selectReplayCandidate>;
  readonly refusalPrecedent: RefusalPrecedent | null;
  readonly antiExemplars: { readonly section: string; readonly tickets: readonly string[] };
  readonly fixExemplars: { readonly section: string; readonly tickets: readonly string[] };
}> {
  const writer = createLedgerWriter({
    rootDir: opts.rootDir,
    targetRepo: opts.targetRepo,
  });
  const records = await writer.readAll();
  const antiHits = selectAntiExemplars(records, opts.query);
  const fixHits = selectFixExemplars(records, opts.query);
  const antiRendered = renderAntiExemplarsUnderBudget(antiHits, opts.antiBudgetBytes);
  const fixRendered = renderFixExemplarsUnderBudget(fixHits, opts.exemplarBudgetBytes);
  return {
    records,
    replay: selectReplayCandidate(records, opts.query),
    refusalPrecedent: selectRefusalPrecedent(records, {
      ticket: opts.ticket,
      ruleKey: opts.query.ruleKey,
    }),
    antiExemplars: {
      section: antiRendered.section,
      tickets: antiRendered.includedTickets,
    },
    fixExemplars: {
      section: fixRendered.section,
      tickets: fixRendered.includedTickets,
    },
  };
}
