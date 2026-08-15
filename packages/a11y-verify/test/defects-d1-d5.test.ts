import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import { getAssertions, listPatterns } from '@wcag-bot/aria-at-data';
import {
  PlaywrightSubstrate,
  createAriaAtGate,
  toExpectation,
  needsCdp,
  verify,
  type PageSession,
} from '../src/index.js';

/**
 * `readAccessibleNodes` and `requiresCdpRoute` are reached through a dynamic
 * import, deliberately.
 *
 * Neither exists on the pre-fix build, and a missing named export in ESM fails
 * the whole FILE to collect — which would report "1 file failed" instead of
 * which tests fail and why. The before/after count is the evidence here, so each
 * test has to be able to fail on its own.
 */
const reader = () => import('../src/ax/read.js');
const gate = () => import('../src/gates/aria-at.js');

/**
 * docs/defects.md D1 and D5 — the two defects the shared AX reader carries.
 *
 * **D1 — G4 evaluated 1 of N while printing `matched N element(s)`.** The gate
 * resolved its target with `.first()` and never collapsed, so the "every match
 * must satisfy" contract G2a and G2b enforce did not exist on the ARIA-AT route
 * — the priority-1 evidence route the whole no-screen-reader design rests on.
 *
 * **D5 — `preferCdp` fell back to the ARIA snapshot with no signal.** The
 * snapshot is strictly weaker (no description, no range values, no
 * posinset/setsize/editable, no aria-required/current, and it renders the states
 * it does carry only when TRUE), which is why 78 of 395 priority-1 assertions
 * require CDP. Its `DOM.querySelector` also resolves one node and does not
 * pierce shadow roots, so on a web component the requested instrument silently
 * became the weaker one.
 *
 * Measured on the pre-fix build (`git stash` of the three source files, rebuild,
 * run): **8 of 12 fail**, two of them executed false-PASSes.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/defects-d1-d5.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string, pattern: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'D-1', url: 'https://t.example.com/D-1', title: 'd', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A', apgPattern: pattern },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'D', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], 'body', 'checkbox'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

const run = (
  selector: string,
  pattern: string,
  assertionId: string,
  on: PageSession = session,
) =>
  verify({
    spec: specFor(
      [{ kind: 'aria-at', id: 'a1', pattern, assertionId, priority: 1 }],
      selector,
      pattern,
    ),
    run: 'unpatched',
    gates: [createAriaAtGate(on)],
  });

describe('D1 — G4 must evaluate every match, not the first', () => {
  it('FAILs three nodes where only the first carries the role', async () => {
    // The defect verbatim: `#partial .condiment` matches 3, only `[0]` is a
    // checkbox. `.first()` reported PASS and closed the ticket while leaving two
    // instances broken. WCAG conformance is conjunctive.
    const r = await run('#partial .condiment', 'checkbox', 'roleCheckbox');
    expect(r.verdict).toBe('FAIL');
  });

  it('says HOW MANY nodes failed, so the fixer knows there are more than one', async () => {
    const r = await run('#partial .condiment', 'checkbox', 'roleCheckbox');
    expect(r.target[0]?.reason).toMatch(/2 of 3 nodes failed/);
  });

  it('keeps the evidence for every node that did not pass', async () => {
    // "1 failed of 3" must not read as a bare failure: the fixer patches one
    // node, sees the assertion still failing, and has no idea two were never
    // named.
    const r = await run('#partial .condiment', 'checkbox', 'roleCheckbox');
    expect(r.target[0]?.nodes?.map((n) => n.selector)).toEqual([
      '#partial .condiment >> nth=1',
      '#partial .condiment >> nth=2',
    ]);
  });

  it('still PASSes when every match really does satisfy the assertion', async () => {
    // The fix must not be "always fail on more than one node".
    const r = await run('#whole .ok-condiment', 'checkbox', 'roleCheckbox');
    expect(r.verdict).toBe('PASS');
  });

  it('FAILs 1-of-2 on the CDP route, where the unread node is behind a shadow boundary', async () => {
    // An executed false-PASS on the pre-fix build. `.vol` matches 2 — one in the
    // light DOM at aria-valuenow="0", one inside a shadow root at 128. CDP's
    // `DOM.querySelector` returns the light-DOM one and does not pierce, so the
    // gate read the only node that satisfies the assertion and certified both.
    const r = await run('.vol', 'horizontal-slider', 'value0');
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.reason).toMatch(/1 of 2 nodes failed/);
  });
});

describe('D5 — the instrument that answered is declared, and a weaker one cannot pass', () => {
  it('decides `stateNotChecked`, which the snapshot route can never decide', async () => {
    // The ARIA snapshot renders `[checked]` only when TRUE, so it cannot tell
    // `aria-checked="false"` from no aria-checked at all. The corpus routes this
    // assertion to `aria-snapshot` anyway, and G4 — unlike G2a — has no G2b to
    // hand it on to, so it abstained forever. Routing by what the expectation
    // NEEDS decides it.
    const r = await run('#unchecked', 'checkbox', 'stateNotChecked');
    expect(r.verdict).toBe('PASS');
  });

  it('FAILs the same assertion against a checked element, so the pass is not vacuous', async () => {
    // The half that makes the previous test evidence rather than a green light:
    // an instrument that always says yes would pass both.
    const r = await run('#checked', 'checkbox', 'stateNotChecked');
    expect(r.verdict).toBe('FAIL');
  });

  it('reaches a correct slider inside a shadow root instead of abstaining on it', async () => {
    // `DOM.querySelector` does not pierce, so CDP resolved nothing and the read
    // silently dropped to the snapshot — which carries no range values at all.
    // The verdict was INCONCLUSIVE about markup that is correct: a confident
    // "I could not look" on the first adopter's surface.
    const r = await run('.seek', 'horizontal-slider', 'value0');
    expect(r.verdict).toBe('PASS');
  });

  it('records which route answered, and does not claim CDP when CDP answered', async () => {
    const { readAccessibleNodes } = await reader();
    const read = await readAccessibleNodes(session, '#unchecked', { preferCdp: true });
    expect(read.requestedRoute).toBe('cdp-ax-tree');
    expect(read.route).toBe('cdp-ax-tree');
    expect(read.downgradeReason).toBeUndefined();
    expect(read.nodes[0]?.node?.source).toBe('cdp-ax-tree');
  });

  it('names the downgrade when the requested instrument could not run', async () => {
    // "I used a weaker instrument and it was fine" was reported identically to
    // "I used the right instrument and it was fine". A non-Chromium engine has
    // no CDP; the caller must be able to tell.
    const { readAccessibleNodes } = await reader();
    const noCdp: PageSession = { ...session, engine: 'firefox', supportsCdp: false };
    const read = await readAccessibleNodes(noCdp, '#unchecked', { preferCdp: true });
    expect(read.requestedRoute).toBe('cdp-ax-tree');
    expect(read.route).toBe('aria-snapshot');
    expect(read.downgradeReason).toMatch(/Chromium-only/);
  });

  it('does not PASS a CDP-requiring assertion from the snapshot route', async () => {
    // D5's bar. `#unchecked` is CORRECT markup and passes on CDP (above), so a
    // gate that answered from the snapshot and reported PASS would be right by
    // luck on evidence that could not have failed.
    const noCdp: PageSession = { ...session, engine: 'firefox', supportsCdp: false };
    const r = await run('#unchecked', 'checkbox', 'stateNotChecked', noCdp);
    expect(r.verdict).not.toBe('PASS');
  });

  it('reports every match it could not read, rather than the first', async () => {
    // The two defects meet here: without D1's fix the reader returned one node,
    // so a downgrade could only ever be reported for one of N.
    const { readAccessibleNodes } = await reader();
    const read = await readAccessibleNodes(session, '#partial .condiment');
    expect(read.matched).toBe(3);
    expect(read.nodes.map((n) => n.index)).toEqual([0, 1, 2]);
    expect(read.nodes.map((n) => n.node?.role)).toEqual(['checkbox', undefined, undefined]);
  });
});

describe('D5, as a class rather than an instance', () => {
  it('routes no derivable priority-1 assertion to an instrument that cannot observe it', async () => {
    const { requiresCdpRoute } = await gate();
    // A structural guard, not a list of the five known cases. The corpus's
    // `evidence` field and the derived expectation are two independent claims
    // about the same requirement, and the routing must satisfy both — a new
    // assertion kind whose expectation needs CDP must not inherit a snapshot
    // route just because the corpus said so.
    const offenders = listPatterns()
      .flatMap((p) => getAssertions(p, { priority: 1 }))
      .filter((record) => {
        const expectation = toExpectation(record);
        if (!expectation) return false;
        return needsCdp(expectation) && !requiresCdpRoute(record, expectation);
      })
      .map((a) => `${a.pattern}/${a.assertionId}`);

    expect(offenders).toEqual([]);
  });
});
