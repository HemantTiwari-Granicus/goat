/**
 * `@wcag-bot/fix-agent` — the model-authored fix path, as a second provider
 * behind the runner's step-7 seam.
 *
 * ```
 *  step 7   deps.fix ──▶ codemod ──refuses──▶ cursor-agent ──▶ patch (data)
 *  step 8   checkScope, then the ONE applier
 *  steps 9-12  verify · vacuity · G5 · outcome     ← unchanged, and unaware
 * ```
 *
 * Read `types.ts` first: the provider never writes, a missing requirement is
 * never defaulted, and an unavailable model is a refusal rather than a crash.
 *
 * The loadable module for `wcag run --fixer` is a separate entry point,
 * `@wcag-bot/fix-agent/fallback`, so importing the library does not construct a
 * provider or read the environment.
 */
export * from './types.js';
export {
  sourcesFromHint,
  fixedSources,
  readSources,
  detectEol,
  reconcileEol,
  type ReadSourcesResult,
} from './sources.js';
export {
  renderFixPrompt,
  renderRetryPrompt,
  stableJson,
  ticketFence,
  OUTPUT_CONTRACT,
  PATCH_FENCE,
  TICKET_FENCE_TOKEN,
  type PromptInput,
} from './prompt.js';
export {
  parseModelReply,
  type ModelPatchDocument,
  type ModelPatchFile,
  type ParseResult,
} from './parse.js';
export { createCursorInvoker, resolveCursorBinary, CURSOR_ARGS, type SpawnOptions } from './cursor.js';
export {
  CODEX_BIN_ENV,
  CODEX_MODEL_ENV,
  CODEX_READ_ONLY_SANDBOX_ARGS,
  DEFAULT_CODEX_BIN,
  createCodexInvoker,
  createCodexWriteInvoker,
  observeCodexStdout,
  resolveCodexBinary,
  resolveCodexModel,
  type CodexSpawnOptions,
  type CodexWriteSpawnOptions,
} from './codex.js';
export {
  CLAUDE_BASE_ARGS,
  CLAUDE_BIN_ENV,
  CLAUDE_MODEL_ENV,
  CLAUDE_MODEL_LADDER,
  CLAUDE_PERMISSION_MODES,
  CLAUDE_WRITE_BASE_ARGS,
  DEFAULT_CLAUDE_BIN,
  DEFAULT_CLAUDE_MODEL,
  createClaudeInvoker,
  createClaudeWriteInvoker,
  nextModelUp,
  observeClaudeStdout,
  resolveClaudeBinary,
  resolveClaudeModel,
  resolveWritePermissionMode,
  type ClaudeModel,
  type ClaudePermissionMode,
  type ClaudeSpawnOptions,
  type ClaudeWriteSpawnOptions,
  type WriteEnabledModelInvocation,
  type WriteEnabledModelInvoker,
} from './claude.js';
export {
  createSpawnInvoker,
  type ObservedOutput,
  type SpawnInvokerSpec,
  type SpawnStdin,
} from './spawn-invoker.js';
export {
  createCursorFixProvider,
  buildPromptWithSkills,
  renderRefusal,
  SCRATCH_PREFIX,
  type ModelFixOutcome,
} from './provider.js';
export { createFallbackFixer, stampCodemodProvenance, type FallbackNames } from './fallback.js';
export {
  classifyAbstentionReason,
  gradeAbstention,
  parseReport,
  planProbes,
  probeOutcome,
  type AbstentionClaim,
  type AbstentionStatus,
  type AbstentionVerdict,
  type ClaimKind,
  type ParsedReport,
  type PlanProbesInput,
  type Probe,
  type ProbeOutcome,
  type ProbePlan,
  type ProbeResult,
} from './abstention.js';
export {
  nextInstructions,
  renderFixBrief,
  REPORT_CLOSE,
  REPORT_OPEN,
  type AcceptedKey,
  type FixBriefInput,
  type GateVerdict,
  type HygieneAccess,
  type OracleAccess,
  type RoundHistory,
  type TicketProse,
} from './fix-brief.js';
export {
  classifyLive,
  CLASSIFY_SCRATCH_PREFIX,
  invokeInEmptyScratch,
  type LiveClassifyConfig,
  type LiveClassifyInput,
  type LiveClassifyResult,
} from './classify.js';
export {
  captureProviderIdentity,
  formatProviderIdentity,
  PROVIDER_VERSION_TIMEOUT_MS,
  type CaptureIdentityOptions,
  type ProviderIdentity,
} from './provider-identity.js';
export {
  selectProvider,
  resolveInvoker,
  checkProviderReadiness,
  describeProvider,
  PROVIDERS,
  PROVIDER_ENV,
  DEFAULT_PROVIDER_ID,
  type ProviderId,
  type ProviderDescriptor,
  type ProviderSelection,
  type ProviderSource,
  type ProviderUnavailableKind,
  type InvokerResolution,
  type ResolveInvokerOptions,
  type ProviderReadiness,
  type ProviderReadinessOptions,
  type ProviderReadinessVerdict,
} from './provider-select.js';
export {
  probeProviderCapabilities,
  preflightProviderProbe,
  buildProviderProbePrompt,
  hasReadOnlyConfiguration,
  isModeAskPresent,
  providerProbeRequested,
  allowUnknownProbe,
  PROVIDER_PROBE_SCRATCH_PREFIX,
  PROBE_WRITE_MARKER,
  PROBE_SHELL_MARKER,
  DEFAULT_PROBE_TIMEOUT_MS,
  PROVIDER_PROBE_ENV,
  PROVIDER_PROBE_ALLOW_UNKNOWN_ENV,
  type ProviderProbeConfig,
  type ProviderProbeResult,
  type ProviderProbeVerdict,
} from './provider-probe.js';
