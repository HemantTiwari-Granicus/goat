#!/usr/bin/env node
// scripts/sweep.mjs -- the mechanical layer of the verification sweep, scripted.
//
// Context (see TICKET-CALIBRATION.md §9 lever 3(a) and
// SESSION-REPORT-cost-critique.md §1 sub-claim (c)): most of what a
// verification sweep does is command execution against expected values --
// re-run a suite, compare a count, `git diff --check`, reproduce a gate's
// exit code. None of that needs a model to read a transcript of it; an exit
// code already pins it. This script *is* that scripted layer. What it
// deliberately does NOT do: adjudicate whether an admitted gap matters,
// decide whether a refuter's finding is real, or make any judgment call --
// those stay with a human or a model, per CURSOR-PLAYBOOK.md §6 steps 1/2/5/6.
// This script only covers §6 steps 3 and 4 (run the gates yourself; hash
// anything near the oracle) plus the count/hygiene/build-identity checks the
// critique asked to go further than Haiku on.
//
// Usage:
//   node scripts/sweep.mjs <manifest.json>              run every check for real
//   node scripts/sweep.mjs --dry-run <manifest.json>     validate + print the plan; executes nothing
//   node scripts/sweep.mjs <manifest.json> --out <path>  write the JSON result to <path>
//                                                         (default: scripts/sweep/results/<manifest-name>.result.json)
//
// Exit codes: 0 = valid/passed, 1 = one or more checks failed, 2 = usage or manifest error.
//
// Output JSON shape (summarized -- see the fields as emitted below for the
// exact contract): { sweepVersion, manifest: {path,name}, dryRun, host,
// startedAt, finishedAt, buildIdentity, branches: [{branch, cwd, checks:[...]}],
// hygiene, summary: {totalChecks, passed, failed, pass} }.
// A later job-report-style consumer would likely map: each `checks[]` entry
// -> a `run.checks[]` gate row (command/exitCode/pass already match); `summary`
// -> the run-level rollup; `buildIdentity` is new (job-report doesn't have a
// build-drift field yet) and would need one added, not borrowed from an
// existing field.

import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, isAbsolute, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

import { parseManifestText, SweepManifestError } from './sweep/lib/manifest.mjs';
import { runCheck } from './sweep/lib/checks.mjs';
import { runHygiene } from './sweep/lib/hygiene.mjs';
import { hashPaths, compareBuildIdentity } from './sweep/lib/buildIdentity.mjs';
import { getWorktreeRoot, getMainCheckoutRoot } from './sweep/lib/git.mjs';

const SWEEP_VERSION = 1;

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function printUsage() {
  process.stderr.write(
    'Usage: node scripts/sweep.mjs [--dry-run] [--out <path>] <manifest.json>\n' +
    '\n' +
    '  --dry-run       validate the manifest and print the plan; runs nothing\n' +
    '  --out <path>    write the JSON result here (default: scripts/sweep/results/<name>.result.json)\n',
  );
}

function parseArgs(argv) {
  let dryRun = false;
  let outPath = null;
  let manifestPath = null;
  const unknown = [];

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') dryRun = true;
    else if (a === '--out') {
      i += 1;
      if (i >= argv.length) { unknown.push('--out (missing value)'); break; }
      outPath = argv[i];
    }
    else if (a.startsWith('--out=')) outPath = a.slice('--out='.length);
    else if (a === '--help' || a === '-h') { printUsage(); process.exit(0); }
    else if (a.startsWith('-')) unknown.push(a);
    else if (manifestPath === null) manifestPath = a;
    else unknown.push(a);
  }
  return { dryRun, outPath, manifestPath, unknown };
}

// ---------------------------------------------------------------------------
// Plan (dry-run) -- pure reflection over the manifest, zero execution
// ---------------------------------------------------------------------------

export function buildPlan(manifest) {
  const branches = manifest.branches.map((b) => ({
    branch: b.branch,
    cwd: b.cwd,
    checks: b.checks.map((c) => ({
      id: c.id,
      type: c.type,
      command: c.command ?? (c.type === 'git-diff-check'
        ? `git diff ${c.staged ? '--cached ' : ''}${c.ref ? `${c.ref} ` : ''}--check`.trim()
        : null),
      expected: c.type === 'suite'
        ? { passing: c.expectedPassing, exitCode: 0 }
        : { exitCode: c.expectedExitCode, stdoutPattern: c.expectedStdoutPattern ?? null },
    })),
  }));
  return {
    name: manifest.name,
    branches,
    hygiene: manifest.hygiene
      ? {
        worktrees: manifest.hygiene.worktrees ? { allow: manifest.hygiene.worktrees.allow } : null,
        processes: manifest.hygiene.processes
          ? { watchPatterns: manifest.hygiene.processes.watchPatterns, allow: manifest.hygiene.processes.allow }
          : null,
        ports: manifest.hygiene.ports ? { watch: manifest.hygiene.ports.watch, allow: manifest.hygiene.ports.allow } : null,
      }
      : null,
    buildIdentity: manifest.buildIdentity ? { paths: manifest.buildIdentity.paths } : null,
  };
}

function formatPlanText(plan) {
  const lines = [];
  lines.push(`Sweep plan: ${plan.name}`);
  for (const b of plan.branches) {
    lines.push(`  branch ${b.branch}  (cwd: ${b.cwd})`);
    for (const c of b.checks) {
      const exp = c.type === 'suite'
        ? `expect passing=${c.expected.passing}, exit=0`
        : `expect exit=${c.expected.exitCode}${c.expected.stdoutPattern ? `, stdout~=${c.expected.stdoutPattern}` : ''}`;
      lines.push(`    [${c.type}] ${c.id} :: ${c.command ?? '(n/a)'}  -- ${exp}`);
    }
  }
  if (plan.hygiene) {
    lines.push('  hygiene:');
    if (plan.hygiene.worktrees) lines.push(`    worktrees.allow = ${JSON.stringify(plan.hygiene.worktrees.allow)}`);
    if (plan.hygiene.processes) lines.push(`    processes.watchPatterns = ${JSON.stringify(plan.hygiene.processes.watchPatterns)}`);
    if (plan.hygiene.ports) lines.push(`    ports.watch = ${JSON.stringify(plan.hygiene.ports.watch)}`);
  }
  if (plan.buildIdentity) {
    lines.push(`  buildIdentity.paths = ${JSON.stringify(plan.buildIdentity.paths)}`);
  }
  lines.push('(dry run -- nothing above was executed)');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Real execution
// ---------------------------------------------------------------------------

function resolveBranchCwd(worktreeRoot, branchCwd) {
  return isAbsolute(branchCwd) ? branchCwd : resolve(join(worktreeRoot, branchCwd));
}

/**
 * Runs every check in the manifest for real. `ctx.worktreeRoot` is the repo
 * root sweep.mjs itself was invoked against (used to resolve relative branch
 * cwds); `ctx.mainCheckoutRoot` is used only to resolve the `<repoRoot>`
 * hygiene-allowlist token.
 */
export async function executeSweep(manifest, ctx) {
  const startedAt = new Date().toISOString();

  let buildIdentityBefore = null;
  if (manifest.buildIdentity) {
    buildIdentityBefore = hashPaths(ctx.worktreeRoot, manifest.buildIdentity.paths);
  }

  const branchResults = [];
  for (const branch of manifest.branches) {
    const branchRoot = resolveBranchCwd(ctx.worktreeRoot, branch.cwd);
    const checks = [];
    for (const check of branch.checks) {
      // eslint-disable-next-line no-await-in-loop -- checks run sequentially,
      // deliberately: they are commands with real side effects (test runs,
      // git invocations) and interleaving their output would make the
      // human-readable summary and any port/process hygiene reading unreliable.
      checks.push(runCheck(check, { repoRoot: branchRoot }));
    }
    branchResults.push({ branch: branch.branch, cwd: branchRoot, checks });
  }

  let buildIdentityAfter = null;
  let buildIdentityResult = null;
  if (manifest.buildIdentity) {
    buildIdentityAfter = hashPaths(ctx.worktreeRoot, manifest.buildIdentity.paths);
    const cmp = compareBuildIdentity(buildIdentityBefore, buildIdentityAfter);
    buildIdentityResult = {
      paths: manifest.buildIdentity.paths,
      before: buildIdentityBefore,
      after: buildIdentityAfter,
      pass: cmp.pass,
      reason: cmp.reason,
    };
  }

  const hygiene = await runHygiene(manifest.hygiene, {
    repoRoot: ctx.worktreeRoot,
    mainCheckoutRoot: ctx.mainCheckoutRoot,
  });

  const finishedAt = new Date().toISOString();

  const allChecks = branchResults.flatMap((b) => b.checks);
  const passed = allChecks.filter((c) => c.pass).length;
  const failed = allChecks.length - passed;
  const hygienePass = hygiene ? hygiene.pass : true;
  const buildIdentityPass = buildIdentityResult ? buildIdentityResult.pass : true;
  const overallPass = failed === 0 && hygienePass && buildIdentityPass;

  return {
    sweepVersion: SWEEP_VERSION,
    manifestName: manifest.name,
    dryRun: false,
    host: { platform: os.platform(), release: os.release(), nodeVersion: process.version },
    startedAt,
    finishedAt,
    buildIdentity: buildIdentityResult,
    branches: branchResults,
    hygiene,
    summary: {
      totalChecks: allChecks.length,
      passed,
      failed,
      hygienePass,
      buildIdentityPass,
      pass: overallPass,
    },
  };
}

function formatResultText(result) {
  const lines = [];
  lines.push(`Sweep: ${result.manifestName}`);
  for (const b of result.branches) {
    lines.push(`  branch ${b.branch}`);
    for (const c of b.checks) {
      lines.push(`    [${c.pass ? 'PASS' : 'FAIL'}] ${c.id} (${c.type})  ${c.reason}`);
    }
  }
  if (result.buildIdentity) {
    lines.push(`  [${result.buildIdentity.pass ? 'PASS' : 'FAIL'}] build-identity  ${result.buildIdentity.reason}`);
  }
  if (result.hygiene) {
    for (const key of ['worktrees', 'processes', 'ports']) {
      const h = result.hygiene[key];
      lines.push(`  [${h.pass ? 'PASS' : 'FAIL'}] hygiene.${key} (${h.status})  ${h.reason}`);
    }
  }
  lines.push('');
  lines.push(
    `TOTAL: ${result.summary.passed}/${result.summary.totalChecks} checks passed` +
    `, hygiene ${result.summary.hygienePass ? 'clean' : 'FLAGGED'}` +
    `, build-identity ${result.summary.buildIdentityPass ? 'stable' : 'MOVED'}` +
    ` -- SWEEP ${result.summary.pass ? 'PASS' : 'FAIL'}`,
  );
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function defaultOutPath(worktreeRoot, manifestPath) {
  const name = basename(manifestPath).replace(/\.json$/i, '');
  return join(worktreeRoot, 'scripts', 'sweep', 'results', `${name}.result.json`);
}

async function main() {
  const { dryRun, outPath, manifestPath, unknown } = parseArgs(process.argv.slice(2));

  if (unknown.length > 0) {
    process.stderr.write(`Unrecognized argument(s): ${unknown.join(' ')}\n`);
    printUsage();
    process.exit(2);
  }
  if (!manifestPath) {
    printUsage();
    process.exit(2);
  }

  const absManifestPath = resolve(manifestPath);
  let manifest;
  try {
    const raw = readFileSync(absManifestPath, 'utf8');
    manifest = parseManifestText(raw, absManifestPath);
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      process.stderr.write(`Manifest not found: ${absManifestPath}\n`);
      process.exit(2);
    }
    if (e instanceof SweepManifestError) {
      process.stderr.write(`${e.message}\n`);
      process.exit(2);
    }
    process.stderr.write(`Failed to load manifest: ${e.message}\n`);
    process.exit(2);
  }

  // Repo-root discovery is read-only (git rev-parse) and is not itself one of
  // the manifest's declared checks, so it runs even under --dry-run -- it's
  // what lets the plan show resolved paths. Nothing past this point that
  // *executes* a check runs under --dry-run.
  let worktreeRoot;
  let mainCheckoutRoot;
  try {
    worktreeRoot = getWorktreeRoot(process.cwd());
    mainCheckoutRoot = getMainCheckoutRoot(process.cwd());
  } catch (e) {
    process.stderr.write(`Could not resolve repo root via git: ${e.message}\n`);
    process.exit(2);
  }

  if (dryRun) {
    const plan = buildPlan(manifest);
    process.stdout.write(`${formatPlanText(plan)}\n`);
    if (outPath) {
      const resolvedOut = resolve(outPath);
      mkdirSync(dirname(resolvedOut), { recursive: true });
      writeFileSync(resolvedOut, JSON.stringify({ dryRun: true, manifestPath: absManifestPath, plan }, null, 2));
      process.stdout.write(`\n(dry-run plan written to ${resolvedOut})\n`);
    }
    process.exit(0);
    return;
  }

  const result = await executeSweep(manifest, { worktreeRoot, mainCheckoutRoot });
  const fullResult = { ...result, manifestPath: absManifestPath, dryRun: false };

  const resolvedOut = outPath ? resolve(outPath) : defaultOutPath(worktreeRoot, absManifestPath);
  mkdirSync(dirname(resolvedOut), { recursive: true });
  writeFileSync(resolvedOut, JSON.stringify(fullResult, null, 2));

  process.stdout.write(`${formatResultText(result)}\n`);
  process.stdout.write(`\nJSON result: ${resolvedOut}\n`);

  process.exit(result.summary.pass ? 0 : 1);
}

const isMain = (() => {
  try {
    return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
  } catch {
    return false;
  }
})();

if (isMain) {
  main().catch((e) => {
    process.stderr.write(`sweep.mjs: unexpected error: ${e && e.stack ? e.stack : e}\n`);
    process.exit(1);
  });
}
