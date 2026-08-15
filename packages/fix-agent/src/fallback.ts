/**
 * Two providers, one seam.
 *
 * The product decision this file implements, and it is a product decision rather
 * than a technical one: **the model path is the fallback for the tickets the
 * deterministic transforms decline, never the default.** Measured on ten real
 * closed tickets, that is 3 of 10 — the three where the defect is *wrong
 * existing logic* rather than *missing markup*, which is the one class an
 * additive codemod provably cannot repair (it injected a second `keydown`
 * listener beside a leaky one, focus escaped exactly as before, and the
 * transform reported success).
 *
 * The other seven never reach a model. That is not thrift, it is the safety
 * argument: a deterministic transform is reproducible, reviewable and identical
 * on every run, and *"the codemods are the subset of fixes that need no model at
 * all — the safe floor, not the ceiling."*
 *
 * ## "If and only if the outcome is the typed refusal shape"
 *
 * A refusal is `{ ok: false, reason }` — a fixer deciding, with evidence, that it
 * should not patch this. That is the one thing the secondary answers.
 *
 * **A thrown error is not a refusal and must not be caught here.** The runner
 * already converts a throw into an escalation naming the fixer that threw
 * (*"the fixer threw rather than refusing"*), and a defect in the primary
 * masquerading as "no codemod covers this" would silently route every crashing
 * ticket to a model. A crash is a bug in this repository; a refusal is a
 * statement about a ticket. They escalate to different people.
 *
 * **An empty patch reported as success is also not a refusal.** The runner has
 * its own guard for it and treats it as *"a fixer bug, not a ticket outcome"* —
 * so it must reach that guard rather than being quietly retried by a model,
 * which would convert a broken transform into a plausible-looking model patch
 * and hide the bug for good.
 */
import type { FixAttempt, FixOutcome, FixRequest, Fixer } from '@wcag-bot/runner';
import type { ModelRefusal } from './types.js';

/** How a provider names itself in the attempt chain. */
export interface FallbackNames {
  /** Defaults to `codemod`. */
  readonly primary?: string;
  /**
   * No default, required. D1 round 2, finding 3: the previous default
   * `'model:cursor-agent'` mislabelled the attempt trail for any caller whose
   * secondary resolved to a different provider (`WCAG_BOT_PROVIDER`, or a
   * non-default `providerId`), because nothing in this file can see what the
   * opaque `secondary: Fixer` actually is; only the caller that built it
   * knows. `eval/fix-agent/phase5-fallback.mjs` was exactly that caller.
   * `loadable.ts` already computes this correctly (`model:${selectProvider().id}`);
   * making it required turns every other call site into the same computation
   * or an explicit, honest constant, rather than a silent guess.
   */
  readonly secondary: string;
}

/**
 * @param primary   the deterministic fixer. Its refusal — and only its refusal — hands over.
 * @param secondary the model provider. Sees the **same `FixRequest`**, unmodified.
 * @param names     `secondary` is required, see `FallbackNames`.
 */
export function createFallbackFixer(primary: Fixer, secondary: Fixer, names: FallbackNames): Fixer {
  if (typeof names?.secondary !== 'string' || names.secondary.trim() === '') {
    throw new Error(
      `createFallbackFixer requires names.secondary: a non-empty string naming the provider ` +
        `'secondary' actually is. There is no default: the previous literal default ` +
        `('model:cursor-agent') mislabelled the attempt trail for a secondary that resolved to a ` +
        `different provider, and only the caller composing this fixer knows which provider it built.`,
    );
  }
  const primaryName = names.primary ?? 'codemod';
  const secondaryName = names.secondary;

  return async (req: FixRequest): Promise<FixOutcome> => {
    // Not wrapped in try/catch, deliberately. See the header: a throw is a
    // defect and belongs to the runner's own handler, which names the step.
    const first = await primary(req);
    if (first.ok) return { ...first, attempted: entriesFor(first, primaryName) };

    const second = await secondary(req);
    const attempted: readonly FixAttempt[] = [
      ...entriesFor(first, primaryName),
      ...entriesFor(second, secondaryName),
    ];

    if (second.ok) return { ...second, attempted };
    return {
      ok: false,
      // Both reasons, in order, because a ticket that two providers declined is
      // a ticket whose triage needs both sentences: what the bounded transform
      // could not do, and what the model then would not do.
      reason:
        `${primaryName} refused, then ${secondaryName} refused.\n` +
        `  ${primaryName}: ${first.reason}\n` +
        `  ${secondaryName}: ${second.reason}`,
      // Deliberately no `cause`: `first` and `second` can carry different
      // causes with different dispositions (a codemod's `existing-behaviour`
      // is `ticket`; a model's `model-timeout` is `infrastructure`), and
      // picking one to represent a refusal that is really two would be a
      // guess in whichever direction is more reassuring. The runner falls
      // back to parsing this composed reason, which names no bracket either,
      // and correctly lands on `null` — unknown owner, read both sentences.
      attempted,
    };
  };
}

/**
 * The refusal's typed cause when the provider carries one, the first line of its
 * reason otherwise.
 *
 * `@wcag-bot/fix-agent` attaches a `ModelRefusal`; `@wcag-bot/codemod`'s adapter
 * renders `[kind] …` into the string. Both are read here without either package
 * having to know about the other.
 */
/**
 * One provider's contribution to the chain.
 *
 * A provider that reports its **own** chain is preferred over a summary of it —
 * a nested composition knows more about what ran than its caller does, and
 * appending a summary beside it would report the same attempt twice.
 */
function entriesFor(outcome: FixOutcome, name: string): readonly FixAttempt[] {
  if (outcome.attempted && outcome.attempted.length > 0) return outcome.attempted;
  const telemetry = outcome.telemetry;
  return [
    outcome.ok
      ? {
          provider: name,
          outcome: 'patch',
          detail: describePatch(outcome),
          ...(telemetry ? { telemetry } : {}),
        }
      : {
          provider: name,
          outcome: 'refused',
          detail: causeOf(outcome),
          ...(telemetry ? { telemetry } : {}),
        },
  ];
}

function causeOf(outcome: FixOutcome & { readonly refusal?: ModelRefusal }): string {
  if (outcome.ok) return 'patch';
  if (outcome.refusal?.cause) return outcome.refusal.cause;
  const line = outcome.reason.split('\n')[0]?.trim() ?? '';
  const bracketed = /^\[([^\]]+)\]/.exec(line);
  return bracketed?.[1] ?? (line.length > 80 ? `${line.slice(0, 80)}…` : line || 'refused');
}

function describePatch(outcome: Extract<FixOutcome, { ok: true }>): string {
  return outcome.patch.provenance ?? `${outcome.patch.files.length} file(s)`;
}

/**
 * Tag a deterministic fixer's patch `codemod:<transform>`.
 *
 * `@wcag-bot/codemod` predates `Patch.provenance` and this branch does not
 * refactor it, so the tag goes on at the composing layer — which is also the
 * only layer that knows a patch came from the codemod side at all.
 *
 * The name comes from the **patch's own account of itself** (`Patch.codemod`)
 * wherever the patch still carries it. Some adapters narrow the patch to the
 * runner's three fields before it is returned — `eval/phase5/fixer.mjs` does
 * exactly that, correctly — and then nothing on the patch says which transform
 * ran. `nameFor` is for that case only, and what a caller may pass is the value
 * that **selected** the transform (`fixHint.codemod`), never a label chosen for
 * the report: a name that did not decide what ran can disagree with what ran.
 *
 * A patch that can be identified by neither route is left **unstamped rather
 * than labelled `codemod:unknown`.** Absence already has a defined meaning —
 * `PatchProvenance` fixes it as *unknown author, treat as model-authored, human
 * PR only* — and inventing a codemod tag for an unidentified provider would move
 * it to the side that can auto-merge. Guessing in that direction is the one
 * guess this field exists to prevent.
 */
export function stampCodemodProvenance(
  fixer: Fixer,
  nameFor?: (req: FixRequest) => string | undefined,
): Fixer {
  return async (req: FixRequest): Promise<FixOutcome> => {
    const outcome = await fixer(req);
    if (!outcome.ok || outcome.patch.provenance !== undefined) return outcome;
    const own = (outcome.patch as { readonly codemod?: unknown }).codemod;
    const name = typeof own === 'string' && own.trim() !== '' ? own : nameFor?.(req);
    if (typeof name !== 'string' || name.trim() === '') return outcome;
    return { ...outcome, patch: { ...outcome.patch, provenance: `codemod:${name}` } };
  };
}
