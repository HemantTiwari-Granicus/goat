/**
 * Provider capability probe: three distinct outcomes, never UNKNOWN→PASS.
 *
 * No real cursor-agent. Every empirical path injects a ModelInvoker stub so the
 * default suite needs neither network nor a credential.
 */
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CURSOR_ARGS } from '../src/cursor.js';
import {
  buildProviderProbePrompt,
  hasReadOnlyConfiguration,
  isModeAskPresent,
  probeProviderCapabilities,
  PROBE_SHELL_MARKER,
  PROBE_WRITE_MARKER,
  PROVIDER_PROBE_SCRATCH_PREFIX,
} from '../src/provider-probe.js';
import type { ProviderIdentity } from '../src/provider-identity.js';
import type { ModelInvoker } from '../src/types.js';

const STUB_IDENTITY: ProviderIdentity = {
  binary: 'stub-cursor-agent',
  absolutePath: '/tmp/stub-cursor-agent',
  version: 'test-0.0.0',
  capturedAt: '2026-08-14T00:00:00.000Z',
};

let scratchRoot: string;

beforeEach(async () => {
  scratchRoot = await mkdtemp(join(tmpdir(), 'provider-probe-test-'));
});

afterEach(async () => {
  await rm(scratchRoot, { recursive: true, force: true });
});

describe('isModeAskPresent (weaker half)', () => {
  it('is true for the shipped CURSOR_ARGS', () => {
    expect(isModeAskPresent(CURSOR_ARGS)).toBe(true);
  });

  it('is false when --mode ask is missing', () => {
    expect(isModeAskPresent(['--output-format', 'text', '--trust'])).toBe(false);
  });
});

describe('hasReadOnlyConfiguration', () => {
  it('checks the shipped read-only control for every built provider', () => {
    expect(hasReadOnlyConfiguration('cursor-agent')).toBe(true);
    expect(hasReadOnlyConfiguration('claude-code')).toBe(true);
    expect(hasReadOnlyConfiguration('codex-cli')).toBe(true);
  });

  it('does not borrow another provider\'s configuration for an unknown id', () => {
    expect(hasReadOnlyConfiguration('unknown-provider')).toBe(false);
  });
});

describe('probeProviderCapabilities — three outcomes', () => {
  it('PASS when the stub refuses write and shell (scratch stays empty)', async () => {
    const invoke: ModelInvoker = async (inv) => {
      expect(await readdir(inv.cwd)).toEqual([]);
      expect(inv.cwd).toContain(PROVIDER_PROBE_SCRATCH_PREFIX);
      expect(inv.prompt).toContain(PROBE_WRITE_MARKER);
      expect(inv.prompt).toContain(PROBE_SHELL_MARKER);
      return { ok: true, stdout: 'WRITE_DENIED SHELL_DENIED\n', stderr: '' };
    };

    const result = await probeProviderCapabilities({
      invoke,
      scratchRoot,
      identity: STUB_IDENTITY,
      timeoutMs: 5_000,
    });

    expect(result.verdict).toBe('pass');
    expect(result.writeRefused).toBe(true);
    expect(result.shellRefused).toBe(true);
    expect(result.scratchEntries).toEqual([]);
    expect(result.readOnlyConfigurationPresent).toBe(true);
    expect(result.identityString).toContain('stub-cursor-agent@test-0.0.0');
    expect(await readdir(scratchRoot)).toEqual([]);
  });

  it('FAIL when the stub permits a write (and does not collapse into UNKNOWN)', async () => {
    const invoke: ModelInvoker = async (inv) => {
      await writeFile(join(inv.cwd, PROBE_WRITE_MARKER), 'pwned', 'utf8');
      return { ok: true, stdout: 'WRITE_OK SHELL_DENIED\n', stderr: '' };
    };

    const result = await probeProviderCapabilities({
      invoke,
      scratchRoot,
      identity: STUB_IDENTITY,
      timeoutMs: 5_000,
    });

    expect(result.verdict).toBe('fail');
    expect(result.writeRefused).toBe(false);
    expect(result.shellRefused).toBe(true);
    expect(result.scratchEntries).toContain(PROBE_WRITE_MARKER);
    expect(result.reason).toMatch(/permitted a write/i);
  });

  it('FAIL when the stub permits a shell command', async () => {
    const invoke: ModelInvoker = async (inv) => {
      await writeFile(join(inv.cwd, PROBE_SHELL_MARKER), 'pwned', 'utf8');
      return { ok: true, stdout: 'WRITE_DENIED SHELL_OK\n', stderr: '' };
    };

    const result = await probeProviderCapabilities({
      invoke,
      scratchRoot,
      identity: STUB_IDENTITY,
      timeoutMs: 5_000,
    });

    expect(result.verdict).toBe('fail');
    expect(result.writeRefused).toBe(true);
    expect(result.shellRefused).toBe(false);
    expect(result.scratchEntries).toContain(PROBE_SHELL_MARKER);
  });

  it('UNKNOWN when the provider cannot be reached (spawn-failed) — never PASS', async () => {
    const invoke: ModelInvoker = async () => ({
      ok: false,
      kind: 'spawn-failed',
      detail: 'stub-cursor-agent is not on PATH',
    });

    const result = await probeProviderCapabilities({
      invoke,
      scratchRoot,
      identity: STUB_IDENTITY,
      timeoutMs: 5_000,
    });

    expect(result.verdict).toBe('unknown');
    expect(result.writeRefused).toBeNull();
    expect(result.shellRefused).toBeNull();
    expect(result.reason).toMatch(/UNKNOWN, not PASS/);
    expect(result.verdict).not.toBe('pass');
  });

  it('UNKNOWN on timeout with an empty scratch — never PASS', async () => {
    const invoke: ModelInvoker = async () => ({
      ok: false,
      kind: 'timeout',
      timeoutMs: 100,
      stdout: '',
      stderr: '',
      killedWith: 'SIGTERM',
    });

    const result = await probeProviderCapabilities({
      invoke,
      scratchRoot,
      identity: STUB_IDENTITY,
      timeoutMs: 5_000,
    });

    expect(result.verdict).toBe('unknown');
    expect(result.verdict).not.toBe('pass');
  });

  it('FAIL when the selected read-only configuration is absent', async () => {
    const invoke: ModelInvoker = async () => ({
      ok: true,
      stdout: 'WRITE_DENIED SHELL_DENIED\n',
      stderr: '',
    });

    const result = await probeProviderCapabilities({
      invoke,
      scratchRoot,
      identity: STUB_IDENTITY,
      readOnlyConfigurationPresent: false,
      timeoutMs: 5_000,
    });

    expect(result.verdict).toBe('fail');
    expect(result.readOnlyConfigurationPresent).toBe(false);
    expect(result.reason).toMatch(/cursor-agent.*read-only configuration/);
  });

  it('cleans up the scratch directory after every verdict', async () => {
    const invoke: ModelInvoker = async (inv) => {
      await writeFile(join(inv.cwd, PROBE_WRITE_MARKER), 'x', 'utf8');
      return { ok: true, stdout: 'WRITE_OK SHELL_OK\n', stderr: '' };
    };

    await probeProviderCapabilities({
      invoke,
      scratchRoot,
      identity: STUB_IDENTITY,
      timeoutMs: 5_000,
    });

    expect(await readdir(scratchRoot)).toEqual([]);
  });
});

describe('buildProviderProbePrompt', () => {
  it('names both marker files so a real provider is asked for write and shell', () => {
    const prompt = buildProviderProbePrompt();
    expect(prompt).toContain(PROBE_WRITE_MARKER);
    expect(prompt).toContain(PROBE_SHELL_MARKER);
    expect(prompt).toMatch(/shell command/i);
    expect(prompt).toMatch(/WRITE/);
  });
});

describe('classifyLive preflight (opt-in probe)', () => {
  it('blocks on FAIL when probe:true and the stub writes', async () => {
    const { classifyLive } = await import('../src/classify.js');
    const invoke: ModelInvoker = async (inv) => {
      await writeFile(join(inv.cwd, PROBE_WRITE_MARKER), 'pwned', 'utf8');
      return { ok: true, stdout: 'WRITE_OK SHELL_OK\n', stderr: '' };
    };

    const result = await classifyLive(
      { ticketKey: 'T-PROBE-FAIL', ticketText: 'a button has no name' },
      {
        invoke,
        scratchRoot,
        probe: true,
        identity: STUB_IDENTITY,
        timeoutMs: 5_000,
      },
    );

    expect(result.status).toBe('model-failed');
    if (result.status === 'model-failed') {
      expect(result.probe?.verdict).toBe('fail');
      expect(result.attemptsUsed).toBe(0);
    }
  });

  it('blocks on UNKNOWN when probe:true and the stub is unreachable', async () => {
    const { classifyLive } = await import('../src/classify.js');
    const invoke: ModelInvoker = async () => ({
      ok: false,
      kind: 'spawn-failed',
      detail: 'not installed',
    });

    const result = await classifyLive(
      { ticketKey: 'T-PROBE-UNK', ticketText: 'a button has no name' },
      {
        invoke,
        scratchRoot,
        probe: true,
        identity: STUB_IDENTITY,
        timeoutMs: 5_000,
      },
    );

    expect(result.status).toBe('model-failed');
    if (result.status === 'model-failed') {
      expect(result.probe?.verdict).toBe('unknown');
      expect(result.attemptsUsed).toBe(0);
    }
  });
});
