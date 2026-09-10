/**
 * Provider selection: which provider, from where, and is it there.
 *
 * Every test passes an explicit `env` object. Reading the ambient environment
 * here would make the suite pass or fail depending on whether the machine
 * running it happens to export `WCAG_BOT_PROVIDER` — and the whole point of this
 * module is that the provider choice is explicit.
 *
 * No test spawns a real `cursor-agent`: identity is injected wherever a verdict
 * depends on it, and the two places that must genuinely touch the filesystem use
 * a stub binary written into a scratch directory.
 */
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkProviderReadiness,
  DEFAULT_PROVIDER_ID,
  describeProvider,
  PROVIDER_ENV,
  PROVIDERS,
  resolveInvoker,
  selectProvider,
} from '../src/provider-select.js';
import { DEFAULT_CLAUDE_BIN } from '../src/claude.js';
import { CODEX_MODEL_ENV, DEFAULT_CODEX_BIN } from '../src/codex.js';
import { DEFAULT_CURSOR_BIN } from '../src/types.js';
import type { ProviderIdentity } from '../src/provider-identity.js';
import { probeProviderCapabilities } from '../src/provider-probe.js';
import { createCursorFixProvider } from '../src/provider.js';
import { classifyLive } from '../src/classify.js';
import {
  dispositionOf,
  parseRefusalCause,
  REFUSAL_CAUSES,
  type ModelRefusalCause,
} from '../src/types.js';

const PRESENT: ProviderIdentity = {
  binary: 'cursor-agent',
  absolutePath: '/opt/cursor/cursor-agent',
  version: '2026.08.11-e8db854',
  capturedAt: '2026-08-14T00:00:00.000Z',
};

const NOT_ON_PATH: ProviderIdentity = {
  binary: 'cursor-agent',
  absolutePath: null,
  version: null,
  capturedAt: '2026-08-14T00:00:00.000Z',
};

const MUTE: ProviderIdentity = {
  binary: 'cursor-agent',
  absolutePath: '/opt/cursor/cursor-agent',
  version: null,
  capturedAt: '2026-08-14T00:00:00.000Z',
};

describe('selectProvider — pure, and it never guesses', () => {
  it('defaults to cursor-agent and says the choice came from the default', () => {
    const s = selectProvider({});
    expect(s.id).toBe(DEFAULT_PROVIDER_ID);
    expect(s.source).toBe('default');
    expect(s.descriptor?.status).toBe('built');
  });

  it('reads the env var and reports the source as env', () => {
    const s = selectProvider({ [PROVIDER_ENV]: 'bedrock' });
    expect(s.id).toBe('bedrock');
    expect(s.source).toBe('env');
    expect(s.descriptor?.status).toBe('planned');
  });

  it('treats an empty / whitespace value as unset rather than as a provider named ""', () => {
    for (const raw of ['', '   ', '\t']) {
      const s = selectProvider({ [PROVIDER_ENV]: raw });
      expect(s.id).toBe(DEFAULT_PROVIDER_ID);
      expect(s.source).toBe('default');
    }
  });

  it('keeps an unknown id verbatim and reports no descriptor for it', () => {
    const s = selectProvider({ [PROVIDER_ENV]: 'bedrok' });
    expect(s.id).toBe('bedrok');
    expect(s.descriptor).toBeNull();
  });

  it('the default provider is built', () => {
    expect(describeProvider(DEFAULT_PROVIDER_ID)?.status).toBe('built');
  });

  // Replaced 2026-08-20, when `claude-code` shipped and made "exactly one
  // provider is built" false. The old assertion was a census; what it was
  // really defending is that a `built` id is backed by an actual invoker. So
  // this asserts that property directly, and it now scales: every future
  // `built` provider is covered without editing this file.
  it('every BUILT provider resolves to a real invoker — no built id is a promise', () => {
    const built = PROVIDERS.filter((p) => p.status === 'built');
    expect(built.length).toBeGreaterThan(0);
    for (const p of built) {
      const r = resolveInvoker({
        env: {
          [PROVIDER_ENV]: p.id,
          ...(p.id === 'codex-cli' ? { [CODEX_MODEL_ENV]: 'gpt-test-codex' } : {}),
        },
      });
      expect(r.ok, `${p.id} is marked built but did not resolve`).toBe(true);
      if (!r.ok) continue;
      expect(r.id).toBe(p.id);
      expect(typeof r.invoke).toBe('function');
      expect(r.binary).not.toBe('');
    }
  });

  // The substitution hazard this file exists to prevent, stated as a test:
  // asking for provider X must never hand back provider Y's binary.
  it('a built provider never resolves to another built provider binary', () => {
    const claude = resolveInvoker({ env: { [PROVIDER_ENV]: 'claude-code' } });
    const codex = resolveInvoker({
      env: { [PROVIDER_ENV]: 'codex-cli', [CODEX_MODEL_ENV]: 'gpt-test-codex' },
    });
    const cursor = resolveInvoker({ env: {} });
    expect(claude.ok && codex.ok && cursor.ok).toBe(true);
    if (!claude.ok || !codex.ok || !cursor.ok) return;
    expect(claude.binary).toBe(DEFAULT_CLAUDE_BIN);
    expect(codex.binary).toBe(DEFAULT_CODEX_BIN);
    expect(cursor.binary).toBe(DEFAULT_CURSOR_BIN);
    expect(claude.binary).not.toBe(cursor.binary);
    expect(codex.binary).not.toBe(cursor.binary);
  });

  it('Codex is built but refuses to inherit an unstated model', () => {
    const r = resolveInvoker({ env: { [PROVIDER_ENV]: 'codex-cli' } });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.kind).toBe('provider-misconfigured');
    expect(r.reason).toContain(CODEX_MODEL_ENV);
  });

  it('every descriptor names what an implementation must supply', () => {
    for (const p of PROVIDERS) {
      expect(p.requires.length).toBeGreaterThan(0);
      expect(describeProvider(p.id)).toBe(p);
    }
  });

  it('every planned provider requires a ModelInvoker — the seam, named in the descriptor', () => {
    for (const p of PROVIDERS.filter((x) => x.status === 'planned')) {
      expect(p.requires.some((r) => r.includes('ModelInvoker'))).toBe(true);
    }
  });
});

describe('resolveInvoker — a named-but-unbuilt provider FAILS, and never falls back', () => {
  it('resolves the built provider to an invoker', () => {
    const r = resolveInvoker({ env: {} });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.id).toBe('cursor-agent');
    expect(typeof r.invoke).toBe('function');
  });

  it('honours a binary override without changing which provider was selected', () => {
    const r = resolveInvoker({ env: {}, binary: 'my-agent' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.binary).toBe('my-agent');
    expect(r.id).toBe('cursor-agent');
  });

  it('bedrock is not-implemented, not unknown — and the reason says it did not fall back', () => {
    const r = resolveInvoker({ env: { [PROVIDER_ENV]: 'bedrock' } });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.kind).toBe('not-implemented');
    expect(r.reason).toContain('did not silently fall back');
    expect(r.missing.some((m) => m.includes('ModelInvoker'))).toBe(true);
  });

  it('a typo is unknown-provider — a different mistake with a different fix', () => {
    const r = resolveInvoker({ env: { [PROVIDER_ENV]: 'bedrok' } });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.kind).toBe('unknown-provider');
    expect(r.missing.join(' ')).toContain('cursor-agent (built)');
  });

  it('never returns an invoker for a provider it could not resolve', () => {
    for (const id of ['bedrock', 'anthropic-api', 'nonsense']) {
      const r = resolveInvoker({ env: { [PROVIDER_ENV]: id } });
      expect(r.ok).toBe(false);
      expect(r).not.toHaveProperty('invoke');
    }
  });

  it('a failed resolution always itemises what was missing', () => {
    for (const id of ['bedrock', 'anthropic-api', 'nonsense']) {
      const r = resolveInvoker({ env: { [PROVIDER_ENV]: id } });
      if (r.ok) throw new Error('expected a refusal');
      expect(r.missing.length).toBeGreaterThan(0);
    }
  });
});

describe('checkProviderReadiness — pass / fail / unknown, and what it refuses to claim', () => {
  it('PASS when the provider is built and its binary identified itself', async () => {
    const r = await checkProviderReadiness({ env: {}, identity: PRESENT });
    expect(r.verdict).toBe('pass');
    expect(r.id).toBe('cursor-agent');
    expect(r.source).toBe('default');
    expect(r.verified.some((v) => v.includes('2026.08.11-e8db854'))).toBe(true);
  });

  it('a PASS still lists credentials and the read-only guarantee as NOT verified', async () => {
    const r = await checkProviderReadiness({ env: {}, identity: PRESENT });
    expect(r.verdict).toBe('pass');
    const notVerified = r.notVerified.join(' | ');
    expect(notVerified).toContain('credentials');
    expect(notVerified).toContain('provider-probe');
  });

  it('notVerified is never empty, on any verdict — the limit travels with the answer', async () => {
    const cases: readonly (readonly [NodeJS.ProcessEnv, ProviderIdentity])[] = [
      [{}, PRESENT],
      [{}, NOT_ON_PATH],
      [{}, MUTE],
      [{ [PROVIDER_ENV]: 'bedrock' }, PRESENT],
      [{ [PROVIDER_ENV]: 'bedrok' }, PRESENT],
    ];
    for (const [env, identity] of cases) {
      const r = await checkProviderReadiness({ env, identity });
      expect(r.notVerified.length).toBeGreaterThan(0);
    }
  });

  it('FAIL when the binary is not on PATH', async () => {
    const r = await checkProviderReadiness({ env: {}, identity: NOT_ON_PATH });
    expect(r.verdict).toBe('fail');
    expect(r.evidence.join(' ')).toContain('WCAG_BOT_CURSOR_BIN');
  });

  it('UNKNOWN — not PASS — when a binary exists but will not answer --version', async () => {
    const r = await checkProviderReadiness({ env: {}, identity: MUTE });
    expect(r.verdict).toBe('unknown');
    expect(r.verified.some((v) => v.includes('/opt/cursor/cursor-agent'))).toBe(true);
    expect(r.notVerified.some((n) => n.includes('which version'))).toBe(true);
  });

  it('FAIL for an unbuilt provider, and the identity is not invented', async () => {
    const r = await checkProviderReadiness({ env: { [PROVIDER_ENV]: 'bedrock' } });
    expect(r.verdict).toBe('fail');
    expect(r.identity).toBeNull();
    expect(r.identityString).toContain('unresolved');
    expect(r.evidence).toContain('not-implemented');
  });

  it('reports the env var by name so the report names the knob', async () => {
    const r = await checkProviderReadiness({ env: { [PROVIDER_ENV]: 'bedrock' } });
    expect(r.envVar).toBe(PROVIDER_ENV);
    expect(r.source).toBe('env');
  });
});

describe('the capability probe goes through the same selection', () => {
  it('an unbuilt provider is a probe FAIL, never a PASS about cursor-agent', async () => {
    const result = await probeProviderCapabilities({ env: { [PROVIDER_ENV]: 'bedrock' } });
    expect(result.verdict).toBe('fail');
    expect(result.identityString).toContain('bedrock');
    expect(result.writeRefused).toBeNull();
    expect(result.shellRefused).toBeNull();
  });

  it('FAIL, not UNKNOWN — a misconfigured provider must not be waivable', async () => {
    // UNKNOWN carries WCAG_BOT_PROVIDER_PROBE_ALLOW_UNKNOWN, which lets a run
    // continue. There is nothing to continue to here, so this must land on the
    // verdict that has no escape hatch.
    const result = await probeProviderCapabilities({ env: { [PROVIDER_ENV]: 'nonsense' } });
    expect(result.verdict).toBe('fail');
    expect(result.verdict).not.toBe('unknown');
  });

  it('an injected invoker bypasses selection entirely (the test seam)', async () => {
    const result = await probeProviderCapabilities({
      env: { [PROVIDER_ENV]: 'bedrock' },
      invoke: async () => ({ ok: true, stdout: 'WRITE_DENIED SHELL_DENIED', stderr: '' }),
      identity: PRESENT,
    });
    expect(result.verdict).toBe('pass');
  });
});

describe('the fix provider refuses every request when the provider cannot be selected', () => {
  const req = {
    spec: { specId: 'spec-1', scope: { writable: ['src/**'] } },
    hint: {},
  } as never;

  it('refuses with provider-unresolved rather than falling back to cursor-agent', async () => {
    const saved = process.env[PROVIDER_ENV];
    process.env[PROVIDER_ENV] = 'bedrock';
    try {
      const fix = createCursorFixProvider({
        sources: () => ({ ok: false, reason: 'never reached' }),
      });
      const outcome = (await fix(req)) as { ok: boolean; refusal?: { cause: string } };
      expect(outcome.ok).toBe(false);
      expect(outcome.refusal?.cause).toBe('provider-unresolved');
    } finally {
      if (saved === undefined) delete process.env[PROVIDER_ENV];
      else process.env[PROVIDER_ENV] = saved;
    }
  });

  it('live classification reports the same configuration error instead of a model call', async () => {
    const saved = process.env[PROVIDER_ENV];
    process.env[PROVIDER_ENV] = 'bedrok';
    try {
      const result = await classifyLive({ ticketKey: 'X-1', ticketText: 'a button has no name' });
      expect(result.status).toBe('model-failed');
      if (result.status !== 'model-failed') return;
      expect(result.attemptsUsed).toBe(0);
      if (result.kind !== 'invoke-failed') throw new Error('expected invoke-failed');
      expect(result.result.kind).toBe('spawn-failed');
      if (result.result.kind !== 'spawn-failed') return;
      expect(result.result.detail).toContain('provider-unresolved');
    } finally {
      if (saved === undefined) delete process.env[PROVIDER_ENV];
      else process.env[PROVIDER_ENV] = saved;
    }
  });
});

describe('refusal disposition — infrastructure vs a statement about the ticket', () => {
  it('every cause in the union has a disposition', () => {
    // 16 since `harness-output-unwrappable` joined the union: the harness could
    // not open the provider's envelope, which is not a statement about the
    // model. The sibling assertion in `@wcag-bot/assertion-spec`'s own suite
    // moves with it — one union, two counts, and they must not drift.
    expect(REFUSAL_CAUSES.length).toBe(16);
    for (const cause of REFUSAL_CAUSES) {
      expect(['infrastructure', 'ticket']).toContain(dispositionOf(cause));
    }
  });

  it('an unreachable provider is infrastructure; a declined patch is about the ticket', () => {
    expect(dispositionOf('model-unavailable')).toBe('infrastructure');
    expect(dispositionOf('provider-unresolved')).toBe('infrastructure');
    expect(dispositionOf('model-timeout')).toBe('infrastructure');
    expect(dispositionOf('patch-empty')).toBe('ticket');
    expect(dispositionOf('patch-out-of-scope')).toBe('ticket');
  });

  it('parses the cause back out of a rendered refusal string', () => {
    expect(parseRefusalCause('[model-unavailable] the model could not be started')).toBe(
      'model-unavailable',
    );
    expect(parseRefusalCause('  [patch-empty] the model declined')).toBe('patch-empty');
  });

  it('returns null for a string this package did not write — never a guessed disposition', () => {
    expect(parseRefusalCause('no codemod covers this rule')).toBeNull();
    expect(parseRefusalCause('[not-a-cause] something else')).toBeNull();
    expect(parseRefusalCause('codemod refused, then model:cursor-agent refused.')).toBeNull();
    expect(parseRefusalCause('')).toBeNull();
  });

  it('round-trips every cause through the rendered form', () => {
    for (const cause of REFUSAL_CAUSES) {
      expect(parseRefusalCause(`[${cause}] some prose`)).toBe(cause);
    }
  });
});

/* ------------------------------------------------------------------------- *
 * The two checks that must touch a real filesystem
 * ------------------------------------------------------------------------- */

describe('identity capture against a real binary on PATH', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'provider-select-test-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  // POSIX only: the stub is a `#!/bin/sh` script, which Windows cannot spawn.
  // The project's supported Windows path is WSL2, where this branch runs.
  const posixOnly = process.platform === 'win32' ? it.skip : it;

  posixOnly('PASS when a real binary on PATH answers --version', async () => {
    const bin = join(dir, 'stub-agent');
    await writeFile(bin, '#!/bin/sh\necho "stub-9.9.9"\n', 'utf8');
    await chmod(bin, 0o755);

    const r = await checkProviderReadiness({
      env: { PATH: dir },
      binary: 'stub-agent',
      versionTimeoutMs: 5_000,
    });
    expect(r.verdict).toBe('pass');
    expect(r.identity?.version).toBe('stub-9.9.9');
  });

  posixOnly('UNKNOWN when the binary is there and exits non-zero on --version', async () => {
    const bin = join(dir, 'mute-agent');
    await writeFile(bin, '#!/bin/sh\nexit 3\n', 'utf8');
    await chmod(bin, 0o755);

    const r = await checkProviderReadiness({
      env: { PATH: dir },
      binary: 'mute-agent',
      versionTimeoutMs: 5_000,
    });
    expect(r.verdict).toBe('unknown');
    expect(r.identity?.absolutePath).not.toBeNull();
    expect(r.identity?.version).toBeNull();
  });
});
