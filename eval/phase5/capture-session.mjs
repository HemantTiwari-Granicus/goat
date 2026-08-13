/**
 * Capture an authenticated Apex session — **without anything but a human
 * touching the credentials.**
 *
 * The live harness needs a `storageState`, and a stale one is D15: an expired
 * session redirects to the OAuth login page, that page returns HTTP 200, and the
 * whole run then measures the login form and reports a confident
 * FIX-DID-NOT-VERIFY against a transform that was never given a chance. So this
 * exists to make refreshing the state trivial, because the alternative to
 * trivial is "reuse the old one".
 *
 * It opens a real browser window and waits. It types nothing, and reads nothing
 * but the URL and the resulting cookies. The signal it waits for is the same one
 * the harness now checks: the page landing back on the app's own origin.
 *
 *     OUT=/tmp/apex-state.json node eval/phase5/capture-session.mjs
 *     APEX_STATE=/tmp/apex-state.json node eval/phase5/live-ticket.mjs
 *
 * The output is a live credential. Delete it when the loop is done.
 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const BASE = process.env.APEX_BASE ?? 'https://dms-test.local.granicuscrm.com';
const TARGET = `${BASE}/inquiries/`;
const OUT = process.env.OUT ?? '/tmp/apex-state.json';
const DEADLINE_MS = Number(process.env.DEADLINE_MS ?? 8 * 60 * 1000);

const browser = await chromium.launch({ headless: false, args: ['--window-size=1440,980'] });
const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
await page.goto(TARGET, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => {});

console.log('\n>>> A browser window is open. Sign in to Apex there.');
console.log('>>> This script watches the URL only — it does not read or type anything you enter.\n');

const started = Date.now();
let landed = false;
while (Date.now() - started < DEADLINE_MS) {
  const url = page.url();
  if (url.startsWith(BASE) && !url.includes('/oauth2/')) {
    // Let the SPA finish setting its session cookies before snapshotting.
    await page.waitForTimeout(2500);
    if (page.url().startsWith(BASE)) {
      landed = true;
      break;
    }
  }
  await page.waitForTimeout(1000);
}

if (!landed) {
  console.log(`TIMED OUT after ${Math.round((Date.now() - started) / 1000)}s — still at ${page.url().slice(0, 90)}`);
  await browser.close();
  process.exit(1);
}

await context.storageState({ path: OUT });
const state = JSON.parse(readFileSync(OUT, 'utf8'));
console.log(`CAPTURED -> ${OUT}`);
console.log(`  origins: ${state.origins?.length ?? 0}   cookies: ${state.cookies?.length ?? 0}`);
console.log(`  landed on: ${page.url().slice(0, 100)}`);
console.log('  This is a live credential. Delete it when you are done.');
await browser.close();
