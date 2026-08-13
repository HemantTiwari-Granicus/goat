/**
 * What does Chromium actually DO with each `<meta http-equiv="refresh">` fixture
 * in the ACT corpus?
 *
 * Round 12 fixed D11 by isolating each case in its own browser context, and the
 * fix is measured and holds. But the *cause* it recorded — that `cbf6409b0d`
 * carries `content="0; URL="`, an empty URL meaning the document's own address,
 * and self-refreshes forever — is contradicted by the file on disk, which reads
 * `content="0; URL='https://github.com'"`. No fixture in the corpus has an empty
 * URL.
 *
 * This does not re-argue the HTML spec. It loads each fixture and records every
 * main-frame navigation the browser attempts, with the delay at which it fired.
 * That answers three questions directly:
 *
 *   1. Which fixtures navigate at all (several are malformed and per HTML must
 *      be discarded entirely)?
 *   2. Which navigate SAME-ORIGIN — i.e. which the pre-existing off-origin block
 *      never covered?
 *   3. Which carry a delay long enough to outlive their own case and land on a
 *      later one, which is the signature the collateral damage actually had?
 *
 * Nothing is blocked here: the point is to observe the browser's real behaviour,
 * not the harness's policy.
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CASES = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../act-corpus/data/cases',
);

const server = createServer(async (req, res) => {
  try {
    const body = await readFile(`${CASES}${req.url.replace(/\?.*$/, '')}`);
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('nope');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

// Every fixture carrying a meta refresh, plus the two bare-number ones that are
// the only same-origin self-refreshers the corpus contains.
const files = (await readdir(CASES)).filter((f) => f.endsWith('.html'));
const targets = [];
for (const f of files) {
  const html = await readFile(`${CASES}/${f}`, 'utf8');
  const m = html.match(/<meta[^>]*http-equiv=["']?refresh["']?[^>]*>/i);
  if (m) targets.push({ id: f.replace(/\.html$/, ''), tag: m[0].replace(/\s+/g, ' ') });
}

const WAIT_MS = Number(process.argv[2] ?? 3000);
const browser = await chromium.launch();
const rows = [];

for (const t of targets) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const url = `${ORIGIN}/${t.id}.html`;
  const navs = [];
  const t0 = Date.now();

  // Record, never block. A main-frame navigation request that is not the initial
  // load is by definition one the document asked for.
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame() && r.url() !== url) {
      navs.push({ to: r.url(), atMs: Date.now() - t0 });
    }
  });

  try {
    await page.goto(url, { waitUntil: 'load', timeout: 10_000 });
  } catch (err) {
    navs.push({ to: `GOTO FAILED: ${String(err).split('\n')[0].slice(0, 80)}`, atMs: Date.now() - t0 });
  }
  await page.waitForTimeout(WAIT_MS);

  const content = (t.tag.match(/content="([^"]*)"/i) ?? [, '(none)'])[1];
  rows.push({
    id: t.id.slice(0, 12),
    content,
    navigated: navs.length > 0,
    sameOrigin: navs.some((n) => n.to.startsWith(ORIGIN)),
    navs,
  });
  await context.close();
}

await browser.close();
server.close();

const pad = (s, n) => String(s).padEnd(n);
console.log(`\nwaited ${WAIT_MS}ms after load on each of ${rows.length} meta-refresh fixtures\n`);
console.log(pad('case', 14) + pad('content', 34) + pad('navigated?', 12) + 'to (first), at');
console.log('-'.repeat(110));
for (const r of rows.sort((a, b) => Number(b.navigated) - Number(a.navigated))) {
  const first = r.navs[0];
  console.log(
    pad(r.id, 14) +
      pad(JSON.stringify(r.content).slice(0, 32), 34) +
      pad(r.navigated ? (r.sameOrigin ? 'YES same-orig' : 'YES off-orig') : 'no', 12) +
      (first ? `${first.to.replace(ORIGIN, '<origin>').slice(0, 46)} @${first.atMs}ms x${r.navs.length}` : ''),
  );
}

const sameOrigin = rows.filter((r) => r.sameOrigin);
console.log(`\nSAME-ORIGIN navigators (the off-origin block never covered these): ${sameOrigin.length}`);
for (const r of sameOrigin) console.log(`  ${r.id}  content=${JSON.stringify(r.content)}  ${r.navs.length} nav(s)`);
console.log(`\ndid not navigate at all: ${rows.filter((r) => !r.navigated).length}/${rows.length}`);
