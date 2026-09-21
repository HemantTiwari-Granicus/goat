/**
 * Solve ONE real WCAG ticket against the LIVE, RUNNING Apex.
 *
 * DMSMVR-4196 — "No skip to main content link". The human fix shipped, so the
 * defect was reintroduced on a scratch branch (`wcag-bot-demo`) to get a real
 * pre-fix app: the live page now has no skip link and "Home" as its first link.
 *
 * Everything else is real — the running app, the real React source, the real
 * write boundary, the real gates.
 */
import { readFileSync, existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { runTicket } from '@wcag-bot/runner';
import { assertLandedOnRequestedOrigin } from '@wcag-bot/a11y-verify';
import { resolveApexBase } from './live-ticket-config.mjs';

/**
 * `APEX_STATE` and `APEX` used to be "optional" env vars with a hard-coded
 * fallback — a specific, expired session's scratchpad for one, a single
 * machine's checkout path for the other. Neither fallback works for anyone
 * but the one person on the one machine that wrote it, and D15 is exactly
 * this: a stale or missing state file does not fail loudly, it measures the
 * OAuth login page (which returns HTTP 200) and reports a confident
 * FIX-DID-NOT-VERIFY against a transform that was never given a chance.
 * "Optional with a safe-looking default" is the defect shape this repo's own
 * rule names — so both are required, with a refusal that says exactly what to
 * set.
 */
function requireEnv(name, why) {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    console.error(`error: ${name} is not set. ${why}`);
    process.exit(1);
  }
  return value;
}

const BASE = resolveApexBase(process.env.APEX_URL);
const STATE = requireEnv(
  'APEX_STATE',
  'This run needs a live, authenticated Apex session — capture one with ' +
    '`OUT=/tmp/apex-state.json node eval/phase5/capture-session.mjs`, then set ' +
    'APEX_STATE=/tmp/apex-state.json. There is no safe default: a stale or missing ' +
    'state file lands on the OAuth login page, which returns HTTP 200, and the run ' +
    'reports a confident result against a page that was never Apex.',
);
const APEX = requireEnv(
  'APEX',
  'This run reads and writes the real Apex checkout under test — set it to the ' +
    'absolute path of that checkout (e.g. APEX=/path/to/apex). There is no safe ' +
    'default: one machine\'s checkout path is not another\'s.',
);
if (!existsSync(APEX)) {
  console.error(`error: APEX=${APEX} does not exist.`);
  process.exit(1);
}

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
    if (response && !response.ok()) {
      await context.close();
      throw new Error(`substrate did not load: HTTP ${response.status()} at ${url}`);
    }

    // **An expired session lands on the OAuth login page, and that page returns
    // 200.** So `response.ok()` — the only check this opener used to make — says
    // yes, and the whole run then measures the login form: the baseline "FAIL
    // reproduced (no element matched)" is true of a page with no skip link, the
    // fix verifies FAIL for the same reason, and the run reports
    // FIX-DID-NOT-VERIFY against a transform that was never given a chance.
    // Every step reads as a real measurement and none of them touched Apex.
    //
    // Observed on 2026-08-13 with a storageState 13 hours stale. This is D7's
    // family — `live-apex-findings.test.ts` already pins *"measures the LOGIN
    // page and reports a confident FAIL without one"* for the oracle; the
    // harness that supplies the session needs the same guard, because it is the
    // only layer that knows where the substrate was supposed to be.
    // The check itself now lives in `a11y-verify` and is called from the default
    // opener AND from the runner's step 4, so an injected opener like this one
    // can no longer skip it. This call stays because failing here closes the
    // context and names the state file; the shared helper is the single
    // implementation either way.
    try {
      assertLandedOnRequestedOrigin(url, page.url());
    } catch (err) {
      await context.close();
      throw new Error(`${err.message} The stored session is ${STATE}; refresh it and re-run.`);
    }
    return { session: { page, engine: 'chromium', supportsCdp: true, close: () => context.close() }, dispose: async () => { await context.close(); } };
  };
}

const {
  createRunnerFixer,
  createRunnerPatchApplier,
  createRunnerPatchReverter,
  createRunnerTestHookScanner,
} = await import('@wcag-bot/codemod');
const fix = createRunnerFixer();
const applyPatch = createRunnerPatchApplier();
const revertPatch = createRunnerPatchReverter();
const findTestReferences = createRunnerTestHookScanner();

const result = await runTicket(
  {
    ticket: {
      key: 'DMSMVR-4196',
      url: 'https://jira.granicus.com/browse/DMSMVR-4196',
      title: 'No skip to main content link',
      body: 'There is no mechanism to bypass the repeated navigation block.',
    },
    substrate: { kind: 'page', url: `${BASE}/inquiries/`, setup: [{ do: 'waitFor', selector: 'button' }] },
    classification: { key: 'pattern:bypass-block-skip-link', params: {} },
    selectors: { link: 'a.skipLink', bypasses: 'nav' },
    intendedScope: null,
    scope: {
      allowedWritePaths: ['containers/react/src/**'],
      deniedWritePaths: ['**/node_modules/**', '**/.git/**', '**/*.test.*'],
      maxFilesChanged: 5,
      maxLinesChanged: 60,
    },
    fixHint: {
      codemod: 'insert-skip-link',
      repoRoot: APEX,
      files: [
        'containers/react/src/components/App/AppContent.tsx',
        'containers/react/src/components/MainContent/MainContent.tsx',
      ],
      params: { nav: 'headerContainer', main: 'main-content' },
    },
  },
  {
    fix,
    // WITHOUT this the runner never writes anything and then verifies the
    // ORIGINAL page — it fails closed (FIX-DID-NOT-VERIFY, never a false
    // PR-READY) but the diagnosis reads as "the transform was inadequate"
    // when the truth is "the patch was never applied".
    applyPatch,
    // D9, and this is the run that proved it was needed. Apex's source is
    // hostPath-mounted and hot-reloads, so `applyPatch` above overwrote the very
    // baseline step 10 re-reads: the fix verified PASS with real evidence and
    // the guard returned VACUOUS-PASS. **There is only one Apex**, so the guard
    // cannot compare two deployments — it has to take the fix back off disk,
    // watch the defect reproduce, and put it back.
    //
    // Without this the run still refuses rather than shipping, but it refuses
    // with a verdict that cannot tell "the fixer wrote into the baseline" from
    // "there is only one instance". This is what makes it a measurement.
    //
    // Both of step 10's writes then SETTLE — the runner re-runs the spec until
    // the served app agrees, rather than trusting that the write landing means
    // webpack has rebuilt. `deps.substrateSettleMs` defaults to 10 s and Apex
    // recompiles in ~500-800 ms, so the default is an order of magnitude of
    // headroom; raise it here if a heavier page or a colder cache needs it.
    revertPatch,
    findTestReferences,
    openSession: authedOpener(),
  },
);

console.log('='.repeat(100));
console.log(`OUTCOME: ${result.outcome.kind}    key=${result.compileKey}    specId=${result.specId}`);
console.log('='.repeat(100));
if (result.outcome.summary) console.log('summary :', result.outcome.summary);
if (result.outcome.action) console.log('action  :', result.outcome.action);
if (result.outcome.reason) console.log('reason  :', String(result.outcome.reason).slice(0, 700));
// The failing assertions themselves — without these, "verdict FAIL" at step 9 is
// indistinguishable between "the transform is wrong" and "the app had not
// rebuilt yet", which is exactly the question a live hot-reloading substrate
// raises.
for (const [label, ev] of [['baseline', result.outcome.baseline], ['fixed', result.outcome.fixed], ['vacuity', result.outcome.vacuity]]) {
  if (!ev) continue;
  console.log(`\n${label}: verdict=${ev.verdict}  @ ${ev.url ?? '(no url)'}`);
  for (const a of ev.assertions ?? []) {
    console.log(`   ${String(a.id).padEnd(10)} ${String(a.status).padEnd(13)} ${String(a.actual ?? a.reason ?? '').slice(0, 150)}`);
  }
}

console.log('\nsteps:');
// 130 chars used to cut here, and it cut the wrong thing: step 10 now reports
// how many re-checks each of its two writes needed before the SERVED app agreed
// ("…the defect reproduced after 3 re-check(s) over 640ms"), and that number is
// the only evidence of whether the settle is doing work on this substrate or
// merely not getting in the way. A truncated measurement reads exactly like an
// absent one.
for (const s of result.steps) {
  console.log(`  ${String(s.index).padStart(2)}. ${s.step.padEnd(12)} ${s.status.padEnd(10)} ${String(s.detail).slice(0, 400)}`);
}
process.exit(0);
