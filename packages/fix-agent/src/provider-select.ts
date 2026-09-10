/**
 * **Which provider, chosen where, and is it actually there.**
 *
 * This is the selection layer, and it is deliberately the *only* one. Before it,
 * three call sites each answered "which provider" independently and identically
 * — `provider.ts`, `classify.ts` and `provider-probe.ts` all wrote
 * `config.invoke ?? createCursorInvoker({ binary })` over their own
 * `resolveCursorBinary(...)`. Three copies of one decision is three places to
 * change when the second vendor arrives, and three chances for `wcag
 * provider-probe` to report on a different provider than the one the fix path
 * would have used. That divergence is the specific failure this file exists to
 * make impossible.
 *
 * It does **not** replace the seam that already existed. `ModelInvoker`
 * (`types.ts`) is the seam — a function from `{prompt, cwd, timeoutMs}` to a
 * result — and `createCursorInvoker` is one implementation of it. Everything
 * here sits *above* that: naming the implementations, picking one, and saying
 * whether the pick is usable. A second vendor supplies a `ModelInvoker` and an
 * entry in `PROVIDERS`; nothing else in the package changes.
 *
 * ## Three separate questions, kept separate
 *
 * The package now answers provider questions at three depths, cheapest first,
 * and each one states what it did *not* establish:
 *
 * | depth        | asks                                   | costs        | lives in              |
 * |--------------|----------------------------------------|--------------|-----------------------|
 * | selection    | which provider is configured?          | nothing      | this file             |
 * | identity     | is its binary there, and what is it?   | `--version`  | this file + identity  |
 * | capability   | is it actually read-only?              | a model call | `provider-probe.ts`   |
 *
 * Collapsing them would recreate the exact hazard `provider-probe.ts` was
 * written to prevent. A binary that answers `--version` proves nothing about
 * credentials, network, or whether the vendor honours `--mode ask`; saying
 * "reachable" on that evidence would be the fake pass this repository refuses.
 * So `checkProviderReadiness` reports `verified` and `notVerified` as two
 * explicit lists, and `notVerified` is never empty.
 *
 * ## A named-but-unbuilt provider FAILS. It never falls back.
 *
 * `WCAG_BOT_PROVIDER=bedrock` does not quietly run `cursor-agent`. It returns
 * `{ok: false, kind: 'not-implemented'}` naming what an implementation would
 * have to supply, and every caller turns that into a refusal or a non-zero exit.
 * Silently substituting a different model for the one an operator asked for
 * would make every downstream measurement — provenance, calibration, the
 * identity captured on each patch — a statement about the wrong thing.
 *
 * A misspelled provider (`bedrok`) is a *different* answer from an unbuilt one
 * (`bedrock`), because the fix is different: one is a typo, the other is a
 * feature that does not exist yet. Both fail; neither guesses.
 */
import {
  CLAUDE_BIN_ENV,
  CLAUDE_MODEL_ENV,
  createClaudeInvoker,
  resolveClaudeBinary,
  resolveClaudeModel,
} from './claude.js';
import { createCursorInvoker, resolveCursorBinary } from './cursor.js';
import {
  CODEX_BIN_ENV,
  CODEX_MODEL_ENV,
  createCodexInvoker,
  resolveCodexBinary,
  resolveCodexModel,
} from './codex.js';
import {
  captureProviderIdentity,
  formatProviderIdentity,
  type ProviderIdentity,
} from './provider-identity.js';
import { CURSOR_BIN_ENV, type ModelInvoker } from './types.js';

/** Env: which provider to use. Unset means `DEFAULT_PROVIDER_ID`. */
export const PROVIDER_ENV = 'WCAG_BOT_PROVIDER';

/**
 * The provider namespace. Closed, and it names the unbuilt members on purpose.
 *
 * An id that is in this list but `status: 'planned'` gets a typed
 * "not implemented, here is the interface" answer. An id that is *not* in the
 * list gets "unknown provider, here are the ones that exist". Those are
 * different mistakes with different fixes, so they are different answers.
 */
export type ProviderId = 'cursor-agent' | 'claude-code' | 'codex-cli' | 'bedrock' | 'anthropic-api';

export const DEFAULT_PROVIDER_ID: ProviderId = 'cursor-agent';

export interface ProviderDescriptor {
  readonly id: ProviderId;
  /** `built` = there is a `ModelInvoker` behind it here. `planned` = there is not. */
  readonly status: 'built' | 'planned';
  readonly summary: string;
  /**
   * What an implementation must supply, named exactly enough to be actionable.
   * For a `built` provider these are the host's obligations (install the
   * binary); for a `planned` one they are the implementer's.
   */
  readonly requires: readonly string[];
}

/**
 * Every provider the seam knows about.
 *
 * The `requires` list for a planned provider is the answer to "what would a
 * Bedrock implementation have to supply" — kept here rather than in prose so it
 * is printed by `wcag provider` at the moment someone asks, instead of living in
 * a document they have not opened.
 */
export const PROVIDERS: readonly ProviderDescriptor[] = [
  {
    id: 'cursor-agent',
    status: 'built',
    summary:
      "Cursor's CLI, spawned headless with `--mode ask`. Holds the credential itself; this " +
      'repository stores none.',
    requires: [
      `the \`cursor-agent\` binary on PATH (or ${CURSOR_BIN_ENV} naming it)`,
      'a Cursor login already established on this host',
    ],
  },
  {
    id: 'claude-code',
    status: 'built',
    summary:
      "Anthropic's Claude Code CLI, spawned headless with `--print --tools \"\"` — no tools at " +
      'all, so the seat produces data and cannot write. Holds the credential itself (an OAuth ' +
      'login on the host); this repository stores none. The only provider whose envelope ' +
      'reports USD as well as tokens.',
    requires: [
      `the \`claude\` binary on PATH (or ${CLAUDE_BIN_ENV} naming it)`,
      'a Claude Code login already established on this host (`claude /login`)',
      `a model id, stated explicitly — ${CLAUDE_MODEL_ENV} or the caller. There is no host default.`,
    ],
  },
  {
    id: 'codex-cli',
    status: 'built',
    summary:
      "OpenAI's Codex CLI, spawned with `codex exec --json` and an explicit sandbox. " +
      'Saved CLI authentication stays with Codex; this repository reads no credential.',
    requires: [
      `the \`codex\` binary on PATH (or ${CODEX_BIN_ENV} naming it)`,
      'a Codex CLI login already established on this host (`codex login status`)',
      `a model id, stated explicitly — ${CODEX_MODEL_ENV} or the caller. There is no bot default.`,
    ],
  },
  {
    id: 'bedrock',
    status: 'planned',
    summary: 'AWS Bedrock via the AWS SDK. Not implemented in this build.',
    requires: [
      'a `ModelInvoker` — `(invocation: {prompt, cwd, timeoutMs}) => Promise<ModelInvokeResult>`',
      'a model id and an AWS region',
      'AWS credentials resolved by the host (never read or stored by this repository)',
      'a mapping from transport failures onto `spawn-failed` / `timeout` / `nonzero-exit`',
      'a read-only tool surface, or none at all, so the capability probe can still PASS',
    ],
  },
  {
    id: 'anthropic-api',
    status: 'planned',
    summary: 'The Anthropic Messages API with a direct key. Not implemented in this build.',
    requires: [
      'a `ModelInvoker` — `(invocation: {prompt, cwd, timeoutMs}) => Promise<ModelInvokeResult>`',
      'a model id',
      'an API key supplied by the host environment (never read or stored by this repository)',
      'a mapping from transport failures onto `spawn-failed` / `timeout` / `nonzero-exit`',
      'a read-only tool surface, or none at all, so the capability probe can still PASS',
    ],
  },
];

export function describeProvider(id: string): ProviderDescriptor | null {
  return PROVIDERS.find((p) => p.id === id) ?? null;
}

/* ------------------------------------------------------------------------- *
 * selection — pure, no I/O, never throws
 * ------------------------------------------------------------------------- */

/** Where the choice came from. Reported, because "why is it using that?" is the question. */
export type ProviderSource = 'default' | 'env';

export interface ProviderSelection {
  /** As configured, verbatim — including a value that is not a known id. */
  readonly id: string;
  readonly source: ProviderSource;
  /** `null` when `id` is outside the namespace. */
  readonly descriptor: ProviderDescriptor | null;
}

/**
 * Read the configured provider. Pure: no spawn, no filesystem, no throw.
 *
 * An empty or whitespace-only env value is treated as unset rather than as an
 * unknown provider named "". `WCAG_BOT_PROVIDER=` in a sourced shell profile is
 * far more likely to mean "I cleared this" than "use the empty provider".
 */
export function selectProvider(env: NodeJS.ProcessEnv = process.env): ProviderSelection {
  const raw = env[PROVIDER_ENV]?.trim();
  if (raw === undefined || raw === '') {
    return {
      id: DEFAULT_PROVIDER_ID,
      source: 'default',
      descriptor: describeProvider(DEFAULT_PROVIDER_ID),
    };
  }
  return { id: raw, source: 'env', descriptor: describeProvider(raw) };
}

/* ------------------------------------------------------------------------- *
 * resolution — selection to an actual ModelInvoker
 * ------------------------------------------------------------------------- */

export type ProviderUnavailableKind =
  /** The id is not in `PROVIDERS` at all — a typo, or a provider that was never planned. */
  | 'unknown-provider'
  /** The id is known and deliberately unbuilt. Naming it is not the same as having it. */
  | 'not-implemented'
  /** The adapter exists but a required explicit setting, such as model id, is absent. */
  | 'provider-misconfigured';

export type InvokerResolution =
  | {
      readonly ok: true;
      readonly id: ProviderId;
      readonly source: ProviderSource;
      readonly invoke: ModelInvoker;
      /** The binary the invoker will spawn. Empty for a provider that spawns nothing. */
      readonly binary: string;
    }
  | {
      readonly ok: false;
      readonly kind: ProviderUnavailableKind;
      readonly id: string;
      readonly source: ProviderSource;
      /** One paragraph a human can act on without reading this file. */
      readonly reason: string;
      /** What was missing, itemised. Never empty. */
      readonly missing: readonly string[];
    };

export interface ResolveInvokerOptions {
  readonly env?: NodeJS.ProcessEnv;
  /** Override the binary name for a binary-backed provider. */
  readonly binary?: string;
  /** Explicit model override for providers that require one. */
  readonly model?: string;
  readonly selection?: ProviderSelection;
}

/**
 * Selection → a `ModelInvoker`, or a typed statement of why not.
 *
 * Never falls back to another provider, and never throws: a caller that asked
 * for Bedrock gets "Bedrock is not built", not `cursor-agent`'s output under
 * Bedrock's name.
 */
export function resolveInvoker(options: ResolveInvokerOptions = {}): InvokerResolution {
  const env = options.env ?? process.env;
  const selection = options.selection ?? selectProvider(env);
  const { id, source, descriptor } = selection;

  if (descriptor === null) {
    return {
      ok: false,
      kind: 'unknown-provider',
      id,
      source,
      reason:
        `${PROVIDER_ENV}=${JSON.stringify(id)} names no provider this build knows about. ` +
        `Nothing was attempted — substituting a different model for the one that was asked ` +
        `for would make the provenance stamped on every patch a statement about the wrong ` +
        `provider.`,
      missing: [`a provider named ${JSON.stringify(id)}`, `known providers: ${knownIds()}`],
    };
  }

  if (descriptor.status === 'planned') {
    return {
      ok: false,
      kind: 'not-implemented',
      id,
      source,
      reason:
        `provider ${JSON.stringify(id)} is a known name with no implementation in this build ` +
        `(${descriptor.summary}). Nothing was attempted, and it did not silently fall back to ` +
        `${DEFAULT_PROVIDER_ID}. What an implementation must supply is listed below.`,
      missing: [...descriptor.requires],
    };
  }

  // The switch the comment above used to promise. It is still the only place in
  // the package that learns about a provider: everything else takes a
  // `ModelInvoker` and cannot tell which vendor produced it.
  //
  // The switch is exhaustive over the built ids rather than falling through to
  // a default arm. A default would hand the next 'built' provider
  // cursor-agent's invoker under its own name — the exact substitution this
  // file exists to prevent, arriving quietly as a one-line PROVIDERS edit.
  switch (descriptor.id) {
    case 'codex-cli': {
      const binary = resolveCodexBinary(options.binary, env);
      const model = resolveCodexModel(options.model, env);
      if (model === null) {
        return {
          ok: false,
          kind: 'provider-misconfigured',
          id: descriptor.id,
          source,
          reason:
            `provider ${JSON.stringify(descriptor.id)} is built, but no model was stated. ` +
            `Set ${CODEX_MODEL_ENV} (or pass a model through the caller); the Codex host default ` +
            'is not used for a named calibration run.',
          missing: [`a non-empty ${CODEX_MODEL_ENV}`],
        };
      }
      return {
        ok: true,
        id: descriptor.id,
        source,
        invoke: createCodexInvoker({ binary, model, env }),
        binary,
      };
    }
    case 'claude-code': {
      const binary = resolveClaudeBinary(options.binary, env);
      return {
        ok: true,
        id: descriptor.id,
        source,
        invoke: createClaudeInvoker({ binary, model: resolveClaudeModel(undefined, env), env }),
        binary,
      };
    }
    case 'cursor-agent': {
      const binary = resolveCursorBinary(options.binary, env);
      return {
        ok: true,
        id: descriptor.id,
        source,
        invoke: createCursorInvoker({ binary, env }),
        binary,
      };
    }
    default: {
      // Unreachable while every 'built' id has an arm above. Written as a typed
      // refusal rather than a throw so that adding a 'built' provider and
      // forgetting its arm fails as a named, actionable answer instead of an
      // exception in the middle of a ticket run.
      return {
        ok: false,
        kind: 'not-implemented',
        id,
        source,
        reason:
          `provider ${JSON.stringify(id)} is marked \`built\` in PROVIDERS but resolveInvoker ` +
          `has no arm for it. That is a defect in this file, not a missing install, and it did ` +
          `not fall back to ${DEFAULT_PROVIDER_ID}.`,
        missing: [`a \`case '${id}'\` arm in resolveInvoker`],
      };
    }
  }
}

function knownIds(): string {
  return PROVIDERS.map((p) => `${p.id} (${p.status})`).join(', ');
}

/* ------------------------------------------------------------------------- *
 * readiness — the cheap check, and what it refuses to claim
 * ------------------------------------------------------------------------- */

/**
 * Same three-valued vocabulary as the capability probe and the oracle, because
 * it is the same distinction: `unknown` is "I could not look", and it is never
 * folded into `pass`.
 */
export type ProviderReadinessVerdict = 'pass' | 'fail' | 'unknown';

export interface ProviderReadiness {
  readonly verdict: ProviderReadinessVerdict;
  readonly id: string;
  readonly source: ProviderSource;
  /** `WCAG_BOT_PROVIDER`, so the report names the knob rather than describing it. */
  readonly envVar: string;
  readonly reason: string;
  /** `null` when the provider spawns no binary, or resolution failed before identity. */
  readonly identity: ProviderIdentity | null;
  readonly identityString: string;
  /** What this check actually established. */
  readonly verified: readonly string[];
  /** What it did **not** — never empty, by construction. */
  readonly notVerified: readonly string[];
  readonly evidence: readonly string[];
}

export interface ProviderReadinessOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly binary?: string;
  readonly selection?: ProviderSelection;
  /** Injected so a test never spawns `--version`. */
  readonly identity?: ProviderIdentity;
  readonly versionTimeoutMs?: number;
}

/**
 * "Which provider are you about to use, and is it actually there?" — answered
 * without spending a model call.
 *
 * The verdicts:
 *
 * - **pass**  — the provider is selected, built, its binary resolved to a real
 *   path, and that binary answered `--version`.
 * - **fail**  — a definite negative a human must fix: unknown id, unbuilt id, or
 *   a binary that is not on PATH. None of these is "I could not look".
 * - **unknown** — the binary exists but would not identify itself (timeout, or a
 *   non-zero `--version`). Something is there and it is not answering; that is
 *   not a pass.
 *
 * **What a `pass` does not mean.** It says nothing about credentials, network
 * reachability, or whether the vendor still honours `--mode ask`. Those need a
 * real model call and are `provider-probe`'s job. `notVerified` carries that
 * list into every result so the limit travels with the answer.
 */
export async function checkProviderReadiness(
  options: ProviderReadinessOptions = {},
): Promise<ProviderReadiness> {
  const env = options.env ?? process.env;
  const selection = options.selection ?? selectProvider(env);
  const resolution = resolveInvoker({
    env,
    selection,
    ...(options.binary === undefined ? {} : { binary: options.binary }),
  });

  const notVerifiedAlways = [
    'credentials — no model call was made, so nothing here proves the provider is logged in',
    'network reachability to the model service',
    'the read-only guarantee held in practice (cursor-agent `--mode ask`, claude-code ' +
      '`--tools ""`, codex-cli `--sandbox read-only`) — run `wcag provider-probe`',
  ];

  if (!resolution.ok) {
    return {
      verdict: 'fail',
      id: selection.id,
      source: selection.source,
      envVar: PROVIDER_ENV,
      reason: resolution.reason,
      identity: null,
      identityString: `${selection.id}@unresolved (no implementation selected)`,
      verified: [`the configured provider id is ${JSON.stringify(selection.id)}`],
      notVerified: [
        'everything else — resolution failed before any provider was contacted',
        ...notVerifiedAlways,
      ],
      evidence: [`${resolution.kind}`, ...resolution.missing.map((m) => `missing: ${m}`)],
    };
  }

  const identity =
    options.identity ??
    (await captureProviderIdentity({
      binary: resolution.binary,
      env,
      ...(options.versionTimeoutMs === undefined
        ? {}
        : { versionTimeoutMs: options.versionTimeoutMs }),
    }));
  const identityString = formatProviderIdentity(identity);

  const base = {
    id: resolution.id,
    source: resolution.source,
    envVar: PROVIDER_ENV,
    identity,
    identityString,
  } as const;

  if (identity.absolutePath === null) {
    return {
      ...base,
      verdict: 'fail',
      reason:
        `provider ${resolution.id} is selected but its binary ${JSON.stringify(resolution.binary)} ` +
        `is not on PATH. A run would reach the model step and refuse there, one ticket at a ` +
        `time; refusing here instead is the whole point of asking first.`,
      verified: [
        `the configured provider is ${resolution.id} (from ${sourceWord(resolution.source)})`,
        'it is a built provider in this package',
      ],
      notVerified: [
        'that the binary exists anywhere on this host',
        ...notVerifiedAlways,
      ],
      evidence: [
        `identity: ${identityString}`,
        `binary: ${resolution.binary}`,
        `fix: install it, or set ${binaryEnvFor(resolution.id)} to the name this host uses`,
      ],
    };
  }

  if (identity.version === null) {
    return {
      ...base,
      verdict: 'unknown',
      reason:
        `provider ${resolution.id} resolved to ${identity.absolutePath}, but that binary did not ` +
        `answer \`--version\`. Something is installed and it is not identifying itself — ` +
        `reported as UNKNOWN rather than PASS, because a provider whose version cannot be read ` +
        `is also a provider whose behaviour change cannot later be attributed to it.`,
      verified: [
        `the configured provider is ${resolution.id} (from ${sourceWord(resolution.source)})`,
        `a binary exists at ${identity.absolutePath}`,
      ],
      notVerified: ['that the binary runs, or which version it is', ...notVerifiedAlways],
      evidence: [`identity: ${identityString}`, '`--version` produced no readable line'],
    };
  }

  return {
    ...base,
    verdict: 'pass',
    reason:
      `provider ${resolution.id} is selected (from ${sourceWord(resolution.source)}) and its ` +
      `binary identified itself. This is the cheap check: it did not call the model, so it ` +
      `proves the tool is installed and nothing about credentials or the read-only guarantee.`,
    verified: [
      `the configured provider is ${resolution.id} (from ${sourceWord(resolution.source)})`,
      `the binary resolves to ${identity.absolutePath}`,
      `it reports version ${identity.version}`,
    ],
    notVerified: notVerifiedAlways,
    evidence: [`identity: ${identityString}`],
  };
}

function binaryEnvFor(id: ProviderId): string {
  if (id === 'claude-code') return CLAUDE_BIN_ENV;
  if (id === 'codex-cli') return CODEX_BIN_ENV;
  return CURSOR_BIN_ENV;
}

function sourceWord(source: ProviderSource): string {
  return source === 'env' ? `${PROVIDER_ENV}` : 'the built-in default';
}
