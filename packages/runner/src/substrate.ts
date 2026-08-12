import type { AssertionSpec, Substrate } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, type OpenOptions } from '@wcag-bot/a11y-verify';
import type { OpenedSubstrate, SessionOpener } from './types.js';

/**
 * The default step-4 opener: Chromium, headless, through the same substrate the
 * gates and the eval harness use.
 *
 * Injected rather than hard-wired because the runner opens the page **before**
 * the spec exists whenever step 2 has a phrase to resolve, and because the
 * escalation paths have to be testable against a session the test controls.
 */
export function createPlaywrightOpener(opts: OpenOptions = {}): SessionOpener {
  return async (substrate: Substrate): Promise<OpenedSubstrate> => {
    const factory = new PlaywrightSubstrate();
    // `PlaywrightSubstrate.open` reads exactly two things off the spec it is
    // given — the substrate's URL and its `setup` steps. It takes a whole spec
    // because every existing caller has one by the time it opens a page; the
    // runner does not, because the selectors that compile INTO the spec are
    // what this page is about to resolve. The cast is narrow and this comment
    // is the contract: if `open` ever reads a third field, this breaks loudly
    // rather than silently, because the field will be `undefined`.
    const session = await factory.open({ substrate } as AssertionSpec, opts);
    return {
      session,
      dispose: async () => {
        await session.close().catch(() => undefined);
        await factory.dispose().catch(() => undefined);
      },
    };
  };
}
