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
 * and a whitespace-inflated diff. Everything a human has to weigh — comment
 * volume, disabled-looking code, deprecated identifiers — is a WARNING that
 * names the lines and stays out of the way.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { classifyEndings, findLineEndingChurn } from './diff-hygiene/line-endings.mjs';
import { scanComments } from './diff-hygiene/comments.mjs';
import {
  findDeprecatedUsage,
  importedPackages,
  namesAMigration,
  parseDeprecated,
} from './diff-hygiene/deprecations.mjs';

const USAGE = `Usage:
  node scripts/check-diff-hygiene.mjs --repo <abs path> --base <ref> [--head <ref>]
    [--worktree] [--comment-warn-at <n>] [--json <out path>]`;

class UsageError extends Error {}

export function parseArgs(argv) {
  const out = { head: 'HEAD', commentWarnAt: 8 };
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
      case '--head': out.head = value; break;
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
  if (out.worktree && out.head !== 'HEAD') {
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
  return git(repo, ['ls-files', '--others', '--exclude-standard']).split('\n').filter((l) => l.length > 0);
}

function diffTarget(base, head, worktree) {
  return worktree ? base : `${base}...${head}`;
}

function changedFiles(repo, base, head, worktree) {
  return [...new Set([
    ...git(repo, ['diff', '--name-only', diffTarget(base, head, worktree)]).split('\n').filter((l) => l.length > 0),
    ...untrackedFiles(repo, worktree),
  ])];
}

function blobBytes(repo, ref, path, worktree = false) {
  if (worktree) {
    try { return readFileSync(join(repo, path)); } catch { return null; }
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

function addedLines(repo, base, head, worktree) {
  const diff = git(repo, ['diff', '-w', diffTarget(base, head, worktree), '--unified=0']);
  const out = [];
  let path = '';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ b/')) { path = line.slice(6); continue; }
    if (line.startsWith('+') && !line.startsWith('+++') && isSourceFile(path)) {
      out.push({ path, line: line.slice(1) });
    }
  }
  for (const untracked of untrackedFiles(repo, worktree)) {
    if (!isSourceFile(untracked)) continue;
    const bytes = blobBytes(repo, '', untracked, true);
    if (bytes === null || bytes.includes(0)) continue;
    for (const line of bytes.toString('utf8').split(/\r?\n/)) out.push({ path: untracked, line });
  }
  return out;
}

function diffSize(repo, base, head, ignoreWhitespace, worktree) {
  const args = ['diff', '--numstat', ...(ignoreWhitespace ? ['-w'] : []), diffTarget(base, head, worktree)];
  let added = 0;
  let removed = 0;
  for (const row of git(repo, args).split('\n')) {
    const [a, r] = row.split('\t');
    if (a === undefined || r === undefined) continue;
    if (a === '-' || r === '-') continue; // binary
    added += Number(a);
    removed += Number(r);
  }
  for (const untracked of untrackedFiles(repo, worktree)) {
    const bytes = blobBytes(repo, '', untracked, true);
    if (bytes === null || bytes.includes(0)) continue;
    const text = bytes.toString('utf8');
    added += text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  }
  return { added, removed, total: added + removed };
}

/**
 * Build the deprecated-member index from the packages the changed files
 * actually import, resolved from each changed file's own directory so that
 * workspace and pnpm layouts are followed rather than guessed at.
 *
 * Returns the index plus the package list, because "which packages did this
 * reach" is the number that says whether a clean result means anything.
 */
function buildDeprecationIndex(repo, files, headTextFor) {
  const packages = new Map(); // pkg name -> resolved package root
  for (const file of files) {
    const text = headTextFor(file);
    if (text === null) continue;
    const fromDir = join(repo, dirname(file));
    const require_ = createRequire(join(fromDir, 'noop.js'));
    if (!isSourceFile(file)) continue;
    for (const pkg of importedPackages(text)) {
      if (packages.has(pkg)) continue;
      try {
        packages.set(pkg, dirname(require_.resolve(`${pkg}/package.json`)));
      } catch {
        // Not installed, or it exports no package.json. Recorded as
        // unresolved by its absence from `packages`, never as "clean".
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
  return { index: migrations, legacyOnly: index.length - migrations.length, packages: [...packages.keys()] };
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
  try {
    const files = changedFiles(args.repo, args.base, args.head, args.worktree);
    const endings = files.map((path) => ({
      path,
      base: (() => { const b = blobBytes(args.repo, args.base, path); return b === null ? 'none' : classifyEndings(b); })(),
      head: (() => { const h = blobBytes(args.repo, args.head, path, args.worktree); return h === null ? 'none' : classifyEndings(h); })(),
    }));
    const churn = findLineEndingChurn(endings);
    const withWs = diffSize(args.repo, args.base, args.head, false, args.worktree);
    const withoutWs = diffSize(args.repo, args.base, args.head, true, args.worktree);
    const added = addedLines(args.repo, args.base, args.head, args.worktree);
    const comments = scanComments(added, { commentWarnAt: args.commentWarnAt });
    const headText = (file) => {
      const b = blobBytes(args.repo, args.head, file, args.worktree);
      return b === null ? null : b.toString('utf8');
    };
    const built = buildDeprecationIndex(args.repo, files, headText);
    const deprecations = {
      ...findDeprecatedUsage(added, built.index),
      packages: built.packages,
      legacyOnly: built.legacyOnly,
    };
    report = { files, churn, withWs, withoutWs, comments, deprecations };
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    return 2;
  }

  const { churn, withWs, withoutWs, comments, deprecations } = report;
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
  if (deprecations.packages.length === 0) {
    log('WARN  deprecations — no package resolved from the changed files, so this check proved nothing.');
    log('      Either the changed files import nothing third-party, or dependencies are not installed.');
  } else if (deprecations.indexSize === 0) {
    // Different from "nothing resolved", and saying so matters: this run did
    // look, and found no rule to apply. Reporting both as one EMPTY state
    // would hide a broken install behind a legitimately quiet result.
    log(`WARN  deprecations — 0 rules to apply. ${deprecations.packages.length} package(s) resolved (${pkgList}) and none declares a migration-shaped deprecation.`);
    log('      The check ran; it had nothing to say. That is not the same as a clean result.');
  } else if (deprecations.hits.length > 0) {
    log(`WARN  deprecations — ${deprecations.hits.length} added line(s) use a deprecated name (${deprecations.indexSize} migration-shaped names from ${deprecations.packages.length} package(s); ${deprecations.legacyOnly} legacy-only markers ignored):`);
    for (const h of deprecations.hits.slice(0, 12)) log(`        ${h.path}: \`${h.name}\` — ${h.source}: ${h.note}`);
    if (deprecations.hits.length > 12) log(`        ... and ${deprecations.hits.length - 12} more`);
    log('      Name-keyed, not type-resolved, so a name current in another package can appear.');
    log('      Matching a neighbouring component is not enough when the neighbour is stale.');
  } else {
    log(`ok    deprecations — no added line uses a deprecated name (${deprecations.indexSize} names from ${deprecations.packages.length} package(s): ${pkgList})`);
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
