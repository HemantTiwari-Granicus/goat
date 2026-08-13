import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli, type Io } from '../src/cli.js';
import { branchExists, currentBranch, headCommit, initRepo, writeRepoFile } from './git-fixture.js';
import { makePrReady } from './fixtures.js';

function fakeIo(): Io & { outLines: string[]; errLines: string[] } {
  const outLines: string[] = [];
  const errLines: string[] = [];
  return { out: (t) => outLines.push(t), err: (t) => errLines.push(t), outLines, errLines };
}

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'wcag-scm-cli-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

function writeOutcomeFile(path: string, body: unknown): void {
  writeFileSync(path, JSON.stringify(body, null, 2), 'utf8');
}

const TICKET = {
  key: 'DMSMVR-4569',
  title: 'Notes "+" button has no label',
  url: 'https://jira.example/DMSMVR-4569',
  wcagSc: '4.1.2',
};

describe('runCli — usage errors, exit 2', () => {
  it('prints usage and exits 2 when required flags are missing', async () => {
    const io = fakeIo();
    const code = await runCli([], io);
    expect(code).toBe(2);
    expect(io.errLines.join('\n')).toMatch(/missing required flag/i);
  });

  it('exits 2 on an --outcome path that cannot be read', async () => {
    const io = fakeIo();
    const dir = tmp();
    const code = await runCli(
      ['--outcome', join(dir, 'nope.json'), '--repo', dir, '--out', join(dir, 'pr.md')],
      io,
    );
    expect(code).toBe(2);
    expect(io.errLines.join('\n')).toMatch(/could not read/);
  });

  it('exits 2 on malformed JSON', async () => {
    const io = fakeIo();
    const dir = tmp();
    const outcomePath = join(dir, 'outcome.json');
    writeFileSync(outcomePath, '{ not json', 'utf8');
    const code = await runCli(['--outcome', outcomePath, '--repo', dir, '--out', join(dir, 'pr.md')], io);
    expect(code).toBe(2);
    expect(io.errLines.join('\n')).toMatch(/not valid JSON/);
  });

  it('exits 2 when the envelope has no ticket.key', async () => {
    const io = fakeIo();
    const dir = tmp();
    const outcomePath = join(dir, 'outcome.json');
    writeOutcomeFile(outcomePath, { outcome: makePrReady(), ticket: {} });
    const code = await runCli(['--outcome', outcomePath, '--repo', dir, '--out', join(dir, 'pr.md')], io);
    expect(code).toBe(2);
    expect(io.errLines.join('\n')).toMatch(/ticket/);
  });

  it('exits 2 when "outcome" has no string "kind"', async () => {
    const io = fakeIo();
    const dir = tmp();
    const outcomePath = join(dir, 'outcome.json');
    writeOutcomeFile(outcomePath, { outcome: { not: 'an outcome' }, ticket: TICKET });
    const code = await runCli(['--outcome', outcomePath, '--repo', dir, '--out', join(dir, 'pr.md')], io);
    expect(code).toBe(2);
  });
});

describe('runCli — a non-PR-READY outcome, exit 1', () => {
  it('exits 1 and prints the typed error code when the outcome is an escalation', async () => {
    const io = fakeIo();
    const dir = tmp();
    const outcomePath = join(dir, 'outcome.json');
    writeOutcomeFile(outcomePath, {
      outcome: {
        kind: 'FIX-REFUSED',
        step: 'fix',
        stepIndex: 7,
        summary: 'the fixer refused: the composite already binds keydown',
        action: 'a human repairs the existing handler',
      },
      ticket: TICKET,
    });
    const code = await runCli(['--outcome', outcomePath, '--repo', dir, '--out', join(dir, 'pr.md')], io);
    expect(code).toBe(1);
    expect(io.errLines.join('\n')).toMatch(/OUTCOME_NOT_READY/);
    expect(io.errLines.join('\n')).toMatch(/FIX-REFUSED/);
  });
});

describe('runCli — happy path, real repo', () => {
  it('branches, commits, and writes the local artifact; exits 0; never touches --publish unless asked', async () => {
    const io = fakeIo();
    const repo = initRepo();
    writeRepoFile(repo, 'containers/react/src/fixtures/tickets.html', '<button aria-label="Add Note">+</button>\n');
    const outDir = tmp();
    const outcomePath = join(outDir, 'outcome.json');
    writeOutcomeFile(outcomePath, { outcome: makePrReady(), ticket: TICKET });
    const outPath = join(outDir, 'pr.md');

    const code = await runCli(['--outcome', outcomePath, '--repo', repo, '--out', outPath], io);

    expect(code).toBe(0);
    expect(currentBranch(repo)).toBe('wcag/DMSMVR-4569-97a4e1');
    expect(branchExists(repo, 'wcag/DMSMVR-4569-97a4e1')).toBe(true);
    expect(existsSync(outPath)).toBe(true);
    const artifact = readFileSync(outPath, 'utf8');
    expect(artifact).toContain('DMSMVR-4569');
    expect(artifact).toContain('act:97a4e1');

    const out = io.outLines.join('\n');
    expect(out).toMatch(/branched: wcag\/DMSMVR-4569-97a4e1/);
    expect(out).toMatch(/wrote local PR artifact/);
    expect(out).toMatch(/local artifact only — pass --publish/);
    expect(out).toMatch(/repo's current HEAD/);
  });

  it('uses an explicit --base-ref and says where it came from', async () => {
    const io = fakeIo();
    const repo = initRepo();
    const baseSha = headCommit(repo);
    writeRepoFile(repo, 'containers/react/src/fixtures/tickets.html', 'x');
    const outDir = tmp();
    const outcomePath = join(outDir, 'outcome.json');
    writeOutcomeFile(outcomePath, { outcome: makePrReady(), ticket: TICKET });

    const code = await runCli(
      ['--outcome', outcomePath, '--repo', repo, '--out', join(outDir, 'pr.md'), '--base-ref', baseSha],
      io,
    );
    expect(code).toBe(0);
    expect(io.outLines.join('\n')).toMatch(/from --base-ref/);
  });

  it('prefers a baseRef named in the --outcome envelope over --base-ref', async () => {
    const io = fakeIo();
    const repo = initRepo();
    const baseSha = headCommit(repo);
    writeRepoFile(repo, 'containers/react/src/fixtures/tickets.html', 'x');
    const outDir = tmp();
    const outcomePath = join(outDir, 'outcome.json');
    writeOutcomeFile(outcomePath, { outcome: makePrReady(), ticket: TICKET, baseRef: baseSha });

    const code = await runCli(
      ['--outcome', outcomePath, '--repo', repo, '--out', join(outDir, 'pr.md'), '--base-ref', 'refs/heads/does-not-matter'],
      io,
    );
    expect(code).toBe(0);
    expect(io.outLines.join('\n')).toMatch(/from --outcome/);
  });

  it('still leaves the branch/commit/artifact in place even when --publish is requested and refused', async () => {
    const io = fakeIo();
    const repo = initRepo(); // a fresh temp repo has no remote configured
    writeRepoFile(repo, 'containers/react/src/fixtures/tickets.html', 'x');
    const outDir = tmp();
    const outcomePath = join(outDir, 'outcome.json');
    writeOutcomeFile(outcomePath, { outcome: makePrReady(), ticket: TICKET });
    const outPath = join(outDir, 'pr.md');

    const code = await runCli(['--outcome', outcomePath, '--repo', repo, '--out', outPath, '--publish'], io);

    expect(code).toBe(1);
    expect(branchExists(repo, 'wcag/DMSMVR-4569-97a4e1')).toBe(true);
    expect(existsSync(outPath)).toBe(true);
    expect(io.errLines.join('\n')).toMatch(/publish refused/);
  });
});

describe('runCli — the git layer\'s typed refusals surface as exit 1', () => {
  it('re-checks scope itself (not just trusting the outcome\'s own scope.ok) and exits 1 on a violation', async () => {
    const io = fakeIo();
    const repo = initRepo();
    // Outside act:97a4e1's containers/** scope — the outcome fixture still
    // says scope.ok: true (as if the runner had validated a DIFFERENT patch),
    // so this exercises createFixBranch's own independent checkScope call.
    writeRepoFile(repo, 'packages/a11y-verify/src/verdict.ts', 'x');
    const outDir = tmp();
    const outcomePath = join(outDir, 'outcome.json');
    writeOutcomeFile(outcomePath, {
      outcome: makePrReady({
        patch: { files: [{ path: 'packages/a11y-verify/src/verdict.ts', linesChanged: 1 }], changes: ['x'] },
      }),
      ticket: TICKET,
    });

    const code = await runCli(['--outcome', outcomePath, '--repo', repo, '--out', join(outDir, 'pr.md')], io);
    expect(code).toBe(1);
    expect(io.errLines.join('\n')).toMatch(/SCOPE_REFUSED/);
    expect(branchExists(repo, 'wcag/DMSMVR-4569-97a4e1')).toBe(false);
  });
});
