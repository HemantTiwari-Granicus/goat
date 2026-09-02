#!/usr/bin/env node
/**
 * Test an abstention's reason before it routes to a human.
 *
 * The 2026-08-25 MOS-1850 run ended with a seat saying the defect "cannot be
 * graded through any story on the baseline". That reason was false, and one
 * oracle run on an existing story with one arg blanked showed it — 61 seconds,
 * $0.00. An abstention routes to an engineer **carrying its reason**, so a false
 * reason is worse than "I don't know": it sends the engineer away from a path
 * that is open.
 *
 * Usage:
 *   node scripts/grade-abstention.mjs --run-dir <dir> --reply <path to the seat's reply>
 *     [--max-probes <n=8>] [--dry-run]
 *
 * Eight, not four: run against the real MOS-1850 abstention, a cap of four was
 * filled by the four candidate stories' default-args probes and excluded the one
 * that falsifies the claim. Eight is ~8-13 minutes of wall clock and no model
 * spend at all.
 *
 * `--run-dir` is the same directory `fix-round.mjs --init` created; the profile,
 * the target repo and the baseline ref are read from its state.
 *
 * `--dry-run` plans the probes and prints them without running any. Each real
 * probe rebuilds both arms and costs 60–95 seconds, so seeing the plan first is
 * usually worth the two seconds.
 *
 * Exit codes:
 *   0  the reason was NOT refuted, or was recorded as ungraded — routing may proceed
 *   1  the reason was REFUTED. The abstention must not route with this reason.
 *   2  usage error
 *   3  UNRESOLVED — no probe reached a verdict, so nothing was learned
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyAbstentionReason,
  gradeAbstention,
  parseReport,
  planProbes,
  probeOutcome,
} from '@wcag-bot/fix-agent';
import { buildStoryIndex, candidatesFromText, loadProfile } from '@wcag-bot/project-profile';

const GOAT_REPO = dirname(dirname(fileURLToPath(import.meta.url)));

const USAGE = `Usage:
  node scripts/grade-abstention.mjs --run-dir <dir> --reply <path> [--max-probes <n>] [--dry-run]`;

class UsageError extends Error {}

export function parseArgs(argv) {
  const out = { maxProbes: 8, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--dry-run') { out.dryRun = true; continue; }
    const value = argv[i + 1];
    if (value === undefined) throw new UsageError(`${flag} needs a value`);
    i += 1;
    switch (flag) {
      case '--run-dir': out.runDir = value; break;
      case '--reply': out.reply = value; break;
      case '--max-probes': out.maxProbes = Number(value); break;
      default: throw new UsageError(`unknown flag ${flag}`);
    }
  }
  for (const required of ['runDir', 'reply']) {
    if (out[required] === undefined) throw new UsageError(`--${required === 'runDir' ? 'run-dir' : 'reply'} is required`);
  }
  if (!Number.isInteger(out.maxProbes) || out.maxProbes < 1) {
    throw new UsageError('--max-probes must be a positive integer');
  }
  return out;
}

export function main(argv, deps = {}) {
  const log = deps.log ?? ((m) => process.stdout.write(`${m}\n`));
  const runOracle = deps.runOracle ?? ((targetRepo, key, base, port, probe) => {
    const harnessArgs = [
      join(GOAT_REPO, 'eval', 'mosaic', 'acceptance.mjs'),
      '--target-repo', targetRepo,
      '--story', probe.story,
      '--key', key,
      '--baseline-ref', base,
      '--port', String(port),
    ];
    if (probe.args !== null) harnessArgs.push('--args', probe.args);
    const r = spawnSync('node', harnessArgs, {
      cwd: GOAT_REPO,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return { exitCode: r.status ?? 5, transcript: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  });

  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    process.stderr.write(`${e.message}\n\n${USAGE}\n`);
    return 2;
  }

  const state = join(args.runDir, 'round-state.json');
  if (!existsSync(state)) {
    process.stderr.write(`no round state in ${args.runDir} — run fix-round.mjs --init first\n`);
    return 2;
  }
  const round = JSON.parse(readFileSync(state, 'utf8'));
  const report = parseReport(readFileSync(args.reply, 'utf8'));

  if (report === null) {
    // Not an abstention. A reply with no REPORT block is a seat that did not
    // follow the output contract, and calling that an abstention would put a
    // formatting failure in the ledger's refusal column.
    process.stderr.write('the reply carries no REPORT block, so there is no abstention to grade\n');
    return 2;
  }
  if (!report.abstained) {
    log(`the seat named story \`${report.story}\`, so it did not abstain. Nothing to grade.`);
    return 0;
  }

  const claim = classifyAbstentionReason(report.unreachableReason ?? report.summary);
  const profile = loadProfile(round.profileId);
  const base = round.baselineRef.split(/\s+@\s+/).pop();

  if (claim.kind === 'not-checkable') {
    const verdict = gradeAbstention(claim, []);
    log(verdict.statement);
    writeFileSync(join(args.runDir, 'abstention-verdict.json'), `${JSON.stringify(verdict, null, 2)}\n`);
    return 0;
  }

  const index = buildStoryIndex({
    repoRoot: round.targetRepo,
    storiesRoot: profile.ui.storiesRoot,
    libraryPrefixes: profile.ui.libraryPrefixes,
  });
  const candidates = candidatesFromText(index, `${round.ticket.title} ${round.accepted.target}`);
  const plan = planProbes({
    candidates,
    sourceFor: (entry) => {
      try {
        return readFileSync(join(round.targetRepo, entry.file), 'utf8');
      } catch {
        return null;
      }
    },
    // Every story the seat itself ran, so a probe never repeats a 60-95 second
    // run whose answer is already on disk.
    alreadyTried: (round.history ?? [])
      .flatMap((h) => h.verdicts ?? [])
      .flatMap((v) => (v.subject ?? '').match(/story:\s*(\S+)/)?.[1] ?? []),
    maxProbes: args.maxProbes,
  });

  log(`claim: ${claim.why}`);
  log(`${plan.probes.length} probe(s) planned${plan.notPlanned > 0 ? `, ${plan.notPlanned} excluded by the cap` : ''}:`);
  for (const p of plan.probes) {
    log(`  ${p.story}${p.args === null ? '' : ` --args ${JSON.stringify(p.args)}`}  — ${p.rationale}`);
  }
  if (args.dryRun) {
    log('');
    log('--dry-run: nothing was run. Each probe rebuilds both arms and takes 60-95 seconds.');
    return 0;
  }

  const results = [];
  for (const probe of plan.probes) {
    const { exitCode, transcript } = runOracle(round.targetRepo, round.accepted.key, base, profile.ui.port, probe);
    const outcome = probeOutcome(exitCode);
    results.push({ probe, exitCode, outcome });
    writeFileSync(
      join(args.runDir, `abstention-probe-${results.length}.log`),
      `story: ${probe.story}\nargs: ${probe.args ?? 'NONE'}\nexit: ${exitCode}\noutcome: ${outcome}\n\n${transcript}\n`,
    );
    log(`  ${probe.story}${probe.args === null ? '' : ` --args ${JSON.stringify(probe.args)}`} -> exit ${exitCode} (${outcome})`);
    // Stop on the first reproduction: the claim is already false, and every
    // further probe is 60-95 seconds spent confirming what one counter-example
    // settled.
    if (outcome === 'reproduced') break;
  }

  const verdict = gradeAbstention(claim, results, plan.notPlanned);
  writeFileSync(join(args.runDir, 'abstention-verdict.json'), `${JSON.stringify(verdict, null, 2)}\n`);
  log('');
  log(verdict.statement);

  if (verdict.status === 'refuted') return 1;
  if (verdict.status === 'unresolved') return 3;
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}
