#!/usr/bin/env node
/**
 * Diff hygiene for a fix branch, before a human reads it.
 *
 * Every check here was written because it fired on a real branch on
 * 2026-08-21 and cost a review round — see
 * docs/history/sessions/2026-08-21-move-1-close-the-circuit.md.
 *
 * Usage:
 *   node scripts/check-diff-hygiene.mjs --repo <abs path> --base <ref> [--head <ref>]
 *     [--worktree] [--comment-warn-at <n>] [--json <out path>]
 *
 * `--head` defaults to HEAD. Omit nothing else: the base ref is the whole
 * question and is never inferred.
 * `--worktree` compares that base with tracked, staged, and untracked
 * working-tree content and is mutually exclusive with an explicit `--head`.
 *
 * Exit codes:
 *   0  no failures (warnings may still be printed — read them)
 *   1  at least one FAIL
 *   2  usage error, or a repo/ref this script could not read
 *
 * FAIL is reserved for findings with no judgment in them: line-ending churn,
 * a whitespace-inflated diff, and a stray editor/patch artifact. Everything a
 * human has to weigh — comment volume, disabled-looking code, deprecated
 * identifiers, an unrecognised file type — is a WARNING that names the lines
 * and stays out of the way.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, statSync, lstatSync, readlinkSync, realpathSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { scanArtifacts } from './diff-hygiene/artifacts.mjs';
import { tmpdir } from 'node:os';
import { classifyEndings, findLineEndingChurn } from './diff-hygiene/line-endings.mjs';
import { scanComments } from './diff-hygiene/comments.mjs';
import {
  findDeprecatedUsage,
  importedPackages,
  namesAMigration,
  parseDeprecated,
  relativeImports,
} from './diff-hygiene/deprecations.mjs';

const USAGE = `Usage:
  node scripts/check-diff-hygiene.mjs --repo <abs path> --base <ref> [--head <ref>]
    [--worktree] [--comment-warn-at <n>] [--json <out path>]`;

class UsageError extends Error {}

export function parseArgs(argv) {
  const out = { head: 'HEAD', commentWarnAt: 8 };
  let explicitHead = false;
  for (let i = 0; i < argv.length;) {
    const flag = argv[i];
    if (flag === '--worktree') {
      out.worktree = true;
      i += 1;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined) throw new UsageError(`${flag} needs a value`);
    switch (flag) {
      case '--repo': out.repo = value; break;
      case '--base': out.base = value; break;
      case '--head': out.head = value; explicitHead = true; break;
      case '--json': out.json = value; break;
      case '--comment-warn-at': {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 0) throw new UsageError(`--comment-warn-at must be a non-negative integer, got ${value}`);
        out.commentWarnAt = n;
        break;
      }
      default: throw new UsageError(`unknown flag ${flag}`);
    }
    i += 2;
  }
  for (const required of ['repo', 'base']) {
    if (out[required] === undefined || out[required] === '') {
      throw new UsageError(`--${required} is required`);
    }
  }
  if (out.worktree && explicitHead) {
    throw new UsageError('--worktree cannot be combined with --head');
  }
  return out;
}

function git(repo, args, { binary = false } = {}) {
  const r = spawnSync('git', ['-C', repo, ...args], {
    encoding: binary ? 'buffer' : 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) {
    const err = binary ? r.stderr?.toString('utf8') : r.stderr;
    throw new UsageError(`git ${args.join(' ')} failed: ${(err ?? '').trim()}`);
  }
  return r.stdout;
}

function untrackedFiles(repo, worktree) {
  if (!worktree) return [];
  return git(repo, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
}

function addedFiles(repo, base, head, worktree, inventory) {
  if (worktree) {
    return inventory.files.filter(path => !inventory.renames.has(path)
      && blobBytes(repo, base, path) === null
      && blobBytes(repo, head, path, true) !== null);
  }
  return git(repo, ['diff', '--diff-filter=A', '--name-only', '-z', `${base}...${head}`, '--'])
    .split('\0').filter(Boolean);
}

function diffTarget(base, head, worktree) {
  return worktree ? base : `${base}...${head}`;
}

function changedFiles(repo, base, head, worktree) {
  const target = diffTarget(base, head, worktree);
  const records = git(repo, ['diff', '--name-status', '-z', target, '--']).split('\0');
  const diffFiles = [];
  const renames = new Map();
  for (let i = 0; i < records.length && records[i];) {
    const status = records[i++];
    const before = records[i++];
    if (status.startsWith('R') || status.startsWith('C')) {
      const after = records[i++];
      diffFiles.push(after);
      renames.set(after, before);
    } else {
      diffFiles.push(before);
    }
  }
  const untracked = untrackedFiles(repo, worktree);
  const diffSet = new Set(diffFiles);
  const renamedFrom = new Map([...renames].map(([after, before]) => [before, after]));
  const overrides = new Map();
  const untrackedOnly = [];
  let tempDir;
  const override = (path, beforeBytes, afterBytes, forceChanged = false) => {
    tempDir ??= mkdtempSync(join(tmpdir(), 'diff-hygiene-'));
    const before = join(tempDir, `${overrides.size}-before`);
    const after = join(tempDir, `${overrides.size}-after`);
    writeFileSync(before, beforeBytes);
    writeFileSync(after, afterBytes);
    overrides.set(path, { before, after, sameBytes: !forceChanged && beforeBytes.equals(afterBytes) });
  };
  try {
    for (const path of untracked) {
      const renamedTo = renamedFrom.get(path);
      if (!diffSet.has(path) && renamedTo === undefined) {
        untrackedOnly.push(path);
        continue;
      }
      // Git excludes a recreated path from the index, even when it is present
      // on disk. Replace its diff entry with a base-to-disk comparison.
      override(path, blobBytes(repo, base, path) ?? Buffer.alloc(0), blobBytes(repo, head, path, true) ?? Buffer.alloc(0));
      if (renamedTo !== undefined) {
        // A staged rename plus a recreated source is a copy in the disk
        // candidate. Git's rename entry omits the new file's added lines.
        diffFiles.push(path);
        override(renamedTo, Buffer.alloc(0), blobBytes(repo, head, renamedTo, true) ?? Buffer.alloc(0), true);
        renames.delete(renamedTo);
      }
    }
  } catch (error) {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
    throw error;
  }
  return {
    files: [...new Set([...diffFiles, ...untrackedOnly])].filter((path) => !overrides.get(path)?.sameBytes),
    untrackedOnly,
    overrides,
    renames,
    tempDir,
  };
}

function blobBytes(repo, ref, path, worktree = false) {
  if (worktree) {
    try {
      const parts = path.split('/');
      if (parts.some((part) => part === '' || part === '.' || part === '..')) return null;
      let full = realpathSync(repo);
      for (const part of parts.slice(0, -1)) {
        full = join(full, part);
        if (!lstatSync(full).isDirectory()) return null;
      }
      full = join(full, parts.at(-1));
      const stat = lstatSync(full);
      if (stat.isSymbolicLink()) return readlinkSync(full, { encoding: 'buffer' });
      return stat.isFile() ? readFileSync(full) : null;
    } catch { return null; }
  }
  const r = spawnSync('git', ['-C', repo, 'show', `${ref}:${path}`], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

// The comment and deprecation checks read source, not prose. A markdown
// bullet (`* item`) parses as a block-comment body line, and an evidence
// bundle committed on the fix branch is thousands of them — enough to bury
// the handful of added comments the check exists to surface. Line endings and
// diff size still cover every changed file, because churn in a text file is
// churn.
const SOURCE_EXTENSIONS = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts', 'css', 'scss', 'vue', 'svelte']);

export function isSourceFile(path) {
  const base = path.split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return false;
  return SOURCE_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

function patchAddedLines(diff, path) {
  const out = [];
  let inHunk = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('@@ ')) { inHunk = true; continue; }
    if (line.startsWith('diff --git ')) { inHunk = false; continue; }
    if (inHunk && line.startsWith('+')) out.push({ path, line: line.slice(1).replace(/\r$/, '') });
  }
  return out;
}

function noIndexDiff(before, after, args) {
  const r = spawnSync('git', ['diff', '--no-index', ...args, '--', before, after], {
    encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0 && r.status !== 1) {
    throw new UsageError(`git diff --no-index failed: ${(r.stderr ?? '').trim()}`);
  }
  return r.stdout;
}

function addedLines(repo, base, head, worktree, inventory) {
  const out = [];
  for (const path of inventory.files) {
    if (!isSourceFile(path)) continue;
    if (inventory.untrackedOnly.includes(path)) continue;
    const overlap = inventory.overrides.get(path);
    const pathspec = (inventory.renames.has(path) ? [inventory.renames.get(path), path] : [path])
      .map((name) => `:(literal)${name}`);
    const diff = overlap
      ? noIndexDiff(overlap.before, overlap.after, ['-w', '--unified=0'])
      : git(repo, ['diff', '-w', '--unified=0', diffTarget(base, head, worktree), '--', ...pathspec]);
    out.push(...patchAddedLines(diff, path));
  }
  for (const untracked of inventory.untrackedOnly) {
    if (!isSourceFile(untracked)) continue;
    const bytes = blobBytes(repo, '', untracked, true);
    if (bytes === null || bytes.includes(0)) continue;
    for (const line of bytes.toString('utf8').split(/\r?\n/)) out.push({ path: untracked, line });
  }
  return out;
}

function parseNumstat(output) {
  const rows = new Map();
  for (let cursor = 0; cursor < output.length;) {
    const first = output.indexOf('\t', cursor);
    const second = output.indexOf('\t', first + 1);
    if (first < 0 || second < 0) break;
    const a = output.slice(cursor, first);
    const r = output.slice(first + 1, second);
    let path;
    if (output[second + 1] === '\0') {
      const oldEnd = output.indexOf('\0', second + 2);
      const newEnd = output.indexOf('\0', oldEnd + 1);
      path = output.slice(oldEnd + 1, newEnd);
      cursor = newEnd + 1;
    } else {
      const end = output.indexOf('\0', second + 1);
      path = output.slice(second + 1, end);
      cursor = end + 1;
    }
    rows.set(path, a === '-' || r === '-' ? null : { added: Number(a), removed: Number(r) });
  }
  return rows;
}

function diffSize(repo, base, head, ignoreWhitespace, worktree, inventory) {
  const args = ['diff', '--numstat', '-z', ...(ignoreWhitespace ? ['-w'] : []), diffTarget(base, head, worktree), '--'];
  let added = 0;
  let removed = 0;
  for (const [path, stat] of parseNumstat(git(repo, args))) {
    if (inventory.overrides.has(path) || stat === null) continue;
    added += stat.added;
    removed += stat.removed;
  }
  for (const { before, after } of inventory.overrides.values()) {
    const row = [...parseNumstat(noIndexDiff(before, after, ['--numstat', '-z', ...(ignoreWhitespace ? ['-w'] : [])])).values()][0];
    if (row === null || row === undefined) continue;
    added += row.added;
    removed += row.removed;
  }
  for (const untracked of inventory.untrackedOnly) {
    const bytes = blobBytes(repo, '', untracked, true);
    if (bytes === null || bytes.includes(0)) continue;
    const text = bytes.toString('utf8');
    added += text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  }
  return { added, removed, total: added + removed };
}

// Candidate paths a relative specifier can name, in resolution order. No
// filesystem access: each candidate is offered to the same head-blob reader
// the rest of this script uses, so a file that exists on disk but not in the
// commit under test is correctly invisible.
const HOP_EXTENSIONS = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'];

export function hopCandidates(fromFile, spec) {
  const base = toPosixJoin(dirname(fromFile), spec);
  const out = [base];
  for (const ext of HOP_EXTENSIONS) out.push(`${base}.${ext}`);
  for (const ext of HOP_EXTENSIONS) out.push(`${base}/index.${ext}`);
  return out;
}

// `path.join` on Windows returns backslashes, and every path here is a
// git path, which is always POSIX. Normalising `.` and `..` by hand keeps the
// two from ever meeting.
function toPosixJoin(dir, spec) {
  const parts = `${dir}/${spec}`.split('/');
  const out = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') { out.pop(); continue; }
    out.push(part);
  }
  return out.join('/');
}

/**
 * Build the deprecated-member index from the packages the changed files
 * actually import, resolved from each changed file's own directory so that
 * workspace and pnpm layouts are followed rather than guessed at.
 *
 * **Plus one hop through a local re-export.** Measured 2026-08-25 on MOS-1850:
 * the gate reported `1 package(s) resolved (react)` on a change to
 * `Checkbox.tsx`, because that file imports `StyledCheckbox` from a sibling
 * and the sibling imports `@mui/material`. The table for the library the
 * component actually renders was never loaded. One hop, local specifiers only,
 * never transitive — see `relativeImports` for why the wider option was
 * refused.
 *
 * Returns the index plus the package list, because "which packages did this
 * reach" is the number that says whether a clean result means anything. The
 * hop-only packages are returned separately: a reader who sees `@mui/material`
 * in the list is entitled to know the changed file does not name it.
 */
function buildDeprecationIndex(repo, files, headTextFor) {
  const packages = new Map(); // pkg name -> resolved package root
  const viaHop = new Set();

  const collect = (file, text, hopped) => {
    const fromDir = join(repo, dirname(file));
    const require_ = createRequire(join(fromDir, 'noop.js'));
    for (const pkg of importedPackages(text)) {
      if (packages.has(pkg)) continue;
      try {
        packages.set(pkg, dirname(require_.resolve(`${pkg}/package.json`)));
        if (hopped) viaHop.add(pkg);
      } catch {
        // Not installed, or it exports no package.json. Recorded as
        // unresolved by its absence from `packages`, never as "clean".
      }
    }
  };

  const hopped = new Set();
  for (const file of files) {
    const text = headTextFor(file);
    if (text === null) continue;
    if (!isSourceFile(file)) continue;
    collect(file, text, false);

    for (const spec of relativeImports(text)) {
      for (const candidate of hopCandidates(file, spec)) {
        if (hopped.has(candidate)) break;
        const neighbour = headTextFor(candidate);
        if (neighbour === null) continue;
        hopped.add(candidate);
        collect(candidate, neighbour, true);
        break; // one candidate resolves a specifier, and one hop is the budget
      }
    }
  }

  const index = [];
  const seen = new Set();
  const walk = (dir, label, depth) => {
    if (depth > 4) return;
    let entries;
    try { entries = readdirSync(dir); } catch { return; }
    for (const name of entries) {
      if (name === 'node_modules') continue;
      const full = join(dir, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) { walk(full, label, depth + 1); continue; }
      if (!name.endsWith('.d.ts') || seen.has(full)) continue;
      seen.add(full);
      try {
        index.push(...parseDeprecated(readFileSync(full, 'utf8'), label));
      } catch { /* an unreadable file is not evidence of anything */ }
    }
  };
  for (const [pkg, root] of packages) walk(root, pkg, 0);

  const migrations = index.filter((d) => namesAMigration(d.note));
  return {
    index: migrations,
    legacyOnly: index.length - migrations.length,
    packages: [...packages.keys()],
    viaHop: [...viaHop],
    hops: hopped.size,
  };
}

export function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    process.stderr.write(`${e.message}\n\n${USAGE}\n`);
    return 2;
  }

  let report;
  let inventory;
  try {
    inventory = changedFiles(args.repo, args.base, args.head, args.worktree);
    const { files } = inventory;
    const endings = files.map((path) => ({
      path,
      base: (() => { const b = blobBytes(args.repo, args.base, inventory.renames.get(path) ?? path); return b === null ? 'none' : classifyEndings(b); })(),
      head: (() => { const h = blobBytes(args.repo, args.head, path, args.worktree); return h === null ? 'none' : classifyEndings(h); })(),
    }));
    const churn = findLineEndingChurn(endings);
    const withWs = diffSize(args.repo, args.base, args.head, false, args.worktree, inventory);
    const withoutWs = diffSize(args.repo, args.base, args.head, true, args.worktree, inventory);
    const added = addedLines(args.repo, args.base, args.head, args.worktree, inventory);
    const comments = scanComments(added, { commentWarnAt: args.commentWarnAt });
    const headText = (file) => {
      const b = blobBytes(args.repo, args.head, file, args.worktree);
      return b === null ? null : b.toString('utf8');
    };
    const artifacts = scanArtifacts(addedFiles(args.repo, args.base, args.head, args.worktree, inventory));
    const built = buildDeprecationIndex(args.repo, files, headText);
    const deprecations = {
      ...findDeprecatedUsage(added, built.index),
      packages: built.packages,
      legacyOnly: built.legacyOnly,
      viaHop: built.viaHop,
      hops: built.hops,
    };
    report = { files, churn, withWs, withoutWs, comments, deprecations, artifacts };
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    return 2;
  } finally {
    if (inventory?.tempDir) rmSync(inventory.tempDir, { recursive: true, force: true });
  }

  const { churn, withWs, withoutWs, comments, deprecations, artifacts } = report;
  const failures = [];
  const log = (m) => process.stdout.write(`${m}\n`);

  const sourceCount = report.files.filter(isSourceFile).length;
  const compared = args.worktree ? `${args.base} -> worktree` : `${args.base}...${args.head}`;
  log(`diff hygiene — ${report.files.length} file(s) changed (${sourceCount} source), ${compared}`);
  log('');

  if (churn.findings.length > 0) {
    failures.push(`${churn.findings.length} file(s) changed line endings`);
    log(`FAIL  line endings — ${churn.findings.length} file(s) disagree with ${args.base}:`);
    for (const f of churn.findings) log(`        ${f.from} -> ${f.to}   ${f.path}`);
    log('      Every line in these files re-renders as changed, which inflates the diff and');
    log('      makes pre-existing code read as authored. Restore them; it is not a content change.');
  } else {
    log(`ok    line endings — all ${report.files.length} file(s) match ${args.base}`);
  }
  for (const u of churn.undecidable) log(`WARN  line endings — ${u.path}: ${u.reason}`);

  // Ratio, not absolute size: a genuinely large fix is not a hygiene problem.
  // 2.0 means whitespace at least doubles the diff a reviewer reads.
  const ratio = withoutWs.total === 0 ? (withWs.total === 0 ? 1 : Infinity) : withWs.total / withoutWs.total;
  const shown = Number.isFinite(ratio) ? ratio.toFixed(2) : 'infinite';
  if (ratio >= 2) {
    failures.push(`whitespace inflates the diff ${shown}x`);
    log(`FAIL  diff size — ${withWs.added}/${withWs.removed} with whitespace, ${withoutWs.added}/${withoutWs.removed} without (${shown}x)`);
  } else {
    log(`ok    diff size — ${withWs.added}/${withWs.removed}, ${shown}x the whitespace-ignoring size`);
  }

  if (artifacts.strays.length > 0) {
    failures.push(`${artifacts.strays.length} stray artifact file(s) added`);
    log(`FAIL  stray artifacts — ${artifacts.strays.length} added file(s) are shapes nobody writes on purpose:`);
    for (const a of artifacts.strays) log(`        ${a.path}   (\`${a.shape}\` — ${a.wrote})`);
    log('      Remove them. On 2026-08-25 a committed `Checkbox.tsx-e` — a full duplicate of the');
    log('      source file — passed this gate because it counted as non-source and nothing looked.');
  } else if (artifacts.examined === 0) {
    // Not the same claim as a clean scan, and the difference is the whole
    // point: a branch that adds no file gives this check nothing to be right
    // about. Saying "ok" here would spend the gate's credibility on nothing.
    log('ok    stray artifacts — 0 added file(s) examined');
    log('      This branch ADDED no file, so the check had nothing to be right about. That is a');
    log('      quiet result, not a clean one.');
  } else {
    log(`ok    stray artifacts — none of the ${artifacts.examined} added file(s) is a backup, patch or OS artifact`);
  }

  if (artifacts.unknown.length > 0) {
    log(`WARN  file types — ${artifacts.unknown.length} added file(s) have an extension this check does not recognise:`);
    for (const p of artifacts.unknown.slice(0, 12)) log(`        ${p}`);
    if (artifacts.unknown.length > 12) log(`        ... and ${artifacts.unknown.length - 12} more`);
    log('      This is a statement about the list, not about the files. A repository may legitimately');
    log('      add one. Read the names and decide.');
  }

  if (comments.overThreshold) {
    log(`WARN  comments — ${comments.commentLines.length} added comment line(s), over the ${comments.warnAt} threshold:`);
    for (const c of comments.commentLines.slice(0, 12)) log(`        ${c.path}: ${c.line}`);
    if (comments.commentLines.length > 12) log(`        ... and ${comments.commentLines.length - 12} more`);
    log('      A comment earns its place by host precedent or critical functionality, never by');
    log('      explaining the agent to its reviewer. This is a count, not a verdict.');
  } else {
    log(`ok    comments — ${comments.commentLines.length} added comment line(s), threshold ${comments.warnAt}`);
  }

  if (comments.disabledCode.length > 0) {
    log(`WARN  disabled code — ${comments.disabledCode.length} added line(s) look like commented-out code:`);
    for (const c of comments.disabledCode) log(`        ${c.path}: ${c.line}`);
  } else {
    log('ok    disabled code — no added line looks like commented-out code');
  }

  const pkgList = deprecations.packages.length > 0 ? deprecations.packages.join(', ') : 'none';
  // Named, not hidden: a package that only reached the index through a local
  // re-export is one the changed file does not mention, and a reader looking
  // for `@mui/material` in the diff would not find it.
  const hopNote =
    deprecations.viaHop.length > 0
      ? ` — ${deprecations.viaHop.join(', ')} reached only through a local re-export (${deprecations.hops} hop file(s) read)`
      : '';
  if (deprecations.packages.length === 0) {
    log('WARN  deprecations — no package resolved from the changed files, so this check proved nothing.');
    log('      Either the changed files import nothing third-party, or dependencies are not installed.');
  } else if (deprecations.indexSize === 0) {
    // Different from "nothing resolved", and saying so matters: this run did
    // look, and found no rule to apply. Reporting both as one EMPTY state
    // would hide a broken install behind a legitimately quiet result.
    log(`WARN  deprecations — 0 rules to apply. ${deprecations.packages.length} package(s) resolved (${pkgList})${hopNote} and none declares a migration-shaped deprecation.`);
    log('      The check ran; it had nothing to say. That is not the same as a clean result.');
  } else if (deprecations.hits.length > 0) {
    log(`WARN  deprecations — ${deprecations.hits.length} added line(s) use a deprecated name (${deprecations.indexSize} migration-shaped names from ${deprecations.packages.length} package(s)${hopNote}; ${deprecations.legacyOnly} legacy-only markers ignored):`);
    for (const h of deprecations.hits.slice(0, 12)) log(`        ${h.path}: \`${h.name}\` — ${h.source}: ${h.note}`);
    if (deprecations.hits.length > 12) log(`        ... and ${deprecations.hits.length - 12} more`);
    log('      Name-keyed, not type-resolved, so a name current in another package can appear.');
    log('      Matching a neighbouring component is not enough when the neighbour is stale.');
  } else {
    log(`ok    deprecations — no added line uses a deprecated name (${deprecations.indexSize} names from ${deprecations.packages.length} package(s): ${pkgList})${hopNote}`);
  }

  log('');
  if (failures.length > 0) {
    log(`FAILED — ${failures.join('; ')}`);
  } else {
    log('PASSED — no blocking hygiene finding. Warnings above still want a human.');
  }

  if (args.json !== undefined) {
    writeFileSync(args.json, `${JSON.stringify({ ...report, failures }, null, 2)}\n`);
    log(`wrote ${args.json}`);
  }
  return failures.length > 0 ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}
