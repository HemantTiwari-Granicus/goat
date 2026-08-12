import type { Browser, Page } from 'playwright';
import { chromium, firefox, webkit } from 'playwright';
import type { AssertionSpec, SetupStep } from '@wcag-bot/assertion-spec';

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

export interface OpenOptions {
  readonly engine?: EngineName;
  readonly headless?: boolean;
  readonly timeoutMs?: number;
}

const ENGINES = { chromium, firefox, webkit } as const;

/** Resolve the address of the thing under test from the spec's substrate. */
export function substrateUrl(spec: AssertionSpec): string {
  return spec.substrate.kind === 'component' ? spec.substrate.harnessUrl : spec.substrate.url;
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
}

export class PlaywrightSubstrate {
  #browser: Browser | undefined;

  async open(spec: AssertionSpec, opts: OpenOptions = {}): Promise<PageSession> {
    const engine = opts.engine ?? 'chromium';
    const timeoutMs = opts.timeoutMs ?? 30_000;

    this.#browser ??= await ENGINES[engine].launch({ headless: opts.headless ?? true });
    const context = await this.#browser.newContext();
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

    await applySetup(page, spec.substrate.setup, timeoutMs);

    return {
      page,
      engine,
      supportsCdp: engine === 'chromium',
      close: () => context.close(),
    };
  }

  async dispose(): Promise<void> {
    await this.#browser?.close();
    this.#browser = undefined;
  }
}
