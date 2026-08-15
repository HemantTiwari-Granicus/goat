#!/usr/bin/env node
// Fails (non-zero exit) on any dead relative link found in any *.md file in the repo.
//
// Checks two shapes of reference:
//   1. Markdown links: [text](relative/path.md) — resolved against the citing
//      file's own directory, per normal Markdown semantics. Checked repo-wide.
//   2. Inline-code path citations: `some/path/file.ext` — a backtick-wrapped
//      token that looks like a repo-root-relative file path. This check is
//      DELIBERATELY SCOPED TO CLAUDE.md ONLY (see CODE_CITATION_SCOPE below).
//      Extending it repo-wide was tried while building this checker and
//      surfaces a large *pre-existing* backlog unrelated to any file this
//      phase moved: a `probe/` directory that plenty of docs cite
//      (`probe/meta-refresh.mjs`, `probe/d9-adversarial.mjs`,
//      `probe/cross-engine-tab-order.mjs`, `probe/at-flake.mjs`) does not
//      exist anywhere in this repo (`git ls-files | grep '^probe/'` is
//      empty), plus many in-prose snippets that are relative to whatever
//      package a document happens to be discussing (`src/index.ts`,
//      `test/foo.ts`) and were never meant to resolve from the repo root.
//      Sorting genuine dead citations from that noise needs per-citation
//      judgment this phase does not have standing to exercise across ~20
//      unrelated documents — see the Phase 1 report's "what I could not
//      verify" section. Restricting this check to CLAUDE.md keeps it doing
//      exactly the one job the Phase 1 ticket asked for (surface the
//      `probe/meta-refresh.mjs` citation) without a checker that "fails" on
//      a hundred unrelated pre-existing gaps it has no way to fix correctly.
//
// Anchors (`#fragment`) are stripped before existence-checking; this checker
// does not verify that a heading exists inside the target, only that the
// target file/directory does.
//
// Scope is deliberately narrow: this checks that referenced files exist. It
// does not lint markdown syntax, does not follow http(s) links, and does not
// resolve links inside fenced code blocks (```...```) since those are
// examples, not citations.
const CODE_CITATION_SCOPE = new Set(['CLAUDE.md']);

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXCLUDED_DIRS = new Set(['node_modules', '.git', '.worktrees']);
const CODE_PATH_EXTS = new Set([
  '.md', '.mjs', '.cjs', '.js', '.ts', '.tsx', '.jsx', '.mts', '.cts',
  '.json', '.svg', '.css', '.scss', '.yaml', '.yml', '.sh', '.html',
]);

// A single, explicitly-listed, commented allowlist. Exact (file, raw text)
// pairs only — no patterns, no globs. Each entry names the phase that owns
// removing it. This must never grow silently; every entry here is a defect
// this checker intentionally reports as "known" rather than "new".
// Phase 1 originally carried 12 CLAUDE.md entries here — 11 caused by its own
// moves, plus the pre-existing `probe/meta-refresh.mjs` gap — because Phase 1
// was forbidden from editing CLAUDE.md. All 12 were repaired immediately after
// the Phase 1 merge and removed from this list; CLAUDE.md's references now
// resolve, so nothing about it is excused here any more.
//
// The two remaining entries are genuine pre-existing content defects that
// predate the reorg entirely (verified against the pre-reorg-2026-08-15 tag),
// not path breakage. Each is exact and explicit — no pattern, no
// directory-wide exemption — so this list cannot silently grow to cover an
// unrelated future break.
const ALLOWLIST = [
  {
    file: 'docs/history/sessions/2026-08-14-e2e-walk.md',
    text: 'file',
    reason:
      "Pre-existing content defect, unrelated to the Phase 1 sweep: the link target is the " +
      "literal placeholder text \"file\", not a path — present verbatim before this phase moved " +
      "the document (verified against the pre-reorg-2026-08-15 tag). Session reports are never " +
      "rewritten by this phase; there is also no way to infer the intended external target.",
  },
  {
    file: 'eval/mosaic/README.md',
    text: '../../REPORT.md',
    reason:
      "Pre-existing dangling reference, unrelated to the Phase 1 sweep: REPORT.md does not exist " +
      "anywhere in the working tree and did not exist at the pre-reorg-2026-08-15 tag either " +
      "(git history shows it was deleted long before this phase). eval/ is out of scope to move " +
      "or repair here.",
  },
];

function isAllowlisted(file, text) {
  return ALLOWLIST.some((e) => e.file === file && e.text === text);
}

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (EXCLUDED_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (name.endsWith('.md')) out.push(full);
  }
}

function stripFencedCode(content) {
  // Blank out fenced code blocks (```...```) so example paths inside them are
  // never treated as citations, while preserving line numbers.
  return content.replace(/```[\s\S]*?```/g, (block) =>
    block.replace(/[^\n]/g, ' '),
  );
}

function findMarkdownLinks(content) {
  const links = [];
  const re = /\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m;
  while ((m = re.exec(content))) {
    links.push({ index: m.index, target: m[2] });
  }
  return links;
}

// Deliberately narrow: only citations rooted at `probe/`, the one prefix the
// Phase 1 ticket named. Package-relative shorthand like `ax/retarget.ts` or
// `test/engine-rules.test.ts` (meant to be read in the context of whatever
// package the surrounding prose names, not from the repo root) is common
// throughout CLAUDE.md and is NOT what this check is for — see the file-level
// comment above for why a repo-root resolver cannot safely judge those.
function findCodePathCitations(content) {
  const hits = [];
  const re = /`([^`\n]+)`/g;
  let m;
  while ((m = re.exec(content))) {
    const text = m[1];
    if (!text.startsWith('probe/')) continue;
    if (/\s/.test(text)) continue;
    if (/[*?<>{}$]/.test(text)) continue;
    const ext = extname(text.split('#')[0]);
    if (!CODE_PATH_EXTS.has(ext)) continue;
    hits.push({ index: m.index, target: text });
  }
  return hits;
}

function lineOf(content, index) {
  return content.slice(0, index).split('\n').length;
}

function isExternal(target) {
  return /^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith('./') && !target.startsWith('../');
}

function checkFile(file, content, results) {
  const relFile = file.slice(REPO_ROOT.length + 1);
  const stripped = stripFencedCode(content);
  const seen = new Set();

  for (const { index, target } of findMarkdownLinks(stripped)) {
    if (isExternal(target)) continue;
    const [pathPart] = target.split('#');
    if (pathPart === '') continue; // pure same-file anchor
    const resolved = resolve(dirname(file), decodeURIComponent(pathPart));
    const key = `md:${pathPart}`;
    if (seen.has(key)) continue;
    if (!existsSync(resolved)) {
      if (isAllowlisted(relFile, pathPart)) {
        results.knownFailing.push({ file: relFile, line: lineOf(content, index), text: pathPart });
      } else {
        results.dead.push({ file: relFile, line: lineOf(content, index), text: pathPart, kind: 'markdown-link' });
      }
    }
    seen.add(key);
  }

  const codeCitations = CODE_CITATION_SCOPE.has(relFile) ? findCodePathCitations(stripped) : [];
  for (const { index, target } of codeCitations) {
    const [pathPart] = target.split('#');
    const resolved = resolve(REPO_ROOT, pathPart);
    const key = `code:${pathPart}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!existsSync(resolved)) {
      if (isAllowlisted(relFile, pathPart)) {
        results.knownFailing.push({ file: relFile, line: lineOf(content, index), text: pathPart });
      } else {
        results.dead.push({ file: relFile, line: lineOf(content, index), text: pathPart, kind: 'code-citation' });
      }
    }
  }
}

function main() {
  const files = [];
  walk(REPO_ROOT, files);

  const results = { dead: [], knownFailing: [] };
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    checkFile(file, content, results);
  }

  // An allowlist entry that never fires is dead weight pretending to be a
  // guard — fail loudly so the list stays honest.
  const firedKeys = new Set(results.knownFailing.map((r) => `${r.file}\u0000${r.text}`));
  const staleAllowlistEntries = ALLOWLIST.filter(
    (e) => !firedKeys.has(`${e.file}\u0000${e.text}`),
  );

  if (results.knownFailing.length > 0) {
    console.log(`${results.knownFailing.length} known-failing link(s), allowlisted (Phase 2 owns these):`);
    for (const r of results.knownFailing) {
      console.log(`  ${r.file}:${r.line}  \`${r.text}\``);
    }
    console.log('');
  }

  if (staleAllowlistEntries.length > 0) {
    console.log(`${staleAllowlistEntries.length} allowlist entr(y/ies) did not fire — remove them, the link now resolves or no longer exists:`);
    for (const e of staleAllowlistEntries) {
      console.log(`  ${e.file}  \`${e.text}\``);
    }
    console.log('');
  }

  if (results.dead.length === 0 && staleAllowlistEntries.length === 0) {
    console.log(`checked ${files.length} markdown files — 0 dead relative links (excluding ${results.knownFailing.length} allowlisted)`);
    process.exit(0);
  }

  if (results.dead.length > 0) {
    console.log(`${results.dead.length} dead relative link(s):`);
    for (const r of results.dead) {
      console.log(`  ${r.file}:${r.line}  [${r.kind}] \`${r.text}\``);
    }
  }
  process.exit(1);
}

main();
