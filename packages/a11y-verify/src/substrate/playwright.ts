import type { Browser, BrowserContextOptions, Page } from 'playwright';
import { chromium, firefox, webkit } from 'playwright';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AssertionSpec, SetupStep } from '@wcag-bot/assertion-spec';
import { assertLandedOnRequestedOrigin } from './landed.js';

export type EngineName = 'chromium' | 'firefox' | 'webkit';

/**
 * A live page plus the browser-specific capabilities the gates need to know about.
 *
 * `supportsCdp` is not a detail: 56 of 395 ARIA-AT priority-1 assertions can only
 * be decided through CDP, and CDP is Chromium-only. A gate that needs it on a
 * non-Chromium engine must report INCONCLUSIVE rather than quietly skip — a
 * skipped assertion that looks like a pass is the failure mode this whole design
 * is built to avoid.
 */
export interface PageSession {
  readonly page: Page;
  readonly engine: EngineName;
  readonly supportsCdp: boolean;
  close(): Promise<void>;
}

/**
 * A stored browser session — cookies plus origin-scoped storage — in exactly the
 * shape Playwright's own `context.storageState()` writes.
 *
 * **A path is the preferred form**, and not for convenience: pass a path and the
 * token never becomes a value this process holds, so it cannot end up in a log
 * line, a serialised option object, or a crash dump written by anything above
 * this file. Playwright reads the file itself. The parsed object is accepted
 * because a caller may already have one in hand (the live-Apex harness did), not
 * because it is equivalent.
 *
 * Whatever the form: this is a **credential**. It is never written into an
 * `AssertionSpec`, never part of a `specId`, and never printed. See the
 * guarantees on `OpenOptions.storageState`.
 */
export type StoredSession = NonNullable<BrowserContextOptions['storageState']>;

export interface OpenOptions {
  readonly engine?: EngineName;
  readonly headless?: boolean;
  readonly timeoutMs?: number;
  /**
   * Sign in as somebody. A path to a `storageState` JSON file, or the parsed
   * object.
   *
   * **Why this exists.** Without it the library could verify only pages that
   * need no login — which is to say, not a real application. Apex sits behind
   * OAuth, and the first live run had to inject an entire replacement
   * `openSession` into the runner to get past it (PHASE5 §Live Apex). That
   * worked because the runner takes an opener, but it meant the *library* could
   * not verify a real app on its own, and every adopter would have rewritten the
   * same forty lines.
   *
   * **The three guarantees, in force whichever form is used:**
   *
   * 1. **It is never logged.** Nothing in this package interpolates
   *    `OpenOptions` into a message. Playwright's own validation errors name
   *    the offending *field* (`storageState.cookies[0].name: expected string`),
   *    never the value — verified by execution, not assumed.
   * 2. **It never enters a spec.** It is an argument to `open()`, not a field of
   *    `Substrate`, so there is no path by which it reaches the object that gets
   *    written to a PR or a fixture.
   * 3. **It never influences a `specId`.** The id is a content hash of the spec,
   *    and the same spec verified signed-in and signed-out must hash the same or
   *    the oracle's identity depends on who happened to be logged in.
   *
   * Pinned by execution in `test/substrate-auth.test.ts`.
   */
  readonly storageState?: StoredSession;
  /**
   * Accept a certificate this machine does not trust.
   *
   * For a local deployment behind a self-signed cert — which is the ordinary
   * shape of a dev environment, and was Apex's. Off by default, and it stays a
   * deliberate per-call decision rather than an ambient setting.
   */
  readonly ignoreHTTPSErrors?: boolean;
  /**
   * The window the app renders into. `null` is a real value meaning "no fixed
   * viewport" — the browser window's own size — and is not the same as omitting
   * it, which leaves Playwright's 1280×720 default.
   *
   * It belongs here because layout decides accessibility outcomes: a responsive
   * app collapses a nav into a menu button below some width, and G7's contrast
   * and G6's tab order are both measured against what is actually painted.
   */
  readonly viewport?: BrowserContextOptions['viewport'];
}

/**
 * The context options, resolved. Exported so the mapping can be tested without
 * launching a browser, and so `{}` in means `{}` out is a pinned property rather
 * than a hope.
 *
 * **Named options only — deliberately no passthrough bag.** A
 * `contextOptions: BrowserContextOptions` field would be less code and would
 * also open an unaudited credential channel (`httpCredentials`,
 * `extraHTTPHeaders: { Authorization }`), so the three guarantees above could no
 * longer be stated about everything this function accepts. Adding an option is a
 * line here and a sentence of why; that is the intended cost.
 */
export function contextOptionsFrom(opts: OpenOptions): BrowserContextOptions {
  const context: BrowserContextOptions = {};
  // `!== undefined` and never a truthiness check: `viewport: null` and
  // `ignoreHTTPSErrors: false` are answers, and `undefined` is the absence of
  // one. Passing an explicit `undefined` through would also override
  // Playwright's own defaults with nothing.
  if (opts.storageState !== undefined) context.storageState = opts.storageState;
  if (opts.ignoreHTTPSErrors !== undefined) context.ignoreHTTPSErrors = opts.ignoreHTTPSErrors;
  if (opts.viewport !== undefined) context.viewport = opts.viewport;
  return context;
}

const ENGINES = { chromium, firefox, webkit } as const;
type ManagedBrowser = { browser: Browser; appDataRoot?: string };

function removeOwnedRoot(root: string, primaryError?: unknown): void {
  try {
    rmSync(root, { recursive: true, force: true });
  } catch (cleanupError) {
    if (primaryError !== undefined) {
      throw new AggregateError([primaryError, cleanupError], 'Firefox failed and its app-data cleanup also failed');
    }
    throw cleanupError;
  }
  if (primaryError !== undefined) throw primaryError;
}

/** Resolve the address of the thing under test from the spec's substrate. */
export function substrateUrl(spec: AssertionSpec): string {
  if (spec.substrate.kind === 'component') {
    const { harnessUrl } = spec.substrate;
    if (!harnessUrl) {
      throw new Error(
        'component substrate is missing harnessUrl — resolve harnessPath with repoRoot before opening',
      );
    }
    return harnessUrl;
  }
  return spec.substrate.url;
}

/**
 * Drive the component to the state under test.
 *
 * Mounting is not enough — dialogs must be opened, menus expanded, errors
 * triggered. Mirrors ARIA-AT's own `setupScript`, which exists for the same reason.
 */
export async function applySetup(
  page: Page,
  steps: readonly SetupStep[] = [],
  timeoutMs = 5_000,
): Promise<void> {
  for (const step of steps) {
    switch (step.do) {
      case 'click':
        await page.locator(step.selector).click({ timeout: timeoutMs });
        break;
      case 'focus':
        await page.locator(step.selector).focus({ timeout: timeoutMs });
        break;
      case 'hover':
        await page.locator(step.selector).hover({ timeout: timeoutMs });
        break;
      case 'fill':
        // Keep Playwright strictness: setup that fills a different matching
        // field is worse than a setup failure, because the resulting first
        // invalid field would make a ticket-specific focus assertion lie.
        await page.locator(step.selector).fill(step.value, { timeout: timeoutMs });
        break;
      case 'press':
        await page.keyboard.press(step.keys);
        break;
      case 'waitFor':
        // `.first()` — and deliberately NOT for click/focus/hover above.
        //
        // Those three act on an element, so an ambiguous selector is a real
        // authoring error and Playwright's strict mode should raise it. But
        // `waitFor` asks a question — "has this rendered yet?" — and the honest
        // answer for a readiness probe is "at least one exists". A strict
        // locator throws `strict mode violation` the moment the app renders the
        // second button, which is to say on every real page.
        //
        // Measured against live Apex: `waitFor: 'button'` threw on 39 elements
        // and `input[type="checkbox"]` on 8. Invisible against this repo's
        // fixtures, which were written to match exactly one.
        await page.locator(step.selector).first().waitFor({ timeout: timeoutMs });
        break;
      case 'setProp':
        // Harness convention: props are driven through the URL, so a prop change
        // is a navigation. Handled by the harness adapter, not here.
        throw new Error(
          `setProp is a harness-adapter concern, not a page action (prop: ${step.name})`,
        );
    }
  }

  // Park the pointer in a neutral corner as the last thing setup does.
  //
  // Why here, and not in a gate. UNIQUE-CASES §1.1 / learning.md §4: a leftover
  // `:hover` from a prior Playwright interaction (a `click`/`hover` step above,
  // or a mutating gate's own pointer move before it re-runs this) makes axe grade
  // the transient hover state — link-in-text-block reporting a colour-only link
  // that is in fact underlined at rest. The reset must therefore happen before a
  // scan reads the page.
  //
  // It lives in `applySetup` because this is the substrate's "the page is ready to
  // be read" routine, and BOTH entry points to that state funnel through it:
  // `PlaywrightSubstrate.open()` calls it as its final step (so every read-only
  // gate reads a neutral pointer), and every `reset()` closure — runner,
  // mcp-server, phase2, mosaic — does `goto()` then `applySetup()` (so a mutating
  // gate that moved the pointer gets it reset before the next read). One place,
  // reached by every navigation, so a new call site cannot forget it.
  //
  // It used to live inside `scanWithAxe`, which G1 runs. G1 declares
  // `mutatesPage: false` and `verify()` runs read-only gates FIRST, so the reset
  // was the first thing to touch the page and its `mouseover` was visible to every
  // later gate — the exact read-only/mutating invariant `mutatesPage` exists to
  // protect, violated from inside a gate that claims to be read-only. Moving it
  // here makes G1 genuinely read-only.
  //
  // One case this neutralises that a caller might not want: a `hover` setup step
  // whose hovered state must survive into the read. None exists in any spec today,
  // and `scanWithAxe` already reset the pointer unconditionally before this moved,
  // so no current behaviour regresses; a future spec that needs a hover to persist
  // must express that explicitly rather than by omission.
  await page.mouse.move(0, 0);
}

export class PlaywrightSubstrate {
  /**
   * One browser per (engine, headless) pair — **not one browser, full stop.**
   *
   * `this.#browser ??= ENGINES[engine].launch(…)` launched on the FIRST call and
   * reused it for every later one, while the `PageSession` kept reporting the
   * engine the caller *asked* for. So a substrate opened for chromium and then
   * for firefox handed back a session labelled `firefox`, `supportsCdp: false`,
   * running on Chromium — and the engine label is not decoration: G2b routes on
   * `supportsCdp`, and CLAUDE.md's cross-engine findings ("WebKit reaches
   * neither buttons nor most controls unless Full Keyboard Access is on") are
   * conclusions *about an engine*, measured through this field. A run that
   * believes it measured WebKit and measured Chromium is a wrong measurement
   * that no gate can catch, because every gate is downstream of it.
   *
   * `headless` is part of the key for the same reason: it changes what is
   * painted, and G7 and G6 both decide on pixels.
   */
  #browsers = new Map<string, Promise<ManagedBrowser>>();
  #disposePromise: Promise<void> | undefined;
  #disposeEpoch = 0;

  #assertOpen(epoch: number): void {
    if (this.#disposePromise || this.#disposeEpoch !== epoch) {
      throw new Error('PlaywrightSubstrate is disposing or was disposed during open');
    }
  }

  #launch(engine: EngineName, headless: boolean): Promise<ManagedBrowser> {
    if (engine !== 'firefox') return ENGINES[engine].launch({ headless }).then(browser => ({ browser }));

    // macOS 27 protects the user's Firefox app-data directory even when
    // Playwright passes a fresh -profile. Give this managed Firefox instance
    // its own app-data roots while keeping the pinned binary and browser
    // security defaults unchanged.
    const appDataRoot = mkdtempSync(join(tmpdir(), 'wcag-bot-firefox-'));
    const appData = join(appDataRoot, 'app-data');
    const localAppData = join(appDataRoot, 'local-app-data');
    try {
      mkdirSync(appData);
      mkdirSync(localAppData);
    } catch (error) {
      removeOwnedRoot(appDataRoot, error);
      throw error; // unreachable; keeps TypeScript's control-flow narrowing explicit
    }
    return firefox.launch({
      headless,
      env: { ...process.env, MOZ_APP_DATA: appData, MOZ_LOCAL_APP_DATA: localAppData },
    }).then(
      browser => ({ browser, appDataRoot }),
      error => {
        removeOwnedRoot(appDataRoot, error);
        throw error;
      },
    );
  }

  #browserFor(engine: EngineName, headless: boolean): Promise<ManagedBrowser> {
    if (this.#disposePromise) throw new Error('PlaywrightSubstrate is disposing');
    const key = `${engine}:${headless}`;
    const existing = this.#browsers.get(key);
    if (existing) return existing;
    // Cache the pending launch, so parallel opens cannot create an orphaned
    // browser or app-data root for the same engine/headless pair.
    const pending = this.#launch(engine, headless);
    this.#browsers.set(key, pending);
    void pending.catch(() => {
      if (this.#browsers.get(key) === pending) this.#browsers.delete(key);
    });
    return pending;
  }

  async open(spec: AssertionSpec, opts: OpenOptions = {}): Promise<PageSession> {
    const epoch = this.#disposeEpoch;
    this.#assertOpen(epoch);
    const engine = opts.engine ?? 'chromium';
    const timeoutMs = opts.timeoutMs ?? 30_000;
    const headless = opts.headless ?? true;

    const { browser } = await this.#browserFor(engine, headless);
    this.#assertOpen(epoch);
    // `contextOptionsFrom({})` is `{}`, so an unconfigured call is byte-identical
    // to the `newContext()` this replaced. Everything below is additive.
    const context = await browser.newContext(contextOptionsFrom(opts));
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);

    const url = substrateUrl(spec);
    const response = await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
    // A harness that 404s would otherwise verify an error page and report a
    // confident, meaningless verdict.
    if (response && !response.ok()) {
      await context.close();
      throw new Error(`substrate did not load: HTTP ${response.status()} at ${url}`);
    }

    // A status check cannot see D15: an identity provider answers the redirect
    // with HTTP 200, so `response.ok()` passes while the page shows a login
    // form. Checked here, before `applySetup` — driving setup steps against the
    // wrong document is how a run becomes plausible and wrong.
    try {
      assertLandedOnRequestedOrigin(url, page.url());
    } catch (err) {
      await context.close();
      throw err;
    }

    await applySetup(page, spec.substrate.setup, timeoutMs);

    if (this.#disposePromise || this.#disposeEpoch !== epoch) {
      await context.close();
      throw new Error('PlaywrightSubstrate is disposing or was disposed during open');
    }

    return {
      page,
      engine,
      supportsCdp: engine === 'chromium',
      close: () => context.close(),
    };
  }

  dispose(): Promise<void> {
    if (this.#disposePromise) return this.#disposePromise;
    this.#disposeEpoch++;
    this.#disposePromise = this.#disposeBrowsers().finally(() => { this.#disposePromise = undefined; });
    return this.#disposePromise;
  }

  async #disposeBrowsers(): Promise<void> {
    const results = await Promise.allSettled([...this.#browsers.entries()].map(async ([key, pending]) => {
      const { browser, appDataRoot } = await pending;
      let closeError: unknown;
      try {
        await browser.close();
      } catch (error) {
        closeError = error;
        // Keep ownership of a still-live browser and its data for retry.
        if (browser.isConnected()) throw error;
      }
      if (appDataRoot) {
        try {
          removeOwnedRoot(appDataRoot);
        } catch (cleanupError) {
          if (closeError !== undefined) {
            throw new AggregateError([closeError, cleanupError], 'Browser close and app-data cleanup both failed');
          }
          throw cleanupError;
        }
      }
      if (this.#browsers.get(key) === pending) this.#browsers.delete(key);
      if (closeError !== undefined) throw closeError;
    }));
    const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failures.length) throw new AggregateError(failures.map(result => result.reason), 'Failed to dispose browsers');
  }
}
