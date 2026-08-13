/**
 * The number in the PR body must be the number in the diff.
 *
 * Round 15 reproduced the gap: the provider re-punctuated the **whole** file to
 * the majority EOL, and `diffLines` splits on `/\r?\n/`, so a line rewritten
 * from LF to CRLF is a real byte change that the line diff cannot see. On a
 * mixed-EOL file every minority-EOL line was rewritten on disk and counted as
 * zero — a 2002-line git diff reported as `linesChanged = 2`, `checkScope` green
 * against a 400-line ceiling, and the PR body rendering "2".
 *
 * So these tests do not assert about `applyEol` at all. They apply the patch
 * with the real applier into a real git repository and compare **git's** count
 * to the count the provider reports, because that pair disagreeing is the whole
 * defect.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Scope } from '@wcag-bot/assertion-spec';
import { applyPatch, type Patch as CodemodPatch } from '@wcag-bot/codemod';
import { createCursorFixProvider, type ModelFixOutcome } from '../src/provider.js';
import { fixedSources, reconcileEol } from '../src/sources.js';
import type { ModelInvokeResult } from '../src/types.js';
import { SCOPE, SOURCE_REL, makeRequest, makeSpec, replyFixing } from './fixture.js';

/* ------------------------------------------------------------------------- *
 * A real repository, because the claim under test is about git's own diff
 * ------------------------------------------------------------------------- */

const IDENTITY = ['-c', 'user.name=Fix Agent Test', '-c', 'user.email=fix-agent-test@example.invalid'];

/** `core.autocrlf=false` for the same reason `scm-adapter` always passes it: this suite is about bytes. */
function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', ['-c', 'core.autocrlf=false', ...IDENTITY, ...args], { cwd, encoding: 'utf8' });
}

let root: string;
let repoRoot: string;
let scratchRoot: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fix-agent-eol-'));
  repoRoot = join(root, 'repo');
  scratchRoot = join(root, 'scratch');
  mkdirSync(join(repoRoot, dirname(SOURCE_REL)), { recursive: true });
  mkdirSync(scratchRoot, { recursive: true });
  git(root, ['init', '-q', 'repo']);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Exact bytes, committed, so `git diff` afterwards is the diff this patch caused and nothing else. */
function commitSource(text: string): void {
  writeFileSync(join(repoRoot, SOURCE_REL), text);
  git(repoRoot, ['add', '--', SOURCE_REL]);
  git(repoRoot, ['commit', '-q', '-m', 'the file as the repository holds it']);
}

/** git's own answer to "how many lines changed": added + removed, from `--numstat`. */
function gitLinesChanged(): number {
  const out = git(repoRoot, ['diff', '--numstat', '--', SOURCE_REL]).trim();
  if (out === '') return 0;
  const [added, removed] = out.split('\n')[0]?.split('\t') ?? [];
  return Number(added) + Number(removed);
}

const fake = (reply: string) => async (): Promise<ModelInvokeResult> => ({ ok: true, stdout: reply, stderr: '' });

const providerWith = (reply: string) =>
  createCursorFixProvider({
    sources: fixedSources({ repoRoot, files: [SOURCE_REL] }),
    invoke: fake(reply),
    scratchRoot,
    timeoutMs: 1234,
  });

/**
 * Lines joined with the terminator `crlf(i)` chooses, so a fixture can be
 * genuinely mixed rather than "CRLF with a stray `\r` somewhere".
 */
function withEols(lines: readonly string[], crlf: (index: number) => boolean): string {
  return lines.map((line, i) => (i === lines.length - 1 ? line : line + (crlf(i) ? '\r\n' : '\n'))).join('');
}

/* ------------------------------------------------------------------------- *
 * (a) a mixed-EOL file and a one-line change
 * ------------------------------------------------------------------------- */

const LINES = [
  '<ul id="t5192-nav">',
  '  <li><a href="#n1" tabindex="0">Home</a></li>',
  '  <li><a href="#n2" tabindex="-1">Menu Display</a></li>',
  '</ul>',
  '<script>',
  "  if (next >= items.length) { document.getElementById('t5192-content').focus(); return; }",
  '</script>',
  '', // the file ends with a terminator
];
const FIXED_LINE = '  if (next >= items.length) { return; }';

/** 4 CRLF terminators against 3 LF ones — mixed, and CRLF is the majority. */
const MIXED = withEols(LINES, (i) => i === 0 || i === 1 || i === 2 || i === 4);
/** What a model always returns: the whole file, LF throughout. */
const MODEL_REPLY_LF = LINES.map((l) => (l === LINES[5] ? FIXED_LINE : l)).join('\n');

describe('a mixed-EOL file', () => {
  it('reports the number git reports, and rewrites only the line the model changed', async () => {
    commitSource(MIXED);
    const outcome = (await providerWith(replyFixing(MODEL_REPLY_LF))(makeRequest())) as ModelFixOutcome;

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const applied = await applyPatch(outcome.patch as unknown as CodemodPatch, {
      repoRoot,
      scope: SCOPE,
    });
    expect(applied.ok).toBe(true);

    // The whole finding, in one assertion: what the PR body prints is what a
    // reviewer sees in the diff.
    expect(outcome.patch.files[0]?.linesChanged).toBe(gitLinesChanged());
    expect(outcome.patch.files[0]?.linesChanged).toBe(2);

    // …and byte-wise, every untouched line came back with its own terminator.
    const onDisk = readFileSync(join(repoRoot, SOURCE_REL), 'utf8');
    expect(onDisk).toBe(withEols(LINES.map((l) => (l === LINES[5] ? FIXED_LINE : l)), (i) =>
      i === 0 || i === 1 || i === 2 || i === 4 || i === 5,
    ));
    // The changed line takes the file's majority ending; nothing else moved.
    expect(onDisk.split('\r\n').length - 1).toBe(5);
    expect(onDisk.match(/[^\r]\n/g) ?? []).toHaveLength(2);
  });
});

/* ------------------------------------------------------------------------- *
 * (b) round 15's own scenario: a big file and a 400-line ceiling
 * ------------------------------------------------------------------------- */

const BIG_LINES = Array.from({ length: 1002 }, (_, i) => (i === 500 ? '  const label = "";' : `  const row${i} = ${i};`));
/** 501 CRLF against 500 LF: mixed, CRLF the majority, exactly the shape that hid 2000 lines. */
const BIG_MIXED = withEols(BIG_LINES, (i) => i % 2 === 0);
const BIG_REPLY = BIG_LINES.map((l, i) => (i === 500 ? '  const label = "Close";' : l)).join('\n');

describe('the round-15 scenario, re-created', () => {
  it('no longer hides a 2000-line rewrite behind a 400-line ceiling', async () => {
    commitSource(BIG_MIXED);
    const spec = makeSpec({ scope: { ...SCOPE, maxLinesChanged: 400 } as Scope });
    const outcome = (await providerWith(replyFixing(BIG_REPLY))(makeRequest({ spec }))) as ModelFixOutcome;

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const applied = await applyPatch(outcome.patch as unknown as CodemodPatch, { repoRoot, scope: spec.scope });
    expect(applied.ok).toBe(true);

    const reported = outcome.patch.files[0]?.linesChanged as number;
    const real = gitLinesChanged();
    // Before the fix: reported 2, git reported 1002 — `checkScope` waved
    // through a diff 2.5× its own ceiling because the ceiling never saw it.
    expect(reported).toBe(real);
    expect(real).toBe(2);
    expect(real).toBeLessThanOrEqual(spec.scope.maxLinesChanged);
  });
});

/* ------------------------------------------------------------------------- *
 * (c) a reply that differs only in its line endings
 * ------------------------------------------------------------------------- */

describe('a reply that is the same file with different line endings', () => {
  it('is an empty patch, refused — not a zero-line patch that rewrites the file', async () => {
    commitSource(MIXED);
    const unchangedLf = LINES.join('\n');
    const outcome = (await providerWith(replyFixing(unchangedLf))(makeRequest())) as ModelFixOutcome;

    // The runner's empty-patch semantics, met one layer earlier.
    expect(outcome.ok).toBe(false);
    expect(outcome.refusal?.cause).toBe('patch-no-change');

    // Nothing reached disk, and nothing would have: the effective patch is empty.
    expect(readFileSync(join(repoRoot, SOURCE_REL), 'utf8')).toBe(MIXED);
    expect(gitLinesChanged()).toBe(0);
  });
});

/* ------------------------------------------------------------------------- *
 * `reconcileEol` on its own, for the alignments a naive version gets wrong
 * ------------------------------------------------------------------------- */

describe('reconcileEol', () => {
  it('returns the original bytes when only the line endings differ', () => {
    const original = 'a\r\nb\nc\r\n';
    expect(reconcileEol(original, 'a\nb\nc\n', '\r\n')).toBe(original);
    expect(reconcileEol(original, 'a\r\nb\r\nc\r\n', '\n')).toBe(original);
  });

  it('keeps untouched bytes across an INSERTION, which shifts every later index', () => {
    // The case that breaks comparing line i to line i: after an inserted line,
    // nothing lines up, so a naive version re-punctuates the whole rest of the
    // file — the defect again, one line lower down.
    expect(reconcileEol('a\r\nb\nc\r\n', 'a\nNEW\nb\nc\n', '\r\n')).toBe('a\r\nNEW\r\nb\nc\r\n');
  });

  it('keeps untouched bytes across a DELETION', () => {
    expect(reconcileEol('a\r\nb\nc\r\n', 'a\nc\n', '\r\n')).toBe('a\r\nc\r\n');
  });

  it('gives the majority ending to a line that is genuinely new, and only to that line', () => {
    expect(reconcileEol('a\nb\r\nc\n', 'a\nCHANGED\nc\n', '\n')).toBe('a\nCHANGED\nc\n');
  });

  it('leaves a file with no trailing newline without one', () => {
    expect(reconcileEol('a\r\nb', 'a\nB', '\r\n')).toBe('a\r\nB');
  });

  it('supplies a terminator when the original last line grows one', () => {
    // `b` had no ending because it was last; it is not last any more, and the
    // majority is the only defensible answer for a terminator that never existed.
    expect(reconcileEol('a\r\nb', 'a\nb\nc\n', '\r\n')).toBe('a\r\nb\r\nc\r\n');
  });
});
