/**
 * The runner's contract — **frozen for this round**.
 *
 * Track B (`packages/codemod`) implements `Fixer`. Track C (`packages/mcp-server`,
 * `packages/cli`) renders `RunResult`. Neither may reach past these types into
 * the runner's internals, and nothing here changes without both being told.
 *
 * Two shapes carry the whole design:
 *
 *   - **`Outcome` is a discriminated union with one variant per escalation
 *     cause.** Not a string plus a free-text detail. A triager routes on `kind`
 *     and reads typed evidence off the variant; adding a cause is a compile
 *     error at every switch, which is the point. `PR-READY` is one variant
 *     among the rest, not the default with exceptions attached.
 *   - **Everything the runner cannot do itself is injected** — the classifier,
 *     the fixer, the browser session, the test-hook scanner. The runner is
 *     twelve steps of ordinary control flow over four interfaces; that is what
 *     lets Track B replace the fixer without touching a line of it, and what
 *     lets the escalation paths be tested without a browser.
 */
import type {
  AnyRefusalCause,
  AssertionSpec,
  PatchFile,
  PatchProvenance,
  RefusalDisposition,
  Scope,
  ScopeViolation,
  Substrate,
} from '@wcag-bot/assertion-spec';
import type { CompileRefusal } from '@wcag-bot/gate0';
import type {
  Gate,
  GateCoverageGap,
  GateId,
  PageSession,
  Regression,
  Verdict,
} from '@wcag-bot/a11y-verify';

/* ------------------------------------------------------------------------- *
 * The twelve steps
 * ------------------------------------------------------------------------- */

/**
 * PHASE5 §0, in order. Exported so a CLI can render progress and a test can
 * assert *which* step escalated rather than matching on prose.
 *
 * `resolve` is listed second and **runs against an open substrate**, which the
 * numbered pipeline does not say out loud: resolving a prose phrase by role and
 * accessible name needs a live page, and the page cannot be opened from a spec
 * that does not exist yet. The runner therefore opens the substrate at step 2
 * when any slot needs resolving and reuses that session at step 4. Recorded
 * here because it is the one place the implementation cannot follow the
 * contract's ordering literally.
 */
export const PIPELINE_STEPS = [
  'classify',
  'resolve',
  'compile',
  'open',
  'baseline',
  'scan',
  'fix',
  'scope',
  'verify',
  'vacuity',
  'regression',
  'outcome',
] as const;

export type StepName = (typeof PIPELINE_STEPS)[number];

export interface StepRecord {
  readonly step: StepName;
  /** 1-based position in `PIPELINE_STEPS`. */
  readonly index: number;
  readonly status: 'ok' | 'escalated' | 'skipped';
  /** One line. What happened, in terms a triager reads without the code. */
  readonly detail: string;
  readonly durationMs: number;
}

/* ------------------------------------------------------------------------- *
 * Telemetry — token/cost accounting (ARCHITECTURE §8)
 * ------------------------------------------------------------------------- */

/**
 * Primitive counters as reported by a model provider.
 *
 * These are deliberately raw. Any cache-normalized view is derived from this
 * record by one explicit function (`effectiveTokens` in `telemetry.ts`), never
 * by mutating the primitive fields.
 */
export interface RawTokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

/**
 * The literal that stands in for a number nobody measured.
 *
 * **It is a string on purpose, and the purpose is a persisted record.** In
 * process, `status` discriminates and TypeScript stops a consumer reading a
 * value that is not there. Once a summary has been through `JSON.stringify` and
 * back — which is the whole point of an instrument, and the shape a §9
 * before/after claim would be taken from — nothing stops
 * `record.costUsd.value ?? 0`. An omitted field answers that with `0`; so does
 * `null`; so does `NaN`, because `JSON.stringify(NaN)` is `null`. A string
 * answers it with `'unmeasured'`, which reaches any arithmetic as `NaN` or as
 * visible garbage in a concatenation, and is therefore the one reading a naive
 * consumer cannot mistake for a measurement.
 */
export const UNMEASURED = 'unmeasured';
export type Unmeasured = typeof UNMEASURED;

/** `RawTokenUsage`'s shape with every counter replaced by the sentinel. */
export interface UnmeasuredRawTokens {
  readonly inputTokens: Unmeasured;
  readonly outputTokens: Unmeasured;
  readonly cacheReadTokens: Unmeasured;
  readonly cacheWriteTokens: Unmeasured;
}

export const UNMEASURED_RAW_TOKENS: UnmeasuredRawTokens = {
  inputTokens: UNMEASURED,
  outputTokens: UNMEASURED,
  cacheReadTokens: UNMEASURED,
  cacheWriteTokens: UNMEASURED,
};

/**
 * A numeric measurement that may be unavailable.
 *
 * `measuredValue` is the sum over measured segments only. It is never an
 * estimate for missing segments, so consumers cannot mistake "not measured"
 * for zero. `value` is present on **both** variants — see `UNMEASURED` for why
 * the unavailable one carries a string rather than omitting the field.
 */
export type TelemetryValue =
  | { readonly status: 'measured'; readonly value: number }
  | {
      readonly status: 'unavailable';
      readonly value: Unmeasured;
      readonly measuredValue: number;
      readonly unmeasuredSegments: number;
      readonly reasons: readonly string[];
    };

/** The same measured/unavailable split, for the raw token tuple itself. */
export type RawTokenUsageValue =
  | { readonly status: 'measured'; readonly value: RawTokenUsage }
  | {
      readonly status: 'unavailable';
      readonly value: UnmeasuredRawTokens;
      readonly measuredValue: RawTokenUsage;
      readonly unmeasuredSegments: number;
      readonly reasons: readonly string[];
    };

/**
 * One **model call**'s accounting row, as the provider that made it reports it.
 *
 * One row per call, never per attempt and never per provider. §9's cost ladder
 * is a claim about what a call costs, so a record that sums two calls into one
 * row cannot answer the question it exists to answer — and the summed row read
 * as `n: 1`, which said the opposite of what happened.
 */
export interface ModelCallTelemetry {
  readonly model: string;
  /**
   * What this call was for, in the provider's own vocabulary —
   * `capability-probe`, `fix`, `fix-retry`. Free text, printed, never routed on.
   */
  readonly phase: string;
  readonly rawTokens: RawTokenUsageValue;
  readonly costUsd: TelemetryValue;
}

/**
 * One model call's accounting row after the runner has numbered it.
 *
 * `n` counts **model calls across the whole run**, in order, starting at 1.
 */
export interface RunIterationTelemetry {
  readonly n: number;
  readonly model: string;
  /** `ModelCallTelemetry.phase`, carried through. */
  readonly phase: string;
  /** `run.tokens_in` primitive, for this call. */
  readonly tokensIn: TelemetryValue;
  /** `run.tokens_out` primitive, for this call. */
  readonly tokensOut: TelemetryValue;
  /** `iteration.tokens` derived from `rawTokens` via `effectiveTokens()`. */
  readonly tokens: TelemetryValue;
  readonly costUsd: TelemetryValue;
  readonly rawTokens: RawTokenUsageValue;
}

/**
 * A provider's accounting payload for its whole turn at step 7.
 *
 * **`invocations` is a claim, not a count the runner infers.** `0` means *this
 * provider made no model call* — which a deterministic transform knows about
 * itself and nobody else can know — and it is what keeps a genuine zero
 * distinguishable from an unrecorded one. Absence of the whole record means
 * "this producer said nothing", and the runner turns that into an unmeasured
 * segment rather than into zero.
 */
export interface AttemptTelemetry {
  readonly model: string;
  /** How many model calls this provider made. `0` is an assertion. */
  readonly invocations: number;
  /**
   * One row per model call, in order. Empty with `invocations: 0` means no call
   * was made; empty with `invocations > 0` means the producer summed its calls
   * and published no breakdown, which the runner records as a single
   * `attempt-total` row rather than inventing per-call numbers.
   */
  readonly calls: readonly ModelCallTelemetry[];
  /** Totals over `calls`. */
  readonly rawTokens: RawTokenUsageValue;
  readonly costUsd: TelemetryValue;
}

/**
 * What one model invocation cost — measured, or admittedly not.
 *
 * Declared here rather than in `@wcag-bot/fix-agent`, where it was written and
 * where every producer of one still lives, because `ClassifierResult` below has
 * to carry it and the dependency runs **fix-agent → runner**: runner may not
 * import the package that produces it. Same shape and same remedy as
 * `ModelRefusalCause` — one declaration in the package both sides already
 * depend on, re-exported from fix-agent so that package's surface is unchanged.
 */
export interface ModelInvocationTelemetry {
  readonly rawTokens: RawTokenUsageValue;
  readonly costUsd: TelemetryValue;
}

/**
 * One stretch of the run nobody accounted for, and why.
 *
 * A segment is never merged into a number. It is counted, and its reason is
 * printed beside the total it is missing from.
 */
export interface UnmeasuredSegment {
  readonly reason: string;
}

/**
 * Everything the run knows about its own accounting, before it is summarized.
 *
 * The three fields are three different facts and none of them can stand in for
 * another: rows that were measured, segments nobody measured, and producers
 * that positively declared they made no model call at all.
 */
export interface RunTelemetryInput {
  readonly iterations: readonly RunIterationTelemetry[];
  readonly unmeasured: readonly UnmeasuredSegment[];
  /**
   * How many producers positively declared **zero** model calls.
   *
   * Without this an empty run is indistinguishable from an unrecorded one, and
   * the aggregator has to guess. It does not guess: with no rows, no unmeasured
   * segments and no declaration, every total is `unavailable`.
   */
  readonly zeroCallDeclarations: number;
}

/**
 * Per-run accounting row (`run.tokens_in`, `run.tokens_out`, `run.cost_usd`)
 * plus per-call breakdown and explicit unknown coverage.
 */
export interface RunTelemetrySummary {
  readonly tokensIn: TelemetryValue;
  readonly tokensOut: TelemetryValue;
  readonly tokens: TelemetryValue;
  readonly costUsd: TelemetryValue;
  readonly iterations: readonly RunIterationTelemetry[];
  /** Count of segments where at least one metric was unavailable. */
  readonly unmeasuredSegments: number;
  /**
   * Why, one line per distinct reason. Empty **iff** `unmeasuredSegments` is 0,
   * so a reporter cannot print a total without being able to print what is
   * missing from it.
   */
  readonly unmeasuredReasons: readonly string[];
}

/* ------------------------------------------------------------------------- *
 * Input
 * ------------------------------------------------------------------------- */

/** The ticket, as the tracker holds it. */
export interface RunnerTicket {
  /** Tracker key, e.g. `DMSMVR-5110`. */
  readonly key: string;
  readonly url: string;
  readonly title: string;
  readonly body: string;
  /**
   * The WCAG success criterion the ticket was filed under, when the tracker
   * records one.
   *
   * Cross-checked against the criterion the compiled template claims. Cheap, and
   * it catches a template silently reclassifying a whole class of ticket — drift
   * that is invisible in a PASS/FAIL column. Omit it and the check is skipped
   * rather than guessed.
   */
  readonly wcagSc?: string;
}

/**
 * What inference produced: a compile key and **prose** params.
 *
 * `params` are phrases in the ticket's own words ("the main navigation"), never
 * CSS selectors — `@wcag-bot/inference` refuses a selector-shaped param for the
 * reason PHASE3 §3 gives, and step 2 is what turns a phrase into a selector.
 */
export interface Classification {
  readonly key: string;
  readonly params: Readonly<Record<string, string>>;
}

/**
 * What step 1 spent on models, as two states that cannot stand in for one
 * another.
 *
 * `'no-model-call'` is a **claim**, and only a producer that knows can make it:
 * a canned classification in a test, a dictionary lookup, a key the caller
 * already had. It is the one route by which step 1 totals as a measured zero.
 *
 * `'model-calls'` says a model answered. Whether the numbers are known is then
 * `telemetry`'s job — `unavailable` there is the third fact, *"a call was made
 * and nobody accounted for it"*, and it keeps the run's totals INCOMPLETE.
 *
 * There is deliberately no state meaning "absent". The field on
 * `ClassifierResult` is required, so an unaccounted classifier has to say which
 * of these two it is. A zero-valued `RawTokenUsage` handed over as if it were
 * an observation is the confident `$0.00` this whole vocabulary exists to
 * refuse — `@wcag-bot/fix-agent`'s claude envelope reader rejects an all-zero
 * `usage` for the same reason, measured 2026-08-20 on a not-logged-in CLI.
 */
export type ClassifierAccounting =
  | { readonly kind: 'no-model-call' }
  | {
      readonly kind: 'model-calls';
      /** The provider, for the accounting row. `cursor-agent`, `claude`, … */
      readonly model: string;
      /** How many calls the totals in `telemetry` cover. */
      readonly invocations: number;
      /** Totals across those calls. Unmeasured if any one of them was. */
      readonly telemetry: ModelInvocationTelemetry;
    };

/**
 * `accounting` is on **both** arms and is required on both.
 *
 * A refused classification still spent tokens: the model answered, the answer
 * named a key outside the catalogue, and the run escalated. Putting the field
 * only on the `ok: true` arm would lose exactly the spend a triager is most
 * likely to ask about, because escalations are the expensive half.
 */
export type ClassifierResult =
  | {
      readonly ok: true;
      readonly classification: Classification;
      readonly accounting: ClassifierAccounting;
    }
  /** An abstention or a refused answer. Both escalate; `code` says which. */
  | {
      readonly ok: false;
      readonly reason: string;
      readonly code?: string;
      readonly accounting: ClassifierAccounting;
    };

export type Classifier = (
  input: RunTicketInput,
) => Promise<ClassifierResult> | ClassifierResult;

export interface RunTicketInput {
  readonly ticket: RunnerTicket;
  /** Where the thing under test renders. Also carries `setup`. */
  readonly substrate: Substrate;
  /**
   * Absolute path to the repository root. Required when `substrate.harnessPath`
   * is set — used to derive `harnessUrl` from the repo-relative fixture path.
   */
  readonly repoRoot?: string;
  /**
   * Skip step 1 by supplying the classification directly.
   *
   * The production path is host-as-classifier (PHASE3 §6): the editor's model
   * answers, `@wcag-bot/inference` validates, and the validated answer arrives
   * here. A caller with a key in hand does not need a classifier at all.
   */
  readonly classification?: Classification;
  /**
   * Selectors the caller already knows, per param slot. **PHASE5 §2 source 1:
   * always allowed, always wins.**
   *
   * A ticket that names its own selector, or a human who has looked at the page,
   * beats any resolution the runner could perform — and resolution is the step
   * most likely to escalate, so this is the ordinary way a triager unblocks one.
   */
  readonly selectors?: Readonly<Record<string, string | number>>;
  /** The spec's target subtree. Defaults to the pattern's own `targetParam`. */
  readonly targetSelector?: string;
  /**
   * The subtree the patch is allowed to change — G5's attribution boundary.
   *
   * **Required, and `null` is a real value** meaning no narrower changed surface
   * is known. Every new violation anywhere counts either way. G5 removed its own `spec.target.selector`
   * default because that guess produced an executed vacuous PASS, and a default
   * here would reintroduce it one layer up. The caller has to answer.
   */
  readonly intendedScope: string | null;
  /** Write boundary. Defaults to Gate 0's default scope when omitted. */
  readonly scope?: Scope;
  readonly componentPath?: string;
  /**
   * Passed to the `Fixer` untouched. **The runner never reads it.**
   *
   * A codemod needs things no gate models — which transform to run, where the
   * repo is checked out. Naming them here would freeze a fixer's private
   * vocabulary into the runner's contract.
   */
  readonly fixHint?: unknown;
}

/* ------------------------------------------------------------------------- *
 * Step 2 — prose params to selectors
 * ------------------------------------------------------------------------- */

/** One element the resolver looked at, in the form a triager can act on. */
export interface ElementEvidence {
  readonly role: string;
  readonly name: string;
  readonly tag: string;
  /** A selector for this element, when one could be derived. */
  readonly selector?: string;
  /** The element's own opening tag, truncated. */
  readonly snippet: string;
}

export interface ResolvedParam {
  readonly slot: string;
  readonly kind: 'selector' | 'count';
  readonly value: string | number;
  /** `caller` = supplied outright; `substrate` = resolved against the live page. */
  readonly source: 'caller' | 'substrate';
  /** The prose this came from, when it was resolved rather than supplied. */
  readonly phrase?: string;
  /** How the resolution was made, for the PR description and for review. */
  readonly evidence?: string;
}

export type ResolvedParams = Readonly<Record<string, ResolvedParam>>;

/**
 * Why a slot could not be resolved. **Every one of these is an escalation.**
 *
 * PHASE5 §2 is binding: zero matches and more than one match are both
 * escalations, and the resolver never ranks and picks. A wrong selector produces
 * a confident fix to the wrong element, which is the worst output the system
 * has.
 */
export type ParamResolutionFailure =
  /** No selector supplied and no phrase to resolve — the key cannot compile. */
  | {
      readonly slot: string;
      readonly cause: 'not-supplied';
      readonly phrase: null;
      readonly detail: string;
    }
  /** The phrase names no role this resolver knows, so there is nothing to query. */
  | {
      readonly slot: string;
      readonly cause: 'no-role-in-phrase';
      readonly phrase: string;
      readonly detail: string;
    }
  /** The phrase names two different roles. Picking one would be a guess. */
  | {
      readonly slot: string;
      readonly cause: 'ambiguous-role';
      readonly phrase: string;
      readonly roles: readonly string[];
      readonly detail: string;
    }
  /** Zero elements matched. `candidates` lists what the page does have. */
  | {
      readonly slot: string;
      readonly cause: 'no-match';
      readonly phrase: string;
      readonly role: string;
      readonly name: string | null;
      readonly candidates: readonly ElementEvidence[];
      readonly detail: string;
    }
  /** More than one matched. Ambiguity is an escalation, not a ranking problem. */
  | {
      readonly slot: string;
      readonly cause: 'ambiguous';
      readonly phrase: string;
      readonly role: string;
      readonly name: string | null;
      readonly matches: readonly ElementEvidence[];
      readonly detail: string;
    }
  /** One element matched but no selector could be derived that re-finds it. */
  | {
      readonly slot: string;
      readonly cause: 'unstable-selector';
      readonly phrase: string;
      readonly detail: string;
    }
  /** A `count` slot the substrate answered with zero — it would pin nothing. */
  | {
      readonly slot: string;
      readonly cause: 'empty-count';
      readonly phrase: string | null;
      readonly detail: string;
    }
  /**
   * An `act:` key given more than one element to be about.
   *
   * An ACT rule template declares no params and is scoped by exactly one target
   * selector, so two named elements cannot both be it. Choosing between them is
   * the ranking this file refuses to do.
   */
  | {
      readonly slot: string;
      readonly cause: 'multiple-target-slots';
      readonly phrase: null;
      readonly slots: readonly string[];
      readonly detail: string;
    };

/* ------------------------------------------------------------------------- *
 * Step 7 — the fixer, injected
 * ------------------------------------------------------------------------- */

/**
 * A patch, described rather than applied.
 *
 * `files` is exactly what `checkScope` consumes, so the write boundary reads the
 * fixer's own account of what it touched — the runner does not re-derive it.
 */
export interface Patch {
  readonly files: readonly PatchFile[];
  /** One line per change, for the PR body. Never empty on a successful fix. */
  readonly changes: readonly string[];
  /**
   * Where the patched substrate can now be observed.
   *
   * Absent means "same URL" — the harness rebuilt in place, which is what a dev
   * server does. The Phase-2 adapter writes a patched copy and returns its
   * `file://` URL, which is the other shape.
   */
  readonly patchedSubstrateUrl?: string;
  /**
   * Who wrote this patch. Set by the fixer, carried to the outcome, read by the
   * SCM adapter — **never by a gate.** The oracle does not care who authored a
   * patch, which is exactly why a model-authored provider could be added behind
   * this same seam; what the author decides is whether the result may ever
   * auto-merge, and a model-authored patch never may.
   *
   * Optional because the runner cannot make an existing fixer set it, and this
   * is the one optional field here that is not the fail-open smell: absence is
   * defined as *unknown author*, and `PatchProvenance` fixes the safe reading of
   * unknown in one place — treat it as model-authored, i.e. human PR only.
   */
  readonly provenance?: PatchProvenance;
}

/**
 * One provider's turn at step 7, in order, when the fixer is a composition.
 *
 * A fallback chain collapses two facts into one outcome — *what was produced*
 * and *what was tried first* — and a triager reading `FIX-REFUSED` needs both:
 * "no codemod covers this" and "no codemod covers this, and the model then
 * refused too" are different tickets. The runner does not compose fixers, so it
 * cannot reconstruct this; the composing fixer states it.
 */
export interface FixAttempt {
  /** Provider identity, in `Patch.provenance`'s vocabulary — `codemod`, `model:cursor-agent`. */
  readonly provider: string;
  readonly outcome: 'patch' | 'refused';
  /** The typed refusal cause when it refused; what it produced when it did not. */
  readonly detail: string;
  /**
   * Optional provider accounting for this attempt.
   *
   * Present on model providers that publish token/cost usage; absent on
   * deterministic providers and legacy integrations.
   */
  readonly telemetry?: AttemptTelemetry;
}

export interface FixRequest {
  readonly ticket: RunnerTicket;
  /** The compiled, frozen spec. The goal, not a suggestion. */
  readonly spec: AssertionSpec;
  readonly compileKey: string;
  readonly params: ResolvedParams;
  /** The reproduced defect: what the baseline verification actually saw. */
  readonly baseline: VerdictEvidence;
  /** `RunTicketInput.fixHint`, untouched. */
  readonly hint?: unknown;
}

export type FixOutcome =
  | {
      readonly ok: true;
      readonly patch: Patch;
      /** Every provider that ran, in order. Present only from a composed fixer. */
      readonly attempted?: readonly FixAttempt[];
      /** Optional accounting for this provider call. */
      readonly telemetry?: AttemptTelemetry;
    }
  /**
   * A refusal, and the reason is load-bearing evidence, not an error string.
   * RESULTS.md's central finding is that a codemod handles *missing* behaviour
   * and not *wrong* behaviour; 3 of 10 real tickets refuse here, and each
   * refusal is the product working correctly.
   */
  | {
      readonly ok: false;
      readonly reason: string;
      /**
       * Who this refusal belongs to, **as a value** — set by a producer that
       * already knows its own cause, in `@wcag-bot/fix-agent`'s or
       * `@wcag-bot/codemod`'s vocabulary (`AnyRefusalCause` is their union,
       * declared once in `@wcag-bot/assertion-spec` so neither package has to
       * import the other).
       *
       * **Preferred over parsing `reason`.** `refusalDispositionFromOutcome` in
       * `run.ts` is the one place that reads this field, and it takes
       * precedence over anything recovered from the rendered string — a
       * producer that sets both must keep them in agreement itself; the runner
       * does not reconcile a disagreement, it trusts the field. Absent means
       * "this producer did not attach one", not "infrastructure" or "ticket";
       * the runner then falls back to `dispositionOfRenderedRefusal(reason)`,
       * the only route before Bug 1 (2026-08-15) — kept for producers that
       * still only emit text, most visibly the fallback fixer's composed
       * "primary refused, then secondary refused" reason, which deliberately
       * carries no `cause` because two providers can disagree on who owns it.
       *
       * A value present but unmapped by either disposition table resolves to
       * `null`, exactly like an unrecognised bracket — this field cannot grow
       * the vocabulary by itself, only an explicit map entry can.
       */
      readonly cause?: AnyRefusalCause;
      /** Every provider that ran, in order. Present only from a composed fixer. */
      readonly attempted?: readonly FixAttempt[];
      /** Optional accounting for this provider call. */
      readonly telemetry?: AttemptTelemetry;
    };

export type Fixer = (req: FixRequest) => Promise<FixOutcome> | FixOutcome;

export type ApplyOutcome =
  | {
      readonly ok: true;
      /** Where the patched substrate can now be observed, if the URL moved. */
      readonly patchedSubstrateUrl?: string;
      /**
       * The paths this call wrote. **Required, and the runner checks it.**
       *
       * It was `written?: readonly string[]` and *nothing read it*, which is D6
       * one layer down: an applier returning `{ ok: true }` having written
       * nothing was byte-identical to one that wrote the whole patch. The runner
       * then recorded step 8 as `ok … — written`, verified the UNPATCHED page at
       * step 9 and escalated `FIX-DID-NOT-VERIFY` — the escalation blaming the
       * transform for something that never ran, which is the exact sentence D6
       * was raised to stop the runner from printing.
       *
       * D6 closed "nobody was asked to write"; this closes "somebody was asked,
       * said yes, and wrote nothing". Same defect, same fix: the fact has to be
       * stated, not inferred from silence. An applier with genuinely nothing to
       * write says so with `ok: false` and a reason, or the caller declares
       * `{ alreadyApplied }`.
       */
      readonly written: readonly string[];
    }
  | { readonly ok: false; readonly reason: string; readonly kind?: string };

/**
 * Materialise a patch — **called only after `checkScope` has passed.**
 *
 * Separate from `Fixer` on purpose, and this is the ordering the write boundary
 * depends on: a fixer that wrote as it produced would put an out-of-scope patch
 * on disk *before* step 8 could refuse it, which turns the boundary into a
 * report. `@wcag-bot/codemod` builds this contract from the other side — a patch
 * is data, `applyPatch` is the only function there that touches disk.
 *
 * **Not optional, and there is no "omit it" any more.** A caller whose patch is
 * already materialised declares that with `PatchAlreadyApplied` instead of by
 * saying nothing — see `RunTicketDeps.applyPatch`.
 */
export type PatchApplier = (
  patch: Patch,
  req: FixRequest,
) => Promise<ApplyOutcome> | ApplyOutcome;

export type RevertOutcome =
  | {
      readonly ok: true;
      /**
       * The paths this call restored. **Required, and the runner checks it** —
       * D14's rule (*a writer that reports success must say what it wrote*)
       * applied to the writer that puts things back. A reverter returning
       * `{ ok: true }` having restored nothing would leave the substrate patched
       * while the runner re-verified it and called the still-passing page proof
       * that the fix was necessary. That is the vacuous PASS this guard exists to
       * catch, arriving through the guard itself.
       */
      readonly restored: readonly string[];
    }
  | { readonly ok: false; readonly reason: string };

/**
 * Put the patch back — **the other half of the vacuity guard on a substrate that
 * has only one instance (D9).**
 *
 * Step 10 re-runs the spec against the *unpatched* substrate and requires it to
 * still FAIL, because without that a spec asserting nothing passes step 9 and
 * looks like a fix. That works when the baseline and the patched substrate are
 * two different things. **On a live app it is not:** Apex's source is
 * hostPath-mounted and hot-reloads, so writing the patch destroys the very
 * baseline the guard re-checks, and step 10 returns `VACUOUS-PASS` for a fix
 * that was real. Measured on DMSMVR-4196 — step 9 verified PASS with real
 * evidence and step 10 refused it. **There is only one Apex**, so without this
 * the guard makes a live single-instance substrate unable to ever produce a PR.
 *
 * Supplying a reverter turns the guard into revert → re-check → re-apply: the
 * defect is reproduced *after* the fix has been taken away, which is the same
 * evidence a second deployment would give, bought with two extra writes to a
 * live tree instead of another instance.
 *
 * **The runner never reverts without being handed this.** Absence is not a
 * silent skip: the guard still refuses, as `VACUOUS-PASS`, and that escalation
 * names this dependency as one of the three readings it cannot choose between. A
 * guard that quietly stopped guarding would be the fail-open default this
 * codebase keeps paying for.
 *
 * **The ambiguity is the point.** *"The fixer wrote into the baseline"* and
 * *"this substrate has one instance"* are the **same observation** — one URL
 * whose bytes have already changed — and nothing the runner can read tells them
 * apart. Giving it a reverter is what turns that guess into a measurement: take
 * the fix away, and see whether the defect comes back.
 */
export type PatchReverter = (
  patch: Patch,
  req: FixRequest,
) => Promise<RevertOutcome> | RevertOutcome;

/**
 * "Nothing needs writing, and here is why."
 *
 * The other half of `RunTicketDeps.applyPatch`, for the case where the patch is
 * already on disk by the time step 8 runs — a fixer over an in-memory fixture
 * that serves a patched copy, a harness that stages a repo and hands back a
 * `file://` URL. The runner then verifies whatever `Patch.patchedSubstrateUrl`
 * names, exactly as before.
 *
 * It exists so that **silence stops being an answer.** An absent applier used to
 * mean "write nothing", so a run produced a patch, passed `checkScope`, wrote
 * nothing, verified the *unpatched* page and reported `FIX-DID-NOT-VERIFY` —
 * the escalation blaming the transform for something that never ran. Observed
 * on the first live-Apex run: step 8 reported success and the working tree was
 * untouched. This is the shape round 10 gave `Regression.measured` and
 * `RunDeclaration`, for the same reason: two different facts must not share one
 * representation, so the caller has to pick a side.
 *
 * `reason` is free text and the runner does not check it against the world — it
 * cannot. What it does is **print it**, in the step trace and in the PR-READY
 * warnings, and repeat it on `FIX-DID-NOT-VERIFY`, so a wrong declaration is
 * visible on the escalation it would otherwise misdiagnose.
 */
export interface PatchAlreadyApplied {
  /** One line: who materialised this patch, and where it now is. Never empty. */
  readonly alreadyApplied: string;
}

/** Either something writes the patch, or the caller says why nothing has to. */
export type PatchApplication = PatchApplier | PatchAlreadyApplied;

/* ------------------------------------------------------------------------- *
 * Steps 4-11 — the substrate and the optional test-hook scan
 * ------------------------------------------------------------------------- */

export interface OpenedSubstrate {
  readonly session: PageSession;
  /** Close the page AND whatever launched it. Called once, in a `finally`. */
  dispose(): Promise<void>;
}

export type SessionOpener = (substrate: Substrate) => Promise<OpenedSubstrate>;

/** A place the patch's own strings are used as a test hook. */
export interface TestHookReference {
  readonly file: string;
  readonly line?: number;
  /** The string a test depends on — an `aria-label`, a `data-testid`, a name. */
  readonly hook: string;
  readonly detail: string;
}

/**
 * Detect what PHASE5 §4 measured: **5 of 10 real fixes had to update test
 * selectors in lockstep.** Change an `aria-label` a Playwright test locates by
 * and CI goes red, and the PR is rejected whatever the oracle said.
 *
 * Injected, because finding those references means reading the adopter's test
 * suite — which the runner has no business doing itself. When no scanner is
 * supplied the runner records `checked: false` and says so in the outcome. It
 * never records "no references found", because nobody looked.
 */
export type TestHookScanner = (
  patch: Patch,
  req: FixRequest,
) => Promise<readonly TestHookReference[]> | readonly TestHookReference[];

export interface RunTicketDeps {
  /** Required only when `input.classification` is absent. */
  readonly classify?: Classifier;
  readonly fix: Fixer;
  /**
   * Runs between step 8 and step 9, so nothing is written before it is allowed.
   *
   * **Required.** Pass a `PatchApplier` to have the patch written, or
   * `{ alreadyApplied: <why> }` to declare that it already is. Optional-with-a-
   * silent-default is what made "the patch was never written" arrive as "the
   * patch did not work"; a missing or empty declaration is now its own
   * escalation (`NO-PATCH-APPLIER`) rather than a quiet no-op.
   */
  readonly applyPatch: PatchApplication;
  /**
   * Step 10, and **only reached on a substrate that has one instance** — where
   * the patched URL and the baseline URL are the same string, so writing the fix
   * overwrote the baseline the vacuity guard needs (D9).
   *
   * Optional, and this is the one place in this file where optional is not the
   * fail-open smell: without it the guard behaves exactly as it does today and
   * *refuses* — the run escalates rather than shipping. What absence costs is
   * the ability to produce a PR from a live single-instance app at all, which is
   * why the escalation names this dependency instead of describing a defect the
   * ticket does not have.
   */
  readonly revertPatch?: PatchReverter;
  /**
   * How long the served app is given to **reflect** a write step 10 made, in ms.
   * Default `10_000`; `0` re-checks exactly once, which is what step 10 did
   * before D9's residual was closed.
   *
   * **A write lands on disk; a page is served by an app that rebuilds on its own
   * schedule.** Step 10 writes twice — the revert, then the re-apply — and used
   * to read the substrate once, immediately, after each. On live Apex that won by
   * ~500–800 ms of webpack. That is one observation, not a guarantee: a slower
   * rebuild loses it, and the two sides lose it in opposite directions. The
   * revert side fails **closed** (`VACUOUS-PASS` blaming a correct fix); the
   * re-apply side failed **open**, because step 11 would then diff a page that
   * never had the patch against a before-scan of the same page and report G5
   * clean — *"nobody looked"* arriving as *"nothing broke"*.
   *
   * This is not a sleep. Each attempt is a full spec run, so the wait ends the
   * moment the app agrees, and what a spent budget buys is a **measured bound**
   * on the escalation — "re-checked 6 times over 10 s" instead of "it may not
   * have caught up".
   */
  readonly substrateSettleMs?: number;
  /** Defaults to Playwright/Chromium via `@wcag-bot/a11y-verify`. */
  readonly openSession?: SessionOpener;
  readonly findTestReferences?: TestHookScanner;
  readonly now?: () => number;
  /**
   * **Tests only.** Override the oracle's standard gate set.
   *
   * Product callers must omit this so `createStandardGates` remains the single
   * composition. The override exists so a regression test can prove an
   * incomplete set escalates as `GATE-SET-INCOMPLETE` rather than as
   * `BASELINE-DID-NOT-REPRODUCE`.
   */
  readonly composeGates?: (
    session: PageSession,
    reset: () => Promise<void>,
  ) => readonly Gate[];
  /**
   * Experience ledger sink (LEARNING.md §2). Injected at the CLI boundary;
   * **absent means off.** The runner calls it once with the completed result and
   * never reads a record back. Verification (`a11y-verify`, Gate 0, this control
   * flow) imports nothing from the ledger package; this is an opaque callback.
   *
   * **Two guarantees hold regardless of what the sink does (F6):** it is
   * handed a deep-frozen clone, never the live `RunResult`, so mutating it —
   * `readonly` is compile-time only — cannot change what the caller receives;
   * and it is bounded by `ledgerTimeoutMs`, so a sink that never resolves
   * cannot hang the run.
   */
  readonly ledger?: (result: RunResult) => void | Promise<void>;
  /**
   * How long `deps.ledger` is given to settle, in ms. Default 5000. A sink
   * that has not resolved by then is abandoned — the run returns the real
   * result regardless, and the abandoned promise is never left to surface as
   * an unhandled rejection.
   */
  readonly ledgerTimeoutMs?: number;
}

/* ------------------------------------------------------------------------- *
 * Evidence
 * ------------------------------------------------------------------------- */

export interface AssertionEvidence {
  readonly id: string;
  readonly status: 'pass' | 'fail' | 'inconclusive' | 'inapplicable';
  readonly expected?: unknown;
  readonly actual?: unknown;
  readonly reason?: string;
}

/** One verification run, flattened to what an escalation has to carry. */
export interface VerdictEvidence {
  readonly verdict: Verdict;
  readonly specId: string;
  /** The substrate URL this verdict was taken against. */
  readonly url: string;
  readonly assertions: readonly AssertionEvidence[];
  readonly reasons: readonly string[];
  readonly gates: Readonly<Partial<Record<GateId, string>>>;
  readonly durationMs: number;
}

export interface ScopeEvidence {
  readonly ok: boolean;
  readonly files: readonly PatchFile[];
  readonly violations: readonly ScopeViolation[];
  readonly reasons: readonly string[];
  readonly allowedWritePaths: readonly string[];
  readonly maxFilesChanged: number;
  readonly maxLinesChanged: number;
}

/**
 * G5's answer, with the three states kept apart.
 *
 * `measured` is G5's own flag, not this runner's inference. An unmeasured
 * regression is never reported as a clean one — the laundering `Regression`
 * gained a `measured` field to stop.
 */
export interface RegressionEvidence {
  readonly measured: boolean;
  readonly status: 'pass' | 'fail' | 'inconclusive' | 'skipped';
  readonly intendedScope: string | null;
  readonly assertions: readonly AssertionEvidence[];
  readonly detail: Readonly<Record<string, unknown>>;
  /**
   * `toRegression(gateResult)`, when it could be built. Kept so the outcome
   * carries the same record `verify()` consumes rather than a second dialect.
   */
  readonly regression: Regression | null;
}

export interface TestHookEvidence {
  readonly checked: boolean;
  readonly references: readonly TestHookReference[];
  readonly note: string;
}

/* ------------------------------------------------------------------------- *
 * Outcome
 * ------------------------------------------------------------------------- */

/**
 * Common to every escalation. `action` is the sentence a triager acts on: who
 * this goes to and what unblocks it.
 */
export interface EscalationBase {
  readonly step: StepName;
  readonly stepIndex: number;
  readonly summary: string;
  readonly action: string;
}

/**
 * Who a FIX-REFUSED refusal belongs to, when the fixer publishes a cause in a
 * classified namespace (`@wcag-bot/fix-agent`'s or `@wcag-bot/codemod`'s).
 *
 * An alias, not a copy: the members and the cause-to-member map are one table in
 * `@wcag-bot/assertion-spec`, which is the only package all three sides may
 * depend on.
 */
export type FixRefusalDisposition = RefusalDisposition;

export interface PrReady {
  readonly kind: 'PR-READY';
  readonly compileKey: string;
  readonly specId: string;
  readonly params: ResolvedParams;
  readonly patch: Patch;
  /** Provider chain when the fixer is a composition. */
  readonly attempted?: readonly FixAttempt[];
  readonly baseline: VerdictEvidence;
  readonly fixed: VerdictEvidence;
  /** The unpatched substrate, re-verified AFTER the fix. Must still FAIL. */
  readonly vacuity: VerdictEvidence;
  readonly regression: RegressionEvidence;
  readonly scope: ScopeEvidence;
  readonly testHooks: TestHookEvidence;
  /** Non-blocking facts the reviewer needs. Never a substitute for a refusal. */
  readonly warnings: readonly string[];
}

export type Escalation =
  /** Step 1. No key, or the classifier abstained. */
  | (EscalationBase & {
      readonly kind: 'NO-KEY';
      readonly reason: string;
      readonly code?: string;
    })
  /** Step 2. A prose phrase did not resolve to exactly one element. */
  | (EscalationBase & {
      readonly kind: 'UNRESOLVABLE-SELECTOR';
      readonly compileKey: string;
      readonly failures: readonly ParamResolutionFailure[];
      /** The slots that DID resolve, so a human only fills the gap. */
      readonly resolved: ResolvedParams;
    })
  /** Step 3. Gate 0 refused — the key space cannot state this ticket. */
  | (EscalationBase & {
      readonly kind: 'GATE0-REFUSED';
      readonly compileKey: string;
      readonly refusal: CompileRefusal;
      readonly reason: string;
    })
  /** Step 3. The template's criterion disagrees with the ticket's. */
  | (EscalationBase & {
      readonly kind: 'CRITERION-MISMATCH';
      readonly compileKey: string;
      readonly compiledSc: string;
      readonly ticketSc: string;
    })
  /** Step 4. The substrate would not open. Infrastructure, not the code. */
  | (EscalationBase & {
      readonly kind: 'SUBSTRATE-UNAVAILABLE';
      readonly url: string;
      readonly error: string;
    })
  /**
   * After compile, before baseline. The composed gate set cannot decide one or
   * more assertions in the spec.
   *
   * Distinct from `BASELINE-DID-NOT-REPRODUCE`: that means the oracle looked and
   * the defect was not there. This means the oracle was never able to look —
   * historically mislabelled as a reproduction failure when the runner wired no
   * G1 and an `engineRule` template emitted `kind:'rule'`.
   */
  | (EscalationBase & {
      readonly kind: 'GATE-SET-INCOMPLETE';
      readonly compileKey: string;
      readonly gaps: readonly GateCoverageGap[];
    })
  /** Step 5. The spec does not reproduce the ticket. Never fix on this. */
  | (EscalationBase & {
      readonly kind: 'BASELINE-DID-NOT-REPRODUCE';
      readonly compileKey: string;
      readonly baseline: VerdictEvidence;
    })
  /** Step 7. The fixer refused. The load-bearing refusal. */
  | (EscalationBase & {
      readonly kind: 'FIX-REFUSED';
      readonly compileKey: string;
      /**
       * Who this refusal belongs to, when the cause can be recovered from the
       * rendered reason string.
       *
       * `null` means "unknown author" (for example: a codemod refusal, or a
       * composed reason this parser did not write). Deliberately not defaulted
       * to either member: unknown is a third state that callers can route on.
       */
      readonly disposition: FixRefusalDisposition | null;
      readonly reason: string;
      readonly baseline: VerdictEvidence;
      /** Provider chain when the fixer is a composition. */
      readonly attempted?: readonly FixAttempt[];
    })
  /** Step 8. The patch left the write boundary. */
  | (EscalationBase & {
      readonly kind: 'OUT-OF-SCOPE';
      readonly patch: Patch;
      readonly scope: ScopeEvidence;
    })
  /**
   * Step 8. The patch was in scope and still could not be written — a stale
   * file, a path escaping the repo, an IO failure. Distinct from OUT-OF-SCOPE
   * because nothing was refused: the boundary said yes and the disk said no.
   *
   * Also raised when the applier reports `ok: true` and lists **no written
   * file**. That is the same fact — nothing is on disk — arriving with a
   * success flag on it, and it must not be allowed to reach step 9, where the
   * unpatched page verifies and the escalation blames the transform.
   */
  | (EscalationBase & {
      readonly kind: 'PATCH-NOT-APPLIED';
      readonly patch: Patch;
      readonly reason: string;
      readonly detail?: string;
    })
  /**
   * Step 8. **Nobody was asked to write the patch.** `deps.applyPatch` was
   * absent, or the `alreadyApplied` declaration was empty or the wrong shape.
   *
   * Distinct from PATCH-NOT-APPLIED, which is "the disk said no": here nothing
   * was even attempted. It is a caller wiring error, not a ticket outcome, and
   * it has its own variant because it used to have none — the run continued,
   * verified the unpatched page and reported `FIX-DID-NOT-VERIFY`, which sends
   * a triager to a transform that never ran.
   */
  | (EscalationBase & {
      readonly kind: 'NO-PATCH-APPLIER';
      readonly patch: Patch;
      readonly reason: string;
      /** The verified patched URL this run would otherwise have used. */
      readonly wouldHaveVerified: string;
    })
  /** Step 9. The patch applied and the assertions still do not pass. */
  | (EscalationBase & {
      readonly kind: 'FIX-DID-NOT-VERIFY';
      readonly patch: Patch;
      readonly baseline: VerdictEvidence;
      readonly fixed: VerdictEvidence;
    })
  /**
   * Step 10. The patched page PASSed and the *unpatched* page passed too, so the
   * PASS was not caused by the fix. An oracle defect, reported as one.
   */
  | (EscalationBase & {
      readonly kind: 'VACUOUS-PASS';
      readonly patch: Patch;
      readonly fixed: VerdictEvidence;
      readonly vacuity: VerdictEvidence;
      /**
       * Set when the verdict was reached *after* reverting the patch on a
       * single-instance substrate. Then it is not the ambiguous reading — the
       * defect genuinely does not reproduce with the fix taken away.
       */
      readonly afterRevert?: {
        readonly restored: readonly string[];
        readonly substrateLeft: 'reverted';
      };
    })
  /**
   * Step 10, D9. The reverter was asked to put the patch back and could not, or
   * reported success having restored no file.
   *
   * **The substrate is still patched**, which is the state a human needs to know
   * about first: the live tree carries an unreviewed change that no PR covers.
   */
  | (EscalationBase & {
      readonly kind: 'REVERT-FAILED';
      readonly patch: Patch;
      readonly fixed: VerdictEvidence;
      readonly reason: string;
      readonly substrateLeft: 'patched';
    })
  /**
   * The runner itself broke — round-16 finding 2.
   *
   * Every other member of this union is a step DECIDING it cannot proceed. This
   * one is the step never getting to decide: an exception nobody wrote a handler
   * for escaped the pipeline. Observed against a substrate that **restarts** on
   * write (`tsnd --respawn`, 6–8 s dead) rather than hot-reloading — Playwright
   * raised `TimeoutError`, it left `runTicket` raw, and the caller got a stack
   * trace instead of a result.
   *
   * Two things made that worse than an ordinary crash. The file's own invariant
   * is *"a step that cannot proceed returns a typed escalation"*, and the one
   * path that returned nothing at all was the path nobody wrote. And the `finally`
   * disposed the browser while leaving **the patch on disk**, so a run that
   * exploded after step 8 left an unreviewed change in someone's tree and said
   * nothing about it.
   *
   * `substrateLeft` is therefore the field to read first, and it is never
   * omitted: `'clean'` when nothing had been written or the revert put it back,
   * `'patched'` when files are still there, `'unknown'` when the revert itself
   * threw and the truth cannot be stated.
   */
  | (EscalationBase & {
      readonly kind: 'RUNNER-FAULT';
      /** The message from the exception, verbatim. */
      readonly error: string;
      /** Its constructor name — `TimeoutError` is the observed one and it is diagnostic. */
      readonly errorName: string;
      readonly substrateLeft: 'clean' | 'patched' | 'unknown';
      /** Present once step 8 has written; the files a human may need to put back. */
      readonly written?: readonly string[];
      /** Why the substrate is in the state it is, when that took a revert attempt. */
      readonly revertNote?: string;
    })
  /**
   * Step 10, D9. The revert worked, the defect reproduced without the fix — the
   * guard **passed** — and then re-applying the patch failed.
   *
   * The fix is proven and cannot ship from this run: step 11 measures the
   * regression against a patched page and there is no longer one. Reported
   * separately from `REVERT-FAILED` because the substrate is in the opposite
   * state, and because the finding is good news attached to a broken write path.
   */
  | (EscalationBase & {
      readonly kind: 'SUBSTRATE-LEFT-REVERTED';
      readonly patch: Patch;
      readonly fixed: VerdictEvidence;
      /** The re-check that proved the fix was load-bearing before the re-apply failed. */
      readonly vacuity: VerdictEvidence;
      readonly reason: string;
      readonly substrateLeft: 'reverted';
    })
  /**
   * Step 10, D9's residual. The guard **passed**, the patch was re-applied, and
   * the served app never showed the fix again before `substrateSettleMs` ran out.
   *
   * **This is the one branch of step 10 that used to fail open.** The other three
   * refuse; this one continued. Step 11 navigates to the patched URL and diffs
   * against the step-6 before-scan, so an app still serving the *reverted* build
   * gets compared with a scan of the unpatched page, finds nothing new, and
   * reports G5 clean. The fix verdicts would all be honestly earned and the
   * regression verdict would be vacuous — the distinction `REGRESSION-NOT-MEASURED`
   * exists to keep, arriving through the guard that was supposed to protect it.
   *
   * The finding is intact: the defect reproduced with the fix off disk, so the fix
   * is real. What cannot be established from here is anything step 11 would say.
   */
  | (EscalationBase & {
      readonly kind: 'REAPPLY-NOT-OBSERVED';
      readonly patch: Patch;
      readonly fixed: VerdictEvidence;
      /** The re-check that proved the fix was load-bearing, before the re-apply. */
      readonly vacuity: VerdictEvidence;
      /** What the substrate said at the end of the budget, instead of PASS. */
      readonly afterReapply: VerdictEvidence;
      readonly reason: string;
      /**
       * **The applier's claim, not this run's observation** — that is the whole
       * escalation. It reported re-writing the files and the app never showed the
       * fix, so either the write did not land or the rebuild is slower than the
       * budget, and nothing here can tell those apart.
       */
      readonly substrateLeft: 'patched';
    })
  /** Step 11. G5 found a violation the patch introduced on the evaluated page. */
  | (EscalationBase & {
      readonly kind: 'REGRESSION-DETECTED';
      readonly patch: Patch;
      readonly regression: RegressionEvidence;
      /** Carried because it is the context: the fix WORKED and broke something else. */
      readonly fixed: VerdictEvidence;
    })
  /**
   * Step 11. G5 could not answer. **Not a pass** — "I could not look" is never a
   * pass, and an unmeasured regression must not ship as a clean one.
   */
  | (EscalationBase & {
      readonly kind: 'REGRESSION-NOT-MEASURED';
      readonly patch: Patch;
      readonly regression: RegressionEvidence;
      readonly fixed: VerdictEvidence;
    });

export type Outcome = PrReady | Escalation;

export type EscalationKind = Escalation['kind'];

export interface RunResult {
  readonly ticket: string;
  readonly compileKey: string | null;
  readonly specId: string | null;
  readonly outcome: Outcome;
  /** Per-run token/cost accounting, with typed unknowns. */
  readonly telemetry: RunTelemetrySummary;
  /** What ran, in order. Present on every result, including escalations. */
  readonly steps: readonly StepRecord[];
  readonly durationMs: number;
}

export function isPrReady(result: RunResult): result is RunResult & { outcome: PrReady } {
  return result.outcome.kind === 'PR-READY';
}
