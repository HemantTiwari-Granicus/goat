/**
 * The verify tool against a real browser.
 *
 * Everything else in this package can be green with the oracle disconnected —
 * a tool that returns a plausible JSON blob passes a schema test. This is the
 * one that proves `wcag_verify_spec` is wired to the real gates, and it asserts
 * **both directions** on the same markup: the unfixed page FAILs and the fixed
 * page PASSes.
 *
 * One direction is not enough, and the repo has paid for that lesson: a gate
 * that detects breakage but cannot recognise a fix reads as working right up
 * until it re-fixes correct code until the budget runs out (CLAUDE.md, the
 * `cae760` finding).
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SessionStore } from '../src/sessions.js';
import { createTools } from '../src/tools.js';
import { compileSpec, verifySpec } from '../src/operations.js';
import type { AssertionSpec } from '@wcag-bot/assertion-spec';

const fixture = (name: string): string =>
  pathToFileURL(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))).href;

const TICKET = {
  key: 'DMSMVR-4569',
  url: 'https://example.test/browse/DMSMVR-4569',
  title: 'The + button has no accessible name',
  body: 'The add button in the notes card is announced as "button" with no name.',
};

function specFor(file: string): AssertionSpec {
  const result = compileSpec({
    key: 'act:97a4e1',
    ticket: TICKET,
    substrate: { kind: 'page', url: fixture(file) },
    targetSelector: '#add',
  });
  if (result.status !== 'compiled') throw new Error(`Gate 0 refused: ${result.reason}`);
  return result.spec;
}

describe('wcag_verify_spec, against a real page', () => {
  it('FAILs the unnamed button and PASSes the named one', async () => {
    const broken = await verifySpec({ spec: specFor('button-unnamed.html') });
    expect(broken.status).toBe('verified');
    if (broken.status !== 'verified') throw new Error('unreachable');
    expect(broken.result.verdict).toBe('FAIL');

    const fixed = await verifySpec({ spec: specFor('button-named.html') });
    expect(fixed.status).toBe('verified');
    if (fixed.status !== 'verified') throw new Error('unreachable');
    expect(fixed.result.verdict).toBe('PASS');

    // The same spec shape in both directions — only the page differs — so the
    // PASS cannot be an artefact of a different, weaker spec.
    expect(broken.result.target.length).toBe(fixed.result.target.length);
  }, 120_000);

  it('reports a spec whose hash no longer matches, rather than verifying it silently', async () => {
    const spec = specFor('button-unnamed.html');
    // The tamper shape that matters: same specId, weaker assertion. `parseSpec`
    // accepts it (only `parseSpecStrict` checks the hash), so without this the
    // verdict would be recorded under the compiled spec's id having been taken
    // against a different spec.
    const edited: AssertionSpec = { ...spec, substrate: { kind: 'page', url: fixture('button-named.html') } };
    const result = await verifySpec({ spec: edited });
    expect(result.status).toBe('verified');
    if (result.status !== 'verified') throw new Error('unreachable');
    expect(result.specIdMatches).toBe(false);

    // …and an untouched spec reports true, or the flag would mean nothing.
    const clean = await verifySpec({ spec });
    expect(clean.status === 'verified' && clean.specIdMatches).toBe(true);
  }, 120_000);

  it('reports an unreachable substrate as INCONCLUSIVE, never as a FAIL', async () => {
    const spec = specFor('button-unnamed.html');
    const missing: AssertionSpec = {
      ...spec,
      substrate: { kind: 'page', url: fixture('no-such-file.html') },
    };
    const result = await verifySpec({ spec: missing });
    // A substrate that will not load says nothing about the code. Calling it a
    // FAIL burns a fix iteration on an infrastructure problem.
    expect(result.status).toBe('substrate-error');
  }, 120_000);

  it('refuses an invalid spec rather than verifying something it did not check', async () => {
    const result = await verifySpec({ spec: { specVersion: 1, assertions: [] } });
    expect(result.status).toBe('invalid-spec');
    if (result.status !== 'invalid-spec') throw new Error('unreachable');
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it('runs end to end through the tool surface: compile → verify', async () => {
    const tools = new Map(createTools(new SessionStore()).map((t) => [t.name, t]));

    const compiled = await tools.get('wcag_compile_spec')!.handle({
      key: 'act:97a4e1',
      ticket: TICKET,
      substrate: { kind: 'page', url: fixture('button-unnamed.html') },
      targetSelector: '#add',
    });
    const compiledBody = JSON.parse(compiled.content.at(-1)!.text) as { status: string; spec: AssertionSpec };
    expect(compiledBody.status).toBe('compiled');

    const verified = await tools.get('wcag_verify_spec')!.handle({ spec: compiledBody.spec });
    expect(verified.content[0]?.text.startsWith('FAIL')).toBe(true);
    const verifiedBody = JSON.parse(verified.content.at(-1)!.text) as { verdict: string; gates: unknown[] };
    expect(verifiedBody.verdict).toBe('FAIL');
    expect(verifiedBody.gates.length).toBeGreaterThan(0);
  }, 120_000);
});
