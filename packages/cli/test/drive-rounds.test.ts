/**
 * **The bounded round loop: does round 2 actually see round 1's verdict?**
 *
 * This is the claim the whole inner loop is built to make, and until
 * 2026-09-01 nothing in this repository asserted it. `drive.ts` called the
 * fixer **once**. It ran no oracle, ran no hygiene gate, and had no round
 * counter.
 *
 * The measured cost of not having it, from the MOS-1850 re-run on 2026-08-25:
 *
 *  - Hygiene: the seat rewrote a CRLF file as LF in round 1, restored it in
 *    round 2, and broke it again in round 3. `git diff --check` — the check the
 *    prompt did ask for — passed every time, because it reads trailing
 *    whitespace and not line endings.
 *  - The oracle: handed a verdict saying its run had proved nothing, round 2
 *    left the component change byte-identical and invented a new story instead.
 *
 * So the assertion is on the **bytes of round 2's prompt**, against a hygiene
 * transcript this file produces by running the real gate on a real repo. An
 * invented transcript would test the assertion's own string literal.
 *
 * ## Why not drive `runDrive` end to end
 *
 * The oracle builds and serves both arms — 60–95 s per run. What is under test
 * is what the loop remembers and what it renders, so the loop's own seams are
 * exercised directly and the oracle is not started.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GateVerdict } from '@wcag-bot/fix-agent';
import { buildStoryIndex, candidatesFromText, loadProfile } from '@wcag-bot/project-profile';
import {
  ClaudeWorktreeFixer,
  DriveBriefRenderer,
  DriveTelemetry,
  GitDiffPort,
  InMemoryJobReports,
  RoundLog,
  baselineFunctionalRefusal,
  baselineFailureDemonstratesAcceptedKey,
  parseDriveMaxFixCalls,
  mapOracleArm,
  runProjectFunctionalTest,
  writeDriveProviderRecord,
  type DriveContext,
} from '../src/drive.js';

describe('baseline failure provenance', () => {
  const raw = (actual: string) => ({
    target: [{ assertionId: 'failed-submit-focus', status: 'fail', actual }],
  });

  it('refuses a red failed-submit baseline caused by contract scope', () => {
    const result = baselineFailureDemonstratesAcceptedKey(
      'pattern:failed-submit-focuses-first-error',
      raw('the form contains a visible invalid descendant omitted by params.orderedFields'),
    );
    expect(result.ok).toBe(false);
  });

  it('accepts only the exact focus-movement failure as reproduction for this pattern', () => {
    const result = baselineFailureDemonstratesAcceptedKey(
      'pattern:failed-submit-focuses-first-error',
      raw('#email-input was invalid after activation, but exact focus did not remain on it'),
    );
    expect(result.ok).toBe(true);
  });

  it('refuses matching prose from a non-failing assertion outcome', () => {
    const result = baselineFailureDemonstratesAcceptedKey(
      'pattern:failed-submit-focuses-first-error',
      {
        target: [{
          assertionId: 'failed-submit-focus',
          status: 'pass',
          actual: '#email-input was invalid after activation, but exact focus did not remain on it',
        }],
      },
    );
    expect(result.ok).toBe(false);
  });

  it('leaves established baseline behavior unchanged for other keys', () => {
    expect(baselineFailureDemonstratesAcceptedKey('act:97a4e1', null).ok).toBe(true);
  });
});

describe('public fixer-call ceiling', () => {
  it('accepts only integer ceilings 1 through 3 and defaults to 3', () => {
    expect(parseDriveMaxFixCalls(undefined)).toEqual({ ok: true, value: 3 });
    for (const value of ['1', '2', '3']) {
      expect(parseDriveMaxFixCalls(value)).toEqual({ ok: true, value: Number(value) });
    }
    for (const value of ['0', '1.5', '4']) {
      expect(parseDriveMaxFixCalls(value).ok).toBe(false);
    }
  });
});

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const HYGIENE = join(REPO_ROOT, 'scripts', 'check-diff-hygiene.mjs');

let scratch: string;
let target: string;
let baseRef: string;

/** A story file, so the index the prompt shows is derived rather than empty. */
const STORY = `import { Checkbox } from '#mosaic';

export default { title: 'Components/Checkbox', component: Checkbox };
export const Playground = { args: { label: 'Accept terms' } };
`;

function git(...args: string[]): string {
  return execFileSync('git', ['-C', target, ...args], { encoding: 'utf8' }).trim();
}

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'wcag-drive-rounds-'));
  target = join(scratch, 'target');
  mkdirSync(join(target, 'packages/storybook/stories'), { recursive: true });
  mkdirSync(join(target, 'packages/mosaic/src'), { recursive: true });
  execFileSync('git', ['init', '--quiet', target]);
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  writeFileSync(join(target, 'packages/storybook/stories/Checkbox.stories.tsx'), STORY);
  // CRLF on disk and in the index, which is the state the real branch is in.
  writeFileSync(
    join(target, 'packages/mosaic/src/Checkbox.tsx'),
    'export const Checkbox = () => null;\r\nexport default Checkbox;\r\n',
  );
  git('add', '-A');
  git('commit', '--quiet', '-m', 'baseline');
  baseRef = git('rev-parse', 'HEAD');
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

function context(): DriveContext {
  const profile = loadProfile('sv-mosaic');
  const index = buildStoryIndex({
    repoRoot: target,
    storiesRoot: profile.ui.storiesRoot,
    libraryPrefixes: profile.ui.libraryPrefixes,
  });
  return {
    ticketKey: 'MOS-1850',
    ledgerDir: join(scratch, 'ledger'),
    runDir: join(scratch, 'run'),
    targetRepo: target,
    goatRepo: REPO_ROOT,
    baselineRef: baseRef,
    profile,
    accepted: {
      key: 'act:e086e5',
      target: 'the checkboxes',
      requirements: [{ quote: "fixture ticket outcome", covered: true }], asserts: 'Every form field exposes a non-empty accessible name.',
    },
    candidates: candidatesFromText(index, 'FormFieldCheckbox the checkboxes'),
    story: 'components-checkbox--playground',
    storyArgs: null,
    spec: {},
    specPath: join(scratch, 'spec.json'),
    ticket: {
      key: 'MOS-1850',
      title: 'FormFieldCheckbox component has accessibility issues',
      body: 'The checkboxes have no accessible name.',
      url: 'https://jira.example.invalid/browse/MOS-1850',
    },
    budgetCapTokens: 2_000_000,
    maxBudgetUsd: 5,
    maxOracleRuns: 4,
    maxFixCalls: 3,
    // Derived the way `defaultFixTimeoutMs` derives it: oracle cap x the 95 s
    // ceiling, plus the seat's working allowance.
    fixTimeoutMs: 4 * 95_000 + 600_000,
    providerId: 'claude-code',
    model: 'claude-haiku-4-5-20251001',
    permissionMode: 'bypassPermissions',
    runProjectTests: false,
    checkpointStore: { async read() { return null; }, async write() {} } as unknown as DriveContext['checkpointStore'],
  };
}

describe('host-owned project functional test gate', () => {
  const output = () => join(scratch, `project-test-${Math.random()}.log`);

  it('records stdout and a zero exit', async () => {
    const path = output();
    const result = await runProjectFunctionalTest({
      command: 'printf functional-pass', cwd: target, outputPath: path, timeoutMs: 2_000,
    });
    expect(result).toMatchObject({ exitCode: 0, timedOut: false, cancelled: false });
    expect(readFileSync(path, 'utf8')).toContain('functional-pass');
  });

  it('records a functional failure as nonzero', async () => {
    const result = await runProjectFunctionalTest({
      command: 'printf functional-fail >&2; exit 7', cwd: target, outputPath: output(), timeoutMs: 2_000,
    });
    expect(result).toMatchObject({ exitCode: 7, timedOut: false, cancelled: false });
    expect(result.transcript).toContain('functional-fail');
    expect(baselineFunctionalRefusal(result, 2_000)).toMatch(/baseline already fails/);
  });

  it('types an unavailable command as nonzero', async () => {
    const result = await runProjectFunctionalTest({
      command: 'wcag-definitely-missing-command', cwd: target, outputPath: output(), timeoutMs: 2_000,
    });
    expect(result.exitCode).not.toBe(0);
    expect(result.transcript).toMatch(/not found/i);
    expect(baselineFunctionalRefusal(result, 2_000)).toMatch(/baseline is not measured/);
  });

  it('bounds a hanging suite', async () => {
    const result = await runProjectFunctionalTest({
      command: 'sleep 30', cwd: target, outputPath: output(), timeoutMs: 100,
    });
    expect(result).toMatchObject({ exitCode: 124, timedOut: true, cancelled: false });
    expect(baselineFunctionalRefusal(result, 100)).toMatch(/timed out.*not measured/);
  });

  it('cancels the suite through AbortSignal', async () => {
    const controller = new AbortController();
    const pending = runProjectFunctionalTest({
      command: 'sleep 30', cwd: target, outputPath: output(), timeoutMs: 20_000, signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 100);
    expect(await pending).toMatchObject({ exitCode: 130, timedOut: false, cancelled: true });
  });
});

/**
 * A real round-1 hygiene failure: rewrite the CRLF file as LF, commit it the way
 * the round loop does, then run the gate this repository ships. The transcript
 * is whatever it printed.
 *
 * The commit is the part that makes this test mean anything.
 * `check-diff-hygiene.mjs` diffs `base...head`, so against an uncommitted
 * worktree it reports `all 0 file(s)` and exits 0 — a gate that cannot fail.
 * That is why `ClaudeWorktreeFixer` commits each round before gating it.
 */
function realHygieneFailure(): GateVerdict {
  writeFileSync(
    join(target, 'packages/mosaic/src/Checkbox.tsx'),
    'export const Checkbox = () => null;\nexport default Checkbox;\n',
  );
  git('add', '-A');
  git('commit', '--quiet', '-m', 'round work');
  let stdout = '';
  let status = 0;
  try {
    stdout = execFileSync('node', [HYGIENE, '--repo', target, '--base', baseRef], {
      encoding: 'utf8',
      cwd: REPO_ROOT,
    });
  } catch (error) {
    const e = error as { stdout?: string; stderr?: string; status?: number };
    stdout = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    status = e.status ?? 2;
  }
  return {
    gate: 'diff hygiene',
    subject: `${target}, base ${baseRef}`,
    exitCode: status,
    transcript: stdout.replace(/\s+$/, ''),
  };
}

describe('round 1’s hygiene verdict reaches round 2’s prompt', () => {
  it('keeps the browser oracle host-owned for a Codex write seat', async () => {
    const c = {
      ...context(),
      providerId: 'codex-cli' as const,
      model: 'gpt-5.6-sol',
      permissionMode: null,
    };
    const text = (await new DriveBriefRenderer(c, new RoundLog(join(scratch, 'codex-host-oracle'))).render()).markdown;
    expect(text).toContain('host runs the browser oracle after you return');
    expect(text).toContain('report `oracle-exit: NOTRUN`');
    expect(text).not.toContain(`${REPO_ROOT}/scripts/fix-oracle.mjs --story`);
  });

  it('the gate really fails on line-ending churn — otherwise this file proves nothing', () => {
    const verdict = realHygieneFailure();
    expect(verdict.exitCode).toBe(1);
    expect(verdict.transcript).toMatch(/FAIL\s+line endings/);
  });

  it('carries the transcript into round 2 verbatim, not summarised', async () => {
    const c = context();
    const log = new RoundLog(join(scratch, 'run'));
    const renderer = new DriveBriefRenderer(c, log);

    const round1 = await renderer.render();
    expect(log.round).toBe(1);
    // Round 1 has nothing to report yet, and must not pretend otherwise.
    expect(round1.markdown).not.toContain('ROUND 2');

    const verdict = realHygieneFailure();
    log.record(verdict);

    const round2 = await renderer.render();
    expect(log.round).toBe(2);
    expect(round2.markdown).toContain('# ROUND 2');
    // Verbatim. Every line of the gate's own output, in the prompt.
    for (const line of verdict.transcript.split('\n')) {
      if (line.trim() === '') continue;
      expect(round2.markdown).toContain(line);
    }
    expect(round2.markdown).toContain(`## Round 1, diff hygiene — exit ${verdict.exitCode}`);
  });

  it('derives the instruction the failure implies, rather than leaving the seat to infer it', async () => {
    const c = context();
    const log = new RoundLog(join(scratch, 'run'));
    const renderer = new DriveBriefRenderer(c, log);
    await renderer.render();
    log.record(realHygieneFailure());
    const round2 = await renderer.render();
    expect(round2.markdown).toMatch(/Restore the line endings you changed/);
    expect(round2.markdown).toContain('## What round 2 must do');
  });

  it('writes each round’s prompt beside that round’s transcripts', async () => {
    const c = context();
    const log = new RoundLog(join(scratch, 'run'));
    const renderer = new DriveBriefRenderer(c, log);
    await renderer.render();
    log.record(realHygieneFailure());
    const round2 = await renderer.render();

    const onDisk = readFileSync(join(c.runDir, 'round-02', 'fix-prompt.txt'), 'utf8');
    expect(onDisk).toBe(round2.markdown);
    // Round 1's prompt is still there. A run that overwrites its own history
    // cannot be read back afterwards.
    expect(readFileSync(join(c.runDir, 'round-01', 'fix-prompt.txt'), 'utf8')).toContain(
      'MOS-1850',
    );
  });
});

describe('the oracle verdict reaches the next round too', () => {
  it('turns a vacuous baseline into the instruction that verdict implies', async () => {
    const c = context();
    const log = new RoundLog(join(scratch, 'run'));
    const renderer = new DriveBriefRenderer(c, log);
    await renderer.render();

    // Exit 3 is the acceptance harness's "the baseline arm PASSED" — the run
    // proved nothing about the fix. This is the exact verdict round 2 of the
    // MOS-1850 re-run was handed, and could not see while it worked.
    log.record({
      gate: 'the acceptance oracle',
      subject: 'story: components-checkbox--playground\nargs:  NONE',
      exitCode: 3,
      transcript: 'baseline arm:\n  verdict:  PASS\nfix arm:\n  verdict:  PASS',
    });

    const round2 = await renderer.render();
    expect(round2.markdown).toContain('## Round 1, the acceptance oracle — exit 3');
    expect(round2.markdown).toMatch(/does not exhibit the defect on the BASELINE/);
    expect(round2.markdown).toMatch(/try an existing story with different args/);
  });

  it('says so when the seat never ran the oracle at all', async () => {
    const c = context();
    const log = new RoundLog(join(scratch, 'run'));
    const renderer = new DriveBriefRenderer(c, log);
    await renderer.render();
    log.record(realHygieneFailure());
    const round2 = await renderer.render();
    // A round with no oracle verdict is recorded as "not run", never as passed.
    expect(round2.markdown).toMatch(/You did not run the oracle/);
  });
});

describe('the round log keeps rounds apart', () => {
  it('does not open a round nobody produced a verdict for', async () => {
    const log = new RoundLog(join(scratch, 'run'));
    log.openNextRound();
    log.openNextRound();
    expect(log.round).toBe(1);
    expect(log.history).toEqual([]);
  });

  it('accumulates rather than replacing, so round 3 still shows round 1', async () => {
    const c = context();
    const log = new RoundLog(join(scratch, 'run'));
    const renderer = new DriveBriefRenderer(c, log);
    await renderer.render();
    log.record({ gate: 'diff hygiene', subject: 's', exitCode: 1, transcript: 'ROUND-ONE-MARKER' });
    await renderer.render();
    log.record({ gate: 'diff hygiene', subject: 's', exitCode: 1, transcript: 'ROUND-TWO-MARKER' });
    const round3 = await renderer.render();

    expect(log.round).toBe(3);
    expect(round3.markdown).toContain('ROUND-ONE-MARKER');
    expect(round3.markdown).toContain('ROUND-TWO-MARKER');
    expect(round3.markdown).toContain('# ROUND 3 — rounds 1 to 2 were gated and none passed');
  });
});

/**
 * **The whole round, end to end, with the real hygiene gate deciding.**
 *
 * The tests above feed the loop a verdict. This one makes the loop produce one:
 * a stub seat edits a CRLF file as LF — the exact defect MOS-1850 committed
 * three times — and nothing tells the loop that happened except the gate.
 *
 * The oracle is not started; it builds and serves two storybooks and takes
 * 60–95 s. Hygiene is ~2 s and is the gate this phase exists to make live.
 */
describe('a round whose seat breaks line endings fails its own gate', () => {
  const posixOnly = process.platform === 'win32' ? it.skip : it;

  posixOnly('records the selected Codex executable and model before a drive call', async () => {
    const binary = join(scratch, 'codex-version-stub');
    writeFileSync(binary, '#!/bin/sh\necho "codex-cli test-1.2.3"\n');
    chmodSync(binary, 0o755);
    const runDir = join(scratch, 'provider-run');
    mkdirSync(runDir, { recursive: true });

    const record = await writeDriveProviderRecord(
      { providerId: 'codex-cli', model: 'gpt-5.6-sol', runDir, maxFixCalls: 2 },
      { ...process.env, WCAG_BOT_CODEX_BIN: binary },
    );

    expect(record.providerId).toBe('codex-cli');
    expect(record.model).toBe('gpt-5.6-sol');
    expect(record.maxFixCalls).toBe(2);
    expect(record.identity.version).toBe('codex-cli test-1.2.3');
    expect(JSON.parse(readFileSync(join(runDir, 'provider.json'), 'utf8'))).toEqual(record);
  });

  /** A fake `claude`: rewrites the CRLF file as LF and reports it. */
  function stubSeat(siblingsLine?: string): string {
    const js = join(scratch, 'seat.js');
    writeFileSync(
      js,
      `const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
process.stdin.resume();
process.stdin.on('end', () => {
  const file = join(process.cwd(), 'packages/mosaic/src/Checkbox.tsx');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/\\r\\n/g, '\\n'));
  process.stdout.write(JSON.stringify({
    type: 'result', subtype: 'success', is_error: false,
    result: [
      'REPORT',
      'story: components-checkbox--playground',
      'args: NONE',
      'oracle-exit: NOTRUN',
      'files: packages/mosaic/src/Checkbox.tsx',
      'summary: Gave the checkbox an accessible name.',
${siblingsLine === undefined ? '' : `      ${JSON.stringify(siblingsLine)},`}
      'END REPORT',
    ].join('\\n'),
    total_cost_usd: 0.42,
    usage: {},
    modelUsage: { 'claude-haiku-4-5-20251001': {
      inputTokens: 5000, outputTokens: 120, cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0, costUSD: 0.42 } },
  }));
});
`,
    );
    const bin = join(scratch, 'stub-claude');
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`);
    chmodSync(bin, 0o755);
    return bin;
  }

  function stubCodexSeat(capture: string): string {
    const js = join(scratch, 'codex-seat.js');
    writeFileSync(
      js,
      `const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { stdin += chunk; });
process.stdin.on('end', () => {
  writeFileSync(${JSON.stringify(capture)}, JSON.stringify({ argv: process.argv.slice(2), stdin }));
  const file = join(process.cwd(), 'packages/mosaic/src/Checkbox.tsx');
  writeFileSync(file, readFileSync(file, 'utf8').replace('export default', 'export const NAMED = true;\\r\\nexport default'));
  const reply = [
    'REPORT',
    'story: components-checkbox--playground',
    'args: NONE',
    'oracle-exit: NOTRUN',
    'files: packages/mosaic/src/Checkbox.tsx',
    'summary: Gave the checkbox an accessible name.',
    'siblings: Checked the related checkbox controls.',
    'END REPORT',
  ].join('\\n');
  for (const event of [
    { type: 'thread.started', thread_id: 't' },
    { type: 'turn.started' },
    { type: 'item.completed', item: { type: 'agent_message', text: reply } },
    { type: 'turn.completed', usage: { input_tokens: 5000, cached_input_tokens: 1000, output_tokens: 120, reasoning_output_tokens: 10 } },
  ]) process.stdout.write(JSON.stringify(event) + '\\n');
});
`,
    );
    const bin = join(scratch, 'stub-codex');
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`);
    chmodSync(bin, 0o755);
    return bin;
  }

  posixOnly('routes the real worktree fixer through Codex with explicit model and sandbox', async () => {
    const capture = join(scratch, 'codex-capture.json');
    const saved = process.env['WCAG_BOT_CODEX_BIN'];
    process.env['WCAG_BOT_CODEX_BIN'] = stubCodexSeat(capture);
    try {
      const c = {
        ...context(),
        providerId: 'codex-cli' as const,
        model: 'gpt-5.6-sol',
        permissionMode: null,
      };
      const log = new RoundLog(c.runDir);
      const reports = new InMemoryJobReports();
      const fixer = new ClaudeWorktreeFixer({
        context: c,
        log,
        telemetry: new DriveTelemetry(),
        reports,
        diff: new GitDiffPort(c.targetRepo, c.baselineRef),
      });
      const brief = await new DriveBriefRenderer(c, log).render();
      const result = await fixer.apply({ brief: { markdown: brief.markdown } });
      expect(result.written).toEqual(['packages/mosaic/src/Checkbox.tsx']);
      const seen = JSON.parse(readFileSync(capture, 'utf8')) as { argv: string[]; stdin: string };
      expect(seen.argv).toContain('workspace-write');
      expect(seen.argv).toContain('gpt-5.6-sol');
      expect(seen.argv).toContain('--ephemeral');
      expect(seen.argv).toContain('--add-dir');
      expect(seen.argv).toContain(join(c.runDir, 'round-01'));
      expect(seen.argv).toContain('sandbox_workspace_write.network_access=true');
      expect(seen.stdin).toBe(brief.markdown);
      expect(readFileSync(join(c.runDir, 'round-01', 'envelope.json'), 'utf8')).toContain(
        'turn.completed',
      );
    } finally {
      if (saved === undefined) delete process.env['WCAG_BOT_CODEX_BIN'];
      else process.env['WCAG_BOT_CODEX_BIN'] = saved;
    }
  });

  posixOnly('records the gate’s real verdict and replays it into round 2', async () => {
    const saved = process.env['WCAG_BOT_CLAUDE_BIN'];
    process.env['WCAG_BOT_CLAUDE_BIN'] = stubSeat();
    try {
      const c = context();
      const log = new RoundLog(join(scratch, 'run'));
      const diff = new GitDiffPort(c.targetRepo, c.baselineRef);
      const reports = new InMemoryJobReports();
      const renderer = new DriveBriefRenderer(c, log);
      const fixer = new ClaudeWorktreeFixer({
        context: c,
        log,
        telemetry: new DriveTelemetry(),
        reports,
        diff,
      });

      const brief = await renderer.render();
      const result = await fixer.apply({ brief: { markdown: brief.markdown } });

      // The seat's claim, and the worktree, agree — which is what the driver's
      // write guard checks. It has to hold ACROSS the round commit.
      expect(result.written).toEqual(['packages/mosaic/src/Checkbox.tsx']);
      expect(await diff.changedPaths()).toEqual(['packages/mosaic/src/Checkbox.tsx']);
      // The round really was committed; the gate is blind to a dirty worktree.
      expect(git('status', '--porcelain')).toBe('');
      expect(git('log', '--oneline', '-1')).toContain('MOS-1850 round 1');

      const round2 = await renderer.render();
      expect(round2.markdown).toContain('# ROUND 2');
      expect(round2.markdown).toMatch(/FAIL\s+line endings/);
      expect(round2.markdown).toMatch(/Restore the line endings you changed/);

      // This seat answered nothing about the rest of the class, so the class is
      // unmeasured and the report has to say so. Silence is not "there are no
      // siblings" — see sv-mosaic#998, where it was, and nobody was told.
      const stored = await reports.read('MOS-1850', result.jobId);
      expect(stored.couldNotVerify).toHaveLength(2);
      expect(stored.couldNotVerify[0]).toMatch(/unmeasured for the class/);
      expect(stored.couldNotVerify[1]).toMatch(/diff hygiene exited 1/);
    } finally {
      if (saved === undefined) delete process.env['WCAG_BOT_CLAUDE_BIN'];
      else process.env['WCAG_BOT_CLAUDE_BIN'] = saved;
    }
  });

  posixOnly('carries the seat’s own output when it exits non-zero, not just the exit code', async () => {
    // Measured 2026-09-08. The seat exited 1 and the driver reported
    // "claude fixer exited non-zero (code 1, signal null)" while its stdout
    // held "Failed to authenticate: OAuth session expired and could not be
    // refreshed". Diagnosing a one-line configuration problem needed a hand-run
    // of the same call. `provider.ts` has rendered both streams all along —
    // this is the same contract, implemented twice, fixed once.
    const js = join(scratch, 'failing-seat.js');
    writeFileSync(
      js,
      `process.stdin.resume();
process.stdin.on('end', () => {
  process.stdout.write(JSON.stringify({ type: 'result', is_error: true, result: 'OAuth session expired' }));
  process.stderr.write('seat could not start a session\\n');
  process.exit(1);
});
`,
    );
    const bin = join(scratch, 'failing-claude');
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`);
    chmodSync(bin, 0o755);

    const saved = process.env['WCAG_BOT_CLAUDE_BIN'];
    process.env['WCAG_BOT_CLAUDE_BIN'] = bin;
    try {
      const c = context();
      const log = new RoundLog(join(scratch, 'run'));
      const fixer = new ClaudeWorktreeFixer({
        context: c,
        log,
        telemetry: new DriveTelemetry(),
        reports: new InMemoryJobReports(),
        diff: new GitDiffPort(c.targetRepo, c.baselineRef),
      });

      const brief = await new DriveBriefRenderer(c, log).render();
      await expect(fixer.apply({ brief: { markdown: brief.markdown } })).rejects.toThrow(
        /OAuth session expired/,
      );
      await expect(fixer.apply({ brief: { markdown: brief.markdown } })).rejects.toThrow(
        /seat could not start a session/,
      );
    } finally {
      if (saved === undefined) delete process.env['WCAG_BOT_CLAUDE_BIN'];
      else process.env['WCAG_BOT_CLAUDE_BIN'] = saved;
    }
  });

  posixOnly('records an answered class question as a claim, not as a gap', async () => {
    const saved = process.env['WCAG_BOT_CLAUDE_BIN'];
    process.env['WCAG_BOT_CLAUDE_BIN'] = stubSeat(
      'siblings: MosaicFieldProps — RadioButton and Toggle render the same input and already name it.',
    );
    try {
      const c = context();
      const log = new RoundLog(join(scratch, 'run'));
      const reports = new InMemoryJobReports();
      const fixer = new ClaudeWorktreeFixer({
        context: c,
        log,
        telemetry: new DriveTelemetry(),
        reports,
        diff: new GitDiffPort(c.targetRepo, c.baselineRef),
      });

      const brief = await new DriveBriefRenderer(c, log).render();
      const result = await fixer.apply({ brief: { markdown: brief.markdown } });

      const stored = await reports.read('MOS-1850', result.jobId);
      expect(stored.couldNotVerify).toEqual(['diff hygiene exited 1']);
      expect(stored.claims).toContain(
        'other implementations of this contract: MosaicFieldProps — RadioButton and Toggle render ' +
          'the same input and already name it.',
      );
    } finally {
      if (saved === undefined) delete process.env['WCAG_BOT_CLAUDE_BIN'];
      else process.env['WCAG_BOT_CLAUDE_BIN'] = saved;
    }
  });
});

/**
 * **A seat killed by the wall clock must survive as a committed, escalated
 * round — not be thrown away, leaving its fix uncommitted.**
 *
 * Measured 2026-09-08 (run 3). The seat finished a fix, its own oracle went
 * FAIL to PASS, and then it ran past the wall clock and was killed. `drive.ts`
 * threw on the timeout before writing anything and before committing, so:
 *
 *  - the round directory held only `fix-prompt.txt` — `reply.txt` (the seat's
 *    REPORT, with its passing oracle line) and the raw envelope were lost, and
 *  - the passing fix sat UNCOMMITTED in the worktree, so the next `wcag drive`
 *    was refused by the dirty-tree guard and `git clean` would have deleted it.
 *
 * The fix: persist the bytes for every outcome, commit the surviving tree into
 * a real round, run hygiene on it, and report an ADMITTED GAP so the driver
 * escalates it — never a silent PASS, because the seat did not finish its own
 * contract.
 */
describe('a seat killed by the wall clock survives as a committed, escalated round', () => {
  const posixOnly = process.platform === 'win32' ? it.skip : it;

  /**
   * A fake `claude` that finishes a real, hygiene-clean fix and reports a
   * passing oracle — then hangs, so the driver's own timeout kills it with the
   * fix already on disk. CRLF endings are preserved so the hygiene gate passes:
   * this is a "completed and passing fix", the exact case run 3 discarded.
   */
  function hangingSeat(): string {
    const js = join(scratch, 'hanging-seat.js');
    writeFileSync(
      js,
      `const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
process.stdin.resume();
process.stdin.on('end', () => {
  const file = join(process.cwd(), 'packages/mosaic/src/Checkbox.tsx');
  // KEEP CRLF, so this is a clean fix the hygiene gate passes.
  writeFileSync(file, 'export const Checkbox = () => null;\\r\\nexport const NAMED = true;\\r\\nexport default Checkbox;\\r\\n');
  process.stdout.write(JSON.stringify({
    type: 'result', subtype: 'success', is_error: false,
    result: [
      'REPORT',
      'story: components-checkbox--playground',
      'args: NONE',
      'oracle-exit: 0',
      'files: packages/mosaic/src/Checkbox.tsx',
      'summary: Gave the checkbox an accessible name; oracle went FAIL to PASS.',
      'END REPORT',
    ].join('\\n'),
    total_cost_usd: 0.42,
    usage: {},
    modelUsage: { 'claude-haiku-4-5-20251001': {
      inputTokens: 5000, outputTokens: 120, cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0, costUSD: 0.42 } },
  }));
  // Now overrun the budget: the fix is done, but the seat keeps going and the
  // wall clock kills it. Hang so the driver's timeout fires.
  setInterval(() => {}, 1000);
});
`,
    );
    const bin = join(scratch, 'hanging-claude');
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`);
    chmodSync(bin, 0o755);
    return bin;
  }

  posixOnly('persists the bytes, commits the tree, and escalates — never a silent PASS', async () => {
    const saved = process.env['WCAG_BOT_CLAUDE_BIN'];
    process.env['WCAG_BOT_CLAUDE_BIN'] = hangingSeat();
    try {
      // A short fix budget so the wall clock fires while the test is fast. It is
      // still far longer than the seat needs to finish its work and flush.
      const c = { ...context(), fixTimeoutMs: 2_000 };
      const log = new RoundLog(join(scratch, 'run'));
      const diff = new GitDiffPort(c.targetRepo, c.baselineRef);
      const reports = new InMemoryJobReports();
      const renderer = new DriveBriefRenderer(c, log);
      const fixer = new ClaudeWorktreeFixer({
        context: c,
        log,
        telemetry: new DriveTelemetry(),
        reports,
        diff,
      });

      const brief = await renderer.render();
      // A timed-out round must NOT throw and discard: it returns a real result.
      const result = await fixer.apply({ brief: { markdown: brief.markdown } });

      // 1. The seat's bytes survived, in the round directory. This is the log
      //    that, on 2026-09-08, was the only record the fix had passed.
      const roundReply = readFileSync(join(c.runDir, 'round-01', 'reply.txt'), 'utf8');
      expect(roundReply).toContain('oracle-exit: 0');
      expect(roundReply).toContain('Gave the checkbox an accessible name');
      expect(roundReply).toContain('END REPORT');
      expect(readFileSync(join(c.runDir, 'round-01', 'envelope.json'), 'utf8')).toContain(
        'total_cost_usd',
      );

      // 2. The surviving tree is a committed round, and the worktree is clean —
      //    so the next run is not refused by the dirty-tree guard.
      expect(git('status', '--porcelain')).toBe('');
      expect(git('log', '--oneline', '-1')).toContain('MOS-1850 round 1');
      expect(result.written).toEqual(['packages/mosaic/src/Checkbox.tsx']);
      expect(await diff.changedPaths()).toEqual(['packages/mosaic/src/Checkbox.tsx']);

      // 3. Hygiene ran on the committed tree and passed — a clean, completed
      //    fix. Yet the outcome is STILL an admitted gap, not a pass.
      const stored = await reports.read('MOS-1850', result.jobId);
      expect(stored.gates).toEqual([{ gate: 'diff hygiene', exitCode: 0 }]);

      // 4. Never a silent PASS. The seat's passing summary is offered as a
      //    claim a human can check, but the run admits it did not verify it,
      //    which is what makes the driver escalate rather than pass.
      expect(stored.couldNotVerify).toHaveLength(1);
      expect(stored.couldNotVerify[0]).toMatch(/wall clock/);
      expect(stored.couldNotVerify[0]).toMatch(/a human must read the round/);
      expect(stored.claims).toContain(
        'Gave the checkbox an accessible name; oracle went FAIL to PASS.',
      );
    } finally {
      if (saved === undefined) delete process.env['WCAG_BOT_CLAUDE_BIN'];
      else process.env['WCAG_BOT_CLAUDE_BIN'] = saved;
    }
  }, 20_000);
});

/**
 * **A restart must not erase the round history — refutation finding 1.**
 *
 * `TicketDriver` checkpoints `state`, `iteration` and the rest, so a halted or
 * crashed ticket resumes where it stopped. `RoundLog` did not. The second
 * process therefore started at round 1 with no history: `roundDir(c, 1)`
 * overwrote the real round 1's prompt and transcripts, and the seat was told
 * "nothing has failed yet" when a round had already run and failed hygiene.
 *
 * Silent in every direction — no error, no exit code, no log line. And it
 * switched off the exact capability phase 3 exists to deliver.
 *
 * `Campaign` checks `assertRunnable()` at the top of every loop tick, so a halt
 * mid-fix-loop is a designed behaviour of this system, not an exotic accident.
 */
describe('the round log survives a restart', () => {
  it('resumes at the right round instead of overwriting round 1', async () => {
    const c = context();

    // --- process 1: round 1 runs and its gate fails ---
    const first = new RoundLog(c.runDir);
    const rendererA = new DriveBriefRenderer(c, first);
    await rendererA.render();
    first.record(realHygieneFailure());
    const round1Prompt = readFileSync(join(c.runDir, 'round-01', 'fix-prompt.txt'), 'utf8');

    // --- process 2: a fresh RoundLog for the same ticket ---
    const second = new RoundLog(c.runDir);
    expect(second.round).toBe(first.round);

    const rendererB = new DriveBriefRenderer(c, second);
    const resumed = await rendererB.render();

    expect(second.round).toBe(2);
    expect(resumed.markdown).toContain('# ROUND 2');
    expect(resumed.markdown).toMatch(/FAIL\s+line endings/);
    // Round 1's own prompt is untouched.
    expect(readFileSync(join(c.runDir, 'round-01', 'fix-prompt.txt'), 'utf8')).toBe(round1Prompt);
  });

  it('keeps a verdict recorded but not yet folded into a round', async () => {
    // The crash window that matters: a gate ran, its verdict was recorded, and
    // the process died before the next prompt was rendered. Losing that verdict
    // would send round 2 out blind, which is the whole defect.
    const c = context();
    const first = new RoundLog(c.runDir);
    await new DriveBriefRenderer(c, first).render();
    first.record({ gate: 'diff hygiene', subject: 's', exitCode: 1, transcript: 'PENDING-MARKER' });

    const second = new RoundLog(c.runDir);
    const resumed = await new DriveBriefRenderer(c, second).render();
    expect(resumed.markdown).toContain('PENDING-MARKER');
  });

  it('refuses a corrupt log rather than silently starting over', () => {
    // Starting from round 1 because the file would not parse reaches the same
    // damage by a different road.
    const c = context();
    mkdirSync(c.runDir, { recursive: true });
    writeFileSync(join(c.runDir, 'round-log.json'), '{"round": 0, "history": [], "pending": []}');
    expect(() => new RoundLog(c.runDir)).toThrow(/positive integer/);
  });

  it('starts at round 1 when there is genuinely no log', () => {
    const fresh = new RoundLog(join(scratch, 'never-used'));
    expect(fresh.round).toBe(1);
    expect(fresh.history).toEqual([]);
  });
});

/**
 * **The fix timeout must accommodate the loop the prompt prescribes.**
 *
 * It was a flat 300_000 — five minutes — and the first live run died on it
 * (2026-09-02, MOS-1914). `renderFixBrief` tells the seat it may run the oracle
 * `maxOracleRuns` times, and each run builds and serves both arms at a measured
 * 60–95 s. Four runs is 6m20s of oracle before the seat reads a single line.
 *
 * A timeout that cannot accommodate its own brief is not a safety bound. It is
 * a guaranteed kill that arrives looking like a model failure.
 */
describe('the fix timeout is derived from the oracle cap', () => {
  it('leaves room for every oracle run the brief promises, plus working time', () => {
    const c = context();
    // 4 runs at the 95 s ceiling is 380 s. A five-minute budget cannot hold it.
    expect(c.maxOracleRuns).toBe(4);
    expect(c.fixTimeoutMs).toBeGreaterThan(c.maxOracleRuns * 95_000);
    expect(c.fixTimeoutMs).toBeGreaterThan(300_000);
  });
});

/**
 * The consumer boundary. `eval/mosaic/lib.mjs` now returns a dedicated
 * REGRESSED exit code when the fix arm PASSes its own target but introduces a
 * new accessibility violation elsewhere on the page. The fix arm's OWN verdict
 * is still 'PASS', so `mapOracleArm` — the function that turns the harness's
 * exit code into a submit/abstain decision — MUST catch the code before it
 * reads that verdict, or the regression the harness exists to detect is
 * laundered straight into a PASS at `wcag drive`.
 */
describe('the oracle consumer never launders a cross-arm regression into a PASS', () => {
  // Mirrors eval/mosaic/lib.mjs EXIT_CODES. The eval-mosaic suite is the
  // authority on these values; here only REGRESSED vs SUCCESS is load-bearing.
  const EXIT_CODES = {
    SUCCESS: 0,
    USAGE: 2,
    BASELINE_VACUOUS: 3,
    FIX_STILL_FAILS: 4,
    INCONCLUSIVE: 5,
    CLEANUP_FAILED: 6,
    REGRESSED: 8,
  };
  const fixArmPass = { ok: true, verdict: 'PASS', evidence: 'target resolved', raw: { target: [] } };

  it('maps a REGRESSED exit code to INCONCLUSIVE, not PASS, even though the fix arm PASSed', () => {
    const result = mapOracleArm({
      armName: 'fix',
      arm: fixArmPass,
      code: EXIT_CODES.REGRESSED,
      exitCodes: EXIT_CODES,
      forCheck: true,
      message: 'REGRESSION — the fix introduced 1 new violation: img (image-alt). This is not a PASS.',
    });
    expect(result.verdict).not.toBe('PASS');
    expect(result.verdict).toBe('INCONCLUSIVE');
    const failing = result.failing[0] as { kind?: string; reason?: string };
    expect(failing.kind).toBe('regression-introduced');
    // The named findings travel with the refusal, not just an opaque code.
    expect(failing.reason).toContain('img (image-alt)');
  });

  it('still maps a genuine SUCCESS fix arm to PASS — the check does not over-block', () => {
    const result = mapOracleArm({
      armName: 'fix',
      arm: fixArmPass,
      code: EXIT_CODES.SUCCESS,
      exitCodes: EXIT_CODES,
      forCheck: true,
    });
    expect(result.verdict).toBe('PASS');
  });

  it('retains the aggregate G5 reason when a passing arm is still inconclusive', () => {
    const message = 'INCONCLUSIVE — 1 new incomplete result: color-contrast at #email-input';
    const result = mapOracleArm({
      armName: 'fix',
      arm: fixArmPass,
      code: EXIT_CODES.INCONCLUSIVE,
      exitCodes: EXIT_CODES,
      forCheck: true,
      message,
    });
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect((result.failing[0] as { reason?: string }).reason).toBe(message);
  });
});

describe('aggregate caller results retain real assertion failures', () => {
  const exitCodes = { USAGE: 2, INCONCLUSIVE: 3, CLEANUP_FAILED: 6, FIX_STILL_FAILS: 4 };
  it('reproduces an unpatched production caller even when primary Playground was green', () => {
    const result = mapOracleArm({ armName: 'baseline', arm: { ok: true, verdict: 'FAIL', raw: { verdict: 'PASS', target: [] }, scenarios: [{ scenarioId: 'form', verdict: 'FAIL', raw: { verdict: 'FAIL', target: [{ assertionId: 'cancel-preserves-state', status: 'fail', actual: 'dialog remained open' }] } }] }, code: 4, exitCodes, forCheck: false });
    expect(result).toEqual({ verdict: 'FAIL', failing: [{ scenarioId: 'form', assertionId: 'cancel-preserves-state', status: 'fail', actual: 'dialog remained open' }] });
  });
  it('does not advance all-green primary evidence past a missing required caller observation', () => {
    const result = mapOracleArm({ armName: 'fix', arm: { ok: true, verdict: 'INCONCLUSIVE', raw: { verdict: 'PASS', target: [] }, scenarios: [{ scenarioId: 'form', verdict: 'INCONCLUSIVE', evidence: 'caller setup unavailable' }] }, code: 3, exitCodes, forCheck: true });
    expect(result.verdict).toBe('INCONCLUSIVE');
  });
});

describe('trusted observation report store', () => {
  it('preserves reader observations separately from model prose and copies them', async () => {
    const reports = new InMemoryJobReports();
    reports.store('job', { gates: [], claims: ['fixed'], couldNotVerify: [], filesTouched: [], prose: 'model REPORT claims nothing about a real reader' });
    const observations = [{ kind: 'dom-focus', focusedSelector: '#open' }];
    reports.attachReaderEvidence('job', observations);
    observations[0]!.focusedSelector = '#changed';
    expect((await reports.read('MOS-1929', 'job')).readerEvidence).toEqual([{ kind: 'dom-focus', focusedSelector: '#open' }]);
  });
});
