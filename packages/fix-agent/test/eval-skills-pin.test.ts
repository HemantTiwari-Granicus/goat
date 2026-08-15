/**
 * FIX 3 (refuter finding, serious): an eval harness whose
 * `createCursorFixProvider(...)` call omits `skills` inherits whatever
 * `resolveSkillsMode` (`@wcag-bot/skills` `mode.ts`) defaults to on the day it
 * runs -- `'on'`, today. `eval/fix-agent/phase5-fallback.mjs` is LEARNING.md
 * §6's named permanent baseline ("10/10 phase5-fallback" stays the baseline
 * forever) and §4 states the measurement discipline as "skill presence the
 * only variable". Two of its ten tickets (DMSMVR-4584, DMSMVR-5192) match the
 * dialog-modal-focus skill's `appliesTo.ruleKeys`, so the omission silently
 * turned a controlled baseline into an uncontrolled one the moment that skill
 * shipped -- no pin, no banner, nothing in a diff to catch it.
 *
 * This is a **static source check**, not a runtime one. The two real call
 * sites spawn `cursor-agent` and write result files under `eval/`, and this
 * repair's task brief explicitly forbids running them (`ab.mjs`,
 * `phase5-fallback.mjs`) or is otherwise gated behind a live credential
 * (`smoke.mjs`, `RUN_CURSOR_INTEGRATION=1`). So the reproduction here reads
 * the scripts as text instead of importing and executing them.
 *
 * Written to defend the class: `eachCallSitePinsSkills` walks every `.mjs`
 * `.js` `.ts` file under `eval/` (and `probe/`, if that directory exists) and
 * fails on ANY `createCursorFixProvider(` call whose argument object does not
 * mention `skills:` -- not only the one file the report named. A new eval
 * script added later that forgets the pin fails this test the same way
 * `phase5-fallback.mjs` used to.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '../../..');
const evalRoot = join(repoRoot, 'eval');
const probeRoot = join(repoRoot, 'probe');

/**
 * The directories this audit covers: `eval/` always, `probe/` when it exists.
 *
 * `probe/` is **gitignored local scratch** (`.gitignore`: `probe/`), so whether
 * it is present is a property of the checkout, not of the branch — it is absent
 * on `learn/S0-skills` and present on `main`. That is exactly why it is
 * resolved here rather than recorded as a constant: an earlier form of this
 * file asserted `existsSync(probeRoot) === false`, which was a true statement
 * about one branch that went red the moment the branch merged, while the walk
 * below never actually covered `probe/` at all — the doc comment above promised
 * coverage the code did not provide. A probe script that constructs a fixer
 * without pinning `skills:` produces an uncontrolled measurement just as an
 * `eval/` script does, so it is audited on any checkout where it exists.
 */
function auditRoots(): string[] {
  return existsSync(probeRoot) ? [evalRoot, probeRoot] : [evalRoot];
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // Dotfiles/dirs (`.work` staging output, VCS metadata) and dependency
    // trees are never source we authored; `results` is `eval/skills`'
    // gitignored, generated JSON, not a call site.
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'results') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (/\.(mjs|js|ts)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Every paren-balanced argument-list text of `${calleeName}(...)` in
 * `source`. A fixed-width slice after the callee name would break on the
 * first realistic call site -- `sources: (req) => ({ ... })` carries its own
 * parens -- so this counts depth instead of guessing a length, and skips
 * parens that appear inside a string/template literal or a comment so a
 * stray `'('` in a message string cannot desync the count. (It does not
 * specially handle `${...}` interpolation inside a template literal breaking
 * back out of "string" context; none of this repository's call sites do
 * that, and a false result here would fail loudly, not silently pass.)
 */
function extractCallArgs(source: string, calleeName: string): string[] {
  const needle = `${calleeName}(`;
  const calls: string[] = [];
  let searchFrom = 0;
  for (;;) {
    const start = source.indexOf(needle, searchFrom);
    if (start === -1) break;
    const argsStart = start + needle.length;
    let depth = 1;
    let i = argsStart;
    let inLineComment = false;
    let inBlockComment = false;
    let stringChar: string | null = null;
    for (; i < source.length && depth > 0; i++) {
      const c = source[i];
      const next = source[i + 1];
      if (inLineComment) {
        if (c === '\n') inLineComment = false;
        continue;
      }
      if (inBlockComment) {
        if (c === '*' && next === '/') {
          inBlockComment = false;
          i++;
        }
        continue;
      }
      if (stringChar) {
        if (c === '\\') {
          i++;
          continue;
        }
        if (c === stringChar) stringChar = null;
        continue;
      }
      if (c === '/' && next === '/') {
        inLineComment = true;
        i++;
        continue;
      }
      if (c === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') {
        stringChar = c;
        continue;
      }
      if (c === '(') depth++;
      else if (c === ')') depth--;
    }
    calls.push(source.slice(argsStart, i - 1));
    searchFrom = Math.max(i, argsStart + 1);
  }
  return calls;
}

describe('extractCallArgs (test helper self-check)', () => {
  it('is not fooled by a call site whose own arguments contain nested parens', () => {
    const sample =
      "createCursorFixProvider({ sources: (req) => ({ ok: true, sources: { repoRoot: x(req), files: [] } }), skills: 'off' })";
    const [args] = extractCallArgs(sample, 'createCursorFixProvider');
    expect(args).toContain("skills: 'off'");
  });

  it('does not miscount a paren inside a string literal', () => {
    const sample = "createCursorFixProvider({ note: 'unbalanced ( on purpose', skills: 'off' })";
    const [args] = extractCallArgs(sample, 'createCursorFixProvider');
    expect(args).toContain("skills: 'off'");
  });

  it('finds more than one call site in the same file', () => {
    const sample = "a(); createCursorFixProvider({ skills: 'off' }); createCursorFixProvider({ skills: 'on' });";
    const calls = extractCallArgs(sample, 'createCursorFixProvider');
    expect(calls).toHaveLength(2);
  });
});

describe('FIX 3: eval/probe createCursorFixProvider call sites pin skills explicitly', () => {
  it('probe/ is audited whenever it exists -- a gitignored directory must not be a silent hole (recorded, not assumed)', () => {
    // Deliberately NOT `expect(existsSync(probeRoot)).toBe(false)`. That was
    // true on `learn/S0-skills` and false on `main`, i.e. a recorded
    // environmental fact that rots at the first merge. What must hold on every
    // checkout is the weaker, permanent claim: absent, there is nothing to
    // walk; present, it is walked exactly like `eval/`.
    expect(auditRoots().map((r) => relative(repoRoot, r))).toEqual(
      existsSync(probeRoot) ? ['eval', 'probe'] : ['eval'],
    );
  });

  it('the audit actually walked real files (a path bug must not read as "zero offenders")', () => {
    const files = walk(evalRoot);
    const relFiles = files.map((f) => relative(evalRoot, f));
    expect(relFiles).toContain(join('fix-agent', 'phase5-fallback.mjs'));
    expect(relFiles).toContain(join('fix-agent', 'smoke.mjs'));
  });

  it('every createCursorFixProvider(...) call under eval/ (and probe/) names `skills:` -- defends the class, not just the two known files', () => {
    const offenders: string[] = [];
    for (const root of auditRoots()) {
      for (const file of walk(root)) {
        const text = readFileSync(file, 'utf8');
        if (!text.includes('createCursorFixProvider(')) continue;
        for (const args of extractCallArgs(text, 'createCursorFixProvider')) {
          if (!/\bskills\s*:/.test(args)) {
            offenders.push(relative(repoRoot, file));
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('phase5-fallback.mjs -- the named permanent baseline (LEARNING.md §6) -- is pinned skills: off, not merely present', () => {
    const text = readFileSync(join(evalRoot, 'fix-agent', 'phase5-fallback.mjs'), 'utf8');
    const calls = extractCallArgs(text, 'createCursorFixProvider');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/skills\s*:\s*'off'/);
  });

  it('smoke.mjs -- a live one-ticket integration check, not a baseline -- is pinned skills: on, deliberately matching the product default', () => {
    const text = readFileSync(join(evalRoot, 'fix-agent', 'smoke.mjs'), 'utf8');
    const calls = extractCallArgs(text, 'createCursorFixProvider');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/skills\s*:\s*'on'/);
  });

  it('eval/skills/ab.mjs never calls createCursorFixProvider at all -- it renders both sides explicitly via buildPromptWithSkills, so it is not a silent-default risk', () => {
    const text = readFileSync(join(evalRoot, 'skills', 'ab.mjs'), 'utf8');
    expect(text).not.toContain('createCursorFixProvider(');
    expect(text).toMatch(/buildPromptWithSkills\([^)]*'on'/s);
    expect(text).toMatch(/buildPromptWithSkills\([^)]*'off'/s);
  });
});
