#!/usr/bin/env node
/**
 * One fix round's gates, run automatically, and the next round's prompt.
 *
 * ## The gap this closes
 *
 * `scripts/check-diff-hygiene.mjs` already existed, was already tested, and
 * already had this exact ticket in its own header:
 *
 * > Measured 2026-08-21 on the STABLE-5 branches: **MOS-1850 had stripped CRLF
 * > from ten files** that carry it on `develop`.
 *
 * Four days later, on the same ticket, the defect recurred **twice in one run**
 * — round 1 broke the line endings, round 2 restored them, round 3 broke them
 * again. It ran three times that session only because a human ran it by hand.
 * `git diff --check`, which the prompt *did* ask for, passed every time: it
 * checks trailing whitespace, not line endings.
 *
 * So the gate is called here, after every round, and a non-zero exit is fed
 * back to the seat through the same channel the oracle uses. It takes ~2 s.
 *
 * ## What this is not
 *
 * Not `wcag drive`. This does not spawn the model, does not decide anything,
 * and holds no budget. It is the deterministic half of a round: run the gates,
 * write the transcripts where evidence belongs, render the next prompt from the
 * profile and the verdicts. The model call stays with whoever is orchestrating.
 *
 * Usage:
 *   node scripts/fix-round.mjs --run-dir <dir> --round <n> [--story <id>] [--args <s>]
 *
 * The run directory carries the round's state, written by `--init`:
 *   node scripts/fix-round.mjs --init --run-dir <dir> --profile <id> \
 *     --target-repo <abs> --baseline-ref <ref> --ticket <json> --accepted <json> \
 *     [--max-oracle-runs <n>]
 *
 * Exit codes:
 *   0  every gate passed
 *   1  at least one gate failed — the next prompt has been rendered
 *   2  usage error
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nextInstructions, renderFixBrief } from '@wcag-bot/fix-agent';
import { buildStoryIndex, candidatesFromText, loadProfile } from '@wcag-bot/project-profile';

// `nextInstructions` moved to `@wcag-bot/fix-agent` on 2026-09-01, when `wcag
// drive` grew the same round loop. Two copies of "what must round N+1 do" is
// two answers that drift, and the drive one is the one that spends money.
export { nextInstructions };

const GOAT_REPO = dirname(dirname(fileURLToPath(import.meta.url)));

const USAGE = `Usage:
  node scripts/fix-round.mjs --init --run-dir <dir> --profile <id> --target-repo <abs>
    --baseline-ref <ref> --ticket <json path> --accepted <json path> [--max-oracle-runs <n>]
  node scripts/fix-round.mjs --run-dir <dir> --round <n> [--story <id>] [--args <s>]`;

class UsageError extends Error {}

export function parseArgs(argv) {
  const out = { init: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--init') { out.init = true; continue; }
    const value = argv[i + 1];
    if (value === undefined) throw new UsageError(`${flag} needs a value`);
    i += 1;
    switch (flag) {
      case '--run-dir': out.runDir = value; break;
      case '--round': out.round = Number(value); break;
      case '--profile': out.profile = value; break;
      case '--target-repo': out.targetRepo = value; break;
      case '--baseline-ref': out.baselineRef = value; break;
      case '--ticket': out.ticket = value; break;
      case '--accepted': out.accepted = value; break;
      case '--story': out.story = value; break;
      case '--args': out.args = value; break;
      case '--max-oracle-runs': out.maxOracleRuns = Number(value); break;
      default: throw new UsageError(`unknown flag ${flag}`);
    }
  }
  if (out.runDir === undefined) throw new UsageError('--run-dir is required');
  if (out.init) {
    for (const required of ['profile', 'targetRepo', 'baselineRef', 'ticket', 'accepted']) {
      if (out[required] === undefined) throw new UsageError(`--${required.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} is required with --init`);
    }
    if (out.maxOracleRuns !== undefined && (!Number.isInteger(out.maxOracleRuns) || out.maxOracleRuns < 1)) {
      throw new UsageError('--max-oracle-runs must be a positive integer');
    }
  } else if (!Number.isInteger(out.round) || out.round < 1) {
    throw new UsageError('--round must be a positive integer');
  }
  return out;
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const statePath = (runDir) => join(runDir, 'round-state.json');

function runGate(name, subject, cmd, args, opts) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
  return {
    gate: name,
    subject,
    exitCode: r.status ?? 2,
    transcript: `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/\s+$/, ''),
  };
}

function doInit(args) {
  mkdirSync(args.runDir, { recursive: true });
  const state = {
    profileId: args.profile,
    targetRepo: resolve(args.targetRepo),
    baselineRef: args.baselineRef,
    ticket: readJson(args.ticket),
    accepted: readJson(args.accepted),
    maxOracleRuns: args.maxOracleRuns ?? 4,
    history: [],
  };
  // Fails loudly here rather than at round 3: an unloadable profile or an
  // ill-formed ticket is a configuration error, and finding it after two model
  // calls have been spent is finding it too late.
  loadProfile(state.profileId);
  for (const field of ['key', 'title', 'body', 'url']) {
    if (typeof state.ticket[field] !== 'string') {
      throw new UsageError(`--ticket JSON is missing a string \`${field}\``);
    }
  }
  for (const field of ['key', 'target', 'asserts']) {
    if (typeof state.accepted[field] !== 'string') {
      throw new UsageError(`--accepted JSON is missing a string \`${field}\``);
    }
  }
  writeFileSync(statePath(args.runDir), `${JSON.stringify(state, null, 2)}\n`);
  return state;
}

/**
 * Render the prompt for a round, and write both the prompt and the input that
 * produced it.
 *
 * The input is written because this renderer's determinism claim is "same
 * input, same bytes" — it embeds absolute paths, which `prompt.ts` refuses, and
 * has to, because the seat must actually run the oracle. Keeping the input
 * makes the pair regenerable, which is what G5 asks for.
 */
export function renderRound(state, round, runDir) {
  const profile = loadProfile(state.profileId);
  const index = buildStoryIndex({
    repoRoot: state.targetRepo,
    storiesRoot: profile.ui.storiesRoot,
    libraryPrefixes: profile.ui.libraryPrefixes,
  });

  // Candidate components from the ticket's own words, through the derived
  // index. `candidatesFromText` deliberately returns more than the ticket
  // names: on this ticket the component the title named could not reach the
  // defect and the one it did not name could.
  //
  // The title AND the classifier's target, because they disagree usefully. The
  // title said `FormFieldCheckbox`; the target said `the checkboxes`, whose
  // singular reaches the standalone `Checkbox`.
  const candidates = candidatesFromText(index, `${state.ticket.title} ${state.accepted.target}`);

  const input = {
    ticket: state.ticket,
    accepted: state.accepted,
    profile,
    baselineRef: state.baselineRef,
    candidates,
    oracle: {
      command: `node ${join(GOAT_REPO, 'scripts', 'fix-oracle.mjs')}`,
      maxRuns: state.maxOracleRuns,
    },
    hygiene: {
      command:
        `node ${join(GOAT_REPO, 'scripts', 'check-diff-hygiene.mjs')} ` +
        `--repo ${state.targetRepo} --base ${state.baselineRef.split(/\s+@\s+/).pop()}`,
    },
    round,
    history: state.history,
  };

  const prompt = renderFixBrief(input);
  const promptPath = join(runDir, `fix-prompt-r${round}.txt`);
  writeFileSync(promptPath, prompt);
  // `storyIndex` is summarised rather than embedded: the full index is 88
  // entries and the prompt only shows the candidates, so writing the whole
  // thing here would make the input file disagree with the prompt it explains.
  writeFileSync(
    join(runDir, `fix-prompt-r${round}.input.json`),
    `${JSON.stringify({ ...input, storyIndexSummary: { filesRead: index.filesRead, stories: index.stories.length, components: index.byComponent.length, skipped: index.skipped } }, null, 2)}\n`,
  );
  return { prompt, promptPath };
}

export function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    process.stderr.write(`${e.message}\n\n${USAGE}\n`);
    return 2;
  }

  const log = (m) => process.stdout.write(`${m}\n`);

  if (args.init) {
    let state;
    try {
      state = doInit(args);
    } catch (e) {
      process.stderr.write(`${e.message}\n`);
      return 2;
    }
    const { promptPath } = renderRound(state, 1, args.runDir);
    log(`initialised ${args.runDir}`);
    log(`round 1 prompt: ${promptPath}`);
    log('');
    log('Set these when you spawn the seat, so it can run the oracle itself:');
    log(`  WCAG_FIX_GOAT_REPO=${GOAT_REPO}`);
    log(`  WCAG_FIX_TARGET_REPO=${state.targetRepo}`);
    log(`  WCAG_FIX_BASELINE_REF=${state.baselineRef.split(/\s+@\s+/).pop()}`);
    log(`  WCAG_FIX_KEY=${state.accepted.key}`);
    log(`  WCAG_FIX_RUN_DIR=${resolve(args.runDir)}`);
    log(`  WCAG_FIX_MAX_ORACLE_RUNS=${state.maxOracleRuns}`);
    return 0;
  }

  if (!existsSync(statePath(args.runDir))) {
    process.stderr.write(`no round state in ${args.runDir} — run --init first\n`);
    return 2;
  }
  const state = readJson(statePath(args.runDir));
  const profile = loadProfile(state.profileId);
  const base = state.baselineRef.split(/\s+@\s+/).pop();

  const verdicts = [];

  // Hygiene always runs. It is ~2 s, it needs no story, and it is the gate that
  // this ticket has now defeated three times by not being called.
  const hygiene = runGate(
    'diff hygiene',
    `${state.targetRepo}, base ${base}`,
    'node',
    [join(GOAT_REPO, 'scripts', 'check-diff-hygiene.mjs'), '--repo', state.targetRepo, '--base', base],
    { cwd: GOAT_REPO },
  );
  verdicts.push(hygiene);
  writeFileSync(join(args.runDir, `hygiene-r${args.round}.log`), `${hygiene.transcript}\n`);
  log(`diff hygiene — exit ${hygiene.exitCode}`);

  // The oracle runs only when a story was named. A round that named none is
  // recorded as "not run", never as "passed".
  if (args.story !== undefined && args.story !== '' && args.story !== 'NONE') {
    const harnessArgs = [
      join(GOAT_REPO, 'eval', 'mosaic', 'acceptance.mjs'),
      '--target-repo', state.targetRepo,
      '--story', args.story,
      '--key', state.accepted.key,
      '--baseline-ref', base,
      '--port', String(profile.ui.port),
    ];
    if (args.args !== undefined && args.args !== '' && args.args !== 'NONE') {
      harnessArgs.push('--args', args.args);
    }
    const oracle = runGate(
      'the acceptance oracle',
      `story: ${args.story}\nargs:  ${args.args ?? 'NONE'}`,
      'node',
      harnessArgs,
      { cwd: GOAT_REPO },
    );
    verdicts.push(oracle);
    writeFileSync(join(args.runDir, `oracle-r${args.round}.log`), `${oracle.transcript}\n`);
    log(`the acceptance oracle — exit ${oracle.exitCode}`);
  } else {
    log('the acceptance oracle — NOT RUN (no story named this round)');
  }

  const failed = verdicts.filter((v) => v.exitCode !== 0);
  state.history = [
    ...state.history,
    { round: args.round, verdicts, instructions: nextInstructions(verdicts) },
  ];
  writeFileSync(statePath(args.runDir), `${JSON.stringify(state, null, 2)}\n`);

  if (failed.length === 0 && verdicts.length > 1) {
    log('');
    log('every gate passed.');
    return 0;
  }

  const { promptPath } = renderRound(state, args.round + 1, args.runDir);
  log('');
  log(
    failed.length > 0
      ? `${failed.length} gate(s) failed: ${failed.map((v) => `${v.gate} (exit ${v.exitCode})`).join(', ')}`
      : 'no gate failed, but the oracle did not run, so nothing was demonstrated',
  );
  log(`round ${args.round + 1} prompt: ${promptPath}`);
  return 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}
