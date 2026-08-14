/**
 * The five operations, as plain functions.
 *
 * Both front ends — the MCP server and the CLI — call exactly these. That is
 * deliberate: an MCP tool and a CLI subcommand that each reimplement "compile a
 * key" will disagree about a refusal eventually, and the one place a refusal
 * must never soften is the one a model can reach.
 *
 * Nothing here knows about JSON-RPC, argv, or stdout. Everything here returns a
 * discriminated result and throws only for programmer error, because a thrown
 * exception at a tool boundary reads to a model as "the tool is broken, try
 * something else", which is the wrong reaction to a refusal.
 *
 * ## What is enforced, and where
 *
 * `packages/inference/src/validate.ts` is the only thing standing between a
 * hallucinated key and the fix path — MCP tool input schemas are descriptive,
 * so the host does not check the model's tool call before it arrives (PHASE3
 * §6). This file calls that validator. It does not reimplement any part of it,
 * and it does not add a second, looser check anywhere.
 *
 * ## The two layers of "params", which are not the same thing
 *
 * - `submitClassification` takes **prose phrases** — "the main navigation" —
 *   and refuses a CSS selector, because a real ticket contains none and a
 *   selector there is a guess at markup the model cannot see (PHASE3 §3).
 * - `compileSpec` takes **selectors**, because Gate 0 compiles against the DOM.
 *
 * Between them sits the prose→selector seam PHASE5 §2 exists to close, and it
 * is Track A's: caller-supplied wins, resolution against a live substrate is
 * next, and an unresolvable phrase escalates. This file never bridges the two by
 * guessing, which is why `compileSpec` does NOT run its params through the
 * inference validator: that validator would refuse every legitimate selector.
 */
import {
  ABSTENTION_KEYS,
  CLASSIFIER_PROMPT,
  CATALOGUE,
  MAX_ATTEMPTS,
  abstentionCodeOf,
  buildClassificationRequest,
  getEntry,
  isAbstentionKey,
  isCatalogueKey,
  listKeys as listCatalogueKeys,
  type CatalogueEntry,
  type CompileKey,
  type Prediction,
  type AnswerRefusal,
} from '@wcag-bot/inference';
import { compileFromKey, type CompileRefusal } from '@wcag-bot/gate0';
import { parseSpec, verifySpecId, type AssertionSpec, type Substrate } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  applySetup,
  createAriaAtGate,
  createAriaSnapshotGate,
  createBehaviorGate,
  createCdpAxTreeGate,
  createContrastGate,
  createDomGate,
  createRulesGate,
  createSimulatorGate,
  substrateUrl,
  verify,
  type EngineName,
  type Gate,
  type VerifyResult,
} from '@wcag-bot/a11y-verify';
import { SessionStore, type SessionRecord } from './sessions.js';
import { resolveFixer, resolveRunner, type FixerFn, type TrackARunner } from './runner-binding.js';

/* ------------------------------------------------------------------------- *
 * 1. classify — step one of two
 * ------------------------------------------------------------------------- */

export interface ClassifyTicketInput {
  readonly ticketKey: string;
  /** The ticket verbatim. Optional: a host that already holds it needs only the prompt. */
  readonly ticketText?: string;
  /**
   * Pre-rendered ledger few-shot section (§3a). Absent/empty means no injection
   * — default path stays byte-identical. Loaded by the CLI/MCP boundary, never
   * by verification.
   */
  readonly exemplarsSection?: string;
}

export interface ClassifyTicketReady {
  readonly status: 'ready';
  readonly ticketKey: string;
  /** The classifier prompt, with the ticket appended when one was supplied. */
  readonly prompt: string;
  readonly promptChars: number;
  /** Whether `prompt` already contains the ticket text. */
  readonly includesTicket: boolean;
  readonly keys: readonly CompileKey[];
  readonly abstentionKeys: readonly string[];
  readonly catalogue: readonly CatalogueEntry[];
  readonly maxAttempts: number;
  readonly attemptsUsed: number;
  readonly resumed: boolean;
  readonly nextTool: 'wcag_submit_classification';
}

export interface ClassifyTicketClosed {
  readonly status: 'closed';
  readonly ticketKey: string;
  readonly attemptsUsed: number;
  readonly reason: string;
  /** The prediction the closed session ended on, when it ended on one. */
  readonly prediction?: Prediction;
}

export type ClassifyTicketResult = ClassifyTicketReady | ClassifyTicketClosed;

/**
 * Hand the host's model the prompt and the catalogue for one ticket.
 *
 * Returning `closed` rather than a fresh prompt is the anti-bypass rule from
 * `sessions.ts`: an answer that was refused must not become acceptable by
 * re-reading the question.
 */
export function classifyTicket(store: SessionStore, input: ClassifyTicketInput): ClassifyTicketResult {
  const ticketKey = input.ticketKey.trim();
  if (ticketKey === '') {
    return {
      status: 'closed',
      ticketKey: input.ticketKey,
      attemptsUsed: 0,
      reason:
        'ticketKey is required and must not be empty — the retry budget is per ticket, ' +
        'so an unnamed ticket has no budget to keep',
    };
  }

  const started = store.start(ticketKey, input.ticketText);
  const record = started.record;

  if (started.disposition === 'refused-closed') {
    const last = record.lastOutcome;
    return {
      status: 'closed',
      ticketKey,
      attemptsUsed: record.session.attempts,
      reason:
        `classification of ${ticketKey} is closed after ${record.session.attempts} of ` +
        `${MAX_ATTEMPTS} attempt(s): ${last?.reason ?? 'the answer was accepted'}. ` +
        `Re-reading the prompt does not reopen it — a key that took repeated rejections ` +
        `to arrive at is compliance, not evidence (PHASE3 §6). Escalate this ticket, or ` +
        `classify it under a different ticket id if the text itself changed.`,
      ...(last?.prediction ? { prediction: last.prediction } : {}),
    };
  }

  const text = record.ticketText ?? input.ticketText;
  const exemplarsSection = input.exemplarsSection;
  const prompt =
    text !== undefined && text.trim() !== ''
      ? buildClassificationRequest(
          text,
          exemplarsSection !== undefined && exemplarsSection.trim() !== ''
            ? { exemplarsSection }
            : {},
        )
      : CLASSIFIER_PROMPT;

  return {
    status: 'ready',
    ticketKey,
    prompt,
    promptChars: prompt.length,
    includesTicket: prompt !== CLASSIFIER_PROMPT,
    keys: listCatalogueKeys(),
    abstentionKeys: [...ABSTENTION_KEYS],
    catalogue: CATALOGUE,
    maxAttempts: MAX_ATTEMPTS,
    attemptsUsed: record.session.attempts,
    resumed: started.disposition === 'reused-open',
    nextTool: 'wcag_submit_classification',
  };
}

/* ------------------------------------------------------------------------- *
 * 2. submit — step two of two
 * ------------------------------------------------------------------------- */

export interface SubmitClassificationInput {
  readonly ticketKey: string;
  /**
   * The model's answer: `{key, params, abstained, reason}` as an object, or the
   * raw text it produced. Both go through the same validator — the raw string
   * path is what makes "the model wrapped it in prose" a *malformed envelope*
   * (one retry) rather than something this layer papers over.
   */
  readonly answer: unknown;
}

export interface SubmitAccepted {
  readonly status: 'accepted';
  readonly ticketKey: string;
  readonly prediction: Prediction;
  readonly attemptsUsed: number;
  /** True when the accepted answer was an abstention — a correct outcome, not a failure. */
  readonly abstained: boolean;
  readonly nextStep: string;
}

export interface SubmitRetry {
  readonly status: 'retry';
  readonly ticketKey: string;
  readonly attemptsUsed: number;
  readonly attemptsRemaining: number;
  readonly refusal: AnswerRefusal;
  readonly reason: string;
  /** Hand this to the model verbatim. It deliberately does not restate the key list. */
  readonly retryInstruction: string;
}

export interface SubmitEscalate {
  readonly status: 'escalate';
  readonly ticketKey: string;
  readonly attemptsUsed: number;
  readonly refusal?: AnswerRefusal;
  readonly reason: string;
  readonly prediction?: Prediction;
  /** Terminal. Says so in words, because a model reads this and decides what to do next. */
  readonly terminal: true;
}

export type SubmitClassificationResult = SubmitAccepted | SubmitRetry | SubmitEscalate;

/**
 * Take the host model's answer and validate it server-side.
 *
 * Three outcomes, and the difference between them is the whole design:
 *
 *  - **accepted** — including every `abstain:*` key. An abstention is a complete,
 *    correct answer (PHASE3 §6), so it is not reported as a failure anywhere.
 *  - **retry** — only ever from an unreadable envelope, at most once. Nothing was
 *    asserted yet, so there is no answer to talk the model out of.
 *  - **escalate** — terminal. A rejected KEY buys no retry at all: re-prompting
 *    until the key lands inside the catalogue is how abstention becomes
 *    compliance, and it is the failure mode this system is built to avoid.
 */
export function submitClassification(
  store: SessionStore,
  input: SubmitClassificationInput,
): SubmitClassificationResult {
  const ticketKey = input.ticketKey.trim();
  const record: SessionRecord | undefined = store.get(ticketKey);

  if (!record) {
    // NOT "open one for them". A session created on submit is a session with a
    // fresh budget, and a model that skipped step 1 — or whose session already
    // closed — would get one every time.
    return {
      status: 'escalate',
      ticketKey: input.ticketKey,
      attemptsUsed: 0,
      reason:
        `no classification session for "${input.ticketKey}". Call wcag_classify_ticket ` +
        `with this ticketKey first: the retry budget is per ticket and has to exist before ` +
        `an answer arrives, or every answer is a first attempt.`,
      terminal: true,
    };
  }

  const outcome = record.session.submit(input.answer);
  record.lastOutcome = outcome;
  const attemptsUsed = record.session.attempts;

  if (outcome.status === 'accepted') {
    const prediction = outcome.prediction!;
    return {
      status: 'accepted',
      ticketKey,
      prediction,
      attemptsUsed,
      abstained: prediction.abstained,
      nextStep: prediction.abstained
        ? `${prediction.abstainKey ?? 'abstention'} accepted. This ticket does not compile and ` +
          `goes to a human with the reason above. That is a correct outcome — do not pick a ` +
          `nearby key instead.`
        : `accepted. Resolve the prose params to selectors against the live substrate ` +
          `(PHASE5 §2 — caller-supplied wins, then role+name resolution, then escalate; never ` +
          `guess), then call wcag_compile_spec with key "${prediction.key}".`,
    };
  }

  if (outcome.status === 'retry') {
    return {
      status: 'retry',
      ticketKey,
      attemptsUsed,
      attemptsRemaining: Math.max(0, MAX_ATTEMPTS - attemptsUsed),
      refusal: outcome.refusal ?? { kind: 'malformed', detail: 'unreadable' },
      reason: outcome.reason ?? 'the answer could not be read',
      retryInstruction: outcome.retryInstruction ?? '',
    };
  }

  return {
    status: 'escalate',
    ticketKey,
    attemptsUsed,
    ...(outcome.refusal ? { refusal: outcome.refusal } : {}),
    reason: outcome.reason ?? 'refused',
    ...(outcome.prediction ? { prediction: outcome.prediction } : {}),
    terminal: true,
  };
}

/* ------------------------------------------------------------------------- *
 * 3. compile — key + selectors → AssertionSpec
 * ------------------------------------------------------------------------- */

export interface CompileSpecInput {
  readonly key: string;
  /** Pattern params, as **selectors**. `act:` keys declare none. */
  readonly params?: Readonly<Record<string, string | number>>;
  readonly ticket: AssertionSpec['ticket'];
  readonly substrate: Substrate;
  readonly targetSelector?: string;
  readonly componentPath?: string;
  readonly scope?: AssertionSpec['scope'];
}

export type CompileSpecResult =
  | { readonly status: 'compiled'; readonly spec: AssertionSpec; readonly specId: string }
  | {
      readonly status: 'refused';
      readonly refusal: CompileRefusal | { readonly kind: 'abstention'; readonly key: string };
      readonly reason: string;
    };

/**
 * Compile a key into a frozen, validated `AssertionSpec` (Gate 0).
 *
 * The one thing added on top of `compileFromKey` is a named refusal for an
 * `abstain:*` key. Gate 0 would refuse it too — as `unknown-key`, with a message
 * about namespaces — and that message would send a triager looking for a
 * missing template when what actually happened is that the classifier correctly
 * declined to classify.
 */
export function compileSpec(input: CompileSpecInput): CompileSpecResult {
  const key = input.key.trim();

  if (isAbstentionKey(key)) {
    const entry = getEntry(key);
    return {
      status: 'refused',
      refusal: { kind: 'abstention', key },
      reason:
        `${key} is an abstention, not a compile key — it means the classifier declined to ` +
        `classify this ticket, which is a correct answer. ` +
        `${entry?.escalatesTo ?? 'It escalates to a human'}. Compiling something nearby ` +
        `instead is the wrong key this catalogue exists to prevent (PHASE3 §4).`,
    };
  }

  if (!isCatalogueKey(key)) {
    // Fall through to Gate 0 anyway — it owns the key space and its refusals name
    // the valid alternatives — but say plainly that inference would not have
    // produced this key either, so the two layers do not appear to disagree.
    const compiled = compileFromKey({
      key,
      ...(input.params ? { params: input.params } : {}),
      ticket: input.ticket,
      substrate: input.substrate,
      ...(input.targetSelector ? { targetSelector: input.targetSelector } : {}),
      ...(input.componentPath ? { componentPath: input.componentPath } : {}),
      ...(input.scope ? { scope: input.scope } : {}),
    });
    if (compiled.ok) {
      // Unreachable while the two key spaces agree, and pinned by a test that
      // asserts they do. If it ever fires, the catalogue and Gate 0 have drifted.
      return { status: 'compiled', spec: compiled.spec, specId: compiled.spec.specId };
    }
    return {
      status: 'refused',
      refusal: compiled.refusal,
      reason: `${compiled.reason} (and "${key}" is not in the inference catalogue either)`,
    };
  }

  const compiled = compileFromKey({
    key,
    ...(input.params ? { params: input.params } : {}),
    ticket: input.ticket,
    substrate: input.substrate,
    ...(input.targetSelector ? { targetSelector: input.targetSelector } : {}),
    ...(input.componentPath ? { componentPath: input.componentPath } : {}),
    ...(input.scope ? { scope: input.scope } : {}),
  });

  return compiled.ok
    ? { status: 'compiled', spec: compiled.spec, specId: compiled.spec.specId }
    : { status: 'refused', refusal: compiled.refusal, reason: compiled.reason };
}

/* ------------------------------------------------------------------------- *
 * 4. verify — run the oracle against a live substrate
 * ------------------------------------------------------------------------- */

export interface VerifySpecInput {
  readonly spec: unknown;
  readonly engine?: EngineName;
  readonly headless?: boolean;
}

export type VerifySpecResult =
  | {
      readonly status: 'verified';
      readonly result: VerifyResult;
      readonly url: string;
      readonly engine: EngineName;
      /**
       * Whether the spec's content hash still matches its contents.
       *
       * `false` means the spec was edited after Gate 0 compiled it. It is
       * reported rather than refused — a human editing a spec in a terminal is
       * legitimate, and this tool is not the write boundary — but it is never
       * silent: the spec defines what counts as success, so a verdict taken
       * against an edited one is a different claim from a verdict taken against
       * the compiled one, and the difference has to be visible in the record.
       */
      readonly specIdMatches: boolean;
    }
  | {
      readonly status: 'invalid-spec';
      readonly reason: string;
      readonly issues: readonly { readonly path: string; readonly message: string }[];
    }
  | { readonly status: 'substrate-error'; readonly reason: string; readonly url?: string };

/**
 * Every gate that can decide something, minus the two that cannot be run from
 * here.
 *
 * `appliesTo` skips a gate with no assertions of its kind, so supplying all of
 * them costs nothing and omitting one silently drops evidence — 13 of the 23
 * `act:` templates delegate to axe, and without G1 those specs would report a
 * confident verdict having checked nothing.
 *
 * Not included:
 *  - **G5 (non-regression)** needs a before-scan and an after-scan. A single
 *    `verify` call has one page state and therefore no delta to measure; asking
 *    for one here would produce "passed with no regression" from a run that
 *    measured none. It belongs to the pipeline, which holds both states.
 *  - Nothing else. G3 and G6 mutate the page and declare it, so `verify()`
 *    orders them after the read-only gates on its own.
 */
function gatesFor(session: Parameters<typeof createAriaSnapshotGate>[0], reset: () => Promise<void>): Gate[] {
  return [
    createRulesGate(session),
    createAriaSnapshotGate(session),
    createCdpAxTreeGate(session),
    createDomGate(session),
    createContrastGate(session),
    createAriaAtGate(session),
    createBehaviorGate(session, { reset }),
    createSimulatorGate(session, { reset }),
  ];
}

/**
 * Verify a spec against its substrate and return the verdict with its evidence.
 *
 * An invalid spec is a refusal, not a throw: this is a tool boundary, and
 * `verify()` throws on a spec that fails validation precisely so a caller bug
 * cannot be mistaken for a page property. Catching it here keeps that
 * distinction while still giving a model something it can act on.
 */
export async function verifySpec(input: VerifySpecInput): Promise<VerifySpecResult> {
  let spec: AssertionSpec;
  try {
    spec = parseSpec(input.spec);
  } catch (err) {
    const issues =
      err && typeof err === 'object' && 'issues' in err
        ? ((err as { issues?: readonly { path: string; message: string }[] }).issues ?? [])
        : [];
    return {
      status: 'invalid-spec',
      reason: err instanceof Error ? err.message : String(err),
      issues,
    };
  }

  const engine: EngineName = input.engine ?? 'chromium';
  const url = substrateUrl(spec);
  const substrate = new PlaywrightSubstrate();
  try {
    const session = await substrate.open(spec, {
      engine,
      headless: input.headless ?? true,
    });
    try {
      const reset = async (): Promise<void> => {
        await session.page.goto(url, { waitUntil: 'load' });
        await applySetup(session.page, spec.substrate.setup);
      };
      // A one-state scan: there is no before/after pair here, so there is no delta
      // to measure. Declaring it keeps "nothing to check" distinct from "nobody
      // said" — the pipeline's own regression step is runTicket's, not this tool's.
      const result = await verify({ spec, run: 'unpatched', gates: gatesFor(session, reset) });
      return { status: 'verified', result, url, engine, specIdMatches: verifySpecId(spec) };
    } finally {
      await session.close();
    }
  } catch (err) {
    // A substrate that will not load says nothing about the code. Reporting it
    // as a FAIL would burn a loop iteration on an infrastructure problem — the
    // exact laundering `computeVerdict` refuses to do one layer down.
    return {
      status: 'substrate-error',
      reason: err instanceof Error ? err.message : String(err),
      url,
    };
  } finally {
    await substrate.dispose();
  }
}

/* ------------------------------------------------------------------------- *
 * 5. run — the full 12-step pipeline (Track A)
 * ------------------------------------------------------------------------- */

export interface RunTicketInput {
  /** `RunnerTicket`: {key, url, title, body, wcagSc?}. Structural, by design — see below. */
  readonly ticket: AssertionSpec['ticket'] & { readonly wcagSc?: string };
  readonly substrate: Substrate;
  /**
   * The subtree the patch is allowed to change — G5's exemption.
   *
   * **Required, and `null` is a real value** meaning "nothing is exempt". Track
   * A made it required because G5's own `?? spec.target.selector` default
   * produced an executed vacuous PASS, and a default here would reintroduce it
   * one layer up. This server does not supply one either.
   */
  readonly intendedScope: string | null;
  /**
   * A classification the caller already holds. Supplying it makes step 1 a
   * no-op, which is exactly what the two classification tools produce — and
   * `runTicketWithSession` fills it in from the accepted answer automatically.
   */
  readonly classification?: { readonly key: string; readonly params: Readonly<Record<string, string>> };
  /** Caller-supplied selectors: source 1 of PHASE5 §2, which always wins. */
  readonly selectors?: Readonly<Record<string, string | number>>;
  readonly targetSelector?: string;
  readonly scope?: AssertionSpec['scope'];
  readonly componentPath?: string;
  /** Passed to the fixer untouched. The runner never reads it. */
  readonly fixHint?: unknown;
}

export interface RunTicketOptions {
  /** Module exporting the fixer to inject. No default — see `resolveFixer`. */
  readonly fixerModule?: string;
  readonly env?: NodeJS.ProcessEnv;
  /**
   * Experience ledger sink (LEARNING.md §2). Opaque callback; this package does
   * not import `@wcag-bot/ledger`. Absent means off; the CLI prints `ledger: off`.
   */
  readonly ledger?: (result: unknown) => void | Promise<void>;
  /**
   * L2 recall (LEARNING.md §3c / §2). When set, wraps the fixer with replay /
   * anti-exemplars / refusal precedent and prefers `runTicketWithReplayFallthrough`.
   * Absent means the default path (byte-identical to today).
   */
  readonly ledgerRecall?: {
    readonly rootDir: string;
    readonly targetRepo: string;
    readonly componentPath?: string | null;
  };
}

export type RunTicketResult =
  | {
      readonly status: 'ran';
      readonly specifier: string;
      readonly fixer: string;
      /**
       * Which fixer-side dependencies the module supplied: `fix` always, plus
       * `applyPatch` and `findTestReferences` when it has them. Recorded because
       * a run without an applier cannot produce a written patch, and a report
       * that does not say so invites the outcome being read as the codemod's.
       */
      readonly fixerProvides: readonly string[];
      /** Track A's `RunResult`. Rendered, never reinterpreted. */
      readonly result: unknown;
    }
  | { readonly status: 'unavailable'; readonly reason: string; readonly tried: readonly string[] }
  | { readonly status: 'no-fixer'; readonly reason: string; readonly tried: readonly string[] }
  | { readonly status: 'runner-error'; readonly specifier: string; readonly reason: string };

/**
 * Drive PHASE5 §0's 12 steps through Track A's runner.
 *
 * This track owns no part of the pipeline: it resolves the runner and the
 * injected fixer, passes the input through, and renders what comes back —
 * which is the division of labour Track A's own contract states ("Track C
 * renders `RunResult`").
 *
 * The input is typed structurally rather than imported from `@wcag-bot/runner`.
 * That is a deliberate build-time decision, not laziness: a static dependency
 * would couple this package's build to a package another track is actively
 * changing, and a front end that will not build is worse than one that reports
 * the pipeline as unavailable. The fields mirror `RunTicketInput` exactly and
 * are passed through unchanged.
 */
export async function runTicket(
  input: RunTicketInput,
  opts: RunTicketOptions = {},
): Promise<RunTicketResult> {
  const env = opts.env ?? process.env;
  const resolved = await resolveRunner(env);
  if (!resolved.available) {
    return { status: 'unavailable', reason: resolved.reason, tried: resolved.tried };
  }

  const fixer = await resolveFixer(opts.fixerModule, env);
  if (!fixer.available) {
    // NOT "run it without a fixer". `deps.fix` is required, and a stub that
    // returns "no patch" would produce a FIX-REFUSED escalation that looks like
    // the codemod declining the ticket — a manufactured outcome, and the one
    // class of report this system exists not to produce.
    return { status: 'no-fixer', reason: fixer.reason, tried: fixer.tried };
  }

  try {
    let fix = fixer.deps.fix;
    if (opts.ledgerRecall) {
      fix = await wrapFixerWithL2Recall(fix, opts.ledgerRecall, input);
    }
    const deps = {
      ...fixer.deps,
      fix,
      ...(opts.ledger === undefined ? {} : { ledger: opts.ledger }),
    };

    const runnerMod = resolved.runner as TrackARunner & {
      runTicketWithReplayFallthrough?: (
        input: unknown,
        deps: unknown,
      ) => unknown | Promise<unknown>;
    };
    const run =
      opts.ledgerRecall && typeof runnerMod.runTicketWithReplayFallthrough === 'function'
        ? runnerMod.runTicketWithReplayFallthrough.bind(runnerMod)
        : resolved.runner.runTicket.bind(resolved.runner);

    const result = await run(input, deps);
    return {
      status: 'ran',
      specifier: resolved.specifier,
      fixer: fixer.specifier,
      fixerProvides: fixer.provides,
      result,
    };
  } catch (err) {
    return {
      status: 'runner-error',
      specifier: resolved.specifier,
      reason: err instanceof Error ? (err.stack ?? err.message) : String(err),
    };
  }
}

/** L2 wrap: dynamic imports so the default (no-ledger) path stays lean. */
async function wrapFixerWithL2Recall(
  inner: FixerFn,
  recall: NonNullable<RunTicketOptions['ledgerRecall']>,
  input: RunTicketInput,
): Promise<FixerFn> {
  const ledger = await import('@wcag-bot/ledger');
  const fixAgentSpec = new URL('../../fix-agent/dist/index.js', import.meta.url).href;
  type WireFn = (input: {
    readonly inner: FixerFn;
    readonly recall: (req: {
      readonly ticket: { readonly key: string };
      readonly compileKey: string;
      readonly spec: { readonly specId: string };
      readonly nodeFacts?: {
        readonly tag: string;
        readonly role: string | null;
        readonly attributeNames: readonly string[];
        readonly parentLandmark: string | null;
      } | null;
      readonly hint?: unknown;
      readonly skipProvenancePrefixes?: readonly string[];
    }) => {
      readonly refusalLinkLine: string | null;
      readonly tryReplay: () => {
        readonly provenance: string;
        readonly priorTicket: string;
        readonly summary: string;
        readonly edits: readonly { readonly path: string; readonly before: string; readonly after: string }[];
      } | null;
      readonly antiExemplars: { readonly section: string; readonly tickets: readonly string[] };
      readonly fixExemplars: { readonly section: string; readonly tickets: readonly string[] };
    };
  }) => FixerFn;
  let wireL2Fixer: WireFn;
  let readRepoRelativeFromHint: (req: { hint?: unknown }, path: string) => string | null;
  try {
    const fa = (await import(/* @vite-ignore */ fixAgentSpec)) as {
      wireL2Fixer: WireFn;
      readRepoRelativeFromHint: (req: { hint?: unknown }, path: string) => string | null;
    };
    wireL2Fixer = fa.wireL2Fixer;
    readRepoRelativeFromHint = fa.readRepoRelativeFromHint;
  } catch {
    return inner;
  }

  const writer = ledger.createLedgerWriter({
    rootDir: recall.rootDir,
    targetRepo: recall.targetRepo,
  });
  const records = await writer.readAll();
  const componentPath = recall.componentPath ?? input.componentPath ?? null;

  return wireL2Fixer({
    inner,
    recall: (req) => {
      const fingerprint = req.nodeFacts
        ? ledger.fingerprintNode(req.nodeFacts)
        : ledger.fingerprintNode({
            tag: 'unknown',
            role: null,
            attributeNames: [],
            parentLandmark: null,
          });
      const query = {
        ruleKey: req.compileKey,
        fingerprint,
        componentPath,
        specHash: req.spec.specId,
      };
      const precedent = ledger.selectRefusalPrecedent(records, {
        ticket: req.ticket.key,
        ruleKey: req.compileKey,
      });
      const antiHits = ledger.selectAntiExemplars(records, query);
      const fixHits = ledger.selectFixExemplars(records, query);
      const anti = ledger.renderAntiExemplarsUnderBudget(antiHits, 20_000);
      const positive = ledger.renderFixExemplarsUnderBudget(fixHits, 20_000);
      return {
        refusalLinkLine: precedent?.linkLine ?? null,
        tryReplay: () => {
          const hit = ledger.selectReplayCandidate(records, query);
          if (!hit) return null;
          const mat = ledger.materializeReplayEdits(hit.record, (path) =>
            readRepoRelativeFromHint(req, path),
          );
          if (!mat.ok) return null;
          return {
            provenance: mat.provenance,
            priorTicket: hit.record.ticket,
            summary: hit.record.patch?.summary ?? 'replay prior fix',
            edits: mat.edits,
          };
        },
        antiExemplars: { section: anti.section, tickets: anti.includedTickets },
        fixExemplars: { section: positive.section, tickets: positive.includedTickets },
      };
    },
  });
}

/**
 * The same, with the classification taken from an accepted session.
 *
 * This is what makes host-as-classifier a path through the whole pipeline
 * rather than a detached first step: the model answers once, the server
 * validates it once, and the accepted answer is what the runner receives. A
 * ticket with no accepted classification is refused rather than classified by
 * some other means — there is no model on this side to classify it with.
 */
export async function runTicketWithSession(
  store: SessionStore,
  input: RunTicketInput,
  opts: RunTicketOptions = {},
): Promise<RunTicketResult | { readonly status: 'unclassified'; readonly reason: string }> {
  if (input.classification) return runTicket(input, opts);

  const record = store.get(input.ticket.key);
  const outcome = record?.lastOutcome;
  const prediction = outcome?.status === 'accepted' ? outcome.prediction : undefined;

  if (!prediction) {
    return {
      status: 'unclassified',
      reason:
        `no accepted classification for ${input.ticket.key}. This server holds no API key and ` +
        `classifies nothing itself: run wcag_classify_ticket and wcag_submit_classification ` +
        `first, or pass "classification" explicitly. Guessing a key here would be the wrong-key ` +
        `failure the whole catalogue exists to prevent.`,
    };
  }
  if (prediction.abstained || prediction.key === null) {
    return {
      status: 'unclassified',
      reason:
        `${input.ticket.key} was classified as ${prediction.abstainKey ?? 'an abstention'}: ` +
        `${prediction.reason ?? 'no reason recorded'}. An abstention is a correct answer and it ` +
        `ends the pipeline — it goes to a human, not to a nearby key.`,
    };
  }

  return runTicket({ ...input, classification: { key: prediction.key, params: prediction.params } }, opts);
}

/* ------------------------------------------------------------------------- *
 * shared helpers the front ends both need
 * ------------------------------------------------------------------------- */

/** The catalogue, flattened for a terminal or a tool result. */
export function catalogueSummary(): readonly {
  key: CompileKey;
  family: CatalogueEntry['family'];
  asserts: string;
  params: readonly { name: string; required: boolean }[];
}[] {
  return CATALOGUE.map((e) => ({
    key: e.key,
    family: e.family,
    asserts: e.asserts.replace(/\s+/g, ' ').trim(),
    params: e.params.map((p) => ({ name: p.name, required: p.required })),
  }));
}

// Re-exported so the CLI and any other consumer read the catalogue through one
// import. `SessionStore` and `MAX_ATTEMPTS` are NOT re-exported here — they are
// `sessions.ts`'s, and two star-exports of one name make it ambiguous.
export { abstentionCodeOf };
export type { Prediction, CompileKey, CatalogueEntry, AssertionSpec, VerifyResult, EngineName };
