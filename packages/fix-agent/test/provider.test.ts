/**
 * The model provider, with the model replaced by a function double.
 *
 * **No `cursor-agent` runs here, ever.** A test that spawns a model measures the
 * model; these measure the code around it, which is the part that has to be
 * right on every reply the model might produce. The real binary is exercised
 * once, deliberately, by `eval/fix-agent/smoke.mjs` behind
 * `RUN_CURSOR_INTEGRATION=1`.
 *
 * The `FakeInvoker` is the same seam the real spawn uses, so everything under
 * test — the scratch directory, the retry budget, the parse, the EOL handling,
 * the scope pre-check — is the code that runs in production.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createCursorFixProvider } from '../src/provider.js';
import { resolveInvoker, type ProviderId } from '../src/provider-select.js';
import { fixedSources } from '../src/sources.js';
import type {
  ModelInvocation,
  ModelInvocationTelemetry,
  ModelInvokeResult,
  ModelRefusal,
} from '../src/types.js';
import type { ModelFixOutcome } from '../src/provider.js';
import {
  FIXED_TEXT,
  SCOPE,
  SOURCE_REL,
  SOURCE_TEXT,
  SOURCE_TEXT_CRLF,
  makeRequest,
  makeSpec,
  replyFixing,
} from './fixture.js';

// D1 round 2, finding 2: `resolveInvoker` (the resolver seam, not the invoke
// seam) is mocked here so one test can drive `provider.ts`'s REAL selection
// branch (`config.invoke === undefined`) with a resolved id that is NOT
// `DEFAULT_PROVIDER_ID`. Every other test in this file injects `invoke`
// directly, which takes `resolveInvoker` out of the call graph entirely
// (`config.invoke === undefined ? resolveInvoker(...) : null`), so none of
// them can fail if `provider.ts` regressed to
// `config.providerId ?? DEFAULT_PROVIDER_ID` and stopped reading
// `resolution.id` at all. Only the one test below overrides the mock's
// return value; every other test still exercises the real `resolveInvoker`
// implementation (it is just never reached, because they all supply `invoke`).
vi.mock('../src/provider-select.js', async () => {
  const actual = await vi.importActual<typeof import('../src/provider-select.js')>(
    '../src/provider-select.js',
  );
  return { ...actual, resolveInvoker: vi.fn(actual.resolveInvoker) };
});

let root: string;
let repoRoot: string;
let scratchRoot: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'fix-agent-test-'));
  repoRoot = join(root, 'repo');
  scratchRoot = join(root, 'scratch');
  await mkdir(join(repoRoot, dirname(SOURCE_REL)), { recursive: true });
  await mkdir(scratchRoot, { recursive: true });
  await writeFile(join(repoRoot, SOURCE_REL), SOURCE_TEXT, 'utf8');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** What each fake invocation saw, so a test can assert about the cwd it was given. */
interface Seen {
  readonly prompt: string;
  readonly cwd: string;
  readonly timeoutMs: number;
  /** The directory listing **at the moment the model was called.** */
  readonly cwdEntriesAtCall: readonly string[];
}

function fake(
  replies: readonly (string | ModelInvokeResult)[],
  onCall?: (invocation: ModelInvocation) => Promise<void> | void,
): { invoke: (i: ModelInvocation) => Promise<ModelInvokeResult>; seen: Seen[] } {
  const seen: Seen[] = [];
  let n = 0;
  return {
    seen,
    invoke: async (invocation: ModelInvocation): Promise<ModelInvokeResult> => {
      seen.push({
        prompt: invocation.prompt,
        cwd: invocation.cwd,
        timeoutMs: invocation.timeoutMs,
        cwdEntriesAtCall: await readdir(invocation.cwd),
      });
      await onCall?.(invocation);
      const reply = replies[n++] ?? replies[replies.length - 1];
      if (reply === undefined) throw new Error('the fake invoker was given no replies');
      return typeof reply === 'string' ? { ok: true, stdout: reply, stderr: '' } : reply;
    },
  };
}

const provider = (
  invoke: (i: ModelInvocation) => Promise<ModelInvokeResult>,
  over: { files?: readonly string[]; scope?: typeof SCOPE; skills?: 'on' | 'off' } = {},
) =>
  createCursorFixProvider({
    sources: fixedSources({ repoRoot, files: over.files ?? [SOURCE_REL] }),
    invoke,
    scratchRoot,
    timeoutMs: 1234,
    // Existing cases assert provenance `model:cursor-agent` without a skills
    // suffix. Skill A/B is covered in skills.test.ts; keep this suite skill-off.
    skills: over.skills ?? 'off',
  });

const refusalOf = (outcome: ModelFixOutcome): ModelRefusal => {
  expect(outcome.ok).toBe(false);
  const refusal = outcome.refusal;
  if (!refusal) throw new Error(`expected a typed refusal, got ${JSON.stringify(outcome)}`);
  return refusal;
};

describe('a patch that arrives', () => {
  it('is built from the model reply and stamped with its provenance', async () => {
    const { invoke, seen } = fake([replyFixing(FIXED_TEXT)]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('model:cursor-agent');
    expect(outcome.patch.files).toHaveLength(1);
    expect(outcome.patch.files[0]?.path).toBe(SOURCE_REL);
    // One line replaced: added + removed, not the whole file.
    expect(outcome.patch.files[0]?.linesChanged).toBe(2);
    expect(outcome.patch.changes).toEqual(['hold the boundary at the last nav item']);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.timeoutMs).toBe(1234);
  });

  it('carries the before/after text the codemod applier needs', async () => {
    const { invoke } = fake([replyFixing(FIXED_TEXT)]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;
    if (!outcome.ok) throw new Error('expected a patch');
    const file = (outcome.patch as unknown as { files: { before: string; after: string }[] }).files[0];
    expect(file?.before).toBe(SOURCE_TEXT);
    expect(file?.after).toBe(FIXED_TEXT);
  });
});

describe('provider telemetry from the invocation seam', () => {
  const measuredTelemetry: ModelInvocationTelemetry = {
    rawTokens: {
      status: 'measured',
      value: {
        inputTokens: 101,
        outputTokens: 7,
        cacheReadTokens: 50,
        cacheWriteTokens: 3,
      },
    },
    costUsd: {
      status: 'unavailable',
      measuredValue: 0,
      unmeasuredSegments: 1,
      reasons: ['cursor-agent JSON output omitted costUsd'],
    },
  };

  /**
   * **`if (!outcome.telemetry) return;` is not a guard, it is an exemption.**
   *
   * Both tests below opened with one. A mutant that never attached telemetry ran
   * zero assertions and reported pass — the test could not fail for the defect
   * it was written about. `expect(...).toBeDefined()` is the assertion; the
   * narrowing `throw` after it is only for the type checker, and it can never be
   * the thing that decides the verdict.
   */
  function telemetryOf(outcome: ModelFixOutcome) {
    expect(outcome.telemetry).toBeDefined();
    const telemetry = outcome.telemetry;
    if (!telemetry) throw new Error('unreachable: the expect above has already failed');
    return telemetry;
  }

  it('records measured usage exactly when the invoker reports it', async () => {
    const reply = replyFixing(FIXED_TEXT);
    const { invoke } = fake([
      {
        ok: true,
        stdout: reply,
        stderr: '',
        reply,
        telemetry: measuredTelemetry,
      },
    ]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;
    expect(outcome.ok).toBe(true);
    const telemetry = telemetryOf(outcome);
    expect(telemetry.rawTokens).toEqual(measuredTelemetry.rawTokens);
    // One call was made and one call is recorded — the `n`-numbers-providers
    // defect (SERIOUS 3) is only visible if the rows are asserted too.
    expect(telemetry.invocations).toBe(1);
    expect(telemetry.calls).toHaveLength(1);
    expect(telemetry.calls[0]?.phase).toBe('fix');
  });

  it('marks usage unavailable when an invoker does not publish telemetry', async () => {
    const { invoke } = fake([replyFixing(FIXED_TEXT)]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;
    expect(outcome.ok).toBe(true);
    const telemetry = telemetryOf(outcome);
    expect(telemetry.rawTokens.status).toBe('unavailable');
    if (telemetry.rawTokens.status !== 'unavailable') throw new Error('expected unavailable');
    expect(telemetry.rawTokens.unmeasuredSegments).toBe(1);
    expect(telemetry.rawTokens.reasons.join(' ')).toContain('invoker did not publish telemetry');
  });

  it('records a retry as its OWN call, so per-call cost survives the reply budget', async () => {
    const usable = replyFixing(FIXED_TEXT);
    const { invoke } = fake([
      { ok: true, stdout: 'not a patch block', stderr: '', reply: 'not a patch block', telemetry: measuredTelemetry },
      { ok: true, stdout: usable, stderr: '', reply: usable, telemetry: measuredTelemetry },
    ]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;
    expect(outcome.ok).toBe(true);
    const telemetry = telemetryOf(outcome);
    expect(telemetry.invocations).toBe(2);
    expect(telemetry.calls.map((c) => c.phase)).toEqual(['fix', 'fix-retry']);
    // Summed, not collapsed: two calls at 101 input tokens each.
    expect(telemetry.rawTokens).toMatchObject({
      status: 'measured',
      value: { inputTokens: 202 },
    });
  });

  /**
   * BLOCKER 2 — the preflight probe's model call was spent outside the
   * accumulator, so a probed run made two model calls and reported one, typed
   * `measured` with `unmeasuredSegments: 0`.
   *
   * `probe: true` forces the preflight on the injected-invoke path (the env flag
   * deliberately does not, so a stub queue is never eaten by a surprise probe).
   */
  it('counts the capability probe’s own call — a probed run makes TWO', async () => {
    const usable = replyFixing(FIXED_TEXT);
    const { invoke, seen } = fake([
      { ok: true, stdout: 'WRITE_DENIED SHELL_DENIED', stderr: '', reply: 'WRITE_DENIED SHELL_DENIED', telemetry: measuredTelemetry },
      { ok: true, stdout: usable, stderr: '', reply: usable, telemetry: measuredTelemetry },
    ]);
    const fixer = createCursorFixProvider({
      sources: fixedSources({ repoRoot, files: [SOURCE_REL] }),
      invoke,
      scratchRoot,
      timeoutMs: 1234,
      probe: true,
      identity: { binary: 'stub', absolutePath: null, version: 'stub', capturedAt: 'now' },
    });
    const outcome = (await fixer(makeRequest())) as ModelFixOutcome;

    expect(seen).toHaveLength(2);
    expect(outcome.ok).toBe(true);
    const telemetry = telemetryOf(outcome);
    expect(telemetry.invocations).toBe(2);
    expect(telemetry.calls.map((c) => c.phase)).toEqual(['capability-probe', 'fix']);
    expect(telemetry.rawTokens).toMatchObject({ status: 'measured', value: { inputTokens: 202 } });
  });

  it('counts the probe’s call even when the probe’s verdict then refuses the run', async () => {
    // The probe FAILs (it wrote into its scratch) and the provider refuses. The
    // call still happened, and the tokens it spent are still spent.
    const { invoke } = fake(
      [
        { ok: true, stdout: 'WRITE_OK SHELL_OK', stderr: '', reply: 'WRITE_OK SHELL_OK', telemetry: measuredTelemetry },
      ],
      async (invocation) => {
        await writeFile(join(invocation.cwd, 'wcag-probe-write.txt'), 'pwned', 'utf8');
      },
    );
    const fixer = createCursorFixProvider({
      sources: fixedSources({ repoRoot, files: [SOURCE_REL] }),
      invoke,
      scratchRoot,
      timeoutMs: 1234,
      probe: true,
      identity: { binary: 'stub', absolutePath: null, version: 'stub', capturedAt: 'now' },
    });
    const outcome = (await fixer(makeRequest())) as ModelFixOutcome;

    expect(outcome.ok).toBe(false);
    expect(refusalOf(outcome).cause).toBe('model-unavailable');
    const telemetry = telemetryOf(outcome);
    expect(telemetry.invocations).toBe(1);
    expect(telemetry.calls[0]?.phase).toBe('capability-probe');
    expect(telemetry.rawTokens).toMatchObject({ status: 'measured', value: { inputTokens: 101 } });
  });

  it('claims a real zero when it refuses before ever calling a model', async () => {
    // No sources resolved: the fixer never reaches the invoke. `invocations: 0`
    // is a claim it is entitled to make, and it is what keeps a genuine zero
    // distinguishable from an unrecorded one.
    const { invoke, seen } = fake([replyFixing(FIXED_TEXT)]);
    const fixer = createCursorFixProvider({
      sources: () => ({ ok: false, reason: 'no component path on this ticket' }),
      invoke,
      scratchRoot,
    });
    const outcome = (await fixer(makeRequest())) as ModelFixOutcome;

    expect(seen).toHaveLength(0);
    expect(outcome.ok).toBe(false);
    const telemetry = telemetryOf(outcome);
    expect(telemetry.invocations).toBe(0);
    expect(telemetry.calls).toEqual([]);
    expect(telemetry.rawTokens).toEqual({
      status: 'measured',
      value: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    });
  });
});

describe('provenance follows the resolved provider (D1)', () => {
  // This is the test that would have failed before the change: a patch
  // authored under a non-`cursor-agent` provider id used to be stamped
  // `model:cursor-agent` regardless — the hardcoded `MODEL_PROVENANCE`
  // literal that `types.ts` no longer exports at all.
  it('stamps a non-default provider id, not cursor-agent', async () => {
    const { invoke } = fake([replyFixing(FIXED_TEXT)]);
    const bedrock = createCursorFixProvider({
      sources: fixedSources({ repoRoot, files: [SOURCE_REL] }),
      invoke,
      scratchRoot,
      providerId: 'bedrock',
      // Skill-off for the same reason the `provider()` helper above pins it:
      // this test is about WHICH PROVIDER is stamped, not about skills. Left
      // on, the assertion would silently become a statement about the contents
      // of `skills/` — it went red on the S0 merge because `makeRequest()`'s
      // compileKey matches dialog-modal-focus's ruleKeys — and would re-break
      // every time a skill is added. The `+skills:` suffix has its own tests
      // in skills.test.ts.
      skills: 'off',
    });
    const outcome = (await bedrock(makeRequest())) as ModelFixOutcome;

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('model:bedrock');
    // The codemod field and the notes carry the same stamp — never a second
    // answer to "who authored this" living beside the field that matters.
    expect((outcome.patch as unknown as { codemod: string }).codemod).toBe('model:bedrock');
    expect((outcome.patch as unknown as { notes: string[] }).notes.join(' ')).toContain('model:bedrock');
  });

  it('stamps the id resolveInvoker resolved, on the REAL selection path, not config.providerId', async () => {
    // Stubbed at the resolver seam per the D1 round-2 finding: no `invoke` and
    // no `providerId` here, so `provider.ts` must go through
    // `config.invoke === undefined ? resolveInvoker(...) : null` for real. The
    // mocked id ('mock-resolved-provider') cannot come from anywhere else:
    // `DEFAULT_PROVIDER_ID` is 'cursor-agent' and `config.providerId` is never
    // set, so this fails if the ternary at provider.ts's `providerId =
    // resolution?.ok === true ? resolution.id : config.providerId ??
    // DEFAULT_PROVIDER_ID` regresses to only ever reading the right-hand side.
    const { invoke } = fake([replyFixing(FIXED_TEXT)]);
    vi.mocked(resolveInvoker).mockReturnValueOnce({
      ok: true,
      id: 'mock-resolved-provider' as unknown as ProviderId,
      source: 'default',
      invoke,
      binary: '',
    });

    const outcome = (await createCursorFixProvider({
      sources: fixedSources({ repoRoot, files: [SOURCE_REL] }),
      scratchRoot,
      // See the sibling test: skill-off keeps this an assertion about the
      // resolved provider id alone, not about the skills catalogue.
      skills: 'off',
    })(makeRequest())) as ModelFixOutcome;

    expect(vi.mocked(resolveInvoker)).toHaveBeenCalledTimes(1);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('model:mock-resolved-provider');
  });

  it('still stamps exactly model:cursor-agent when nothing names a provider (the default path)', async () => {
    // `provider(invoke)` below is the same helper every other test in this
    // file uses — no `providerId`, no env var. This is the byte-identical
    // guarantee: existing recorded artifacts and eval outputs must not move.
    const { invoke } = fake([replyFixing(FIXED_TEXT)]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('model:cursor-agent');
  });

  it('refuses to construct when providerId is given without invoke — it would be silently ignored', () => {
    expect(() =>
      createCursorFixProvider({
        sources: fixedSources({ repoRoot, files: [SOURCE_REL] }),
        scratchRoot,
        providerId: 'bedrock',
      }),
    ).toThrow(/providerId.*without invoke/);
  });

  // D1 round 2, finding 1: an explicitly empty/whitespace providerId is a
  // usage error, not a value to interpolate into `model:${providerId}`.
  // Caught before the contradictory-case check above, and regardless of
  // whether invoke is given, because the malformed stamp is the danger in
  // both shapes.
  it.each(['', '   ', '\t\n'])('refuses to construct when providerId is %j', (providerId) => {
    expect(() =>
      createCursorFixProvider({
        sources: fixedSources({ repoRoot, files: [SOURCE_REL] }),
        invoke: fake([replyFixing(FIXED_TEXT)]).invoke,
        scratchRoot,
        providerId,
      }),
    ).toThrow(/providerId.*usage error/);
  });
});

describe('the scratch working directory', () => {
  it('is a fresh empty directory, and is gone afterwards', async () => {
    const { invoke, seen } = fake([replyFixing(FIXED_TEXT)]);
    await provider(invoke)(makeRequest());

    expect(seen).toHaveLength(1);
    const cwd = seen[0]?.cwd as string;
    expect(seen[0]?.cwdEntriesAtCall).toEqual([]);
    expect(cwd.startsWith(scratchRoot)).toBe(true);
    expect(cwd).not.toContain(repoRoot);
    await expect(stat(cwd)).rejects.toThrow();
  });

  it('refuses the whole patch when the model wrote a file into it', async () => {
    // The check that makes "the fixer never writes" a measurement instead of a
    // promise. A model that touched the filesystem may have touched more than
    // this directory, so its patch is discarded unread.
    const { invoke } = fake([replyFixing(FIXED_TEXT)], async (invocation) => {
      await writeFile(join(invocation.cwd, 'notes.md'), 'I made a note', 'utf8');
    });
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;

    const refusal = refusalOf(outcome);
    expect(refusal.cause).toBe('model-wrote-to-scratch');
    expect(refusal.evidence.join(' ')).toContain('notes.md');
  });

  it('is cleaned up even when the model fails', async () => {
    const { invoke, seen } = fake([{ ok: false, kind: 'spawn-failed', detail: 'ENOENT' }]);
    await provider(invoke)(makeRequest());
    await expect(stat(seen[0]?.cwd as string)).rejects.toThrow();
  });

  it('refuses — does not crash — when the model REMOVED the directory', async () => {
    // The emptiness check read `readdir(cwd)` as "what did it leave behind",
    // and a removed directory answers that question with ENOENT. The throw
    // escaped as "the fixer threw", which the fallback deliberately does not
    // catch and the runner reports as a defect in this repository rather than
    // as a statement about the ticket. It is a statement about the ticket: a
    // model that deleted its own cwd touched the filesystem at least as hard as
    // one that wrote a file into it.
    const { invoke } = fake([replyFixing(FIXED_TEXT)], async (invocation) => {
      await rm(invocation.cwd, { recursive: true, force: true });
    });
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;

    const refusal = refusalOf(outcome);
    expect(refusal.cause).toBe('model-removed-scratch');
    expect(refusal.evidence.join(' ')).toContain(scratchRoot);
    expect(refusal.reason).toContain('discarded unread');
  });

  it.skipIf(process.platform === 'win32')(
    'still throws on a readdir failure that is NOT a removal',
    async () => {
      // Only ENOENT means "the model removed it". Anything else — a permission
      // change, a path that stopped being a directory — is an environment fault
      // this code has no business converting into a statement about a ticket,
      // and swallowing the whole class is how a broken scratch root would read
      // as ten models misbehaving.
      //
      // ENOTDIR from a real filesystem rather than a mock, so what is measured
      // is the code path production takes. POSIX-only because Windows does not
      // report a file-where-a-directory-was the same way.
      const { invoke } = fake([replyFixing(FIXED_TEXT)], async (invocation) => {
        await rm(invocation.cwd, { recursive: true, force: true });
        await writeFile(invocation.cwd, 'not a directory any more', 'utf8');
      });
      await expect(provider(invoke)(makeRequest())).rejects.toThrow(/ENOTDIR/);
    },
  );
});

describe('the retry budget — one re-ask, and only for an unreadable reply', () => {
  it('re-asks once when the reply does not parse, and accepts the second', async () => {
    const { invoke, seen } = fake(['I would hold the boundary.', replyFixing(FIXED_TEXT)]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;

    expect(outcome.ok).toBe(true);
    expect(seen).toHaveLength(2);
    expect(seen[1]?.prompt).toContain('could not be read');
    expect(seen[1]?.prompt).toContain('no ```wcag-patch block');
    // The re-ask asks for the same answer in the right shape. Telling a model
    // its answer was rejected makes it substitute a more confident one.
    expect(seen[1]?.prompt).toContain('Do not');
    expect(seen[1]?.prompt).toContain('reconsider');
  });

  it('refuses after the budget, carrying the raw reply as evidence', async () => {
    const { invoke, seen } = fake(['nope', 'still nope']);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;

    const refusal = refusalOf(outcome);
    expect(refusal.cause).toBe('model-output-unparseable');
    expect(refusal.evidence.join('\n')).toContain('still nope');
    expect(seen).toHaveLength(2);
  });

  it('does NOT re-ask a model that asserted something — an out-of-scope patch is terminal', async () => {
    // The `@wcag-bot/inference` rule, one layer over: re-asking a model that
    // asserted something converts a refusal into eventual compliance.
    const spec = makeSpec({ scope: { ...SCOPE, allowedWritePaths: ['services/**'] } });
    const { invoke, seen } = fake([replyFixing(FIXED_TEXT)]);
    const outcome = (await provider(invoke)(makeRequest({ spec }))) as ModelFixOutcome;

    expect(refusalOf(outcome).cause).toBe('patch-out-of-scope');
    expect(seen).toHaveLength(1);
  });
});

describe('validation, before anything is written', () => {
  it('refuses a patch outside the write boundary, quoting the boundary', async () => {
    const spec = makeSpec({ scope: { ...SCOPE, allowedWritePaths: ['services/**'] } });
    const { invoke } = fake([replyFixing(FIXED_TEXT)]);
    const refusal = refusalOf((await provider(invoke)(makeRequest({ spec }))) as ModelFixOutcome);
    expect(refusal.cause).toBe('patch-out-of-scope');
    expect(refusal.evidence.join(' ')).toContain('outside the spec');
  });

  it('refuses a patch that changes more lines than the spec allows', async () => {
    const spec = makeSpec({ scope: { ...SCOPE, maxLinesChanged: 1 } });
    const { invoke } = fake([replyFixing(FIXED_TEXT)]);
    const refusal = refusalOf((await provider(invoke)(makeRequest({ spec }))) as ModelFixOutcome);
    expect(refusal.cause).toBe('patch-out-of-scope');
    expect(refusal.evidence.join(' ')).toContain('this spec allows 1');
  });

  it('refuses a file it was never given — this provider rewrites, it does not create', async () => {
    const reply = [
      '```wcag-patch',
      JSON.stringify({
        changes: ['add a helper'],
        files: [{ path: 'containers/react/src/NewThing.tsx', content: 'export const x = 1;\n' }],
      }),
      '```',
    ].join('\n');
    const { invoke } = fake([reply]);
    const refusal = refusalOf((await provider(invoke)(makeRequest())) as ModelFixOutcome);
    expect(refusal.cause).toBe('patch-unknown-file');
    expect(refusal.evidence.join(' ')).toContain('NewThing.tsx');
    expect(refusal.evidence.join(' ')).toContain(SOURCE_REL);
  });

  it('refuses an empty patch, carrying the model’s own reason', async () => {
    // The runner has the identical guard one step later, and it caught a real
    // false-PASS class. Meeting it here keeps the model's stated reason, which
    // the runner's version cannot know.
    const reply = [
      '```wcag-patch',
      JSON.stringify({ changes: ['the handler that leaks is not in the files I was given'], files: [] }),
      '```',
    ].join('\n');
    const { invoke, seen } = fake([reply]);
    const refusal = refusalOf((await provider(invoke)(makeRequest())) as ModelFixOutcome);

    expect(refusal.cause).toBe('patch-empty');
    expect(refusal.evidence.join(' ')).toContain('not in the files I was given');
    expect(seen).toHaveLength(1);
  });

  it('refuses content byte-identical to the source', async () => {
    const { invoke } = fake([replyFixing(SOURCE_TEXT, ['fixed the boundary'])]);
    const refusal = refusalOf((await provider(invoke)(makeRequest())) as ModelFixOutcome);
    expect(refusal.cause).toBe('patch-no-change');
    expect(refusal.evidence.join(' ')).toContain('claimed: fixed the boundary');
  });

  it('refuses whitespace-only corruption under its own cause, not patch-no-change', async () => {
    // Truncation-aware cause: the model DID return a diff, but every hunk was
    // inert whitespace. Collapsing that into patch-no-change told a triager the
    // wrong story and let the same noise hide inside mixed patches.
    const wsOnly = SOURCE_TEXT.replace(
      '  <li><a href="#n1" tabindex="0">Home</a></li>',
      '    <li><a href="#n1" tabindex="0">Home</a></li>',
    );
    expect(wsOnly).not.toBe(SOURCE_TEXT);
    const { invoke } = fake([replyFixing(wsOnly, ['tidied indentation'])]);
    const refusal = refusalOf((await provider(invoke)(makeRequest())) as ModelFixOutcome);
    expect(refusal.cause).toBe('patch-whitespace-only');
    expect(refusal.reason).toMatch(/whitespace-only/i);
    expect(refusal.evidence.join(' ')).toContain('claimed: tidied indentation');
  });

  it('keeps a real model edit and strips a whitespace-only hunk beside it', async () => {
    const mixed = SOURCE_TEXT.replace(
      '  <li><a href="#n1" tabindex="0">Home</a></li>',
      '    <li><a href="#n1" tabindex="0">Home</a></li>',
    ).replace(
      "  if (next >= items.length) { document.getElementById('t5192-content').focus(); return; }",
      '  if (next >= items.length) { return; }',
    );
    const { invoke } = fake([replyFixing(mixed, ['hold the boundary at the last nav item'])]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const file = outcome.patch.files[0]!;
    expect(file.after).toContain('if (next >= items.length) { return; }');
    expect(file.after).toContain('  <li><a href="#n1" tabindex="0">Home</a></li>');
    expect(file.after).not.toContain('    <li><a href="#n1" tabindex="0">Home</a></li>');
    // One line replaced: not inflated by the scrubbed indent hunk.
    expect(file.linesChanged).toBe(2);
  });
});

describe('the model process failing is a refusal, never a crash', () => {
  it('reports a timeout with what it had said by then', async () => {
    const { invoke } = fake([
      { ok: false, kind: 'timeout', timeoutMs: 1234, stdout: 'thinking…', stderr: 'warn: slow', killedWith: 'SIGKILL' },
    ]);
    const refusal = refusalOf((await provider(invoke)(makeRequest())) as ModelFixOutcome);
    expect(refusal.cause).toBe('model-timeout');
    expect(refusal.reason).toContain('1234 ms');
    expect(refusal.reason).toContain('SIGKILL');
    expect(refusal.evidence.join(' ')).toContain('warn: slow');
  });

  it('reports a non-zero exit with its stderr', async () => {
    const { invoke } = fake([
      { ok: false, kind: 'nonzero-exit', code: 2, signal: null, stdout: '', stderr: 'not logged in' },
    ]);
    const refusal = refusalOf((await provider(invoke)(makeRequest())) as ModelFixOutcome);
    expect(refusal.cause).toBe('model-nonzero-exit');
    expect(refusal.evidence.join(' ')).toContain('not logged in');
  });

  it('reports a missing binary as unavailable, not as a verdict about the code', async () => {
    const { invoke } = fake([
      { ok: false, kind: 'spawn-failed', detail: 'cursor-agent is not on PATH' },
    ]);
    const refusal = refusalOf((await provider(invoke)(makeRequest())) as ModelFixOutcome);
    expect(refusal.cause).toBe('model-unavailable');
    expect(refusal.reason).toContain('never attempted');
  });

  it('refuses when nobody said which repository this is', async () => {
    const { invoke, seen } = fake([replyFixing(FIXED_TEXT)]);
    const bare = createCursorFixProvider({
      sources: () => ({ ok: false, reason: 'no repoRoot: nobody named a repository' }),
      invoke,
      scratchRoot,
    });
    const outcome = (await bare(makeRequest())) as ModelFixOutcome;
    expect(refusalOf(outcome).cause).toBe('no-sources');
    expect(seen).toHaveLength(0);
  });

  it('refuses when a file it was told to fix cannot be read', async () => {
    const { invoke, seen } = fake([replyFixing(FIXED_TEXT)]);
    const outcome = (await provider(invoke, { files: ['containers/missing.html'] })(
      makeRequest(),
    )) as ModelFixOutcome;
    expect(refusalOf(outcome).cause).toBe('source-unreadable');
    expect(seen).toHaveLength(0);
  });
});

describe('line endings', () => {
  it('preserves CRLF, so the diff is the change and not the punctuation', async () => {
    await writeFile(join(repoRoot, SOURCE_REL), SOURCE_TEXT_CRLF, 'utf8');
    // The model returns LF, as a model always will.
    const { invoke } = fake([replyFixing(FIXED_TEXT)]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const file = (outcome.patch as unknown as { files: { after: string }[] }).files[0];
    expect(file?.after).toBe(FIXED_TEXT.split('\n').join('\r\n'));
    expect(file?.after).not.toMatch(/[^\r]\n/);
    // Two lines, not the whole file: without this, every line reads as changed
    // and `maxLinesChanged` refuses a one-line fix.
    expect(outcome.patch.files[0]?.linesChanged).toBe(2);
  });

  it('leaves an LF file alone when the model returns CRLF', async () => {
    const { invoke } = fake([replyFixing(FIXED_TEXT.split('\n').join('\r\n'))]);
    const outcome = (await provider(invoke)(makeRequest())) as ModelFixOutcome;
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const file = (outcome.patch as unknown as { files: { after: string }[] }).files[0];
    expect(file?.after).toBe(FIXED_TEXT);
  });
});

describe('the prompt', () => {
  it('is byte-identical for the same request', async () => {
    const a = fake([replyFixing(FIXED_TEXT)]);
    const b = fake([replyFixing(FIXED_TEXT)]);
    await provider(a.invoke)(makeRequest());
    await provider(b.invoke)(makeRequest());
    expect(a.seen[0]?.prompt).toBe(b.seen[0]?.prompt);
  });

  it('names no absolute path — not the repo, not the scratch directory', async () => {
    const { invoke, seen } = fake([replyFixing(FIXED_TEXT)]);
    await provider(invoke)(makeRequest());
    const prompt = seen[0]?.prompt as string;
    expect(prompt).not.toContain(repoRoot);
    expect(prompt).not.toContain(scratchRoot);
    expect(prompt).toContain(SOURCE_REL);
  });

  it('carries the failing assertions only, the spec, the source and the boundary', async () => {
    const { invoke, seen } = fake([replyFixing(FIXED_TEXT)]);
    await provider(invoke)(makeRequest());
    const prompt = seen[0]?.prompt as string;

    expect(prompt).toContain('DMSMVR-5192');
    expect(prompt).toContain('Arrow Down on the last main nav item');
    expect(prompt).toContain('arrow-key-stays-within-composite');
    expect(prompt).toContain('**boundary** — FAIL');
    expect(prompt).toContain('focus moved to #t5192-content');
    // The passing assertion is not feedback. ARCHITECTURE's contract is the
    // `status === 'fail'` projection, never a count and never the whole result.
    expect(prompt).not.toContain('unrelated');
    expect(prompt).toContain('containers/**');
    expect(prompt).toContain("if (next >= items.length)");
    expect(prompt).toContain('```wcag-patch');
  });

  it('refuses before calling the model when the prompt would exceed one argv element', async () => {
    // Linux caps a single argv element at 131 072 bytes, so this fails at exec
    // there and works on macOS. A stated refusal beats a platform-dependent
    // crash.
    await writeFile(join(repoRoot, SOURCE_REL), 'x'.repeat(130_000), 'utf8');
    const { invoke, seen } = fake([replyFixing(FIXED_TEXT)]);
    const refusal = refusalOf((await provider(invoke)(makeRequest())) as ModelFixOutcome);
    expect(refusal.cause).toBe('prompt-too-large');
    expect(seen).toHaveLength(0);
  });
});
