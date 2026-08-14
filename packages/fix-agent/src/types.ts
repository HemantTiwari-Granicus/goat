/**
 * `@wcag-bot/fix-agent` — the vocabulary of the model-authored fix path.
 *
 * The whole package is one idea: **a second fix *provider* behind the runner's
 * existing step-7 seam, not a second pipeline.** `deps.fix` is already injected,
 * already returns a patch as data, and steps 8–12 already refuse a patch that
 * leaves the write boundary, does not verify, passes vacuously or regresses the
 * rest of the page. None of that cares who wrote the patch — which is precisely
 * why the expensive half of "let a model fix it safely" was finished before any
 * model was attached.
 *
 * Three properties this file exists to fix in the types rather than in prose:
 *
 * 1. **The provider never writes.** It produces a `Patch`; the runner writes.
 *    The model is spawned with its cwd set to a freshly created empty directory
 *    it has no reason to be in, and that directory is asserted empty afterwards
 *    — a model that wrote something is a refusal with the file list as evidence,
 *    not a warning.
 * 2. **A missing requirement is never defaulted.** `sources` has no default: the
 *    provider cannot invent which repository it is patching. Timeouts, the
 *    attempt budget and the binary name *do* have defaults, and they are
 *    exported constants with their values in the doc comment — the distinction
 *    HANDOFF §5 draws between a documented default and a default that silently
 *    masks a missing answer.
 * 3. **An unavailable model is a refusal, not a crash.** A timeout, a non-zero
 *    exit or a binary that is not installed all escalate the ticket exactly as a
 *    codemod refusal does. The one thing that must never happen is a ticket
 *    silently not being attempted.
 */
import type { FixRequest } from '@wcag-bot/runner';

/** A source file as read from disk. `path` is repo-relative, POSIX separators. */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/**
 * Which repository, and which files inside it the model may read and rewrite.
 *
 * The same two facts `@wcag-bot/codemod`'s `CodemodFixHint` carries, read from
 * the same place — `FixRequest.hint` — because the runner deliberately models
 * neither (*"passed to the `Fixer` untouched; the runner never reads it"*).
 * Inventing a second way to find the checkout would be a second answer to a
 * question the codemod side already answers.
 */
export interface FixSources {
  /** Absolute path to the checked-out repository under repair. */
  readonly repoRoot: string;
  /** Repo-relative files the model may read and rewrite. Never empty. */
  readonly files: readonly string[];
}

export type SourceResolution =
  | { readonly ok: true; readonly sources: FixSources }
  | { readonly ok: false; readonly reason: string };

/** Per-request, because the eval stages a fresh repo per ticket. */
export type SourceResolver = (req: FixRequest) => Promise<SourceResolution> | SourceResolution;

/* ------------------------------------------------------------------------- *
 * The model invocation — the only thing in this package that leaves the process
 * ------------------------------------------------------------------------- */

export interface ModelInvocation {
  /** Everything the model gets. Rendered deterministically from the request. */
  readonly prompt: string;
  /**
   * A freshly created **empty** directory, created by the caller and asserted
   * empty afterwards. The model has no business writing anything; giving it a
   * cwd inside the repository under repair would make "it did not write" a
   * promise rather than a check.
   */
  readonly cwd: string;
  readonly timeoutMs: number;
}

export type ModelInvokeResult =
  | { readonly ok: true; readonly stdout: string; readonly stderr: string }
  /** The binary could not be started — not installed, not executable, wrong name. */
  | { readonly ok: false; readonly kind: 'spawn-failed'; readonly detail: string }
  /** It ran past the budget and was killed. `stderr` is whatever it had said by then. */
  | {
      readonly ok: false;
      readonly kind: 'timeout';
      readonly timeoutMs: number;
      readonly stdout: string;
      readonly stderr: string;
      /** Whether SIGTERM was enough, or SIGKILL had to follow. */
      readonly killedWith: 'SIGTERM' | 'SIGKILL';
    }
  | {
      readonly ok: false;
      readonly kind: 'nonzero-exit';
      readonly code: number | null;
      readonly signal: string | null;
      readonly stdout: string;
      readonly stderr: string;
    };

/**
 * The seam every test injects. A real invocation spawns Cursor's CLI; a test
 * hands back a canned reply, or writes into `cwd` to prove the emptiness check
 * is real.
 */
export type ModelInvoker = (invocation: ModelInvocation) => Promise<ModelInvokeResult>;

/* ------------------------------------------------------------------------- *
 * Refusals
 * ------------------------------------------------------------------------- */

/**
 * Why the model path declined. **Typed, and every one carries evidence** — the
 * runner's contract flattens a refusal to one string, so these are rendered into
 * it with the cause in brackets, the way `@wcag-bot/codemod`'s runner adapter
 * renders its `RefusalKind`. A triager routes on the bracketed cause.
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
  | 'model-timeout'
  | 'model-nonzero-exit'
  /** The reply did not parse, after the one retry the budget allows. */
  | 'model-output-unparseable'
  /** The scratch cwd was not empty afterwards: the model wrote something. */
  | 'model-wrote-to-scratch'
  /**
   * The scratch cwd was **gone** afterwards: the model removed it.
   *
   * The same family as `model-wrote-to-scratch` and for a stronger reason —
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
  /** The patch left the spec's write boundary — refused before anything is written. */
  | 'patch-out-of-scope';

export interface ModelRefusal {
  readonly cause: ModelRefusalCause;
  /** One paragraph a triager can act on without reading this code. */
  readonly reason: string;
  /** Concrete pointers: the raw reply, the offending paths, the captured stderr. */
  readonly evidence: readonly string[];
}

/* ------------------------------------------------------------------------- *
 * Configuration
 * ------------------------------------------------------------------------- */

/** The binary, by name, resolved through `PATH`. */
export const DEFAULT_CURSOR_BIN = 'cursor-agent';

/** Host override for the binary name, for a host where it is spelled differently. */
export const CURSOR_BIN_ENV = 'WCAG_BOT_CURSOR_BIN';

/**
 * 300 s. An agent CLI reading a spec, a source file and a failing-assertion
 * projection is not a chat completion; the measured shape of this call is tens
 * of seconds, and the budget is the point at which waiting longer stops being
 * distinguishable from being stuck.
 */
export const DEFAULT_MODEL_TIMEOUT_MS = 300_000;

/** SIGTERM, then this long, then SIGKILL. A killed process must actually die. */
export const KILL_GRACE_MS = 5_000;

/**
 * 500 ms. How long after the child **exits** the invoker keeps reading stdio.
 *
 * The invocation used to settle only from `close`, which waits for stdio EOF —
 * and EOF never comes if the launcher backgrounded anything holding the
 * inherited pipe, which is the ordinary shape of an agent CLI wrapper. Measured:
 * `exit` at t+2005 ms after SIGTERM, `close` never, the promise still pending at
 * t+12 s. So the invoker settles on `exit` and gives whatever is still in flight
 * this long to arrive.
 *
 * It is a *cap*, not a wait: `close` still short-circuits it the moment stdio
 * really does EOF, so a well-behaved binary is unaffected. The one thing it can
 * truncate is a reply from a process that exits, leaves a descendant holding the
 * pipe, **and** has more than half a second of unflushed output — and half a
 * second of an already-dead process's backlog is a far better failure than an
 * unbounded hang.
 *
 * With it, the invocation's worst case is a stated number:
 * `timeoutMs + KILL_GRACE_MS + DRAIN_GRACE_MS`.
 */
export const DRAIN_GRACE_MS = 500;

/**
 * Two attempts: the answer, and **one** re-ask, spent only on a reply that could
 * not be *read*. `@wcag-bot/inference`'s `MAX_ATTEMPTS` is the same number for
 * the same reason — re-asking a model that asserted something converts a refusal
 * into eventual compliance, so a patch that violates the write boundary or names
 * an unknown file is terminal. Only an unreadable envelope buys the second turn,
 * and the re-ask does not invite reconsideration.
 */
export const MAX_MODEL_ATTEMPTS = 2;

/**
 * 120 000 bytes. Linux caps a **single** argv element at `MAX_ARG_STRLEN`
 * (32 pages = 131 072 bytes) and a prompt is passed as one `-p <prompt>`
 * argument, so a larger prompt fails at `execve` with `E2BIG` on Linux and WSL2
 * while working on macOS. Refusing above the cap turns a platform-dependent
 * crash into a stated refusal that names the byte count.
 */
export const MAX_PROMPT_BYTES = 120_000;

export interface CursorFixProviderConfig {
  /**
   * **Required. There is no default and there must not be one** — the only thing
   * this could default to is "the current working directory", which is a guess
   * at which repository is being patched, and a wrong guess produces a confident
   * patch against the wrong tree.
   */
  readonly sources: SourceResolver;
  /** Defaults to `spawnCursorAgent`. Injected wholesale by every unit test. */
  readonly invoke?: ModelInvoker;
  /** Defaults to `DEFAULT_MODEL_TIMEOUT_MS` (300 s). */
  readonly timeoutMs?: number;
  /** Defaults to `$WCAG_BOT_CURSOR_BIN`, then `DEFAULT_CURSOR_BIN`. */
  readonly binary?: string;
  /** Defaults to `MAX_MODEL_ATTEMPTS` (2 — one parse retry). */
  readonly maxAttempts?: number;
  /** Where the scratch cwd is created. Defaults to `os.tmpdir()`. */
  readonly scratchRoot?: string;
  /**
   * Skill injection for the fix prompt (LEARNING.md §4).
   *
   * - omit / `true` / `'on'`: load skills by `compileKey` (product default)
   * - `false` / `'off'`: A/B off switch for measurement (`eval/skills/ab.mjs`)
   * - `{ mode, dir }`: explicit catalogue root (tests)
   *
   * `$WCAG_BOT_SKILLS=off` also disables when the config omits the field.
   */
  readonly skills?: boolean | 'on' | 'off' | {
    readonly mode?: boolean | 'on' | 'off';
    readonly dir?: string;
  };
  /**
   * Ledger fix-prompt exemplars (LEARNING.md §3b). Absent means no injection —
   * the default path stays byte-identical. The caller (CLI/MCP) loads and
   * renders; this package does not import `@wcag-bot/ledger` so verification
   * stays off the ledger graph via the fixer too when unused.
   *
   * Decision A (extended): ticket/assertions → skills → anti-exemplars →
   * positive exemplars. Positive exemplars yield first under budget pressure.
   */
  readonly exemplars?: {
    readonly section: string;
    readonly tickets: readonly string[];
  };
  /**
   * Anti-exemplars (LEARNING.md §2): patches the oracle already killed.
   * Outrank positive exemplars under MAX_PROMPT_BYTES.
   */
  readonly antiExemplars?: {
    readonly section: string;
    readonly tickets: readonly string[];
  };
}

/** The provider's own identity, and the value it stamps on every patch it makes. */
export const MODEL_PROVENANCE = 'model:cursor-agent';
