/**
 * "Did we land where we asked to land?" — the one check that stands between a
 * stale credential and a completely plausible, completely meaningless run.
 *
 * D15: a `storageState` 13 hours stale made every navigation redirect to the
 * OAuth login page. That page returns **HTTP 200**, so the opener's only check
 * (`response.ok()`) passed and the run measured the login form for all twelve
 * steps. The trace is what makes it bad: step 4 ok, step 5 "FAIL reproduced",
 * step 8 wrote a file, step 9 FIX-DID-NOT-VERIFY. Every line is plausible and
 * every line is about a login form that has no skip link.
 *
 * The D15 fix was written into `eval/phase5/live-ticket.mjs` — one harness
 * opener — and docs/defects.md recorded the rest honestly: *"the same hole exists
 * for any caller that supplies its own `openSession` and forgets this check. A
 * shared authenticated-opener helper would close the class rather than the
 * instance."* This module is that helper, and it is called from both
 * `PlaywrightSubstrate.open` and the runner's step 4, so neither the default
 * opener nor an injected one can skip it.
 *
 * That is the repo's most-repeated defect shape — a property that should belong
 * to a component applied at call sites instead — and the reason the check lives
 * here rather than being written a third time.
 */

/**
 * Comparable identity for a URL.
 *
 * `origin` is the right grain — it is what a redirect to an identity provider
 * changes and what a path or query never does — but two spellings need care:
 *
 * - `file:` URLs have origin `"null"` in Node, so every file URL would compare
 *   equal to every other. The ACT corpus runs from file URLs, so this is not
 *   hypothetical; keyed by protocol plus the directory, a corpus case that
 *   redirected to a different file still reads as the same substrate. That is
 *   accepted: a local file cannot be redirected to an identity provider, which
 *   is the threat this exists for.
 * - `about:blank` and other opaque URLs have no meaningful origin either.
 */
function originKey(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol === 'file:') return 'file:';
  if (url.origin === 'null' || url.origin === '') return null;
  return url.origin;
}

/**
 * True when landing here instead of there is a redirect nobody needs to know
 * about, rather than the substrate being swapped underneath the run.
 *
 * The one carve-out is the HSTS/upgrade hop `http://host` → `https://host`,
 * which changes the origin while remaining the same substrate. Host and port
 * must still match, so `http://app` → `https://login.idp` stays a mismatch —
 * an upgrade that also changes host is exactly the D15 shape.
 */
function isBenignUpgrade(requested: string, landed: string): boolean {
  try {
    const a = new URL(requested);
    const b = new URL(landed);
    return a.protocol === 'http:' && b.protocol === 'https:' && a.hostname === b.hostname;
  } catch {
    return false;
  }
}

export class SubstrateRedirectedError extends Error {
  readonly requestedUrl: string;
  readonly landedUrl: string;
  constructor(requestedUrl: string, landedUrl: string) {
    super(
      `the substrate is not where it was asked to be: ${requestedUrl} landed on ${landedUrl}. ` +
        `The usual cause is an expired or missing session — an identity provider answers the ` +
        `redirect with HTTP 200, so a status check cannot see it. Nothing about this ticket has ` +
        `been measured; refresh the stored session and re-run. If this redirect is legitimate, ` +
        `point the substrate at the URL it actually serves.`,
    );
    this.name = 'SubstrateRedirectedError';
    this.requestedUrl = requestedUrl;
    this.landedUrl = landedUrl;
  }
}

/**
 * Throw unless the page is on the origin the substrate asked for.
 *
 * Call it **immediately** after opening, before anything is measured — and only
 * then. Gates navigate on purpose (a link click, a form submit), so applying
 * this later would fail runs that are working correctly.
 *
 * Silent when either side has no comparable origin: an unparseable or opaque
 * URL is not evidence of a redirect, and inventing a failure from one would
 * trade a false PASS for a false SUBSTRATE-UNAVAILABLE.
 */
export function assertLandedOnRequestedOrigin(requestedUrl: string, landedUrl: string): void {
  const requested = originKey(requestedUrl);
  const landed = originKey(landedUrl);
  if (requested === null || landed === null) return;
  if (requested === landed) return;
  if (isBenignUpgrade(requestedUrl, landedUrl)) return;
  throw new SubstrateRedirectedError(requestedUrl, landedUrl);
}
