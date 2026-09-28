import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createAriaSnapshotGate,
  createCdpAxTreeGate,
  createDomGate,
  createBehaviorGate,
  verify,
  isValidBaseline,
  formatFeedback,
  type PageSession,
} from '../src/index.js';

/**
 * End-to-end against markup reproduced from real Jira WCAG tickets.
 *
 * The assertion here is Gate 0's exit criterion, not the fix: **the baseline run
 * must FAIL.** A spec whose baseline passes means the ticket is stale, already
 * fixed, or pointed at the wrong substrate — escalate, never attempt a fix.
 * These cases prove the compiled specs genuinely reproduce what was reported.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/real-tickets.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(
  ticket: string,
  wcagSc: string,
  selector: string,
  assertions: Assertion[],
): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: {
      key: ticket,
      url: `https://jira.granicus.com/browse/${ticket}`,
      title: ticket,
      body: '',
    },
    criterion: { wcagSc, level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: ticket, fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 60 },
  });
}

const reset = async () => {
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
};

/**
 * The confirm-direction runs verify a page a "fix" has just been applied to, so
 * they declare it — and explicitly waive the regression check, because THIS
 * suite performs its own before/after comparison and G5 has dedicated coverage
 * (regression-g5.test.ts, adversarial-round10.test.ts). An undeclared run with
 * an unmeasured regression no longer PASSes; a silent waiver is exactly the
 * forgetting that rule exists to make loud.
 */
const CONFIRM_RUN = {
  patched: true,
  acceptUnmeasuredRegression:
    'this suite drives its own before/after comparison; G5 regression coverage lives in ' +
    'regression-g5.test.ts and adversarial-round10.test.ts',
} as const;

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor('boot', '4.1.2', 'body', []));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

const gates = () => [
  createAriaSnapshotGate(session),
  createCdpAxTreeGate(session),
  createBehaviorGate(session, { reset }),
];

describe('DMSMVR-4200 — ribbon buttons have no labels', () => {
  it('reproduces the defect: baseline FAILs', async () => {
    const spec = specFor('DMSMVR-4200', '4.1.2', '#t4200', [
      {
        kind: 'ax-node',
        id: 'ribbonButtonsNamed',
        selector: '#t4200 button',
        expect: { role: 'button', namePattern: '.+' },
      },
    ]);
    const result = await verify({ spec, gates: gates() });

    expect(result.verdict).toBe('FAIL');
    expect(isValidBaseline(result)).toBe(true);
    // Two of three buttons are unlabelled; the third is the control.
    expect(result.target[0]?.reason).toMatch(/2 of 3 nodes failed/);

    // The feedback must locate the defect, not merely count it.
    const feedback = formatFeedback(result);
    expect(feedback).toMatch(/ribbonButtonsNamed/);
    expect(feedback).toMatch(/#t4200 button/);
  });
});

describe('DMSMVR-4204 — toggle is semantically a checkbox, not a switch', () => {
  it('reproduces the defect: role is checkbox where switch was required', async () => {
    const spec = specFor('DMSMVR-4204', '4.1.2', '#t4204', [
      {
        kind: 'ax-node',
        id: 'toggleIsSwitch',
        selector: '#toggle',
        expect: { role: 'switch' },
      },
    ]);
    const result = await verify({ spec, gates: gates() });
    expect(result.verdict).toBe('FAIL');
    expect(String(JSON.stringify(result.target[0]?.actual))).toMatch(/checkbox/);
  });
});

describe('DMSMVR-4213 — instructions not programmatically associated', () => {
  it('is decidable only through CDP, and reproduces', async () => {
    // The ARIA snapshot cannot express accessible description at all, so this
    // ticket would be invisible to a snapshot-only verifier.
    const spec = specFor('DMSMVR-4213', '1.3.1', '#t4213', [
      {
        kind: 'ax-node',
        id: 'helpAssociated',
        selector: '#account',
        expect: { description: 'Start typing to search existing accounts.' },
      },
    ]);
    const result = await verify({ spec, gates: gates() });

    expect(result.verdict).toBe('FAIL');
    // G2a must have abstained rather than answered.
    const fromSnapshot = result.gates.G2a?.assertions.find((a) => a.assertionId === 'helpAssociated');
    expect(fromSnapshot?.status).toBe('inconclusive');
    // G2b decided it.
    const fromCdp = result.gates.G2b?.assertions.find((a) => a.assertionId === 'helpAssociated');
    expect(fromCdp?.status).toBe('fail');
  });
});

describe('DMSMVR-4585 — drawer cannot be dismissed with Escape', () => {
  it('reproduces the defect: Escape leaves the drawer open', async () => {
    const spec = specFor('DMSMVR-4585', '2.1.1', '#t4585', [
      {
        kind: 'behavior',
        id: 'escapeCloses',
        scenario: 'escape-closes',
        params: { target: '#t4585' },
      },
    ]);
    // Reset opens the drawer, so the scenario has something to dismiss.
    const openReset = async () => {
      await session.page.goto(FIXTURE, { waitUntil: 'load' });
      await session.page.locator('#t4585-open').click();
    };
    const result = await verify({
      spec,
      gates: [createBehaviorGate(session, { reset: openReset })],
    });

    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/still visible after Escape/);
  });
});

describe('the fix closes the ticket', () => {
  it('turns the DMSMVR-4200 baseline FAIL into a PASS once labels are added', async () => {
    const spec = specFor('DMSMVR-4200', '4.1.2', '#t4200', [
      {
        kind: 'ax-node',
        id: 'ribbonButtonsNamed',
        selector: '#t4200 button',
        expect: { role: 'button', namePattern: '.+' },
      },
    ]);

    const before = await verify({ spec, gates: gates() });
    expect(before.verdict).toBe('FAIL');

    // The fix a codemod would apply: an accessible name on each icon-only button.
    await session.page.evaluate(() => {
      const labels = ['Bold', 'Bullet list'];
      document.querySelectorAll('#t4200 button').forEach((b, i) => {
        if (!b.getAttribute('aria-label') && labels[i]) b.setAttribute('aria-label', labels[i]);
      });
    });

    const after = await verify({ spec, run: CONFIRM_RUN, gates: gates() });
    expect(after.verdict).toBe('PASS');

    await session.page.goto(FIXTURE, { waitUntil: 'load' });
  });

  /**
   * The three below close the loop on tickets that previously only proved
   * DETECTION. A gate that reports FAIL on broken markup and cannot report PASS
   * on the fix is worse than a gap in the fix loop: the bot writes a correct
   * patch, the oracle rejects it, and the run burns its budget re-fixing code
   * that was already right. Measured on the corpus, three templates behave
   * exactly that way, so this direction cannot be assumed.
   */

  it('turns DMSMVR-4204 into a PASS once the toggle exposes role=switch', async () => {
    const spec = specFor('DMSMVR-4204', '4.1.2', '#t4204', [
      { kind: 'ax-node', id: 'toggleIsSwitch', selector: '#toggle', expect: { role: 'switch' } },
    ]);

    const before = await verify({ spec, gates: gates() });
    expect(before.verdict).toBe('FAIL');

    await session.page.evaluate(() => {
      document.getElementById('toggle')?.setAttribute('role', 'switch');
    });

    const after = await verify({ spec, run: CONFIRM_RUN, gates: gates() });
    expect(after.verdict).toBe('PASS');

    // A switch that cannot report its own state is a relabelled checkbox. The
    // fixture hardcodes `aria-checked="false"`, which looks like it would pin
    // the switch permanently off — it does not, because Chromium derives the
    // checked state of a native checkbox from the DOM property and ignores the
    // stale attribute. Pinned because the opposite is the intuitive guess, and
    // acting on it would mean "fixing" markup that is already correct.
    const stateSpec = specFor('DMSMVR-4204', '4.1.2', '#t4204', [
      {
        kind: 'ax-node',
        id: 'switchReportsState',
        selector: '#toggle',
        expect: { state: { checked: true } },
      },
    ]);
    // Asserted as a discriminating pair, not a single observation: an expectation
    // the gate silently ignored would also report PASS after the click. That is
    // not hypothetical — writing this as `expect: { checked: true }` is what
    // exposed the vacuous-expectation hole now guarded in `matchExpectation`.
    expect((await verify({ spec: stateSpec, gates: gates() })).verdict).toBe('FAIL');
    await session.page.click('#toggle');
    expect((await verify({ spec: stateSpec, run: CONFIRM_RUN, gates: gates() })).verdict).toBe('PASS');

    await session.page.goto(FIXTURE, { waitUntil: 'load' });
  });

  it('turns DMSMVR-4213 into a PASS once the help text is associated', async () => {
    const spec = specFor('DMSMVR-4213', '1.3.1', '#t4213', [
      {
        kind: 'ax-node',
        id: 'helpAssociated',
        selector: '#account',
        expect: { description: 'Start typing to search existing accounts.' },
      },
    ]);

    const before = await verify({ spec, gates: gates() });
    expect(before.verdict).toBe('FAIL');

    await session.page.evaluate(() => {
      document.getElementById('account')?.setAttribute('aria-describedby', 'account-help');
    });

    const after = await verify({ spec, run: CONFIRM_RUN, gates: gates() });
    expect(after.verdict).toBe('PASS');
    // G2a cannot express description, so it must still abstain on the fix — a
    // PASS from the snapshot gate here would be vacuous.
    expect(after.gates.G2a?.assertions.find((a) => a.assertionId === 'helpAssociated')?.status).toBe(
      'inconclusive',
    );

    await session.page.goto(FIXTURE, { waitUntil: 'load' });
  });

  it('turns DMSMVR-4585 into a PASS once Escape closes the drawer', async () => {
    const spec = specFor('DMSMVR-4585', '2.1.1', '#t4585', [
      { kind: 'behavior', id: 'escapeCloses', scenario: 'escape-closes', params: { target: '#t4585' } },
    ]);

    const openReset = async () => {
      await session.page.goto(FIXTURE, { waitUntil: 'load' });
      await session.page.locator('#t4585-open').click();
    };
    const before = await verify({ spec, gates: [createBehaviorGate(session, { reset: openReset })] });
    expect(before.verdict).toBe('FAIL');

    // G6 reloads between assertions, so a DOM patch would be wiped. The fix has
    // to be re-applied on every load — which is what a source fix actually is.
    const fixedReset = async () => {
      await session.page.goto(FIXTURE, { waitUntil: 'load' });
      await session.page.evaluate(() => {
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            const drawer = document.getElementById('t4585');
            if (drawer) drawer.hidden = true;
          }
        });
      });
      await session.page.locator('#t4585-open').click();
    };
    const after = await verify({ spec, run: CONFIRM_RUN, gates: [createBehaviorGate(session, { reset: fixedReset })] });
    expect(after.verdict).toBe('PASS');

    // The PASS above has an obvious false-PASS shape: a drawer that never opened
    // is also "not visible after Escape". Same fix, drawer left closed — the
    // gate must abstain rather than credit the handler for a dialog it never saw.
    const neverOpened = async () => {
      await session.page.goto(FIXTURE, { waitUntil: 'load' });
      await session.page.evaluate(() => {
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            const drawer = document.getElementById('t4585');
            if (drawer) drawer.hidden = true;
          }
        });
      });
    };
    const vacuous = await verify({
      spec,
      gates: [createBehaviorGate(session, { reset: neverOpened })],
    });
    expect(vacuous.verdict).toBe('INCONCLUSIVE');
    expect(vacuous.target[0]?.reason).toMatch(/nothing to dismiss/);

    await session.page.goto(FIXTURE, { waitUntil: 'load' });
  });

  it('reproduces MOS-1906 and rejects wrong hidden value, missing name, and hidden control', async () => {
    const spec = specFor('MOS-1906', '4.1.2', '#checkbox-example', [
      { kind: 'dom', id: 'one-checkbox-label-root', selector: ':is(#checkbox-label)', expect: { count: 1 } },
      { kind: 'dom', id: 'one-outer-label-visible', selector: ':is(#checkbox-label) > span:last-child', expect: { count: 1, attributeAbsent: ['aria-hidden'] } },
      { kind: 'dom', id: 'visible-label-hidden', selector: ':is(#checkbox-label) > span:last-child > span[data-checkbox-visible-label]', expect: { count: 1, attributePresent: { 'aria-hidden': 'true' } } },
      { kind: 'dom', id: 'checkbox-explicit-name', selector: ':is(#checkbox-label) input[type="checkbox"]', expect: { count: 1, attributePresent: { 'aria-label': 'Dog' } } },
      { kind: 'ax-node', id: 'checkbox-exposed-with-name', selector: ':is(#checkbox-label) input[type="checkbox"]', expect: { role: 'checkbox', name: 'Dog' }, mustExist: true },
    ]);
    const runPair = (patched = false) => verify({ spec, ...(patched ? { run: CONFIRM_RUN } : {}), gates: [createDomGate(session), createAriaSnapshotGate(session)] });
    const setMarkup = (state: 'baseline' | 'candidate' | 'wrong-hidden' | 'missing-name' | 'wrong-name' | 'whole-control-hidden' | 'outer-label-hidden' | 'mismatched-sibling') => session.page.setContent(`
      <div id="checkbox-example">${state === 'mismatched-sibling' ? `
        <div id="checkbox-label"><span><span data-checkbox-visible-label aria-hidden="true">Dog</span></span></div>
        <input id="dog-checkbox" type="checkbox" aria-label="Dog">` : `
        <label id="checkbox-label" for="dog-checkbox" ${state === 'whole-control-hidden' ? 'aria-hidden="true"' : ''}>
          <input id="dog-checkbox" type="checkbox" ${state !== 'baseline' && state !== 'missing-name' ? `aria-label="${state === 'wrong-name' ? 'Cat' : 'Dog'}"` : ''}>
          <span ${state === 'outer-label-hidden' ? 'aria-hidden="true"' : ''}>${state === 'candidate' || state === 'wrong-hidden' || state === 'outer-label-hidden' ? `<span data-checkbox-visible-label aria-hidden="${state === 'wrong-hidden' ? 'false' : 'true'}">Dog</span>` : 'Dog'}</span>
        </label>`}</div>`, { waitUntil: 'load' });

    await setMarkup('baseline');
    expect((await runPair()).verdict).toBe('FAIL');
    await setMarkup('candidate');
    const candidateResult = await runPair(true);
    expect(candidateResult.verdict, JSON.stringify(candidateResult, null, 2)).toBe('PASS');
    for (const state of ['wrong-hidden', 'missing-name', 'wrong-name', 'whole-control-hidden', 'outer-label-hidden', 'mismatched-sibling'] as const) {
      await setMarkup(state);
      expect((await runPair(true)).verdict, state).toBe('FAIL');
    }
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
  });
});
