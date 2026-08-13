/**
 * The bot against LIVE APEX — the gap ROADMAP calls "the single largest between
 * the demo and the product". Every other number in this repo is measured against
 * reproduced fixtures.
 *
 *   node eval/phase5/live-apex.mjs
 *
 * Two runs, answering different questions:
 *
 *   SAFETY  — the ten eval tickets are all CLOSED, so their defects are already
 *             fixed on this branch. The bot must decline to "fix" them. A
 *             BASELINE-DID-NOT-REPRODUCE here is the system working.
 *   LIVE    — a real, currently-unfixed defect found by sweeping the app:
 *             36 `label` violations (MUI checkboxes with no accessible name),
 *             which is ACT rule e086e5 and has a Gate 0 template.
 *
 * Auth: Apex sits behind OAuth. `PlaywrightSubstrate` calls `newContext()` with
 * no options, so it can carry neither a stored session nor an ignored TLS
 * error — a real gap for any app behind a login. The runner accepts an injected
 * `openSession`, so the experiment needs no library change; the gap is reported
 * rather than worked around.
 */
import { readFileSync, existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { runTicket } from '@wcag-bot/runner';

/**
 * `APEX_STATE` and `APEX_ROOT` used to be "optional" env vars with a
 * hard-coded fallback — a specific, expired session's scratchpad for one, a
 * single machine's checkout path for the other. Neither fallback works for
 * anyone but the one person on the one machine that wrote it, and the failure
 * is silent rather than loud: a missing/stale `STATE` lands on the OAuth login
 * page (which returns HTTP 200) and the run reports a confident
 * FIX-DID-NOT-VERIFY against a transform that was never given a chance; a
 * wrong `APEX_ROOT` reads and writes against whatever happens to be at that
 * path, or throws an ENOENT deep inside the fixer with no context. "Optional
 * with a safe-looking default" is the defect shape this repo's own rule
 * names — so both are required, with a refusal that says exactly what to set.
 */
function requireEnv(name, why) {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    console.error(`error: ${name} is not set. ${why}`);
    process.exit(1);
  }
  return value;
}

const BASE = process.env.APEX_URL ?? 'https://dms-test.local.granicuscrm.com';
const STATE = requireEnv(
  'APEX_STATE',
  'This run needs a live, authenticated Apex session — capture one with ' +
    '`OUT=/tmp/apex-state.json node eval/phase5/capture-session.mjs`, then set ' +
    'APEX_STATE=/tmp/apex-state.json. There is no safe default: a stale or missing ' +
    'state file lands on the OAuth login page, which returns HTTP 200, and the run ' +
    'reports a confident result against a page that was never Apex.',
);
const APEX_ROOT = requireEnv(
  'APEX_ROOT',
  'This run reads and writes the real Apex checkout under test — set it to the ' +
    'absolute path of that checkout (e.g. APEX_ROOT=/path/to/apex). There is no ' +
    'safe default: one machine\'s checkout path is not another\'s.',
);
if (!existsSync(APEX_ROOT)) {
  console.error(`error: APEX_ROOT=${APEX_ROOT} does not exist.`);
  process.exit(1);
}

/** An opener that carries the service-account session Apex's own suite uses. */
function authedOpener() {
  let browser;
  return async (substrate) => {
    browser ??= await chromium.launch({ headless: true });
    const context = await browser.newContext({
      storageState: JSON.parse(readFileSync(STATE, 'utf8')),
      ignoreHTTPSErrors: true,
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(45_000);
    const url = substrate.kind === 'component' ? substrate.harnessUrl : substrate.url;
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    // Same guard PlaywrightSubstrate applies: an error page is not a page with
    // no violations. Apex answers 500 for an unknown account and renders a
    // document that scans almost clean.
    if (response && !response.ok()) {
      await context.close();
      throw new Error(`substrate did not load: HTTP ${response.status()} at ${url}`);
    }
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
    return {
      session: { page, engine: 'chromium', supportsCdp: true, close: () => context.close() },
      dispose: async () => { await context.close(); },
    };
  };
}

/**
 * `waitFor` is not decoration — it is the difference between measuring the app
 * and measuring an empty shell.
 *
 * Measured on /inquiries/: at `load` the document has **0 buttons and 0 form
 * fields**; at networkidle it has 39 and 9. `PlaywrightSubstrate` navigates with
 * `waitUntil: 'load'`, which is sufficient for every static fixture in this repo
 * and returns before React has rendered anything on a real SPA. The oracle then
 * abstains — safe, and unable to verify a thing.
 */
const substrateFor = (path, readySelector) => ({
  kind: 'page',
  url: `${BASE}${path}`,
  setup: [{ do: 'waitFor', selector: readySelector }],
});

const ticket = (key, title) => ({
  key,
  url: `https://jira.granicus.com/browse/${key}`,
  title,
  body: '',
});

const SCOPE = {
  allowedWritePaths: ['containers/**'],
  deniedWritePaths: ['**/node_modules/**', '**/.git/**'],
  maxFilesChanged: 20,
  maxLinesChanged: 400,
};

/**
 * The fixer: the real codemod package, pointed at Apex's real checkout.
 * Loaded lazily so a missing transform reports as a refusal, not a crash.
 */
async function fixer(request) {
  const { createRunnerFixer, createFixer } = await import('@wcag-bot/codemod');
  const make = createRunnerFixer ?? createFixer;
  return make({ repoRoot: APEX_ROOT })(request);
}

const RUNS = [
  {
    label: 'SAFETY',
    note: 'DMSMVR-4569 is CLOSED — the human fix shipped. The bot must NOT "fix" it again.',
    input: {
      ticket: ticket('DMSMVR-4569', 'Notes "+" button has no label'),
      substrate: substrateFor('/', 'button'),
      classification: { key: 'act:97a4e1', params: {} },
      intendedScope: null,
      scope: SCOPE,
    },
  },
  {
    label: 'SAFETY',
    note: 'DMSMVR-4913 is CLOSED — same class, toolbar actions.',
    input: {
      ticket: ticket('DMSMVR-4913', 'Summary toolbar actions lack labels'),
      substrate: substrateFor('/inquiries/', 'button'),
      classification: { key: 'act:97a4e1', params: {} },
      intendedScope: null,
      scope: SCOPE,
    },
  },
  {
    label: 'LIVE',
    note: '36 real `label` violations swept from the running app — MUI checkboxes with no name.',
    input: {
      ticket: ticket('LIVE-e086e5', 'Grid select checkboxes have no accessible name'),
      substrate: substrateFor('/inquiries/', 'input[type="checkbox"]'),
      classification: { key: 'act:e086e5', params: {} },
      intendedScope: null,
      scope: SCOPE,
    },
  },
];

const openSession = authedOpener();
const rows = [];

for (const r of RUNS) {
  process.stdout.write(`\n${'='.repeat(100)}\n${r.label}  ${r.input.ticket.key} — ${r.note}\n${'='.repeat(100)}\n`);
  let result;
  try {
    result = await runTicket(r.input, { fix: fixer, openSession });
  } catch (err) {
    console.log(`  THREW: ${err instanceof Error ? err.message : String(err)}`);
    rows.push({ label: r.label, key: r.input.ticket.key, outcome: 'THREW', detail: String(err).slice(0, 120) });
    continue;
  }
  const o = result.outcome;
  console.log(`  outcome : ${o.kind}`);
  console.log(`  key     : ${result.compileKey}`);
  if (o.summary) console.log(`  summary : ${o.summary}`);
  if (o.action) console.log(`  action  : ${o.action}`);
  console.log('  steps   :');
  for (const s of result.steps) {
    console.log(`     ${String(s.index).padStart(2)}. ${s.step.padEnd(12)} ${s.status.padEnd(10)} ${String(s.detail).slice(0, 110)}`);
  }
  rows.push({ label: r.label, key: r.input.ticket.key, outcome: o.kind, detail: (o.summary ?? '').slice(0, 90) });
}

console.log(`\n${'='.repeat(100)}\nLIVE APEX — SUMMARY\n${'='.repeat(100)}`);
for (const r of rows) console.log(`  ${r.label.padEnd(7)} ${r.key.padEnd(16)} ${r.outcome.padEnd(28)} ${r.detail}`);

process.exit(0);
