import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createContrastGate,
  createRulesGate,
  createAriaSnapshotGate,
  verify,
  type PageSession,
} from '../src/index.js';

/**
 * Round 7 — G1, G7 and the shared retarget guard.
 *
 * Four of the five were false-PASSes, and all were live with 226 tests green.
 * The recurring shape across rounds 6 and 7: **a fix applied gate-by-gate
 * rather than swept.** Shadow-root blindness was closed in G2b and G8 in round
 * 6; G7 and `retarget.ts` had the identical defect and were not revisited.
 */

const here = dirname(fileURLToPath(import.meta.url));
const url = (name: string) => pathToFileURL(join(here, 'fixtures', name)).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

const specFor = (assertions: Assertion[], harnessUrl: string, selector = 'body'): AssertionSpec =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'R7', url: 'https://t.example.com/R7', title: 'r7', body: '' },
    criterion: { wcagSc: '1.4.3', level: 'AA' },
    substrate: { kind: 'component', harnessUrl, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const run = async (a: Assertion, fixture: string, gate: 'contrast' | 'rules' | 'snapshot', selector = 'body') => {
  const u = url(fixture);
  await session.page.goto(u, { waitUntil: 'load' });
  const g =
    gate === 'contrast'
      ? createContrastGate(session)
      : gate === 'rules'
        ? createRulesGate(session)
        : createAriaSnapshotGate(session);
  const r = await verify({ spec: specFor([a], u, selector), gates: [g] });
  const o = r.target.find((x) => x.assertionId === a.id);
  if (!o) throw new Error(`no outcome for ${a.id}`);
  return o;
};

const contrast = (selector: string, minRatio = 4.5): Assertion => ({
  kind: 'contrast',
  id: 'c',
  selector,
  minRatio,
});

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], url('contrast-attack.html')));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('G7 abstains on paint mechanisms carried by a DESCENDANT', () => {
  /**
   * The abstention list walked `el` and its ANCESTORS, and the one descendant
   * check compared `color` only — so an identically-coloured span carrying
   * opacity, a filter, a blend mode or a text-fill-color passed straight
   * through and G7 reported 21.00:1 on text whose painted ratio was ~1:1.
   * The axis nobody varied was which node in the subtree carries the mechanism.
   */
  it.each([
    ['#a-op-desc', /opacity .* on descendant/],
    ['#a-fil-desc', /filter .* on descendant/],
    ['#a-blend-desc', /mix-blend-mode .* on descendant/],
    ['#a-fill-desc', /text-fill-color on descendant/],
  ])('abstains for %s', async (selector, why) => {
    const o = await run(contrast(selector), 'contrast-attack.html', 'contrast');
    expect(o.status).toBe('inconclusive');
    expect(o.reason ?? o.actual).toMatch(why);
  });
});

describe('G7 abstains on mechanisms that were on no list at all', () => {
  it.each([
    ['#a-backdrop', /backdrop-filter/],
    ['#a-oklch', /colour syntax this gate cannot read/],
    ['#a-colormix', /colour syntax this gate cannot read/],
    ['#a-canvas', /canvas/],
  ])('abstains for %s', async (selector, why) => {
    const o = await run(contrast(selector), 'contrast-attack.html', 'contrast');
    expect(o.status).toBe('inconclusive');
    expect(o.reason ?? o.actual).toMatch(why);
  });

  it('still PASSes text that is genuinely high contrast', async () => {
    // The widened abstention must not become "abstain on everything", which
    // would be safe and useless.
    const o = await run(contrast('#ok'), 'contrast-attack.html', 'contrast');
    expect(o.status).toBe('pass');
  });
});

describe('G7 takes the WCAG floor from the node that paints the glyphs', () => {
  /**
   * `Math.max(minRatio, wcagFloor)` was right; the floor was read off the
   * SELECTED element. A wrapper with `font-size: 32px` dropped the floor from
   * 4.5 to 3 for 12px text inside it, leaving `minRatio` — which the spec
   * author controls — as the only thing holding the line. The gate printed its
   * own contradiction: "WCAG floor for 32px" on glyphs that were 12px.
   */
  it('fails 12px grey text inside a 32px wrapper even when the spec asks for minRatio 1', async () => {
    const o = await run(contrast('#m-fontsize', 1), 'contrast-attack.html', 'contrast');
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/12px/);
  });
});

describe('G7 sees every node the locator matches, including behind a shadow root', () => {
  /**
   * `document.querySelectorAll` does not pierce; the locator that defines
   * "every match must satisfy this" does. G7 checked 1 of 2 and PASSed with
   * the unchecked node at 1.14:1 — the identical defect round 6 closed in G2b
   * and G8, in a gate nobody came back to.
   */
  it('fails on a low-contrast node inside a shadow root', async () => {
    const o = await run(contrast('.thing'), 'contrast-shadow.html', 'contrast');
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/1\.1\d:1/);
  });
});

describe('G7 does not silently subset a compound selector across a shadow boundary', () => {
  /**
   * `deepAll` re-ran the WHOLE selector at each shadow root. A bare `.thing`
   * matches regardless of where it is re-rooted, which is why the describe
   * block above never caught this. A compound selector with a light-DOM
   * ancestor part — `#scope .thing`, the shape every real spec uses — does
   * NOT match once re-rooted inside the shadow tree: `document.querySelectorAll`
   * scoped to the shadow root has no `#scope` ancestor to find, so the
   * shadow-DOM node is silently dropped from the sample. Unlike G2b and
   * `ax/read.ts`, G7 had no count check against the locator to catch the
   * shortfall — measured: locator count 2, sampled 1, verdict PASS with the
   * unchecked node at 1.14:1.
   */
  it('the locator matches both the light-DOM and shadow-DOM node', async () => {
    const u = url('contrast-shadow-compound.html');
    await session.page.goto(u, { waitUntil: 'load' });
    await expect(session.page.locator('#scope .thing').count()).resolves.toBe(2);
  });

  it('fails on the low-contrast shadow node rather than PASSing on a 1-of-2 sample', async () => {
    const o = await run(contrast('#scope .thing'), 'contrast-shadow-compound.html', 'contrast');
    expect(o.status).toBe('fail');
    expect(o.reason ?? '').toMatch(/1 of 2 nodes failed/);
    expect(o.actual).toMatch(/1\.1\d:1/);
  });

  it('still passes when every matched node — light DOM and shadow DOM — is high contrast', async () => {
    const o = await run(contrast('#scope .thing'), 'contrast-shadow-compound-both-ok.html', 'contrast');
    expect(o.status).toBe('pass');
  });
});

describe('G1 does not launder an unscannable frame into a PASS', () => {
  /**
   * axe reports a frame it could not enter under `frame-tested`, NOT under the
   * rule you asked about. Every asserted rule that passed on one node in the
   * parent document returned PASS while its real violations sat unexamined
   * inside the frame. The intended second line of defence —
   * `regression.unresolvedIncomplete` — is populated nowhere in production
   * code, and G5, which would fill it, is blocked.
   */
  it('abstains when part of the page was never scanned', async () => {
    const o = await run(
      { kind: 'rule', id: 'imageAlt', engine: 'axe', ruleId: 'image-alt' },
      'frame-outer.html',
      'rules',
      '#frame',
    );
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/frame-tested|never scanned/);
  }, 120_000);
});

describe('the retarget guard fires for a slotted web component', () => {
  /**
   * `:scope > *` PIERCES shadow DOM, so a host with both a shadow subtree and
   * slotted light children yielded the same accessible child twice: the
   * combined string was "X\nX" against the host's own "X", the comparison
   * failed, and the guard declined to fire. Three ARIA-AT priority-1
   * assertions then PASSed against an element whose real computed role is
   * `generic` — on the majority evidence route (317 of 395 assertions use the
   * ARIA snapshot), and on the component-harness shape the first adopter uses.
   */
  it('abstains rather than reading a slotted child as the host', async () => {
    const o = await run(
      { kind: 'ax-node', id: 'r', selector: '#host', expect: { role: 'tab' } },
      'shadow-slot.html',
      'snapshot',
      '#host',
    );
    expect(o.status).not.toBe('pass');
    expect(o.reason).toMatch(/no accessible role of its own/);
  });

  it('still fires for the plain light-DOM wrapper it always caught', async () => {
    const o = await run(
      { kind: 'ax-node', id: 'r', selector: '#plain', expect: { role: 'tab' } },
      'shadow-slot.html',
      'snapshot',
      '#plain',
    );
    expect(o.status).not.toBe('pass');
  });
});

describe('G7 does not measure text that is not rendered', () => {
  /**
   * SC 1.4.3 governs VISIBLE text. Measuring hidden text produced a contrast
   * FAIL on a colour nobody can see, sending a fixer to change styling that
   * works as intended — and screen-reader-only text is deliberately invisible
   * and deliberately announced, so it has no contrast requirement at all.
   *
   * Reported `inapplicable`, never `pass`: nothing about the element was
   * verified, and an undecided node must stay undecided.
   */
  it.each([
    ['#h-display', /display:none/],
    ['#h-vis', /visibility:hidden/],
    ['#h-anc', /ancestor/],
    ['#h-attr', /display:none/],
    ['#h-sronly', /screen-reader-only/],
  ])('treats %s as inapplicable', async (selector, why) => {
    const o = await run(contrast(selector), 'contrast-hidden.html', 'contrast');
    expect(o.status).toBe('inapplicable');
    expect(o.reason).toMatch(why);
  });

  it('still fails visible low-contrast text', async () => {
    // The skip must not become "skip everything", which is safe and useless.
    const o = await run(contrast('#v-bad'), 'contrast-hidden.html', 'contrast');
    expect(o.status).toBe('fail');
  });

  it('still passes visible high-contrast text', async () => {
    const o = await run(contrast('#v-good'), 'contrast-hidden.html', 'contrast');
    expect(o.status).toBe('pass');
  });
});
