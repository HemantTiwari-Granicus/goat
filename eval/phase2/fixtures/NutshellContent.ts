/**
 * Reproduced from Apex's `containers/test-ui/src/pages/NutshellContent.ts`.
 *
 * This file exists so the run exercises the co-change detector against the case
 * that produced it. COMPLETENESS §4: **5 of 10 real fixes had to update
 * Playwright selectors in lockstep**, and DMSMVR-4209 is the one in this set —
 * removing `aria-label="record-title"` from the wrapper (correct: screen readers
 * were announcing it verbatim) broke the page object below, so the human's own
 * commit had to rewrite both together.
 *
 * A bot that ships only the markup half turns CI red, and the PR is rejected
 * regardless of the oracle's verdict. Nothing in the verdict path can see it:
 * the page is more accessible, every assertion passes, and the build fails.
 *
 * It is staged into the per-ticket repo but never patched — the codemod detects
 * and reports; rewriting a selector means deciding what the test meant to
 * select, which is authoring.
 */
import type { Locator, Page } from '@playwright/test';

export class NutshellContent {
  constructor(private readonly page: Page) {}

  get recordTitle(): Locator {
    return this.page.locator('[aria-label="record-title"]');
  }

  get recordSubInfo(): Locator {
    return this.page.getByLabel('record-sub-info');
  }

  get dateChip(): Locator {
    return this.page.getByTestId('date-chip');
  }
}
