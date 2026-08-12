/**
 * D7 — the substrate could not carry auth, so the library could not verify a
 * real application.
 *
 * `newContext()` took no options: no `storageState`, no `ignoreHTTPSErrors`, no
 * viewport. Apex sits behind OAuth, so the first live run had to inject an
 * entire replacement `openSession` into the runner (PHASE5 §Live Apex). That
 * worked — the runner accepts an opener — but it meant every adopter behind a
 * login would rewrite the same forty lines, and the *library's* answer to "can
 * you verify my app?" was no.
 *
 * The gated app here is a real HTTP server rather than a fixture, because the
 * property under test is a wire fact: does the browser context actually send the
 * stored cookie? A fixture cannot answer that.
 *
 * **The credential rule is the other half.** A stored session is a credential:
 * it is never logged, never written into a spec, and never allowed to influence
 * a `specId` — the spec is content-hashed and must hash the same whoever is
 * signed in. Those are asserted below against a token this file plants and then
 * hunts for in every output.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createDomGate, verify, type PageSession } from '../src/index.js';
// A NAMESPACE import, deliberately. A named import of an export that does not
// exist is a link error, which would make this whole file one red *file* on a
// pre-fix build instead of a per-test red/green count — and a per-test count is
// the evidence the fix protocol asks for.
import * as substrateModule from '../src/substrate/playwright.js';

/**
 * Planted, then hunted for. Any output containing this string is a leak.
 * It is not a real credential and grants nothing but the fake app below.
 */
const TOKEN = 'stored-session-value-3f9a2c-DO-NOT-LOG';
const COOKIE = 'wcag_demo_sid';

const APP = `<!doctype html><html lang="en"><head><title>App</title></head>
<body><main id="content"><h1>Signed in</h1>
<button id="save" type="button">Save</button></main></body></html>`;

const LOGIN = `<!doctype html><html lang="en"><head><title>Sign in</title></head>
<body><main id="content"><h1>Sign in</h1><p>This page needs a session.</p></main></body></html>`;

let server: Server;
let origin: string;
let scratch: string;
let statePath: string;
/** Every `Cookie` header the server saw. The wire-level proof. */
let cookiesSeen: string[] = [];

const signedIn = (header: string | undefined): boolean =>
  (header ?? '').split(';').some((c) => c.trim() === `${COOKIE}=${TOKEN}`);

beforeAll(async () => {
  server = createServer((req, res) => {
    cookiesSeen.push(req.headers.cookie ?? '');
    const path = (req.url ?? '/').split('?')[0];
    const authed = signedIn(req.headers.cookie);
    const html = (body: string, status = 200): void => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    };
    // Two shapes of login, both real. `/app` answers 200 and renders a sign-in
    // page — the OAuth shape, and the dangerous one, because a scan of it looks
    // like a scan of the app. `/hard` answers 401 outright.
    if (path === '/app') return html(authed ? APP : LOGIN);
    if (path === '/hard') return authed ? html(APP) : html('Unauthorized', 401);
    return html('Not found', 404);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  scratch = mkdtempSync(join(tmpdir(), 'wcag-auth-'));
  statePath = join(scratch, 'storage-state.json');
  writeFileSync(
    statePath,
    JSON.stringify({
      cookies: [
        {
          name: COOKIE,
          value: TOKEN,
          domain: '127.0.0.1',
          path: '/',
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: 'Lax',
        },
      ],
      origins: [],
    }),
  );
}, 30_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

/** One assertion: the app's Save button exists. Only a signed-in page has it. */
const specFor = (path: string): AssertionSpec =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'D7-1', url: 'https://t.example.com/D7-1', title: 'behind a login', body: '' },
    criterion: { wcagSc: '1.3.1', level: 'A' },
    substrate: { kind: 'page', url: `${origin}${path}` },
    target: { selector: '#content' },
    assertions: [{ kind: 'dom', id: 'app-rendered', selector: '#save', expect: { count: 1 } }],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const openWith = async (
  spec: AssertionSpec,
  opts: substrateModule.OpenOptions = {},
): Promise<{ session: PageSession; dispose: () => Promise<void> }> => {
  const factory = new PlaywrightSubstrate();
  const session = await factory.open(spec, opts);
  return {
    session,
    dispose: async () => {
      await session.close();
      await factory.dispose();
    },
  };
};

describe('D7 — a page behind a login', () => {
  it('cannot be reached without a session: the hard-gated route refuses to open', async () => {
    // Not a regression — the guard working. A 401 body is not a page with no
    // violations, and `open` has always refused a non-OK response.
    await expect(openWith(specFor('/hard'))).rejects.toThrow(/HTTP 401/);
  }, 60_000);

  it('opens with a supplied session, from a PATH', async () => {
    // The preferred form: Playwright reads the file, so the token never becomes
    // a value this process holds.
    const opened = await openWith(specFor('/hard'), { storageState: statePath });
    try {
      expect(await opened.session.page.locator('#save').count()).toBe(1);
    } finally {
      await opened.dispose();
    }
  }, 60_000);

  it('opens with a supplied session, from an already-parsed object', async () => {
    const opened = await openWith(specFor('/hard'), {
      storageState: {
        cookies: [
          {
            name: COOKIE,
            value: TOKEN,
            domain: '127.0.0.1',
            path: '/',
            expires: -1,
            httpOnly: false,
            secure: false,
            sameSite: 'Lax',
          },
        ],
        origins: [],
      },
    });
    try {
      expect(await opened.session.page.locator('#save').count()).toBe(1);
    } finally {
      await opened.dispose();
    }
  }, 60_000);

  it('actually sends the cookie — the wire, not the option object', async () => {
    cookiesSeen = [];
    const opened = await openWith(specFor('/app'), { storageState: statePath });
    try {
      expect(cookiesSeen.some((c) => c.includes(`${COOKIE}=${TOKEN}`))).toBe(true);
    } finally {
      await opened.dispose();
    }
  }, 60_000);
});

describe('D7 — what the oracle measures without a session', () => {
  it('VERIFIES the app when a session is supplied', async () => {
    // The bar: a page behind a login verifies with a supplied session.
    const spec = specFor('/app');
    const opened = await openWith(spec, { storageState: statePath });
    try {
      const result = await verify({
        spec,
        run: 'unpatched',
        gates: [createDomGate(opened.session)],
      });
      expect(result.verdict).toBe('PASS');
    } finally {
      await opened.dispose();
    }
  }, 60_000);

  it('measures the LOGIN page and reports a confident FAIL without one', async () => {
    // The harm, stated as a measurement. The sign-in page answers 200, so
    // nothing abstains: the oracle reports that the app's button is missing,
    // which is true of the page it saw and false of the application.
    const spec = specFor('/app');
    const opened = await openWith(spec);
    try {
      const result = await verify({
        spec,
        run: 'unpatched',
        gates: [createDomGate(opened.session)],
      });
      expect(result.verdict).toBe('FAIL');
    } finally {
      await opened.dispose();
    }
  }, 60_000);
});

describe('D7 — the stored session is a credential', () => {
  it('does not influence the specId: the same spec hashes the same signed in or out', async () => {
    // If it did, the oracle's identity would depend on who was logged in, and
    // two runs of one spec would be two different specs.
    const spec = specFor('/app');
    const before = spec.specId;

    const anon = await openWith(spec);
    let anonResult;
    try {
      anonResult = await verify({ spec, run: 'unpatched', gates: [createDomGate(anon.session)] });
    } finally {
      await anon.dispose();
    }

    const authed = await openWith(spec, { storageState: statePath });
    let authedResult;
    try {
      authedResult = await verify({ spec, run: 'unpatched', gates: [createDomGate(authed.session)] });
    } finally {
      await authed.dispose();
    }

    expect(authedResult.verdict).not.toBe(anonResult.verdict); // the runs differ
    expect(authedResult.specId).toBe(anonResult.specId); // the identity does not
    expect(authedResult.specId).toBe(before);
    expect(spec.specId).toBe(before); // and `open` did not touch the spec
  }, 90_000);

  it('appears in no verification output', async () => {
    const spec = specFor('/app');
    const opened = await openWith(spec, { storageState: statePath });
    try {
      const result = await verify({
        spec,
        run: 'unpatched',
        gates: [createDomGate(opened.session)],
      });
      expect(JSON.stringify(result)).not.toContain(TOKEN);
      expect(JSON.stringify(spec)).not.toContain(TOKEN);
      expect(JSON.stringify(opened.session.engine)).not.toContain(TOKEN);
    } finally {
      await opened.dispose();
    }
  }, 60_000);

  it('appears in no thrown error when the substrate will not load', async () => {
    // The likeliest leak path: an exception carrying the options that produced
    // it. Playwright's own validation errors name the offending FIELD and never
    // the value — checked by execution against 1.62 — and nothing in this
    // package interpolates OpenOptions into a message.
    const failure = await openWith(specFor('/nowhere'), {
      storageState: statePath,
      ignoreHTTPSErrors: true,
    }).catch((err: unknown) => err);
    expect(String(failure)).toContain('HTTP 404');
    expect(String(failure)).not.toContain(TOKEN);
  }, 60_000);
});

describe('D7 — the context options, resolved', () => {
  it('adds NOTHING when nothing is supplied', async () => {
    // The compatibility property, pinned: an unconfigured call must be
    // byte-identical to the `newContext()` this replaced. Every other test in
    // this repo opens a substrate that way.
    expect(substrateModule.contextOptionsFrom({})).toEqual({});
    expect(Object.keys(substrateModule.contextOptionsFrom({ engine: 'chromium', headless: true, timeoutMs: 1 })))
      .toHaveLength(0);
  });

  it('carries exactly the three options a real substrate needs', () => {
    const state = { cookies: [], origins: [] };
    const resolved = substrateModule.contextOptionsFrom({
      storageState: state,
      ignoreHTTPSErrors: true,
      viewport: { width: 1440, height: 900 },
    });
    expect(Object.keys(resolved).sort()).toEqual(['ignoreHTTPSErrors', 'storageState', 'viewport']);
    // Identity, not equality: the credential is handed to Playwright untouched,
    // never copied, re-parsed or normalised into a second object that could
    // outlive the call.
    expect(resolved.storageState).toBe(state);
  });

  it('keeps `false` and `null`, which are answers rather than absences', () => {
    // `null` is an answer; `undefined` is a missing answer. A truthiness check
    // here would silently drop `viewport: null` ("use the window's own size")
    // and `ignoreHTTPSErrors: false` ("no, be strict").
    const resolved = substrateModule.contextOptionsFrom({ viewport: null, ignoreHTTPSErrors: false });
    expect(resolved).toEqual({ viewport: null, ignoreHTTPSErrors: false });
    expect('viewport' in resolved).toBe(true);
  });

  it('applies the viewport to the real context, not just to the option object', async () => {
    // `ignoreHTTPSErrors` is the one option with no observable effect without a
    // TLS server holding a certificate this machine distrusts, so it is pinned
    // by the mapping above rather than end to end. Said out loud rather than
    // left as an untested line.
    const opened = await openWith(specFor('/app'), { viewport: { width: 1440, height: 900 } });
    try {
      expect(opened.session.page.viewportSize()).toEqual({ width: 1440, height: 900 });
    } finally {
      await opened.dispose();
    }
  }, 60_000);

  it('honours `viewport: null` as "no fixed viewport"', async () => {
    const opened = await openWith(specFor('/app'), { viewport: null });
    try {
      expect(opened.session.page.viewportSize()).toBeNull();
    } finally {
      await opened.dispose();
    }
  }, 60_000);
});

/**
 * D7's untested half — `ignoreHTTPSErrors`, end to end.
 *
 * The option's *mapping* is pinned above (`contextOptionsFrom`), and `open()`
 * demonstrably passes that object to `newContext`. What nothing executed was the
 * property the option exists for: **a local deployment behind a self-signed
 * certificate loads with it and does not load without it.** D7's own author said
 * so plainly, and a flag that is mapped but never exercised is the same shape as
 * `toRegression` having zero callers — wiring that reads as done.
 *
 * The certificate is generated at test time rather than checked in: a private
 * key in the repository is a private key in the repository, whatever the comment
 * next to it says. If `openssl` is not on the machine the test SKIPS rather than
 * passing — an unexecuted check must never report as a green one.
 */
const OPENSSL = (() => {
  // Decided at collection time so an absent `openssl` shows up as a SKIP in the
  // run output. `if (!available) return` inside the test bodies would report as
  // a pass, and a check that did not execute must never look like one that did.
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!OPENSSL)('D7 — a substrate behind a self-signed certificate', () => {
  let tls: { key: string; cert: string } | undefined;
  let tlsServer: import('node:https').Server | undefined;
  let tlsOrigin = '';
  let tlsScratch = '';

  beforeAll(async () => {
    const { readFileSync } = await import('node:fs');
    tlsScratch = mkdtempSync(join(tmpdir(), 'wcag-tls-'));
    try {
      execFileSync(
        'openssl',
        [
          'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
          '-keyout', join(tlsScratch, 'key.pem'),
          '-out', join(tlsScratch, 'cert.pem'),
          '-days', '3650', '-subj', '/CN=localhost',
        ],
        { stdio: 'ignore' },
      );
      tls = {
        key: readFileSync(join(tlsScratch, 'key.pem'), 'utf8'),
        cert: readFileSync(join(tlsScratch, 'cert.pem'), 'utf8'),
      };
    } catch {
      tls = undefined;
      return;
    }
    const https = await import('node:https');
    tlsServer = https.createServer(tls, (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' }).end(APP);
    });
    await new Promise<void>((r) => tlsServer!.listen(0, '127.0.0.1', r));
    tlsOrigin = `https://localhost:${(tlsServer!.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    if (tlsServer) await new Promise<void>((r) => tlsServer!.close(() => r()));
    if (tlsScratch) rmSync(tlsScratch, { recursive: true, force: true });
  });

  const specAt = (url: string): AssertionSpec =>
    withSpecId({
      specVersion: 1,
      ticket: { key: 'D7-TLS', url: 'https://t.example.com/D7-TLS', title: 'tls', body: '' },
      criterion: { wcagSc: '4.1.2', level: 'A' },
      substrate: { kind: 'page', url },
      target: { selector: '#content' },
      assertions: [
        { id: 'a1', kind: 'dom', selector: '#save', expect: { attributePresent: { type: 'button' } } },
      ],
      scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 1, maxLinesChanged: 10 },
    });

  it('refuses an untrusted certificate by default — the option is opt-in, not ambient', async () => {
    expect(tls, 'the self-signed certificate was not generated').toBeDefined();
    const substrate = new PlaywrightSubstrate();
    try {
      await expect(substrate.open(specAt(tlsOrigin))).rejects.toThrow(/ERR_CERT|SSL|certificate/i);
    } finally {
      await substrate.dispose();
    }
  }, 120_000);

  it('loads it, and verifies against it, when the caller says so', async () => {
    expect(tls, 'the self-signed certificate was not generated').toBeDefined();
    const substrate = new PlaywrightSubstrate();
    try {
      const tlsSession = await substrate.open(specAt(tlsOrigin), { ignoreHTTPSErrors: true });
      const result = await verify({
        spec: specAt(tlsOrigin),
        gates: [createDomGate(tlsSession)],
        run: 'unpatched',
      });
      // Not just "the page loaded": a gate read the DOM off it and decided.
      expect(result.verdict).toBe('PASS');
      await tlsSession.close();
    } finally {
      await substrate.dispose();
    }
  }, 120_000);
});
