/**
 * The vocabulary of the codemod layer.
 *
 * The one idea everything here is built around: **a patch is data, not a side
 * effect.** `eval/phase2/fix.mjs` returned a rewritten HTML *string*, so the
 * only way to inspect a fix was to have already produced it in memory and the
 * only way to reject one was to throw the string away. That worked for a single
 * fixture and does not survive contact with a repo, where the runner has to
 * answer three questions *before* anything is written:
 *
 *   1. which files, and how much of each (PHASE5 step 8 — `checkScope`)
 *   2. what exactly changed (review, and the regression gate's baseline)
 *   3. what else this change obliges someone to change (test hooks, house style)
 *
 * So a transform returns a `Patch`: paths, before/after, hunks, line counts, the
 * attribute-level record of what it touched, and the notes a reviewer needs.
 * `applyPatch` is a separate call and refuses to write anything the spec's scope
 * does not admit.
 */

import type { AssertionSpec, CodemodRefusalKind } from '@wcag-bot/assertion-spec';

/** A source file as read from disk. `path` is repo-relative, POSIX separators. */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/**
 * Why a codemod declined.
 *
 * These are the load-bearing part of the layer, not its error handling. Phase 2
 * measured that 3 of 10 real tickets were repairs of *existing* logic and all
 * three had to refuse — `eval/phase2/RESULTS.md`, "the refusals are the
 * load-bearing part". Every kind below exists because a specific silent-success
 * was observed:
 *
 * - `existing-behaviour` — DMSMVR-5192. An additive transform injected a second
 *   `keydown` listener next to a leaky one, focus escaped exactly as before, and
 *   the transform reported success.
 * - `signal-missing` — DMSMVR-4569. Singularising a card heading was right three
 *   times of four and confidently wrong the fourth; every gate passed the wrong
 *   name.
 * - `attribute-conflict` — DMSMVR-4196. Appending `tabindex`/`role` to an element
 *   that already has one emits a duplicate attribute, which the parser silently
 *   discards — a change reported but not made.
 * - `ambiguous-target` — PHASE5 §2. Two candidates is an escalation, never a
 *   ranking problem.
 * - `no-change` — the structural backstop: a transform that claims edits but
 *   produces no diff never gets to call itself a patch.
 * - `whitespace-only` — every textual difference was whitespace. Distinct from
 *   `no-change` so an escalation names corruption rather than "no fix produced".
 * - `unparseable-output` — the post-transform re-parse guard. Covers both
 *   syntactically broken sources (JSX `>` truncation, broken Vue script
 *   blocks, …) and edits to extensions with no synchronous verifying parser
 *   (`.astro`, `.erb`, …): refuse rather than emit. Parsed today:
 *   `.ts`/`.tsx`/`.js`/`.jsx`/`.mjs`/`.cjs`/`.vue`/`.svelte`/`.scss`/`.css`.
 *   `.html`/`.htm` stay deliberately skipped for the ACT corpus path.
 *
 * The union itself lives in `@wcag-bot/assertion-spec`, beside the map that says
 * which kinds are *infrastructure* refusals (`unknown-codemod`, `missing-param`,
 * `spec-tampered`, `io-error`: nothing was learned about the ticket) and which are
 * findings about the ticket. The runner reads that map to choose a triager's next
 * action, and it may not import this package. Aliased rather than re-declared so
 * the map cannot stop being exhaustive by drifting from the union.
 */
export type RefusalKind = CodemodRefusalKind;

export interface Refusal {
  readonly ok: false;
  readonly kind: RefusalKind;
  /** One paragraph a triager can act on without reading the code. */
  readonly reason: string;
  /** Concrete pointers — file:line, matched text, candidate paths. */
  readonly evidence: readonly string[];
}

export function refuse(kind: RefusalKind, reason: string, evidence: readonly string[] = []): Refusal {
  return { ok: false, kind, reason, evidence };
}

/** A contiguous run of changed lines, 1-based, for review and display. */
export interface Hunk {
  readonly beforeStart: number;
  readonly beforeLines: readonly string[];
  readonly afterStart: number;
  readonly afterLines: readonly string[];
}

export interface PatchedFile {
  /** Repo-relative, POSIX, already normalised — see `toRepoRelative`. */
  readonly path: string;
  readonly before: string;
  readonly after: string;
  readonly linesAdded: number;
  readonly linesRemoved: number;
  /**
   * Semantic lines added + removed in the emitted patch. Whitespace-only hunks
   * are scrubbed in `buildPatch` before this is counted, so the number
   * `checkScope` reads cannot be inflated by inert edits.
   */
  readonly linesChanged: number;
  readonly hunks: readonly Hunk[];
}

/**
 * An attribute the patch added, removed or rewrote.
 *
 * Recorded structurally rather than only in prose because two consumers need it
 * mechanically: the test-hook detector (COMPLETENESS §4 — 5 of 10 real fixes had
 * to update Playwright selectors in lockstep) and review.
 */
export interface AttributeChange {
  readonly path: string;
  readonly op: 'add' | 'remove' | 'modify';
  readonly name: string;
  /** For `remove` the old value; for `add` the new one; for `modify` the old. */
  readonly value: string;
  readonly newValue?: string;
  /** The element the attribute sits on, as source text, for the reviewer. */
  readonly element: string;
}

/** A place a changed attribute value is used to select an element in a test. */
export interface TestHookUsage {
  readonly path: string;
  readonly line: number;
  readonly text: string;
  readonly value: string;
  readonly attribute: string;
  /** The selector idiom, when recognisable — `getByLabel`, `[aria-label=…]`, … */
  readonly shape: string;
  /**
   * `breaks-selector` — the patch removes or rewrites a value a test selects by,
   * so that selector will resolve to nothing and CI goes red.
   * `may-add-match` — the patch introduces a name a test already selects by,
   * which can turn a unique match into a strict-mode violation.
   */
  readonly impact: 'breaks-selector' | 'may-add-match';
}

export interface TestHookScan {
  readonly usages: readonly TestHookUsage[];
  readonly filesScanned: number;
  /** Always present. "Nothing found" and "nothing looked at" must not read alike. */
  readonly note: string;
}

/**
 * How this repo spells "text for screen readers only", measured rather than
 * assumed. ROADMAP §5 / PHASE5 §4: a technically-correct `aria-label` in a
 * codebase that uses `<VisuallyHidden>` everywhere passes every gate and is
 * rejected in review.
 */
export interface HouseStyle {
  /** The form to emit. `aria-label` is the plain form and the fallback. */
  readonly mechanism: 'aria-label' | 'visually-hidden';
  /** The concrete spelling when `visually-hidden` won: a component or a class. */
  readonly token?: { readonly kind: 'component' | 'class'; readonly name: string };
  /** False when the evidence could not decide — then `mechanism` is the fallback. */
  readonly measured: boolean;
  readonly counts: { readonly ariaLabel: number; readonly visuallyHidden: number };
  readonly filesScanned: number;
  /** The sentence that goes in the patch description. Never omitted. */
  readonly note: string;
}

export interface Patch {
  readonly codemod: string;
  /** The spec this patch was produced for, for provenance. */
  readonly specId: string;
  readonly files: readonly PatchedFile[];
  /** Human-readable claims, one per thing done. Every one is diff-backed. */
  readonly changes: readonly string[];
  readonly attributeChanges: readonly AttributeChange[];
  readonly houseStyle: HouseStyle;
  /**
   * Detected, never fixed. A PR that changes an attribute a Playwright selector
   * depends on turns CI red and is rejected regardless of the oracle's verdict.
   */
  readonly testHookUsages: readonly TestHookUsage[];
  /** Everything a reviewer must be told, including both of the above. */
  readonly notes: readonly string[];
}

/** What the runner injects the fixer with. */
export interface FixRequest {
  /** Compiled by Gate 0. Carries the write boundary and the tamper hash. */
  readonly spec: AssertionSpec;
  /** Which transform. Unknown names refuse rather than no-op. */
  readonly codemod: string;
  /** Prose params already resolved to selectors/ids — PHASE5 §2 is the runner's. */
  readonly params: Readonly<Record<string, string>>;
  /** Absolute path to the repository under repair. */
  readonly repoRoot: string;
  /** Repo-relative candidate sources the transform may read and edit. */
  readonly files: readonly string[];
  /** Repo-relative files to measure house style over. Defaults to `files`. */
  readonly styleFiles?: readonly string[];
  /** Repo-relative test files. Defaults to a bounded walk of `repoRoot`. */
  readonly testFiles?: readonly string[];
}

export type FixOutcome = { readonly ok: true; readonly patch: Patch } | Refusal;

/**
 * The injected fixer interface.
 *
 * Track A (the runner) owns step 7 of PHASE5 §0 and calls this; it must not know
 * that a transform is a regex, a ts-morph pass or anything else. `fix` never
 * writes — the runner inspects the patch, runs `checkScope`, and only then calls
 * `applyPatch`.
 */
export interface Fixer {
  readonly name: string;
  readonly codemods: readonly string[];
  fix(request: FixRequest): Promise<FixOutcome>;
}
