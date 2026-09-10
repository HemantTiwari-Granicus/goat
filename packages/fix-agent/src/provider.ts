/**
 * `CursorFixProvider` — a `Fixer`, in the runner's shape, whose transform is a
 * model.
 *
 * It implements exactly the interface `eval/phase5/fixer.mjs` describes as
 * *"the whole of what the two tracks have to agree on"*: a request in, a patch
 * or a refusal out, **and no write.** Everything the runner does with a codemod's
 * patch it does with this one, unchanged — `checkScope` at step 8, the applier at
 * step 8, the re-verify at step 9, the vacuity guard at step 10, G5 at step 11.
 *
 * ## What it refuses, and why refusing is the whole job
 *
 * A patch that never arrives is a ticket a human picks up with the defect already
 * reproduced and the reason stated. A *wrong* patch that passes the gates is the
 * worst output the system can produce. So every doubt resolves to a refusal:
 *
 * - the model is not installed, times out, or exits non-zero → refusal. **An
 *   unavailable model is not a crash** — the ticket escalates exactly as a
 *   codemod refusal does, and a batch of ten does not die because of the eleventh.
 * - the reply cannot be read → one re-ask, then refusal carrying the raw reply
 * - the model named a file it was not given → refusal (this provider rewrites
 *   files; it does not create them, and the applier could not land one anyway)
 * - the patch leaves the write boundary → refusal, **here**, before anything is
 *   written; step 8 checks it again and that duplication is the point
 * - the patch changes nothing → refusal, matching the runner's own empty-patch
 *   guard, which caught a real false-PASS class
 * - **the scratch directory is not empty afterwards** → refusal. The model was
 *   given a fresh empty directory as its cwd; if it wrote something, the promise
 *   "the fixer never writes" is false and the patch is not trusted.
 * - **the scratch directory is GONE afterwards** → the same refusal family. A
 *   model that deleted its own cwd touched the filesystem harder than one that
 *   left a file in it — and the check meant to notice used to *crash* on it,
 *   which is the one outcome that is neither a patch nor a statement about the
 *   ticket.
 *
 * ## What it never does
 *
 * It emits no verdict, reads no gate output beyond the `baseline` evidence the
 * request carries, and touches no file. `a11y-verify` never talks to a model and
 * the fix agent never judges its own work — ARCHITECTURE calls that separation
 * "the whole design", and it is what makes a model-authored patch admissible at
 * all.
 */
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkScope, withSkillIds, type PatchFile, type PatchProvenance } from '@wcag-bot/assertion-spec';
import { buildPatch, measureHouseStyle, type HouseStyle } from '@wcag-bot/codemod';
import type {
  AttemptTelemetry,
  FixOutcome,
  FixRequest,
  Fixer,
  ModelCallTelemetry,
  Patch,
  RawTokenUsage,
  RawTokenUsageValue,
  TelemetryValue,
} from '@wcag-bot/runner';
import { UNMEASURED, UNMEASURED_RAW_TOKENS } from '@wcag-bot/runner';
import {
  loadSkillCatalog,
  renderSkillsSection,
  resolveSkillsMode,
  skillsForRuleKey,
  type SkillCatalog,
} from '@wcag-bot/skills';
// `createCursorInvoker` is no longer imported here: provider selection moved
// behind `resolveInvoker` (provider-select.js), which builds the invoker.
import { resolveCursorBinary } from './cursor.js';
import { parseModelReply, type ModelPatchDocument } from './parse.js';
import {
  allowUnknownProbe,
  preflightProviderProbe,
} from './provider-probe.js';
import { DEFAULT_PROVIDER_ID, PROVIDER_ENV, resolveInvoker, type InvokerResolution } from './provider-select.js';
import { renderFixPrompt, renderRetryPrompt } from './prompt.js';
import { detectEol, reconcileEol, readSources } from './sources.js';
import {
  DEFAULT_MODEL_TIMEOUT_MS,
  MAX_MODEL_ATTEMPTS,
  MAX_PROMPT_BYTES,
  type CursorFixProviderConfig,
  type ModelInvocationTelemetry,
  type ModelInvokeResult,
  type ModelRefusal,
  type ModelRefusalCause,
  type SourceFile,
  unavailableInvocationTelemetry,
} from './types.js';

/** The prefix of every scratch cwd, so a stray one is identifiable on sight. */
export const SCRATCH_PREFIX = 'wcag-fix-agent-';

/**
 * Render a typed refusal into the one string the runner's contract carries.
 *
 * `[cause] prose [evidence; evidence]` — the same shape
 * `@wcag-bot/codemod`'s runner adapter uses for its `RefusalKind`, so a triager
 * reads one format whichever provider declined and can grep for a cause.
 */
export function renderRefusal(refusal: ModelRefusal): string {
  const evidence = refusal.evidence.length > 0 ? `\n  ${refusal.evidence.join('\n  ')}` : '';
  return `[${refusal.cause}] ${refusal.reason}${evidence}`;
}

const refuse = (cause: ModelRefusalCause, reason: string, evidence: readonly string[] = []): ModelRefusal => ({
  cause,
  reason,
  evidence,
});

/**
 * Kept for the fallback's attempt chain, which reports the cause, not the
 * paragraph — and now for `FixOutcome.cause`, the structured field the runner
 * prefers over parsing `renderRefusal`'s bracket back out of `reason`.
 */
const refusalOutcome = (
  refusal: ModelRefusal,
  telemetry?: AttemptTelemetry,
): FixOutcome & { readonly refusal: ModelRefusal } => ({
  ok: false,
  cause: refusal.cause,
  reason: renderRefusal(refusal),
  refusal,
  ...(telemetry ? { telemetry } : {}),
});

export type ModelFixOutcome = FixOutcome & { readonly refusal?: ModelRefusal };

/**
 * Every model call this provider makes, in order, plus the running totals.
 *
 * **`calls` is not a nicety.** The totals alone reported two real invocations as
 * one row numbered `n: 1`, so per-call cost — the thing §9's ladder is a claim
 * about — was unrecoverable from the record. The rows are kept; the totals are
 * derived from them.
 */
interface TelemetryAccumulator {
  readonly model: string;
  invocations: number;
  calls: ModelCallTelemetry[];
  rawMeasured: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
  rawUnmeasuredSegments: number;
  rawReasons: string[];
  costMeasuredUsd: number;
  costUnmeasuredSegments: number;
  costReasons: string[];
}

/** What a model call was for. Printed beside its row; never routed on. */
export type ModelCallPhase = 'capability-probe' | 'fix' | 'fix-retry';

function createTelemetryAccumulator(model: string): TelemetryAccumulator {
  return {
    model,
    invocations: 0,
    calls: [],
    rawMeasured: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    rawUnmeasuredSegments: 0,
    rawReasons: [],
    costMeasuredUsd: 0,
    costUnmeasuredSegments: 0,
    costReasons: [],
  };
}

function pushReason(target: string[], reasons: readonly string[]): void {
  for (const reason of reasons) {
    const trimmed = reason.trim();
    if (trimmed === '' || target.includes(trimmed)) continue;
    target.push(trimmed);
  }
}

function addTelemetrySample(
  acc: TelemetryAccumulator,
  sample: ModelInvocationTelemetry | undefined,
  phase: ModelCallPhase,
): void {
  const telemetry =
    sample ??
    unavailableInvocationTelemetry('invoker did not publish telemetry');
  acc.invocations += 1;
  acc.calls.push({
    model: acc.model,
    phase,
    rawTokens: telemetry.rawTokens,
    costUsd: telemetry.costUsd,
  });

  if (telemetry.rawTokens.status === 'measured') {
    acc.rawMeasured.inputTokens += telemetry.rawTokens.value.inputTokens;
    acc.rawMeasured.outputTokens += telemetry.rawTokens.value.outputTokens;
    acc.rawMeasured.cacheReadTokens += telemetry.rawTokens.value.cacheReadTokens;
    acc.rawMeasured.cacheWriteTokens += telemetry.rawTokens.value.cacheWriteTokens;
  } else {
    acc.rawMeasured.inputTokens += telemetry.rawTokens.measuredValue.inputTokens;
    acc.rawMeasured.outputTokens += telemetry.rawTokens.measuredValue.outputTokens;
    acc.rawMeasured.cacheReadTokens += telemetry.rawTokens.measuredValue.cacheReadTokens;
    acc.rawMeasured.cacheWriteTokens += telemetry.rawTokens.measuredValue.cacheWriteTokens;
    acc.rawUnmeasuredSegments += telemetry.rawTokens.unmeasuredSegments;
    pushReason(acc.rawReasons, telemetry.rawTokens.reasons);
  }

  if (telemetry.costUsd.status === 'measured') {
    acc.costMeasuredUsd += telemetry.costUsd.value;
  } else {
    acc.costMeasuredUsd += telemetry.costUsd.measuredValue;
    acc.costUnmeasuredSegments += telemetry.costUsd.unmeasuredSegments;
    pushReason(acc.costReasons, telemetry.costUsd.reasons);
  }
}

function measuredOrUnavailable(
  measuredValue: number,
  unmeasuredSegments: number,
  reasons: readonly string[],
): TelemetryValue {
  if (unmeasuredSegments === 0) return { status: 'measured', value: measuredValue };
  return {
    status: 'unavailable',
    value: UNMEASURED,
    measuredValue,
    unmeasuredSegments,
    reasons:
      reasons.length > 0
        ? reasons
        : ['provider did not publish this metric for one or more segments'],
  };
}

function rawMeasuredOrUnavailable(
  measuredValue: RawTokenUsage,
  unmeasuredSegments: number,
  reasons: readonly string[],
): RawTokenUsageValue {
  if (unmeasuredSegments === 0) return { status: 'measured', value: measuredValue };
  return {
    status: 'unavailable',
    value: UNMEASURED_RAW_TOKENS,
    measuredValue,
    unmeasuredSegments,
    reasons:
      reasons.length > 0
        ? reasons
        : ['provider did not publish raw token counters for one or more segments'],
  };
}

/**
 * **Always a record, never `undefined`.**
 *
 * It used to return `undefined` at zero invocations, and that absence was read
 * one layer up as "there is nothing to account for" — which the aggregator then
 * turned into `measured: 0`. Zero invocations is a *fact this provider knows*
 * and the only place in the system that can state it: `invocations: 0` with
 * measured zeros is a claim, and a claim is what stops the runner guessing.
 */
function finalizeTelemetry(acc: TelemetryAccumulator): AttemptTelemetry {
  return {
    model: acc.model,
    invocations: acc.invocations,
    calls: [...acc.calls],
    rawTokens: rawMeasuredOrUnavailable(
      { ...acc.rawMeasured },
      acc.rawUnmeasuredSegments,
      acc.rawReasons,
    ),
    costUsd: measuredOrUnavailable(
      acc.costMeasuredUsd,
      acc.costUnmeasuredSegments,
      acc.costReasons,
    ),
  };
}

/**
 * The provider. `config.sources` is required; everything else has a documented
 * constant behind it — see `types.ts` for the split and why it is not the
 * "optional with a safe-looking default" smell this codebase keeps paying for.
 */
export function createCursorFixProvider(config: CursorFixProviderConfig): Fixer {
  const timeoutMs = config.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS;
  const maxAttempts = config.maxAttempts ?? MAX_MODEL_ATTEMPTS;
  const scratchRoot = config.scratchRoot ?? tmpdir();
  const skillsOpt = config.skills;

  // An explicitly empty or whitespace-only providerId is a usage error, not a
  // value to interpolate: the same class as the contradictory case just
  // below. Left unguarded it flows straight into `model:${providerId}` a few
  // lines down, and `scm-adapter`'s classifyProvenance still reads that
  // malformed stamp as ordinary model-authored provenance, as mergeable as
  // any other model patch, labelled by nothing.
  if (config.providerId !== undefined && config.providerId.trim() === '') {
    throw new Error(
      `providerId was ${JSON.stringify(config.providerId)}: an explicitly empty or whitespace-only ` +
        `providerId is a usage error, not a value to interpolate. It would be stamped verbatim into ` +
        `the patch provenance as \`model:${config.providerId}\`, and scm-adapter's classifyProvenance ` +
        `still reads that as ordinary model-authored provenance. Pass a real provider id, or omit ` +
        `providerId entirely.`,
    );
  }

  // Which provider — decided once, here, through the one selection point, and
  // never re-decided per request. An injected `invoke` bypasses selection
  // entirely: that is the test seam, and a stub must not be overridden by
  // whatever `WCAG_BOT_PROVIDER` happens to say in the ambient environment.
  const resolution: InvokerResolution | null =
    config.invoke === undefined
      ? resolveInvoker(config.binary === undefined ? {} : { binary: config.binary })
      : null;

  // `providerId` only means anything on the injected-invoke path — the real
  // selection path always uses the id `resolveInvoker` actually resolved, and
  // silently accepting a `providerId` there would be exactly the "argument
  // silently dropped" shape this codebase refuses (`wcag_run_ticket` dropping
  // `scope`, recorded in CLAUDE.md). A contradiction throws at construction
  // time rather than being downgraded into silence.
  if (config.invoke === undefined && config.providerId !== undefined) {
    throw new Error(
      `providerId (${JSON.stringify(config.providerId)}) was given without invoke. providerId names the ` +
        `provider for a directly-injected stub invoker; on the real selection path the resolved ` +
        `provider's own id is used and this field would be silently ignored. Pass invoke as well, or ` +
        `drop providerId.`,
    );
  }

  // A provider that was named but cannot be selected refuses **every** request
  // with the configuration error, rather than falling back to a different model.
  // Constructing this fixer still succeeds: a throw here would be read as a
  // defect in this repository (the runner says so in as many words), and the
  // codemod half of the fallback chain has no reason to die because someone
  // misspelled an env var.
  if (resolution !== null && !resolution.ok) {
    const refusal = refuse('provider-unresolved', resolution.reason, [
      `${PROVIDER_ENV}: ${resolution.source === 'env' ? JSON.stringify(resolution.id) : `(unset — default ${JSON.stringify(resolution.id)})`}`,
      `kind: ${resolution.kind}`,
      ...resolution.missing.map((m) => `missing: ${m}`),
      `run \`wcag provider\` to see the selection and the built providers`,
    ]);
    // No provider was selected, so no model call was made — and that is stated,
    // not left to be inferred from a missing field. `invocations: 0` is the
    // claim; an absent record would aggregate to a confident zero instead.
    const unresolvedTelemetry = finalizeTelemetry(
      createTelemetryAccumulator(`model:${resolution.id}`),
    );
    return async (): Promise<ModelFixOutcome> => refusalOutcome(refusal, unresolvedTelemetry);
  }

  const binary = resolution?.ok === true ? resolution.binary : resolveCursorBinary(config.binary);
  const invoke = config.invoke ?? (resolution as Extract<InvokerResolution, { ok: true }>).invoke;
  let probed = false;

  // The stamp on every patch this instance produces. On the real selection
  // path it is the provider `resolveInvoker` actually picked — so a patch can
  // never be labelled `cursor-agent` while `WCAG_BOT_PROVIDER` named something
  // else. On the injected-invoke path (tests) it is `config.providerId`, or
  // `DEFAULT_PROVIDER_ID` when that too is omitted — which is why every
  // existing test that stubs `invoke` and never mentions a provider still gets
  // `model:cursor-agent`, byte-identical to before this field existed.
  const providerId = resolution?.ok === true ? resolution.id : config.providerId ?? DEFAULT_PROVIDER_ID;
  const provenance: PatchProvenance = `model:${providerId}`;

  return async (req: FixRequest): Promise<ModelFixOutcome> => {
    const telemetry = createTelemetryAccumulator(provenance);
    if (!probed) {
      probed = true;
      const probe = await preflightProviderProbe({
        invoke,
        binary,
        scratchRoot,
        timeoutMs: Math.min(timeoutMs, 60_000),
        invokeInjected: config.invoke !== undefined,
        ...(config.probe === undefined ? {} : { probe: config.probe }),
        ...(config.identity ? { identity: config.identity } : {}),
      });
      if (probe !== null) {
        // **The probe's call enters the accumulator before its verdict is
        // read.** It is a real model call — one probe-shaped call measured
        // ~15 000 effective tokens — and it used to be spent entirely outside
        // this record, so a probed run reported the fix call alone and typed the
        // total `measured` with `unmeasuredSegments: 0`. `invocation === null`
        // is the probe stating that no call was made (the flag check failed, the
        // provider would not resolve, the scratch was dirty), which is the one
        // case where adding nothing is correct.
        if (probe.invocation !== null) {
          addTelemetrySample(telemetry, probe.invocation, 'capability-probe');
        }
        if (probe.verdict === 'fail') {
          return refusalOutcome(
            refuse(
              'model-unavailable',
              `provider capability probe FAIL — ${probe.reason}`,
              [`identity: ${probe.identityString}`, ...probe.evidence],
            ),
            finalizeTelemetry(telemetry),
          );
        }
        if (probe.verdict === 'unknown' && !allowUnknownProbe()) {
          return refusalOutcome(
            refuse(
              'model-unavailable',
              `provider capability probe UNKNOWN — ${probe.reason}. Model invocation blocked.`,
              [
                `identity: ${probe.identityString}`,
                `waiver: set WCAG_BOT_PROVIDER_PROBE_ALLOW_UNKNOWN=1 to warn-and-continue`,
                ...probe.evidence,
              ],
            ),
            finalizeTelemetry(telemetry),
          );
        }
      }
    }

    const resolved = await config.sources(req);
    if (!resolved.ok) {
      return refusalOutcome(refuse('no-sources', resolved.reason), finalizeTelemetry(telemetry));
    }

    const read = await readSources(resolved.sources);
    if (!read.ok) {
      return refusalOutcome(
        refuse(
          'source-unreadable',
          `the model path could not read a file it was told to fix, so it never ran. This is a ` +
            `wiring or staging error, not a property of the ticket.`,
          [`${read.path}: ${read.detail}`],
        ),
        finalizeTelemetry(telemetry),
      );
    }
    const sources = read.files;

    // Measured over the same files the model is shown, and shown to it — never
    // inferred. A repo that spells screen-reader text one way and gets a patch
    // spelling it the other passes every gate and is rejected in review.
    const houseStyle = measureHouseStyle(sources);
    const { prompt: basePrompt, skillIds } = buildPromptWithSkills(
      req,
      sources,
      houseStyle,
      skillsOpt,
    );

    const promptBytes = Buffer.byteLength(basePrompt, 'utf8');
    if (promptBytes > MAX_PROMPT_BYTES) {
      return refusalOutcome(
        refuse(
          'prompt-too-large',
          `the prompt is ${promptBytes} bytes and the cap is ${MAX_PROMPT_BYTES}. The prompt is ` +
            `passed as a single argv element and Linux caps one at 131 072 bytes, so a larger ` +
            `prompt fails at exec on Linux and WSL2 while working on macOS. Narrow ` +
            `\`fixHint.files\` to the source that actually holds the defect.`,
          sources.map((f) => `${f.path}: ${Buffer.byteLength(f.text, 'utf8')} bytes`),
        ),
        finalizeTelemetry(telemetry),
      );
    }

    let prompt = basePrompt;
    let lastParseError = '';
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const invocation = await invokeInScratch(invoke, prompt, timeoutMs, scratchRoot);
      addTelemetrySample(telemetry, invocation.telemetry, attempt === 1 ? 'fix' : 'fix-retry');
      if (!invocation.ok) return refusalOutcome(invocation.refusal, finalizeTelemetry(telemetry));

      const parsed = parseModelReply(invocation.reply);
      if (!parsed.ok) {
        lastParseError = parsed.error;
        // Only an unreadable reply buys the second turn, and only one. Anything
        // the model *asserted* — an unknown file, an out-of-scope path — is
        // terminal below, because re-asking a model that asserted something
        // converts a refusal into eventual compliance.
        if (attempt < maxAttempts) {
          prompt = renderRetryPrompt(basePrompt, parsed.error);
          continue;
        }
        return refusalOutcome(
          refuse(
            'model-output-unparseable',
            `the model did not return a readable patch block in ${maxAttempts} attempt(s) ` +
              `(${parsed.error}). Escalating rather than asking again: a patch assembled from a ` +
              `reply that could not be read would be half invented, and the invented half lands ` +
              `on disk.`,
            [`last reply (${invocation.reply.length} chars):`, truncate(invocation.reply)],
          ),
          finalizeTelemetry(telemetry),
        );
      }

      return finishPatch(
        req,
        sources,
        parsed.document,
        houseStyle,
        invocation.reply.length,
        provenance,
        finalizeTelemetry(telemetry),
        skillIds,
      );
    }

    /* istanbul ignore next — the loop returns on every path; this is the type-level backstop. */
    return refusalOutcome(
      refuse('model-output-unparseable', 'the attempt budget ended', [lastParseError]),
      finalizeTelemetry(telemetry),
    );
  };
}

/**
 * Render the fix prompt, injecting skills under the remaining byte budget.
 *
 * Skills truncate first: the bare prompt (ticket + assertions + sources) is
 * rendered, then skills fill whatever is left under `MAX_PROMPT_BYTES`. If the
 * splice would still overflow, skills are dropped entirely — never the ticket.
 */
export function buildPromptWithSkills(
  req: FixRequest,
  sources: readonly SourceFile[],
  houseStyle: HouseStyle,
  skillsOpt: CursorFixProviderConfig['skills'],
): { readonly prompt: string; readonly skillIds: readonly string[] } {
  const bare = renderFixPrompt({ req, sources, houseStyle });
  const mode = resolveSkillsMode(
    typeof skillsOpt === 'object' && skillsOpt !== null ? skillsOpt.mode : skillsOpt,
  );
  if (mode === 'off') return { prompt: bare, skillIds: [] };

  const dir =
    typeof skillsOpt === 'object' && skillsOpt !== null && skillsOpt.dir !== undefined
      ? skillsOpt.dir
      : undefined;
  let catalog: SkillCatalog;
  try {
    catalog = loadSkillCatalog(dir);
  } catch {
    // A missing or broken skills dir must not crash the fixer — author without
    // skills rather than refuse the ticket.
    return { prompt: bare, skillIds: [] };
  }

  const matched = skillsForRuleKey(req.compileKey, catalog);
  if (matched.length === 0) return { prompt: bare, skillIds: [] };

  const remaining = MAX_PROMPT_BYTES - Buffer.byteLength(bare, 'utf8');
  const rendered = renderSkillsSection(matched, Math.max(0, remaining));
  if (rendered.section === '') return { prompt: bare, skillIds: [] };

  const withSkills = renderFixPrompt({
    req,
    sources,
    houseStyle,
    skillsSection: rendered.section,
  });
  if (Buffer.byteLength(withSkills, 'utf8') > MAX_PROMPT_BYTES) {
    return { prompt: bare, skillIds: [] };
  }
  return { prompt: withSkills, skillIds: rendered.includedIds };
}

/* ------------------------------------------------------------------------- *
 * The invocation, and the empty-directory check around it
 * ------------------------------------------------------------------------- */

type Invoked =
  | {
      readonly ok: true;
      readonly reply: string;
      readonly telemetry: ModelInvocationTelemetry;
    }
  | {
      readonly ok: false;
      readonly refusal: ModelRefusal;
      readonly telemetry: ModelInvocationTelemetry;
    };

/**
 * One model call, in a directory created for it and thrown away after.
 *
 * **The cwd is the enforcement, not the instruction.** ARCHITECTURE §7 puts it
 * plainly for the fix agent's tool surface: *"Principle 2 is a filesystem
 * permission, not an instruction. An agent that cannot reach the assertion file
 * does not need to be told not to edit it."* A model spawned inside the repo
 * under repair could edit it, and "it did not" would be a hope. Spawned in an
 * empty directory it has never seen, with the repository's location absent from
 * the prompt, writing anything at all is both harmless and **visible** — which
 * is why the directory is listed afterwards and a non-empty one refuses the
 * whole patch rather than warning about it.
 *
 * **The listing has three outcomes, not two:** empty, non-empty, and *absent*.
 * Missing the third made a model that removed its own cwd crash the check that
 * exists to catch it.
 */
async function invokeInScratch(
  invoke: NonNullable<CursorFixProviderConfig['invoke']>,
  prompt: string,
  timeoutMs: number,
  scratchRoot: string,
): Promise<Invoked> {
  const cwd = await mkdtemp(join(scratchRoot, SCRATCH_PREFIX));
  try {
    const result = await invoke({ prompt, cwd, timeoutMs });
    const telemetry =
      result.telemetry ??
      unavailableInvocationTelemetry('invoker did not publish telemetry');

    // Checked before the result is even looked at: a model that wrote is not
    // trusted about what it returned either.
    //
    // **A missing directory is an answer to this question, not a failure to
    // ask it.** `readdir` throws ENOENT when the model removed its own cwd, and
    // that throw escaped as "the fixer threw" — which `createFallbackFixer`
    // deliberately does not catch and the runner reports as a defect in this
    // repository. It is not: it is the same finding as a file left behind, and
    // a stronger one. Only ENOENT is converted; every other errno is an
    // environment fault that must stay a throw, because swallowing the class
    // would make one broken scratch root read as ten models misbehaving.
    let left: readonly string[];
    try {
      left = (await readdir(cwd)).sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return {
        ok: false,
        refusal: refuse(
          'model-removed-scratch',
          `the model removed its own scratch working directory. This provider produces a patch as ` +
            `DATA and only the runner writes; a model that deleted a directory may have deleted ` +
            `more than this one, so the patch is discarded unread.`,
          [`scratch directory gone: ${cwd}`],
        ),
        telemetry,
      };
    }
    if (left.length > 0) {
      return {
        ok: false,
        refusal: refuse(
          'model-wrote-to-scratch',
          `the model wrote ${left.length} entr${left.length === 1 ? 'y' : 'ies'} into its scratch ` +
            `working directory. This provider produces a patch as DATA and only the runner writes; ` +
            `a model that touched the filesystem may have touched more than this directory, so the ` +
            `patch is discarded unread.`,
          left.map((name) => `scratch entry: ${name}`),
        ),
        telemetry,
      };
    }

    if (!result.ok) return { ok: false, refusal: invokeRefusal(result), telemetry };
    return { ok: true, reply: result.reply ?? result.stdout, telemetry };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

/** Every way the process itself can fail, as a refusal with its evidence. */
function invokeRefusal(result: Extract<ModelInvokeResult, { ok: false }>): ModelRefusal {
  switch (result.kind) {
    case 'spawn-failed':
      return refuse(
        'model-unavailable',
        `the model could not be started, so this ticket was never attempted. An unavailable model ` +
          `escalates exactly like a refusal — it is not a crash, and it is not a verdict about the ` +
          `code.`,
        [result.detail],
      );
    case 'timeout':
      return refuse(
        'model-timeout',
        `the model did not answer within ${result.timeoutMs} ms and was killed ` +
          `(${result.killedWith}). Nothing was written and nothing about the fix was measured.`,
        [
          `stdout so far (${result.stdout.length} chars): ${truncate(result.stdout)}`,
          `stderr: ${truncate(result.stderr) || '(empty)'}`,
        ],
      );
    case 'cancelled':
      return refuse(
        'model-nonzero-exit',
        `the model invocation was cancelled by the caller and its process group was killed ` +
          `(${result.killedWith}). Nothing about the fix was measured.`,
        [
          `stdout so far (${result.stdout.length} chars): ${truncate(result.stdout)}`,
          `stderr: ${truncate(result.stderr) || '(empty)'}`,
        ],
      );
    case 'nonzero-exit':
      return refuse(
        'model-nonzero-exit',
        `the model exited ${result.code ?? 'null'}${result.signal ? ` on ${result.signal}` : ''}. ` +
          `Its own error output is the evidence below; a non-zero exit is never read as "no fix is ` +
          `needed".`,
        [`stderr: ${truncate(result.stderr) || '(empty)'}`, `stdout: ${truncate(result.stdout) || '(empty)'}`],
      );
    case 'output-unwrappable':
      // **Named at the harness, on purpose.** The model exited 0 and may have
      // answered perfectly; this code could not open the wrapper around the
      // answer. Rendering it as `model-output-unparseable` sent a triager to
      // re-read a reply that was never reached.
      return refuse(
        'harness-output-unwrappable',
        `the provider exited 0 and THIS HARNESS could not unwrap its output envelope, so the ` +
          `model's reply was never read. Nothing here is a statement about the model or about the ` +
          `ticket: fix the unwrapping (or the requested --output-format) and run it again.`,
        [result.detail, `stdout: ${truncate(result.stdout) || '(empty)'}`],
      );
  }
}

/* ------------------------------------------------------------------------- *
 * From a parsed reply to a patch the runner can carry
 * ------------------------------------------------------------------------- */

function finishPatch(
  req: FixRequest,
  sources: readonly SourceFile[],
  document: ModelPatchDocument,
  houseStyle: HouseStyle,
  replyLength: number,
  provenance: PatchProvenance,
  telemetry: AttemptTelemetry,
  skillIds: readonly string[] = [],
): ModelFixOutcome {
  // The model's own decline. Its reason is the escalation's reason: nothing is
  // gained by paraphrasing it, and a refusal with its author's words is what a
  // triager can act on.
  if (document.files.length === 0) {
    return refusalOutcome(
      refuse(
        'patch-empty',
        `the model declined to patch this ticket. Its stated reason follows; the baseline is ` +
          `reproduced and the ticket goes to a human with it.`,
        document.changes.map((c) => `model: ${c}`),
      ),
      telemetry,
    );
  }

  const byPath = new Map(sources.map((f) => [f.path, f]));
  const unknown = document.files.filter((f) => !byPath.has(f.path));
  if (unknown.length > 0) {
    return refusalOutcome(
      refuse(
        'patch-unknown-file',
        `the patch names ${unknown.length} file(s) that were not in scope. This provider rewrites ` +
          `files it was given; it cannot create, rename or delete one, and the applier verifies ` +
          `each file still holds the bytes that were read — a file it never read has no such bytes.`,
        [
          ...unknown.map((f) => `not in scope: ${f.path}`),
          `in scope: ${sources.map((f) => f.path).join(', ')}`,
        ],
      ),
      telemetry,
    );
  }

  // EOL first, then the diff. Re-punctuating after the diff would count every
  // line of a CRLF file as changed and exhaust `maxLinesChanged` on punctuation.
  //
  // `reconcileEol`, never a whole-file re-punctuation: it keeps the original
  // bytes of every line the model did not change, so the only lines that can
  // differ on disk are the lines `buildPatch` is about to count. Re-punctuating
  // the whole file instead moved every minority-EOL line of a mixed-EOL file
  // *invisibly* — `diffLines` splits on `/\r?\n/` and cannot see an EOL-only
  // change — which is how round 15 measured a 2002-line git diff reported as 2.
  const edits = document.files.map((file) => {
    const source = byPath.get(file.path) as SourceFile;
    return {
      path: file.path,
      before: source.text,
      after: reconcileEol(source.text, file.content, detectEol(source.text)),
    };
  });

  const built = buildPatch({
    // `Patch.codemod` names the transform that produced it; for this provider
    // that is the model, spelled the same as `Patch.provenance` so the two can
    // never disagree. Sharing the codemod package's patch shape is deliberate:
    // its applier, its reverter and its staleness check then work on a
    // model-authored patch with no second write path anywhere in the system.
    codemod: provenance,
    specId: req.spec.specId,
    edits,
    changes: [...document.changes],
    houseStyle,
    notes: [
      `authored by ${provenance} from a ${replyLength}-character reply; the change list is ` +
        `the model's own account of what it did, and only the file diff below is verified`,
      'no attribute-level record exists for a model-authored patch, so the test-hook scan cannot ' +
        'run over it — this patch reports "not checked", never "nothing found"',
    ],
  });
  if (!built.ok) {
    // `buildPatch` drops byte-identical and whitespace-only edits, and refuses
    // when nothing semantic remains. Name the actual cause: collapsing
    // whitespace corruption into `patch-no-change` told a triager the model
    // produced no fix when it produced inert noise that must not reach PR-READY.
    const cause: ModelRefusalCause =
      built.kind === 'whitespace-only' ? 'patch-whitespace-only' : 'patch-no-change';
    const lead =
      cause === 'patch-whitespace-only'
        ? `the model returned a patch whose every textual difference was whitespace-only, so there is no fix. `
        : `the model returned file contents byte-identical to the source, so there is no patch. `;
    return refusalOutcome(
      refuse(
        cause,
        `${lead}Reported as a refusal rather than an empty success: ${built.reason}`,
        [...built.evidence, ...document.changes.map((c) => `claimed: ${c}`)],
      ),
      telemetry,
    );
  }

  const files: PatchFile[] = built.patch.files.map((f) => ({ path: f.path, linesChanged: f.linesChanged }));
  const scope = checkScope(req.spec.scope, files);
  if (!scope.ok) {
    return refusalOutcome(
      refuse(
        'patch-out-of-scope',
        `the patch leaves the spec's write boundary and is discarded unwritten. Step 8 would ` +
          `refuse it too; refusing here as well is deliberate — the boundary is the one check that ` +
          `must not depend on a single caller remembering to run it.`,
        [...scope.reasons, ...files.map((f) => `${f.path}: ${f.linesChanged} line(s) changed`)],
      ),
      telemetry,
    );
  }

  // Skill ids ride provenance (`docs/learning.md` §4) so efficacy is auditable
  // per PR. The base stamp is the *resolved* provider (D1), not a literal — so
  // the two facts compose: which model authored it, and which skills it was
  // shown. `withSkillIds` is a no-op when no skill reached the prompt, which is
  // what keeps every pre-skills provenance assertion byte-identical.
  const patch: Patch = { ...built.patch, provenance: withSkillIds(provenance, skillIds) };
  return { ok: true, patch, telemetry };
}

/** Enough of a reply to diagnose it, bounded so an escalation stays readable. */
const EVIDENCE_LIMIT = 2_000;

function truncate(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= EVIDENCE_LIMIT
    ? trimmed
    : `${trimmed.slice(0, EVIDENCE_LIMIT)}… [${trimmed.length - EVIDENCE_LIMIT} more chars]`;
}
