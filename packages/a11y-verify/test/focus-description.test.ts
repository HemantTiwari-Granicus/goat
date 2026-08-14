import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createBehaviorGate,
  verify,
  type PageSession,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/focus-description.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: {
      key: 'DMSMVR-5139',
      url: 'https://t.example.com/DMSMVR-5139',
      title: 'keyboard focus exposes tooltip',
      body: '',
    },
    criterion: { wcagSc: '1.4.13', level: 'AA' },
    substrate: {
      kind: 'component',
      harnessUrl: FIXTURE,
      component: 'PageActions',
      fixture: 'default',
    },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

const run = (assertions: Assertion[], selector: string) => {
  const spec = specFor(assertions, selector);
  const reset = async () => {
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
  };
  return verify({ spec, run: 'unpatched', gates: [createBehaviorGate(session, { reset })] });
};

const scenario = (actions: string): Assertion => ({
  kind: 'behavior',
  id: 'tooltip',
  scenario: 'focus-exposes-description',
  params: { actions },
});

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('focus-exposes-description', () => {
  it('PASSes when every action exposes a resolved description on keyboard focus', async () => {
    const r = await run([scenario('#pass-actions')], '#pass-actions');
    expect(r.verdict).toBe('PASS');
    expect(r.target[0]?.actual).toMatch(/expose a non-empty accessible description/);
  });

  it('FAILs when the tooltip is hover-only and focus exposes nothing', async () => {
    const r = await run([scenario('#hover-only-actions')], '#hover-only-actions');
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.actual).toMatch(/empty accessible description on focus/);
  });

  it('FAILs the Apex Link.tsx dangling aria-describedby trap (16/16 landing-page links)', async () => {
    // Link.tsx spreads aria-describedby unconditionally while Tooltip renders
    // conditionally — every tooltip-less Link advertises a describedby id that
    // does not exist. Asserting the attribute would PASS; the resolved CDP
    // description must FAIL.
    const r = await run([scenario('#dangling-actions')], '#dangling-actions');
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.actual).toMatch(/empty accessible description on focus/);
    expect(r.target[0]?.actual).toMatch(/Edit|Delete|dangling/i);
  });

  it('decides a group whose actions have no DOM id', async () => {
    // The regression guard for the selector fallback. Every other group in this
    // fixture gives its buttons an id, so the enumerator took the '#' + id
    // branch and the fallback was never exercised by a test. The fallback
    // emitted Playwright's '>> nth=' engine syntax, which the page's own
    // querySelectorAll cannot parse — isFocused() threw, the catch turned it
    // into false, and the scenario abstained with "could not be focused" on
    // markup it had in fact focused.
    //
    // Measured against a live sv-mosaic Button in Storybook: INCONCLUSIVE
    // before this fix, PASS after, with the pre-fix build of the same
    // component correctly FAILing. Real component output (styled-components,
    // MUI) carries no ids, so this path — not the '#id' one — is the path
    // real tickets take.
    const r = await run([scenario('#no-id-actions')], '#no-id-actions');
    expect(r.verdict).toBe('PASS');
    expect(r.target[0]?.actual).toMatch(/expose a non-empty accessible description/);
  });

  it('abstains rather than PASSing when one action is unreachable in a shadow root', async () => {
    // The false-PASS guard for the selector change. #shadow-actions holds one
    // correct action and one focusable action inside a shadow root with no
    // description at all. A CSS path rooted at the group cannot address the
    // shadow one, so it must abstain — skipping it would PASS the group on the
    // strength of the correct action while the undescribed one went unmeasured,
    // and abstain→PASS is the one direction that is never safe here.
    const r = await run([scenario('#shadow-actions')], '#shadow-actions');
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason).toMatch(/shadow boundary/);
    expect(r.verdict).not.toBe('PASS');
  });

  it('abstains rather than picking a group when the group selector is ambiguous', async () => {
    // The second false-PASS guard. Per-action selectors are built as
    // `${actions} > <path>`, so a group selector matching two groups makes
    // them ambiguous: isFocused accepts ANY match and readCdpDescription reads
    // the FIRST. Group A would PASS and group B's action has no description at
    // all, so picking a group means reporting a verdict from the wrong
    // element's description.
    const r = await run([scenario('.ambiguous-group')], '.ambiguous-group');
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason).toMatch(/matched 2 elements/);
    expect(r.verdict).not.toBe('PASS');
  });

  it('abstains when the named group contains no focusable action', async () => {
    const r = await run([scenario('#no-focusable-actions')], '#no-focusable-actions');
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason).toMatch(/no keyboard-focusable action/);
  });

  it('abstains rather than retargeting when params.actions is missing', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'tooltip', scenario: 'focus-exposes-description' }],
      '#pass-actions',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason).toMatch(/requires params\.actions/);
  });
});
