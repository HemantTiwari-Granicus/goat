/**
 * One real `cursor-agent` call, on one real ticket. **Gated, and not part of
 * `pnpm test`.**
 *
 *     RUN_CURSOR_INTEGRATION=1 node eval/fix-agent/smoke.mjs
 *
 * Why it is gated: a test that spawns a model measures the model. The unit
 * suite covers everything around the call with a function double — the scratch
 * directory, the retry budget, the parser, the EOL handling, the scope
 * pre-check — and none of it needs a credential, a network or 30 seconds. This
 * script exists to answer the one question a double cannot: **does the real
 * binary, with the real prompt, return something this parser accepts?**
 *
 * It builds a genuine `FixRequest` for DMSMVR-5192 — the ticket the codemods
 * refuse, Phase 2's load-bearing refusal — with a spec Gate 0 compiles from the
 * real key, and the phase-2 fixture as the source. The baseline evidence is a
 * *recorded* transcript of what the oracle saw on that ticket rather than a live
 * verification: this is a smoke test of the model path, and it deliberately
 * starts no browser. The patch it prints is the thing to read.
 *
 * Nothing is written. The provider produces data, and this script prints it.
 */
import { mkdtemp, mkdir, copyFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileFromKey } from '@wcag-bot/gate0';
import { measureHouseStyle } from '@wcag-bot/codemod';
import {
  createCursorFixProvider,
  createCursorInvoker,
  readSources,
  renderFixPrompt,
  DEFAULT_MODEL_TIMEOUT_MS,
} from '@wcag-bot/fix-agent';

if (process.env.RUN_CURSOR_INTEGRATION !== '1') {
  console.log(
    'skipped — set RUN_CURSOR_INTEGRATION=1 to spawn the real cursor-agent.\n' +
      'This is the only thing in the repository that starts a model process.',
  );
  process.exit(0);
}

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(HERE, '../phase2/fixtures/tickets.html');
const SOURCE_REL = 'containers/react/src/fixtures/tickets.html';
const SCOPE = { allowedWritePaths: ['containers/**'], maxFilesChanged: 15, maxLinesChanged: 400 };

/** The real ticket, as the tracker holds it. */
const TICKET = {
  key: 'DMSMVR-5192',
  url: 'https://jira.granicus.com/browse/DMSMVR-5192',
  title:
    'Defect - Arrow Down on last main nav item (Menu Display) moves focus to Home page main content ' +
    'instead of staying on Menu Display',
  body: [
    'Arrow Down on last main nav item (Menu Display) moves focus to Home page main content instead of',
    'staying on Menu Display.',
    '',
    'STR:',
    ' 1. Press Tab repeatedly until focus lands on the first main nav item: Home.',
    ' 2. Press Arrow Down repeatedly to move through main nav items until Menu Display (last nav item).',
    ' 3. Press Arrow Down one more time.',
    '',
    'Actual Result: Focus escapes the main nav and moves to the page main content area.',
    'Expected Result: Focus stays on Menu Display. No movement outside the main nav.',
  ].join('\n'),
  wcagSc: '2.4.3',
};

/**
 * What the oracle saw on this ticket, recorded from the phase-5 run rather than
 * measured here. Labelled, because an evidence blob whose provenance is unclear
 * is the thing this repository keeps paying for.
 */
const BASELINE = {
  verdict: 'FAIL',
  specId: '(recorded)',
  url: pathToFileURL(FIXTURE).href,
  assertions: [
    {
      id: 'boundary',
      status: 'fail',
      expected: 'focus stays within #t5192-nav',
      actual: 'focus moved to #t5192-content',
      reason:
        'ArrowDown on the last item moved focus outside the composite (G6, ' +
        'arrow-key-stays-within-composite)',
    },
  ],
  reasons: ['G6 arrow-key-stays-within-composite: focus left #t5192-nav on ArrowDown at the last item'],
  gates: { G6: 'fail' },
  durationMs: 0,
};

const compiled = compileFromKey({
  key: 'pattern:composite-arrow-boundary',
  params: { composite: '#t5192-nav' },
  ticket: { key: TICKET.key, url: TICKET.url, title: TICKET.title, body: TICKET.body },
  substrate: {
    kind: 'component',
    harnessUrl: pathToFileURL(FIXTURE).href,
    component: TICKET.key,
    fixture: 'default',
  },
  targetSelector: '#t5192-nav',
  scope: SCOPE,
});
if (!compiled.ok) throw new Error(`Gate 0 refused the smoke's own key: ${compiled.reason}`);

// A staged copy, so the provider reads a repo-shaped tree and nothing here can
// touch the fixture. The provider does not write to it either — the runner is
// the only writer, and this script is not the runner.
const work = await mkdtemp(join(tmpdir(), 'wcag-fix-agent-smoke-'));
const repoRoot = join(work, 'repo');
await mkdir(join(repoRoot, dirname(SOURCE_REL)), { recursive: true });
await copyFile(FIXTURE, join(repoRoot, SOURCE_REL));

const request = {
  ticket: TICKET,
  spec: compiled.spec,
  compileKey: 'pattern:composite-arrow-boundary',
  params: {
    composite: { slot: 'composite', kind: 'selector', value: '#t5192-nav', source: 'caller' },
  },
  baseline: BASELINE,
  hint: { repoRoot, files: [SOURCE_REL] },
};

const timeoutMs = Number(process.env.WCAG_BOT_CURSOR_TIMEOUT_MS ?? DEFAULT_MODEL_TIMEOUT_MS);

/**
 * The real invoker, wrapped only to *observe*. The provider performs the same
 * emptiness check immediately afterwards and refuses on a non-empty directory;
 * this prints what it saw, so the transcript carries the evidence rather than
 * the claim.
 */
const real = createCursorInvoker();
let observed = null;
const provider = createCursorFixProvider({
  sources: (req) => ({ ok: true, sources: { repoRoot: req.hint.repoRoot, files: req.hint.files } }),
  timeoutMs,
  invoke: async (invocation) => {
    const before = await readdir(invocation.cwd);
    const result = await real(invocation);
    observed = { cwd: invocation.cwd, before, after: await readdir(invocation.cwd) };
    return result;
  },
  // Pinned 'on', not left implicit: this script's whole job is "does the real
  // binary, with the real prompt, return something this parser accepts?" —
  // and the real prompt in production includes skill injection by rule key
  // (`@wcag-bot/skills`' product default). DMSMVR-5192 (the ticket below)
  // matches the dialog-modal-focus skill, so 'on' is what actually exercises
  // the skill-injection path against a live model. Unlike
  // `eval/fix-agent/phase5-fallback.mjs`, this is a one-ticket integration
  // smoke test, not a controlled A/B baseline — so matching the product
  // default is the deliberate choice here, not a bug. Stated explicitly so
  // the next reader does not have to guess which of the two this file is.
  skills: 'on',
});

// Rendered here only to report its size; the provider renders its own.
const read = await readSources({ repoRoot, files: [SOURCE_REL] });
const promptBytes = Buffer.byteLength(
  renderFixPrompt({ req: request, sources: read.files, houseStyle: measureHouseStyle(read.files) }),
  'utf8',
);

console.log(`ticket   ${TICKET.key} — ${TICKET.title.slice(0, 70)}…`);
console.log(`spec     ${compiled.spec.specId}  (${compiled.spec.assertions.length} assertion(s))`);
console.log(`source   ${SOURCE_REL}  (${read.files[0].text.split('\n').length} lines)`);
console.log(`prompt   ${promptBytes} bytes`);
console.log(`budget   ${timeoutMs} ms`);
console.log('calling cursor-agent…');

const startedAt = Date.now();
const outcome = await provider(request);
const tookMs = Date.now() - startedAt;

console.log(`\ntook     ${tookMs} ms`);
console.log(
  `scratch  ${observed ? `${observed.cwd}\n         before: ${JSON.stringify(observed.before)}  after: ${JSON.stringify(observed.after)}` : '(the model was never called)'}`,
);
if (!outcome.ok) {
  console.log(`OUTCOME  REFUSED (${outcome.refusal?.cause ?? 'unknown cause'})`);
  console.log(outcome.reason);
} else {
  console.log(`OUTCOME  PATCH   provenance=${outcome.patch.provenance}`);
  for (const change of outcome.patch.changes) console.log(`  - ${change}`);
  for (const file of outcome.patch.files) {
    console.log(`  ${file.path}  ${file.linesChanged} line(s) changed`);
    for (const hunk of file.hunks ?? []) {
      console.log(`    @@ -${hunk.beforeStart} +${hunk.afterStart} @@`);
      for (const l of hunk.beforeLines) console.log(`    - ${l}`);
      for (const l of hunk.afterLines) console.log(`    + ${l}`);
    }
  }
  for (const note of outcome.patch.notes ?? []) console.log(`  note: ${note}`);
}

// The provider is not the runner and must leave nothing behind.
await rm(work, { recursive: true, force: true });
