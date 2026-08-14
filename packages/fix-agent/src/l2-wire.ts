/**
 * Wire L2 recall onto an existing fixer (CLI / MCP boundary).
 *
 * Dynamically importable so `@wcag-bot/mcp-server` need not declare a hard
 * dependency on this package. Reads the ledger via injected callbacks so this
 * file still does not import `@wcag-bot/ledger` at the top level… wait, the
 * CLI/MCP loads ledger and passes materializers. This helper only composes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FixRequest, Fixer } from '@wcag-bot/runner';
import {
  composeL2Fixers,
  createRefusalPrecedentFixer,
  createReplayFixer,
  type ReplayMaterial,
} from './l2.js';

export interface L2WireInput {
  readonly inner: Fixer;
  /** Called once per fix attempt with the request (has compileKey, nodeFacts, hint). */
  readonly recall: (req: FixRequest) => {
    readonly refusalLinkLine: string | null;
    readonly tryReplay: () => ReplayMaterial | null;
    readonly antiExemplars: { readonly section: string; readonly tickets: readonly string[] };
    readonly fixExemplars: { readonly section: string; readonly tickets: readonly string[] };
  };
}

/**
 * Compose refusal precedent + replay in front of `inner`, and attach
 * anti/positive exemplar sections onto `hint` for the model provider.
 */
export function wireL2Fixer(input: L2WireInput): Fixer {
  const withPromptExtras: Fixer = async (req) => {
    const recalled = input.recall(req);
    const hintBase =
      req.hint && typeof req.hint === 'object' ? (req.hint as Record<string, unknown>) : {};
    const nextReq: FixRequest = {
      ...req,
      hint: {
        ...hintBase,
        ...(recalled.antiExemplars.section
          ? { antiExemplars: recalled.antiExemplars }
          : {}),
        ...(recalled.fixExemplars.section
          ? { exemplars: recalled.fixExemplars }
          : {}),
      },
    };

    if (recalled.refusalLinkLine) {
      return createRefusalPrecedentFixer({ linkLine: recalled.refusalLinkLine })(nextReq);
    }

    const replay = createReplayFixer({
      tryMaterialize: async () => recalled.tryReplay(),
    });
    return composeL2Fixers({ replay, inner: input.inner })(nextReq);
  };
  return withPromptExtras;
}

/** Read a repo-relative file from `fixHint.repoRoot`, or null. */
export function readRepoRelativeFromHint(
  req: FixRequest,
  repoRelativePath: string,
): string | null {
  const hint = req.hint as { repoRoot?: unknown } | undefined;
  if (!hint || typeof hint.repoRoot !== 'string' || !hint.repoRoot.trim()) return null;
  try {
    return readFileSync(join(hint.repoRoot, repoRelativePath), 'utf8');
  } catch {
    return null;
  }
}
