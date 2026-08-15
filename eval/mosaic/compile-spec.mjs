#!/usr/bin/env node
/**
 * Compile a Gate 0 `pattern:`/`act:` key that needs params into a standalone
 * `AssertionSpec` JSON file, through the repo's own tooling (`@wcag-bot/gate0`
 * + `@wcag-bot/assertion-spec` — no bespoke compiler here).
 *
 * `acceptance.mjs --key` has no `--param` flag by design (the CLI contract
 * fixes the flag set), so a pattern key that declares required params — every
 * `pattern:` key does — cannot compile standalone through `--key` alone. This
 * is that gap's documented way out: produce the spec here, then pass it to
 * `acceptance.mjs --spec <path>`.
 *
 * Usage:
 *   node eval/mosaic/compile-spec.mjs --key <catalogue key> --port <int> \
 *     --story <storybook id> [--args <storybook args string>] \
 *     [--param <name>=<value> ...] --out <path>
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compileFromKey } from '@wcag-bot/gate0';
import { canonicalIframeUrl, withReadinessSetup } from './lib.mjs';

function refuse(message) {
  process.stderr.write(`refused: ${message}\n`);
  process.exit(2);
}

const argv = process.argv.slice(2);
const flags = {};
const params = {};
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (!arg.startsWith('--')) refuse(`unexpected positional argument "${arg}"`);
  const name = arg.slice(2);
  if (name === 'param') {
    const kv = argv[++i];
    if (kv === undefined) refuse('--param requires a value of the form name=value');
    const eq = kv.indexOf('=');
    if (eq <= 0) refuse(`--param must be name=value, not "${kv}"`);
    params[kv.slice(0, eq)] = kv.slice(eq + 1);
    continue;
  }
  const value = argv[++i];
  if (value === undefined) refuse(`--${name} requires a value`);
  flags[name] = value;
}

for (const required of ['key', 'port', 'story', 'out']) {
  if (!flags[required] || flags[required].trim() === '') {
    refuse(`missing required --${required}`);
  }
}
if (!/^\d+$/.test(flags.port)) refuse(`--port must be a positive integer, not "${flags.port}"`);

const harnessUrl = canonicalIframeUrl({ port: Number(flags.port), story: flags.story, args: flags.args });
const substrate = { kind: 'component', harnessUrl, component: flags.story, fixture: 'default' };
const ticket = {
  key: 'mosaic-acceptance',
  url: 'about:blank',
  title: `acceptance: ${flags.story}`,
  body: flags.key,
};

const result = compileFromKey({ key: flags.key, params, ticket, substrate });
if (!result.ok) {
  refuse(result.reason);
}

const spec = withReadinessSetup(result.spec);
const outPath = resolve(flags.out);
writeFileSync(outPath, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
process.stdout.write(`wrote ${outPath}\nspecId ${spec.specId}\ntarget ${spec.target.selector}\nharnessUrl ${spec.substrate.harnessUrl}\n`);
