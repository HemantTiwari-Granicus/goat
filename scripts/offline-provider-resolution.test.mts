/** Exercises real provider selection and spawn resolution with safe sentinels. */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveInvoker } from '../packages/fix-agent/src/provider-select.ts';
import { createOfflineGuardedEnvironment } from './release-check.mjs';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
const outDir = mkdtempSync(join(tmpdir(), 'goat-offline-provider-'));
const { env, providerBin } = createOfflineGuardedEnvironment({
  outDir,
  inheritedEnv: {
    ...process.env,
    WCAG_BOT_PROVIDER: 'codex-cli',
    WCAG_BOT_CURSOR_BIN: '/host/cursor-agent',
    WCAG_BOT_OFFLINE_FIXTURE_BIN: '/host/fixture',
    OPENAI_API_KEY: 'ambient',
  },
});
assert.equal(env.WCAG_BOT_PROVIDER, undefined, 'release setup must scrub ambient provider selection');
assert.equal(env.WCAG_BOT_OFFLINE_FIXTURE_BIN, undefined, 'release setup must scrub ambient fixture authority');
assert.equal(env.OPENAI_API_KEY, undefined, 'release setup must scrub ambient credentials');
assert.match(env.PATH ?? '', new RegExp(`^${providerBin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:`));

async function rejectsThroughSelection(env: NodeJS.ProcessEnv) {
  const resolution = resolveInvoker({ env });
  assert.equal(resolution.ok, true, 'the real provider selection must resolve before its guarded spawn');
  if (!resolution.ok) return;
  const result = await resolution.invoke({ prompt: 'offline release sentinel', cwd: root, timeoutMs: 5_000 });
  assert.equal(result.ok, false, 'the guard must reject the selected provider process');
  if (!result.ok) assert.match(`${result.stderr ?? ''} ${result.detail ?? ''}`, /rejected provider spawn/);
}

// This production-derived environment resolves the default cursor-agent name
// through the injected binary override, not a host provider binary. Explicit
// ambient values above were scrubbed before resolution.
await rejectsThroughSelection(env);
// Removing that override exercises the other production lock: the ordinary
// default name still resolves through the PATH shim created by the same helper.
const pathOnly = { ...env };
delete pathOnly.WCAG_BOT_CURSOR_BIN;
await rejectsThroughSelection(pathOnly);
process.stdout.write('offline provider resolution guards ambient and default invokers\n');
