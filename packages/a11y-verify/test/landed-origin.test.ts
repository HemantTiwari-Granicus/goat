/**
 * D15's left-open half: the origin check as a component, not a call site.
 *
 * The instance was fixed in `eval/phase5/live-ticket.mjs` — one harness opener
 * — and docs/defects.md said so plainly: "the same hole exists for any caller that
 * supplies its own `openSession` and forgets this check. A shared
 * authenticated-opener helper would close the class rather than the instance."
 *
 * These pin the helper's judgement calls. The runner-side proof that an
 * INJECTED opener can no longer skip it lives in the runner's own suite.
 */

import { describe, it, expect } from 'vitest';
import {
  assertLandedOnRequestedOrigin,
  SubstrateRedirectedError,
} from '../src/substrate/landed.js';

const ok = (requested: string, landed: string) =>
  expect(() => assertLandedOnRequestedOrigin(requested, landed)).not.toThrow();
const throws = (requested: string, landed: string) =>
  expect(() => assertLandedOnRequestedOrigin(requested, landed)).toThrow(SubstrateRedirectedError);

describe('assertLandedOnRequestedOrigin', () => {
  it('throws on the D15 shape — an app URL that lands on an identity provider', () => {
    // The exact failure: 13-hour-stale storageState, every navigation redirected
    // to OAuth, and the login page answered HTTP 200 so the status check passed.
    throws(
      'https://apex.local.granicuscrm.com/inquiries',
      'https://login.microsoftonline.com/common/oauth2/authorize?client_id=x',
    );
  });

  it('names both URLs, so the message alone says what happened', () => {
    try {
      assertLandedOnRequestedOrigin('https://app.example.com/page', 'https://idp.example.com/login');
      throw new Error('expected a throw');
    } catch (err) {
      expect(err).toBeInstanceOf(SubstrateRedirectedError);
      const e = err as SubstrateRedirectedError;
      expect(e.requestedUrl).toBe('https://app.example.com/page');
      expect(e.landedUrl).toBe('https://idp.example.com/login');
      // A triager who reads only this must not go debugging a transform.
      expect(e.message).toMatch(/Nothing about this ticket has been measured/);
      expect(e.message).toMatch(/HTTP 200/);
    }
  });

  it('allows the redirects that are not a swapped substrate', () => {
    ok('https://app.example.com/a', 'https://app.example.com/a/');           // trailing slash
    ok('https://app.example.com/a', 'https://app.example.com/b?c=1#d');      // path/query/hash
    ok('https://app.example.com:8443/a', 'https://app.example.com:8443/b');  // explicit port
  });

  it('allows an http→https upgrade of the SAME host, and only that', () => {
    // HSTS is a same-substrate hop that changes the origin string.
    ok('http://app.example.com/page', 'https://app.example.com/page');
    // An upgrade that also changes host is the D15 shape wearing a disguise.
    throws('http://app.example.com/page', 'https://login.example.com/page');
    // And a DOWNgrade is never benign.
    throws('https://app.example.com/page', 'http://app.example.com/page');
  });

  it('treats file: URLs as one substrate — the ACT corpus runs from them', () => {
    // `new URL('file:///x').origin` is the string "null", so an origin compare
    // would call every file URL equal to every other anyway; this is explicit
    // rather than accidental. A local file cannot be redirected to an identity
    // provider, which is the threat the check exists for.
    ok('file:///corpus/cases/a.html', 'file:///corpus/cases/a.html');
    ok('file:///corpus/cases/a.html', 'file:///corpus/cases/b.html');
  });

  it('stays silent when either side has no comparable origin', () => {
    // Inventing a failure here would trade a false PASS for a false
    // SUBSTRATE-UNAVAILABLE, which is a worse trade than it sounds: the run
    // stops and the ticket looks like infrastructure rather than a defect.
    ok('https://app.example.com/a', 'about:blank');
    ok('not a url at all', 'https://app.example.com/a');
    ok('https://app.example.com/a', '');
  });

  it('crosses no origin, so a same-origin login page is NOT caught — stated, not hidden', () => {
    // An app that serves its own login at the same origin is invisible to this
    // check. That is a real limit, and the honest place for it is a test: the
    // check answers "was the substrate swapped", not "am I authenticated".
    ok('https://app.example.com/inquiries', 'https://app.example.com/login');
  });
});
