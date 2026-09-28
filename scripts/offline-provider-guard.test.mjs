import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

const root = dirname(fileURLToPath(import.meta.url));
const guard = join(root, 'offline-provider-guard.mjs');
const fixture = join(root, 'offline-provider-fixture.mjs');

function run(extra = {}) {
  return spawnSync(process.execPath, [guard, '--mode', 'ask'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      WCAG_BOT_OFFLINE: '1',
      WCAG_BOT_PROVIDER: 'codex-cli',
      WCAG_BOT_CODEX_BIN: '/usr/local/bin/codex',
      OPENAI_API_KEY: 'ambient-secret',
      ...extra,
    },
  });
}

test('rejects an actual provider spawn despite ambient provider configuration', () => {
  const result = run();
  assert.equal(result.status, 78);
  assert.match(result.stderr, /rejected provider spawn/);
  assert.equal(result.stdout, '');
});

test('allows only the explicitly selected offline fixture child', () => {
  const result = run({
    WCAG_BOT_OFFLINE_FIXTURE_BIN: process.execPath,
    WCAG_BOT_OFFLINE_FIXTURE_ARGS: JSON.stringify([fixture]),
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /offline-provider-fixture/);
});
