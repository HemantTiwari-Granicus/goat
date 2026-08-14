/**
 * L2 fixers: replay candidate, refusal precedent, composition.
 *
 * This package still does not import `@wcag-bot/ledger`. The CLI/MCP boundary
 * loads records and passes materialised edits / precedent reasons here.
 */
import { buildPatch, measureHouseStyle } from '@wcag-bot/codemod';
import type { PatchProvenance } from '@wcag-bot/assertion-spec';
import type { FixOutcome, FixRequest, Fixer, Patch } from '@wcag-bot/runner';
import { shouldSkipReplay } from '@wcag-bot/runner';
import { createFallbackFixer } from './fallback.js';

export interface ReplayMaterial {
  readonly provenance: string;
  readonly priorTicket: string;
  readonly summary: string;
  readonly edits: readonly { readonly path: string; readonly before: string; readonly after: string }[];
}

/**
 * Build a Fixer that returns a replay candidate, or refuses (so the fallback
 * chain continues). Honours `skipProvenancePrefixes` for fall-through.
 */
export function createReplayFixer(opts: {
  readonly tryMaterialize: (req: FixRequest) => ReplayMaterial | null | Promise<ReplayMaterial | null>;
}): Fixer {
  return async (req: FixRequest): Promise<FixOutcome> => {
    if (shouldSkipReplay(req)) {
      return {
        ok: false,
        reason:
          'replay skipped after a prior replay candidate failed post-apply verification',
      };
    }
    const material = await opts.tryMaterialize(req);
    if (!material) {
      return { ok: false, reason: 'no exact-tier replay candidate' };
    }
    if (!material.provenance.startsWith('replay:')) {
      return {
        ok: false,
        reason: `replay materialize returned non-replay provenance ${JSON.stringify(material.provenance)}`,
      };
    }
    const sources = material.edits.map((e) => ({ path: e.path, text: e.before }));
    const houseStyle = measureHouseStyle(sources);
    const built = buildPatch({
      codemod: material.provenance,
      specId: req.spec.specId,
      edits: material.edits.map((e) => ({ path: e.path, before: e.before, after: e.after })),
      changes: [
        material.summary,
        `replay of prior fix for ${material.priorTicket} (${material.provenance})`,
      ],
      houseStyle,
      notes: [
        `replay candidate from ledger record; steps 8–12 re-verify from zero`,
        `prior ticket/record: ${material.priorTicket} / ${material.provenance}`,
      ],
    });
    if (!built.ok) {
      return { ok: false, reason: `replay could not build a patch: ${built.reason}` };
    }
    const patch: Patch = {
      ...built.patch,
      provenance: material.provenance as PatchProvenance,
    };
    return {
      ok: true,
      patch,
      attempted: [
        {
          provider: material.provenance,
          outcome: 'patch',
          detail: `replay of ${material.priorTicket}`,
        },
      ],
    };
  };
}

/** Immediate FIX-REFUSED with the precedent linked (after fresh baseline). */
export function createRefusalPrecedentFixer(opts: {
  readonly linkLine: string;
}): Fixer {
  return async (): Promise<FixOutcome> => ({
    ok: false,
    reason:
      `${opts.linkLine}. Fresh baseline still FAILs; escalating with precedent ` +
      `linked rather than re-authoring. A refusal precedent never suppresses the baseline check.`,
    attempted: [
      {
        provider: 'ledger:refusal-precedent',
        outcome: 'refused',
        detail: opts.linkLine,
      },
    ],
  });
}

/**
 * Compose L2 recall in front of the normal codemod → model chain.
 *
 * Precedent (when present) is terminal: it does not fall through.
 * Replay falls through on its own refusal to the inner chain.
 */
export function composeL2Fixers(opts: {
  readonly refusalPrecedent?: Fixer;
  readonly replay?: Fixer;
  readonly inner: Fixer;
}): Fixer {
  if (opts.refusalPrecedent) {
    return opts.refusalPrecedent;
  }
  if (opts.replay) {
    return createFallbackFixer(opts.replay, opts.inner, {
      primary: 'replay',
      secondary: 'codemod+model',
    });
  }
  return opts.inner;
}
