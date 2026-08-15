/**
 * Who a refusal belongs to, for every refusal vocabulary in this repo.
 *
 * ## Why this table exists, and why it lives HERE
 *
 * The runner flattens every fix refusal into one free-text `reason` on one
 * `FIX-REFUSED` escalation, and its stock advice ("A refusal is the product
 * working... that is a human fix, not a retry") is exactly wrong for the half of
 * the vocabulary that means *the run could not happen*. Splitting those two needs
 * a map from cause to owner, and the map has to be readable by the runner.
 *
 * The first attempt put the map in `@wcag-bot/fix-agent` and had the runner reach
 * it with `await import(new URL('../../fix-agent/dist/index.js', import.meta.url))`
 * inside a bare `catch { return null }`, to dodge a project-reference cycle. That
 * made the field's value a function of **repo state**: `dist/` is gitignored, so a
 * fresh clone, a stale build, a bundled runner or a non-workspace install layout
 * all produced `disposition: null`, indistinguishable from "this cause is not one
 * of ours". A memoised promise then cached the failure for the process lifetime,
 * so a long-lived MCP server that started before the build never recovered.
 *
 * This is the `BEHAVIOR_SCENARIO_PARAMS` shape exactly: two packages must agree
 * and neither may import the other (`fix-agent` and `codemod` publish the causes,
 * `runner` reads them; `fix-agent` and `codemod` both depend on `runner` types).
 * Both already depend on this package, so one table here removes the loader, both
 * catches, the memoisation and the build-state dependence in one move.
 *
 * ## The two namespaces
 *
 * `@wcag-bot/codemod`'s runner adapter renders `[${kind}] ${reason}` and
 * `@wcag-bot/fix-agent`'s `renderRefusal` renders `[${cause}] ${prose}` into the
 * *same* `reason` field. Two vocabularies, one string, and nothing pinned that
 * they stay distinct: the day codemod adds `patch-empty`, a codemod refusal would
 * be attributed to the model. They are merged into one lookup here so the overlap
 * is a single visible fact, and `refusal.test.ts` fails if either namespace grows
 * into the other.
 *
 * ## Two routes in, one map underneath
 *
 * A producer that already knows its own cause attaches it structurally, on
 * `FixOutcome.cause` (`@wcag-bot/runner`'s contract) — `dispositionOfCause`
 * reads it directly. A renderer that only ever produces text — nothing else
 * remains, once `@wcag-bot/codemod`'s runner adapter and `@wcag-bot/fix-agent`'s
 * `renderRefusal` both set the field too — falls back to
 * `dispositionOfRenderedRefusal`, which parses the same `[kind] reason` bracket
 * either renderer writes. **Bug 1** (2026-08-15) found `eval/phase5/fixer.mjs`
 * as exactly that gap: one of its refusal shapes rendered `kind: reason` (a
 * colon, not a bracket) and carried no structural field either, so its cause
 * was unrecoverable by either route. Fixed by attaching `cause` there — the
 * text stayed a colon-join on purpose, so the escalation's summary sentence
 * would not move, and the fix is one more producer choosing the direct route.
 * `@wcag-bot/runner`'s `refusalDispositionFromOutcome` is the one place that
 * decides between the two routes when both are available; see it for the
 * precedence rule.
 *
 * ## What `null` means
 *
 * *Not one of ours*: a runner-authored sentence, a fixer that threw, a composed
 * two-provider reason (two providers can disagree on disposition, and nothing
 * here ranks them), or a cause — structural or rendered — that names no token
 * either map publishes. A caller must not read `null` as either member. A
 * refusal whose author is unknown has no disposition, and guessing one in the
 * reassuring direction is how an unattempted ticket gets filed as triaged.
 */

export type RefusalDisposition = 'infrastructure' | 'ticket';

/**
 * Either namespace's cause, as a single type — what a producer attaches to
 * `FixOutcome.cause` when it knows which one applies. `@wcag-bot/runner`
 * imports this rather than restating the union, for the same reason the two
 * disposition maps live here: `fix-agent` and `codemod` may not import each
 * other, and both already depend on this package.
 */
export type AnyRefusalCause = ModelRefusalCause | CodemodRefusalKind;

/**
 * `@wcag-bot/fix-agent`'s vocabulary: why the model-authored fix path declined.
 *
 * Declared here rather than there so the map below can be
 * `Record<ModelRefusalCause, RefusalDisposition>` and stay exhaustive by
 * construction. A table maintained beside the union it classifies is a second
 * source of truth that can only drift.
 */
export type ModelRefusalCause =
  /** Nobody said which repository this is. A wiring error, and it says so. */
  | 'no-sources'
  /** A file named in `sources.files` could not be read. */
  | 'source-unreadable'
  /** The prompt would exceed what an OS will accept as one argv element. */
  | 'prompt-too-large'
  /** `cursor-agent` is not installed, or not under the configured name. */
  | 'model-unavailable'
  /**
   * The configured provider could not be **selected** at all: an id outside the
   * namespace, or a known id with no implementation in this build.
   *
   * Distinct from `model-unavailable`, which is "the right provider is missing
   * from this host". This one is "the wrong provider was asked for", a config
   * error whose fix is an env var, not an install. Separated because a triager
   * routes on the cause, and those two go to different people.
   */
  | 'provider-unresolved'
  | 'model-timeout'
  | 'model-nonzero-exit'
  /** The reply did not parse, after the one retry the budget allows. */
  | 'model-output-unparseable'
  /**
   * **The harness could not unwrap the provider's output envelope.**
   *
   * Distinct from `model-output-unparseable`, and the distinction is who is
   * being accused. That one means *the model's answer was not a readable
   * patch*; this one means *this code asked for `--output-format json`, the CLI
   * exited 0, and the wrapper around the answer was not the shape this code
   * knows how to open*. Nothing has been established about the reply, because
   * the reply was never reached. Reported separately so a triager fixes the
   * harness instead of re-reading a model that did nothing wrong.
   */
  | 'harness-output-unwrappable'
  /** The scratch cwd was not empty afterwards: the model wrote something. */
  | 'model-wrote-to-scratch'
  /**
   * The scratch cwd was **gone** afterwards: the model removed it.
   *
   * The same family as `model-wrote-to-scratch` and for a stronger reason:
   * deleting the directory is a bigger filesystem action than writing a file
   * into it. Separated only so a triager can tell the two apart on the cause,
   * which is what they route on.
   */
  | 'model-removed-scratch'
  /** The model named a file it was not given. This provider rewrites; it does not create. */
  | 'patch-unknown-file'
  /** The model declined, or returned no files. Its own words are the evidence. */
  | 'patch-empty'
  /** Every returned file was byte-identical to the source. */
  | 'patch-no-change'
  /**
   * Every textual difference was whitespace-only. Distinct from `patch-no-change`
   * so a triager sees corruption rather than "the model produced no fix".
   */
  | 'patch-whitespace-only'
  /** The patch left the spec's write boundary: refused before anything is written. */
  | 'patch-out-of-scope';

/**
 * `@wcag-bot/codemod`'s vocabulary: why a bounded transform declined.
 *
 * Aliased as `RefusalKind` there, where the per-kind prose and the tickets each
 * kind was measured on are recorded. Declared here for the same reason as
 * `ModelRefusalCause`: so its disposition map is exhaustive by construction.
 */
export type CodemodRefusalKind =
  | 'unknown-codemod'
  | 'missing-param'
  | 'target-not-found'
  | 'ambiguous-target'
  | 'existing-behaviour'
  | 'attribute-conflict'
  | 'signal-missing'
  | 'no-change'
  | 'whitespace-only'
  | 'unparseable-output'
  | 'spec-tampered'
  | 'io-error';

/**
 * - `infrastructure` — **this run could not happen.** The binary is missing, the
 *   provider was misconfigured, the budget ran out, the prompt would not fit, the
 *   model misbehaved. Nothing was learned about the ticket. Fix the host and run
 *   it again; the ticket is still whatever it was.
 * - `ticket` — **the run happened and produced a considered no.** The model read
 *   the sources and declined, or produced something the write boundary rejects.
 *   That is a finding about this ticket and it goes to a human.
 */
const MODEL_REFUSAL_DISPOSITION: Readonly<Record<ModelRefusalCause, RefusalDisposition>> = {
  'no-sources': 'infrastructure',
  'source-unreadable': 'infrastructure',
  'prompt-too-large': 'infrastructure',
  'model-unavailable': 'infrastructure',
  'provider-unresolved': 'infrastructure',
  'model-timeout': 'infrastructure',
  'model-nonzero-exit': 'infrastructure',
  'model-output-unparseable': 'infrastructure',
  'harness-output-unwrappable': 'infrastructure',
  'model-wrote-to-scratch': 'infrastructure',
  'model-removed-scratch': 'infrastructure',
  'patch-unknown-file': 'ticket',
  'patch-empty': 'ticket',
  'patch-no-change': 'ticket',
  'patch-whitespace-only': 'ticket',
  'patch-out-of-scope': 'ticket',
};

/**
 * The same split, over codemod's kinds.
 *
 * Four of the twelve are infrastructure by any reading and used to receive the
 * ticket advice: `unknown-codemod` (the caller named a transform this build does
 * not have), `missing-param` (the caller did not say what to act on),
 * `spec-tampered` (the spec's hash does not match, so nothing may run) and
 * `io-error` (a file could not be read or written). None of them looked at the
 * defect, so none of them is a finding about the ticket.
 *
 * The other eight all mean the transform read the source and declined on what it
 * found there, which is the `ticket` half: a target that is absent or ambiguous,
 * logic that already exists and cannot be repaired additively, an attribute
 * already present, a missing naming signal, or an edit that came out empty,
 * whitespace-only or unparseable.
 */
const CODEMOD_REFUSAL_DISPOSITION: Readonly<Record<CodemodRefusalKind, RefusalDisposition>> = {
  'unknown-codemod': 'infrastructure',
  'missing-param': 'infrastructure',
  'spec-tampered': 'infrastructure',
  'io-error': 'infrastructure',
  'target-not-found': 'ticket',
  'ambiguous-target': 'ticket',
  'existing-behaviour': 'ticket',
  'attribute-conflict': 'ticket',
  'signal-missing': 'ticket',
  'no-change': 'ticket',
  'whitespace-only': 'ticket',
  'unparseable-output': 'ticket',
};

/** Every model cause, so a caller can enumerate the namespace without the map. */
export const REFUSAL_CAUSES: readonly ModelRefusalCause[] = Object.keys(
  MODEL_REFUSAL_DISPOSITION,
) as ModelRefusalCause[];

/** Every codemod kind, same reason. */
export const CODEMOD_REFUSAL_KINDS: readonly CodemodRefusalKind[] = Object.keys(
  CODEMOD_REFUSAL_DISPOSITION,
) as CodemodRefusalKind[];

export function dispositionOf(cause: ModelRefusalCause): RefusalDisposition {
  return MODEL_REFUSAL_DISPOSITION[cause];
}

export function codemodDispositionOf(kind: CodemodRefusalKind): RefusalDisposition {
  return CODEMOD_REFUSAL_DISPOSITION[kind];
}

/** Anything a caller hands us, narrowed. Used at the runner's consume boundary. */
export function isRefusalDisposition(value: unknown): value is RefusalDisposition {
  return value === 'infrastructure' || value === 'ticket';
}

/**
 * The bracketed token both renderers write, or `undefined`.
 *
 * `Map` lookups, never `in` or property access: `candidate in RECORD` walks the
 * prototype chain, so `constructor` matched and `parseRefusalCause` returned
 * `Object` — a value typed `'infrastructure' | 'ticket' | null` holding a
 * function, which `JSON.stringify` then drops entirely, making the field vanish
 * from the evidence block. A `Map` has no prototype keys to inherit.
 */
function bracketToken(rendered: string): string | undefined {
  return /^\s*\[([a-z-]+)\]/.exec(rendered)?.[1];
}

const MODEL_CAUSES = new Set<string>(REFUSAL_CAUSES);
const CODEMOD_KINDS = new Set<string>(CODEMOD_REFUSAL_KINDS);

/** Both namespaces in one lookup. Disjointness is pinned by `refusal.test.ts`. */
const ALL_DISPOSITIONS = new Map<string, RefusalDisposition>([
  ...REFUSAL_CAUSES.map((c) => [c, MODEL_REFUSAL_DISPOSITION[c]] as const),
  ...CODEMOD_REFUSAL_KINDS.map((k) => [k, CODEMOD_REFUSAL_DISPOSITION[k]] as const),
]);

/**
 * Recover a model cause from a rendered refusal string.
 *
 * `renderRefusal` writes `[cause] prose` and a caller that never received the
 * structured field has only this string, so reading the bracket back is
 * *that caller's* route from a `FIX-REFUSED` to a disposition. It is not the
 * only route any more — see `dispositionOfCause`, which a producer that knows
 * its own cause should prefer. Written once, beside the vocabulary it parses.
 *
 * Returns `null` for a codemod kind too: this function answers "is this one of
 * fix-agent's?" and nothing else. `dispositionOfRenderedRefusal` is the one that
 * spans both namespaces.
 */
export function parseRefusalCause(rendered: string): ModelRefusalCause | null {
  const candidate = bracketToken(rendered);
  if (candidate === undefined || !MODEL_CAUSES.has(candidate)) return null;
  return candidate as ModelRefusalCause;
}

/** The same, for codemod's namespace. */
export function parseCodemodRefusalKind(rendered: string): CodemodRefusalKind | null {
  const candidate = bracketToken(rendered);
  if (candidate === undefined || !CODEMOD_KINDS.has(candidate)) return null;
  return candidate as CodemodRefusalKind;
}

/**
 * Who owns a refusal, given the cause **as a value** rather than as text to
 * parse out of a rendered string.
 *
 * This is the preferred route: a producer that already knows its own cause
 * (`FixOutcome.cause`) should hand it here directly rather than rendering it
 * into a string for `dispositionOfRenderedRefusal` to parse back out.
 * `dispositionOfRenderedRefusal` is now defined in terms of this function —
 * one lookup, two entry points — so precedence between the two is a caller
 * concern (see `@wcag-bot/runner`'s `refusalDispositionFromOutcome`, the one
 * place that decides which to prefer), not a difference in what either
 * returns for the same token.
 *
 * A cause not in either map returns `null`, same as an unrecognised bracket.
 * Nothing here grows the vocabulary implicitly — a new cause becomes
 * classified only by an explicit entry in `MODEL_REFUSAL_DISPOSITION` or
 * `CODEMOD_REFUSAL_DISPOSITION`, never by falling through to a guess.
 */
export function dispositionOfCause(cause: string): RefusalDisposition | null {
  return ALL_DISPOSITIONS.get(cause) ?? null;
}

/**
 * Who owns the refusal this string describes, across both namespaces, or `null`
 * when the string names no token either one publishes.
 *
 * Pure: one regex and one map lookup (`dispositionOfCause`). No filesystem, no
 * dynamic import, no memoised failure, so the answer cannot depend on whether
 * anything is built. This is the **fallback** route — for a renderer that only
 * produces text, with no structured field alongside it — not the only route;
 * see `dispositionOfCause`.
 */
export function dispositionOfRenderedRefusal(rendered: string): RefusalDisposition | null {
  const candidate = bracketToken(rendered);
  if (candidate === undefined) return null;
  return dispositionOfCause(candidate);
}

/**
 * Anything a caller hands us, narrowed to a token either namespace publishes.
 *
 * Used at the runner's consume boundary before trusting a `FixOutcome.cause`
 * that arrived from an **injected**, unverified `Fixer` — including one
 * written in plain JS with no compiler checking it against `AnyRefusalCause`
 * at all, which is exactly what `eval/phase5/fixer.mjs` is.
 */
export function isAnyRefusalCause(value: unknown): value is AnyRefusalCause {
  return typeof value === 'string' && ALL_DISPOSITIONS.has(value);
}
