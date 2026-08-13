/**
 * Provenance — read defensively, because the field is not real yet.
 *
 * DECISIONS (this session): a patch may carry `provenance` — `'codemod:<transform>'`
 * or `'model:<agent>'` — and it must be rendered prominently in the PR body. If
 * it is absent, treat the patch as model-authored: the safe side. As of the
 * commit this package was built against (8f34671), `@wcag-bot/runner`'s `Patch`
 * type carries no such field — grepped, confirmed absent — because a parallel
 * workstream owns adding it. This module is the one place that fact matters:
 * it reads `provenance` off the patch value at runtime rather than off the
 * type, so this package renders correctly today (always "not recorded") and
 * continues to render correctly, unchanged, the moment the field exists.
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
 * Read `provenance` off a patch value without the type carrying it.
 *
 * `RunnerPatch` (from `@wcag-bot/runner`, type-only) has no `provenance`
 * field today, so this reads through a narrow inline cast rather than
 * `patch.provenance` — the cast is the one line that has to change, to
 * nothing, once the parallel workstream's field lands and this package picks
 * up the new `@wcag-bot/runner` types.
 */
export function readProvenance(patch: RunnerPatch): string | undefined {
  const raw = (patch as { readonly provenance?: unknown }).provenance;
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
