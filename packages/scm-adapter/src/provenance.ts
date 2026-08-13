/**
 * Provenance — read defensively, on principle, not because the field is unusual.
 *
 * DECISIONS (this session): a patch may carry `provenance` — `'codemod:<transform>'`
 * or `'model:<agent>'` — and it must be rendered prominently in the PR body. If
 * it is absent, treat the patch as model-authored: the safe side. `@wcag-bot/runner`'s
 * `Patch` type carries `provenance?: PatchProvenance`, populated by
 * `@wcag-bot/fix-agent`. This module still reads it defensively at runtime rather
 * than trusting the type outright: absence (or a malformed value) means "unknown
 * author," and unknown must stay on the safe side no matter what the type promises.
 *
 * The classification is deliberately asymmetric and stays on the safe side
 * whenever there is any doubt:
 *   - absent, empty, or not a string        → model-authored (the safe default)
 *   - present but not prefixed `codemod:`    → model-authored (includes `model:*`
 *                                              and anything unrecognised — an
 *                                              unrecognised prefix is not
 *                                              positive evidence of a codemod)
 *   - present and prefixed `codemod:`        → not model-authored
 * Only an explicit, positively-matched `codemod:` prefix ever downgrades the
 * "treat as model-authored" default — mirroring this codebase's rule that an
 * expectation the gate cannot interpret must abstain, never pass.
 */
import type { RunnerPatch } from './types.js';

export const CODEMOD_PREFIX = 'codemod:';

export interface ProvenanceInfo {
  /** Exactly what was on `patch.provenance`, trimmed — `undefined` when absent or malformed. */
  readonly raw: string | undefined;
  /** The safe-side classification. See module doc for the exact rule. */
  readonly isModelAuthored: boolean;
  /** One line for the PR body — always populated, never blank. */
  readonly label: string;
}

/**
 * Read `provenance` off a patch value, defensively.
 *
 * `RunnerPatch` (from `@wcag-bot/runner`) types `provenance` as
 * `PatchProvenance | undefined`, but this still validates at runtime rather
 * than trusting the type outright — a malformed value (wrong type, empty,
 * whitespace-only) is read as absent, same as if the field were never set.
 */
export function readProvenance(patch: RunnerPatch): string | undefined {
  const raw = patch.provenance;
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined;
}

export function classifyProvenance(patch: RunnerPatch): ProvenanceInfo {
  const raw = readProvenance(patch);
  if (raw === undefined) {
    return {
      raw: undefined,
      isModelAuthored: true,
      label: 'not recorded by the fixer — treated as **model-authored** (the safe assumption)',
    };
  }
  const isCodemod = raw.startsWith(CODEMOD_PREFIX);
  return {
    raw,
    isModelAuthored: !isCodemod,
    label: isCodemod ? `\`${raw}\` — deterministic transform, not model-authored` : `\`${raw}\` — treated as **model-authored**`,
  };
}
