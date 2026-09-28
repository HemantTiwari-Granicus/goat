/**
 * Generators for E2E link 4 (run-input) and link 8 (PR envelope).
 *
 * Asserts consumer acceptance — not merely that JSON was emitted.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ScopeSchema, SubstrateSchema } from '@wcag-bot/assertion-spec';
import type { RunTicketInput } from '@wcag-bot/runner';
import { runCli } from '@wcag-bot/scm-adapter';

const HERE = dirname(fileURLToPath(import.meta.url));
const E2E = join(HERE, '..');
const REPO = join(E2E, '..', '..');
const FIXTURE_HTML = join(REPO, 'eval', 'phase2', 'fixtures', 'tickets.html');
const MAKE_RUN_INPUT = join(E2E, 'make-run-input.mjs');
const MAKE_PR_ENVELOPE = join(E2E, 'make-pr-envelope.mjs');

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'wcag-e2e-gen-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

function runNode(script: string, args: string[]): { code: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      env: process.env,
    });
    return { code: 0, stdout, stderr: '' };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      code: typeof e.status === 'number' ? e.status : 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? '',
    };
  }
}

function writeJson(dir: string, name: string, body: unknown): string {
  const path = join(dir, name);
  writeFileSync(path, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  return path;
}

const TICKET_FRAGMENT = {
  ticket: {
    key: 'DMSMVR-4569',
    url: 'https://jira.granicus.com/browse/DMSMVR-4569',
    title: 'Notes "+" button has no label',
    body: 'The "+" button has no accessible name.',
    wcagSc: '4.1.2',
  },
  rawRef: { key: 'DMSMVR-4569', id: '1476350' },
};

const CLASSIFICATION = { key: 'act:97a4e1', params: {} };

const SCOPE = {
  allowedWritePaths: ['containers/**'],
  maxFilesChanged: 15,
  maxLinesChanged: 400,
};

const PR_READY_OUTCOME = {
  kind: 'PR-READY' as const,
  compileKey: 'act:97a4e1',
  specId: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
  params: {},
  patch: {
    files: [{ path: 'containers/react/src/fixtures/tickets.html', linesChanged: 4 }],
    changes: ['added aria-label="Add Note" to button.add in #t4569'],
  },
  baseline: {
    verdict: 'FAIL' as const,
    specId: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
    url: 'file:///fixtures/tickets.html#t4569',
    assertions: [{ id: 'name-not-empty', status: 'fail', expected: 'a non-empty accessible name', actual: '' }],
    reasons: ["name-not-empty failed: the button's accessible name is empty"],
    gates: { G1: 'fail', G2a: 'pass', G2b: 'pass', G8: 'pass' },
    durationMs: 132,
  },
  fixed: {
    verdict: 'PASS' as const,
    specId: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
    url: 'file:///fixtures/tickets.html#t4569',
    assertions: [{ id: 'name-not-empty', status: 'pass', expected: 'a non-empty accessible name', actual: 'Add Note' }],
    reasons: ['all target assertions passed'],
    gates: { G1: 'pass', G2a: 'pass', G2b: 'pass', G8: 'pass' },
    durationMs: 119,
  },
  vacuity: {
    verdict: 'FAIL' as const,
    specId: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
    url: 'file:///fixtures/tickets.html#t4569',
    assertions: [{ id: 'name-not-empty', status: 'fail', expected: 'a non-empty accessible name', actual: '' }],
    reasons: ["name-not-empty failed: the button's accessible name is empty"],
    gates: { G1: 'fail', G2a: 'pass', G2b: 'pass', G8: 'pass' },
    durationMs: 124,
  },
  regression: {
    measured: true,
    status: 'pass' as const,
    intendedScope: '#t4569',
    assertions: [
      {
        id: 'g5-no-new-violations',
        status: 'pass',
        actual: 'no new violations outside #t4569 (0 pre-existing, unchanged; 42 of 50 element(s) were outside the intended change)',
      },
    ],
    detail: { granularity: 'node', intendedScope: '#t4569', before: 0, after: 0, outsideElements: 42, totalElements: 50 },
    regression: null,
  },
  scope: {
    ok: true,
    files: [{ path: 'containers/react/src/fixtures/tickets.html', linesChanged: 4 }],
    violations: [],
    reasons: [],
    allowedWritePaths: ['containers/**'],
    maxFilesChanged: 15,
    maxLinesChanged: 400,
  },
  testHooks: {
    checked: true,
    references: [],
    note: 'no test locates an element by a string this patch changes',
  },
  warnings: [],
};

function initTestRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wcag-e2e-scm-'));
  dirs.push(dir);
  const git = (args: string[]) =>
    execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=eval-e2e', '-c', 'user.email=e2e@test', ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
  git(['init', '-q', '--initial-branch=main']);
  git(['commit', '--allow-empty', '-q', '-m', 'init']);
  return dir;
}

function writeRepoFile(repoDir: string, relPath: string, content: string): void {
  const abs = join(repoDir, relPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf8');
}

/** Schema + structural checks mirroring `RunTicketInput` and `cmdRun` preconditions. */
function assertRunTicketInputAcceptable(input: unknown): RunTicketInput {
  expect(input).toBeTypeOf('object');
  const obj = input as Record<string, unknown>;

  expect(obj.ticket).toBeTypeOf('object');
  const t = obj.ticket as Record<string, unknown>;
  expect(typeof t.key).toBe('string');
  expect(typeof t.url).toBe('string');
  expect(typeof t.title).toBe('string');
  expect(typeof t.body).toBe('string');

  expect('intendedScope' in obj).toBe(true);
  expect(obj.intendedScope === null || typeof obj.intendedScope === 'string').toBe(true);

  expect(obj.classification).toBeTypeOf('object');
  const c = obj.classification as Record<string, unknown>;
  expect(typeof c.key).toBe('string');
  expect(c.params).toBeTypeOf('object');
  for (const [paramKey, paramValue] of Object.entries(c.params as Record<string, unknown>)) {
    expect(typeof paramValue, `classification.params.${paramKey}`).toBe('string');
  }

  expect(obj.selectors).toBeTypeOf('object');
  expect(Object.keys(obj.selectors as object).length).toBeGreaterThan(0);

  const substrateParsed = SubstrateSchema.safeParse(obj.substrate);
  expect(substrateParsed.success, substrateParsed.success ? '' : JSON.stringify(substrateParsed.error)).toBe(true);

  if (obj.scope !== undefined) {
    const scopeParsed = ScopeSchema.safeParse(obj.scope);
    expect(scopeParsed.success, scopeParsed.success ? '' : JSON.stringify(scopeParsed.error)).toBe(true);
  }

  return input as RunTicketInput;
}

function baseRunInputArgs(dir: string, repoRoot: string, harnessUrl: string): string[] {
  const ticketPath = writeJson(dir, 'ticket.json', TICKET_FRAGMENT);
  const classPath = writeJson(dir, 'classification.json', CLASSIFICATION);
  const scopePath = writeJson(dir, 'scope.json', SCOPE);
  return [
    '--ticket',
    ticketPath,
    '--classification',
    classPath,
    '--selectors',
    JSON.stringify({ selector: '#t4569 button.add' }),
    '--kind',
    'component',
    '--harness-url',
    harnessUrl,
    '--component',
    'DMSMVR-4569',
    '--fixture',
    'default',
    '--intended-scope',
    '#t4569',
    '--repo-root',
    repoRoot,
    '--scope',
    scopePath,
    '--target-selector',
    '#t4569 button.add',
    '--codemod',
    'name-card-icon-buttons',
    '--fix-files',
    'containers/react/src/fixtures/tickets.html',
    '--fix-param',
    'section=t4569',
  ];
}

describe('make-run-input.mjs', () => {
  it('emits RunTicketInput the schema stack accepts', () => {
    const dir = tmp();
    const repoRoot = join(dir, 'staged repo');
    mkdirSync(repoRoot, { recursive: true });
    const harnessUrl = pathToFileURL(FIXTURE_HTML).href;

    const { code, stdout } = runNode(MAKE_RUN_INPUT, baseRunInputArgs(dir, repoRoot, harnessUrl));
    expect(code).toBe(0);

    const input = assertRunTicketInputAcceptable(JSON.parse(stdout));
    expect(input.fixHint).toMatchObject({
      repoRoot: resolve(repoRoot),
      codemod: 'name-card-icon-buttons',
    });
  });

  it('accepts a classify envelope and takes .prediction', () => {
    const dir = tmp();
    const repoRoot = resolve(dir, 'repo');
    mkdirSync(repoRoot, { recursive: true });
    const ticketPath = writeJson(dir, 'ticket.json', TICKET_FRAGMENT);
    const envelopePath = writeJson(dir, 'class-envelope.json', {
      status: 'accepted',
      prediction: CLASSIFICATION,
    });
    const scopePath = writeJson(dir, 'scope.json', SCOPE);
    const harnessUrl = pathToFileURL(FIXTURE_HTML).href;

    const { code, stdout } = runNode(MAKE_RUN_INPUT, [
      '--ticket',
      ticketPath,
      '--classification',
      envelopePath,
      '--selectors',
      '{"selector":"#t4569 button.add"}',
      '--kind',
      'component',
      '--harness-url',
      harnessUrl,
      '--component',
      'DMSMVR-4569',
      '--fixture',
      'default',
      '--intended-scope',
      '#t4569',
      '--repo-root',
      repoRoot,
      '--scope',
      scopePath,
    ]);
    expect(code).toBe(0);
    const input = assertRunTicketInputAcceptable(JSON.parse(stdout));
    expect(input.classification).toEqual(CLASSIFICATION);
  });

  it('refuses with a named missing field when --scope is omitted', () => {
    const dir = tmp();
    const repoRoot = resolve(dir, 'repo');
    mkdirSync(repoRoot, { recursive: true });
    const args = baseRunInputArgs(dir, repoRoot, pathToFileURL(FIXTURE_HTML).href);
    const scopeIdx = args.indexOf('--scope');
    args.splice(scopeIdx, 2);

    const { code, stderr } = runNode(MAKE_RUN_INPUT, args);
    expect(code).not.toBe(0);
    expect(stderr).toMatch(/--scope/);
  });

  it('survives a path containing a space through pathToFileURL round-trip', () => {
    const dir = tmp();
    const repoRoot = join(dir, 'staged repo');
    mkdirSync(repoRoot, { recursive: true });
    const spacedHtml = join(dir, 'fixtures with space', 'tickets.html');
    mkdirSync(dirname(spacedHtml), { recursive: true });
    writeFileSync(spacedHtml, readFileSync(FIXTURE_HTML, 'utf8'), 'utf8');

    const harnessUrl = pathToFileURL(spacedHtml).href;
    expect(fileURLToPath(harnessUrl)).toBe(spacedHtml);

    const { code, stdout } = runNode(MAKE_RUN_INPUT, baseRunInputArgs(dir, repoRoot, harnessUrl));
    expect(code).toBe(0);

    const input = assertRunTicketInputAcceptable(JSON.parse(stdout));
    expect(input.substrate.kind).toBe('component');
    if (input.substrate.kind === 'component') {
      expect(input.substrate.harnessUrl).toBeDefined();
      expect(fileURLToPath(input.substrate.harnessUrl!)).toBe(spacedHtml);
    }
    expect(input.fixHint).toMatchObject({ repoRoot: resolve(repoRoot) });
  });

  it('refuses a relative --repo-root before resolving against cwd', () => {
    const dir = tmp();
    const args = baseRunInputArgs(dir, 'repo', pathToFileURL(FIXTURE_HTML).href);
    const repoRootIdx = args.indexOf('--repo-root');
    args[repoRootIdx + 1] = 'repo';

    const { code, stderr } = runNode(MAKE_RUN_INPUT, args);
    expect(code).toBe(2);
    expect(stderr).toMatch(/--repo-root must be an absolute path/);
  });

  it('refuses classification.params with non-string values', () => {
    const dir = tmp();
    const repoRoot = resolve(dir, 'repo');
    mkdirSync(repoRoot, { recursive: true });
    const ticketPath = writeJson(dir, 'ticket.json', TICKET_FRAGMENT);
    const classPath = writeJson(dir, 'classification.json', {
      key: 'pattern:dialog-focus-management',
      params: { dialog: 42 },
    });
    const scopePath = writeJson(dir, 'scope.json', SCOPE);

    const { code, stderr } = runNode(MAKE_RUN_INPUT, [
      '--ticket',
      ticketPath,
      '--classification',
      classPath,
      '--selectors',
      '{"dialog":"#dialog"}',
      '--kind',
      'component',
      '--harness-url',
      pathToFileURL(FIXTURE_HTML).href,
      '--component',
      'DMSMVR-4569',
      '--fixture',
      'default',
      '--intended-scope',
      '#t4569',
      '--repo-root',
      repoRoot,
      '--scope',
      scopePath,
    ]);
    expect(code).toBe(2);
    expect(stderr).toMatch(/classification\.params\.dialog must be a string/);
  });

  it('refuses classification without an explicit params field', () => {
    const dir = tmp();
    const repoRoot = resolve(dir, 'repo');
    mkdirSync(repoRoot, { recursive: true });
    const ticketPath = writeJson(dir, 'ticket.json', TICKET_FRAGMENT);
    const classPath = writeJson(dir, 'classification.json', { key: 'act:97a4e1' });
    const scopePath = writeJson(dir, 'scope.json', SCOPE);

    const { code, stderr } = runNode(MAKE_RUN_INPUT, [
      '--ticket',
      ticketPath,
      '--classification',
      classPath,
      '--selectors',
      '{"selector":"#t4569 button.add"}',
      '--kind',
      'component',
      '--harness-url',
      pathToFileURL(FIXTURE_HTML).href,
      '--component',
      'DMSMVR-4569',
      '--fixture',
      'default',
      '--intended-scope',
      '#t4569',
      '--repo-root',
      repoRoot,
      '--scope',
      scopePath,
    ]);
    expect(code).toBe(2);
    expect(stderr).toMatch(/classification\.params must be present/);
  });

  it('refuses a relative file: harness URL', () => {
    const dir = tmp();
    const repoRoot = resolve(dir, 'repo');
    mkdirSync(repoRoot, { recursive: true });
    const args = baseRunInputArgs(dir, repoRoot, 'file:fixtures/tickets.html');

    const { code, stderr } = runNode(MAKE_RUN_INPUT, args);
    expect(code).toBe(2);
    expect(stderr).toMatch(/--harness-url must be an absolute file URL/);
  });
});

describe('make-pr-envelope.mjs', () => {
  const ESCALATION_OUTCOME = {
    kind: 'FIX-REFUSED',
    step: 'fix',
    stepIndex: 7,
    summary: 'the fixer refused: the composite already binds keydown',
    action: 'a human repairs the existing handler',
  };

  function fakeIo() {
    const outLines: string[] = [];
    const errLines: string[] = [];
    return {
      outLines,
      errLines,
      io: {
        out: (t: string) => outLines.push(t),
        err: (t: string) => errLines.push(t),
      },
    };
  }

  it('emits a PR-READY envelope runCli accepts end-to-end', async () => {
    const dir = tmp();
    const repo = initTestRepo();
    writeRepoFile(
      repo,
      'containers/react/src/fixtures/tickets.html',
      '<button aria-label="Add Note">+</button>\n',
    );
    const ticketPath = writeJson(dir, 'ticket.json', TICKET_FRAGMENT);
    const resultPath = writeJson(dir, 'result.json', {
      ticket: 'DMSMVR-4569',
      compileKey: 'act:97a4e1',
      specId: PR_READY_OUTCOME.specId,
      outcome: PR_READY_OUTCOME,
      steps: [],
      durationMs: 1,
    });

    const { code: genCode, stdout } = runNode(MAKE_PR_ENVELOPE, [
      '--result',
      resultPath,
      '--ticket',
      ticketPath,
      '--base-ref',
      'main',
    ]);
    expect(genCode).toBe(0);

    const envelopePath = join(dir, 'envelope.json');
    writeFileSync(envelopePath, stdout, 'utf8');

    const { io, errLines } = fakeIo();
    const cliCode = await runCli(
      ['--outcome', envelopePath, '--repo', repo, '--out', join(dir, 'pr.md'), '--base-ref', 'main'],
      io,
    );
    expect(cliCode, errLines.join('\n')).toBe(0);
  });

  it('distinguishes a well-formed escalation (exit 1) from a malformed envelope (exit 2)', async () => {
    const dir = tmp();
    const ticketPath = writeJson(dir, 'ticket.json', TICKET_FRAGMENT);
    const resultPath = writeJson(dir, 'result.json', {
      outcome: ESCALATION_OUTCOME,
    });

    const { code: genCode, stdout } = runNode(MAKE_PR_ENVELOPE, [
      '--result',
      resultPath,
      '--ticket',
      ticketPath,
    ]);
    expect(genCode).toBe(0);

    const envelopePath = join(dir, 'envelope-ready.json');
    writeFileSync(envelopePath, stdout, 'utf8');

    const { io: readyIo, errLines: readyErr } = fakeIo();
    const readyCode = await runCli(
      ['--outcome', envelopePath, '--repo', dir, '--out', join(dir, 'pr-ready.md')],
      readyIo,
    );
    expect(readyCode).toBe(1);
    expect(readyErr.join('\n')).toMatch(/OUTCOME_NOT_READY/);
    expect(readyErr.join('\n')).toMatch(/FIX-REFUSED/);

    const malformedPath = join(dir, 'envelope-malformed.json');
    writeFileSync(
      malformedPath,
      JSON.stringify({ outcome: { kind: 'PR-READY' }, ticket: TICKET_FRAGMENT.ticket }),
      'utf8',
    );
    const { io: badIo, errLines: badErr } = fakeIo();
    const badCode = await runCli(
      ['--outcome', malformedPath, '--repo', dir, '--out', join(dir, 'pr-bad.md')],
      badIo,
    );
    expect(badCode).toBe(2);
    expect(badErr.join('\n')).toMatch(/not a well-formed PR-READY outcome/);
    expect(badErr.join('\n')).not.toMatch(/OUTCOME_NOT_READY/);
  });

  it('refuses an explicitly empty --base-ref', () => {
    const dir = tmp();
    const ticketPath = writeJson(dir, 'ticket.json', TICKET_FRAGMENT);
    const resultPath = writeJson(dir, 'result.json', { outcome: ESCALATION_OUTCOME });

    const { code, stderr } = runNode(MAKE_PR_ENVELOPE, [
      '--result',
      resultPath,
      '--ticket',
      ticketPath,
      '--base-ref',
      '',
    ]);
    expect(code).toBe(2);
    expect(stderr).toMatch(/--base-ref must not be empty/);
  });

  it('refuses with a named missing field when --ticket is omitted', () => {
    const dir = tmp();
    const resultPath = writeJson(dir, 'result.json', { outcome: ESCALATION_OUTCOME });

    const { code, stderr } = runNode(MAKE_PR_ENVELOPE, ['--result', resultPath]);
    expect(code).not.toBe(0);
    expect(stderr).toMatch(/--ticket/);
  });
});
