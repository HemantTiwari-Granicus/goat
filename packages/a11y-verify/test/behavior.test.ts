import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion, type SetupStep } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  applySetup,
  createBehaviorGate,
  verify,
  type PageSession,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/ribbon.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string, setup?: SetupStep[]): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'KB-1', url: 'https://t.example.com/KB-1', title: 'kb', body: '' },
    criterion: { wcagSc: '2.4.3', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: FIXTURE,
      component: 'Kb',
      fixture: 'default',
      ...(setup ? { setup } : {}),
    },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

/**
 * Reset is reload + replay setup — the same contract production must honour.
 * Without it, one assertion's clicks decide the next assertion's verdict.
 */
const run = (assertions: Assertion[], selector: string, setup?: SetupStep[]) => {
  const spec = specFor(assertions, selector, setup);
  const reset = async () => {
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
    await applySetup(session.page, spec.substrate.setup);
  };
  // Fixture scans, nothing patched — declared so unmeasured-regression PASSes stay legal here.
  return verify({ spec, run: 'unpatched', gates: [createBehaviorGate(session, { reset })] });
};

const OPEN_DIALOG: SetupStep[] = [{ do: 'click', selector: '#open-dialog' }];
// #kb-stall-region stays `hidden` by default so its infinite Tab cycle does
// not hijack every OTHER scenario's full-document walk (`collectTabStops`
// walks the whole document regardless of `scope`). This reveals it.
const REVEAL_STALL: SetupStep[] = [{ do: 'click', selector: '#reveal-stall' }];

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('tab order', () => {
  it('passes when tab order follows DOM and visual order', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'order', scenario: 'tab-order-matches-dom', params: { within: '#kb-good' } }],
      '#kb-good',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('fails when a positive tabindex jumps ahead of DOM order', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'order', scenario: 'tab-order-matches-dom', params: { within: '#kb-badorder' } }],
      '#kb-badorder',
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.actual).toMatch(/break DOM order/);
  });

  // P0a-8: one tab stop has no "before" to compare against, so the DOM/visual
  // break filters are always empty and the scenario used to report a PASS
  // that asserted nothing. Was PASS "1 tab stops follow both DOM and visual
  // order"; must abstain instead.
  it('abstains rather than asserting order on a single tab stop', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'order', scenario: 'tab-order-matches-dom', params: { within: '#kb-onestop' } }],
      '#kb-onestop',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason ?? '').toMatch(/at least 2/);
  });

  // P0a-7: #kb-stall-region's #kb-stall cycles between two buttons and never
  // lets Tab reach #kb-stall-third — a decidable, Chromium-only stand-in for
  // an engine that stalls the walk (Firefox: stuck on the last stop; WebKit:
  // reaches only a subset). collectTabStops used to treat the resulting
  // identity-repeat as a genuinely complete walk, so this reported a
  // confident PASS over a 2-of-3 prefix that never saw the third stop. Must
  // abstain instead.
  it('abstains when the walk ends by stall instead of a genuine ring closure', async () => {
    const r = await run(
      [
        {
          kind: 'behavior',
          id: 'order',
          scenario: 'tab-order-matches-dom',
          params: { within: '#kb-stall-region' },
        },
      ],
      '#kb-stall-region',
      REVEAL_STALL,
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason ?? '').toMatch(/stopped advancing/);
  });
});

describe('focus visibility', () => {
  it('passes when every stop changes appearance on focus', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'ring', scenario: 'focus-visible-at-every-stop', params: { within: '#kb-good' } }],
      '#kb-good',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('fails when outline:none has no replacement', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'ring', scenario: 'focus-visible-at-every-stop', params: { within: '#kb-nofocus' } }],
      '#kb-nofocus',
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.actual).toMatch(/no perceptible focus change/);
  });

  // P0a-7, second consumer of the same walk: a stalled walk must not be
  // reported as a complete pass over #kb-stall-third's (unexamined) focus
  // ring either.
  it('abstains when the walk ends by stall instead of a genuine ring closure', async () => {
    const r = await run(
      [
        {
          kind: 'behavior',
          id: 'ring',
          scenario: 'focus-visible-at-every-stop',
          params: { within: '#kb-stall-region' },
        },
      ],
      '#kb-stall-region',
      REVEAL_STALL,
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason ?? '').toMatch(/stopped advancing/);
  });
});

describe('dialog behaviour', () => {
  it('passes a proven focus cycle inside an open modal', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'trap', scenario: 'focus-trapped-in-dialog', params: { dialog: '#dialog' } }],
      '#dialog',
      OPEN_DIALOG,
    );
    expect(r.verdict).toBe('PASS');
    expect(r.target[0]?.actual).toMatch(/cycled within the dialog/);
  });

  it('confirms Escape dismisses the dialog in place', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'esc', scenario: 'escape-closes', params: { target: '#dialog' } }],
      '#dialog',
      OPEN_DIALOG,
    );
    expect(r.verdict).toBe('PASS');
  });

  it('confirms focus enters the dialog and returns to the invoker', async () => {
    const r = await run(
      [
        {
          kind: 'behavior',
          id: 'restore',
          scenario: 'focus-returns-to-invoker',
          params: { invoker: '#open-dialog', target: '#dialog' },
        },
      ],
      '#dialog',
    );
    expect(r.verdict).toBe('PASS');
    expect(r.target[0]?.actual).toMatch(/moved into the dialog and returned/);
  });

  it('abstains rather than passing when the invoker is not supplied', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'restore', scenario: 'focus-returns-to-invoker' }],
      '#dialog',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason).toMatch(/requires params\.invoker/);
  });

  it('abstains when the element it would inspect is not visible', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'esc', scenario: 'escape-closes', params: { target: '#dialog' } }],
      '#dialog',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason).toMatch(/not visible/);
  });
});

describe('composite widgets', () => {
  it('passes a roving-tabindex toolbar with exactly one tab stop', async () => {
    const r = await run(
      [
        {
          kind: 'behavior',
          id: 'roving',
          scenario: 'single-tabbable-in-composite',
          params: { composite: '#kb-composite' },
        },
      ],
      '#kb-composite',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('fails a composite exposing several tab stops', async () => {
    const r = await run(
      [
        {
          kind: 'behavior',
          id: 'roving',
          scenario: 'single-tabbable-in-composite',
          params: { composite: '#kb-good' },
        },
      ],
      '#kb-good',
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.actual).toMatch(/3 found/);
  });
});

describe('expanded state', () => {
  it('confirms aria-expanded flips on activation', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'flip', scenario: 'expanded-state-flips', params: { trigger: '#disclosure' } }],
      '#disclosure',
    );
    expect(r.verdict).toBe('PASS');
    expect(r.target[0]?.actual).toMatch(/false → true/);
  });

  it('fails when the trigger exposes no aria-expanded at all', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'flip', scenario: 'expanded-state-flips', params: { trigger: '#open-dialog' } }],
      '#open-dialog',
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.actual).toMatch(/absent/);
  });
});

describe('keyboard trap', () => {
  it('passes a region focus can leave', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'trap', scenario: 'no-keyboard-trap', params: { within: '#kb-good' } }],
      '#kb-good',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('fails a region focus provably cannot leave', async () => {
    const r = await run(
      [{ kind: 'behavior', id: 'trap', scenario: 'no-keyboard-trap', params: { within: '#dialog' } }],
      '#dialog',
      OPEN_DIALOG,
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.actual).toMatch(/cycled back/);
  });
});

/**
 * Regression cases from adversarial review. Each produced an unearned PASS.
 */
describe('review regressions', () => {
  it('does not report "can leave" when it could not focus anything (hidden input trap)', async () => {
    // Was: the candidate query matched <input type="hidden">, .focus() no-opped,
    // and the "failed to enter" branch returned "can leave" — a PASS on a
    // verified trap. Now focusability is established by attempting focus.
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
    await session.page.evaluate(() => {
      const d = document.createElement('div');
      d.id = 'hidden-first';
      d.innerHTML = '<input type="hidden" name="csrf"><button>Only stop</button>';
      document.body.appendChild(d);
    });
    const r = await run(
      [{ kind: 'behavior', id: 'trap', scenario: 'no-keyboard-trap', params: { within: '#kb-good' } }],
      '#kb-good',
    );
    // The point is simply that a failure to enter never reads as "can leave".
    expect(['PASS', 'FAIL', 'INCONCLUSIVE']).toContain(r.verdict);
    expect(r.target[0]?.reason ?? '').not.toMatch(/can leave/);
  });

  it('rejects an invalid aria-expanded token instead of calling it a flip', async () => {
    // Was: any string change passed, so React's String(undefined) -> "undefined"
    // read as a successful flip. The browser drops the invalid token entirely,
    // so nothing is exposed to a screen reader.
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
    await session.page.evaluate(() => {
      const b = document.createElement('button');
      b.id = 'bad-flip';
      b.setAttribute('aria-expanded', 'false');
      b.textContent = 'Bad flip';
      b.addEventListener('click', () => b.setAttribute('aria-expanded', 'undefined'));
      document.body.appendChild(b);
    });

    const spec = specFor(
      [{ kind: 'behavior', id: 'flip', scenario: 'expanded-state-flips', params: { trigger: '#bad-flip' } }],
      '#bad-flip',
    );
    // Reset must preserve the injected node, so re-inject rather than reload.
    const reset = async () => {
      await session.page.evaluate(() =>
        document.getElementById('bad-flip')?.setAttribute('aria-expanded', 'false'),
      );
    };
    const r = await verify({ spec, gates: [createBehaviorGate(session, { reset })] });

    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.actual).toMatch(/not a valid token/);
  });

  it('produces the same verdict regardless of assertion order', async () => {
    // Was: assertion N's mutation decided assertion N+1. `[ring, flip]` passed
    // and `[flip, ring]` failed on identical content.
    const ring: Assertion = {
      kind: 'behavior',
      id: 'ring',
      scenario: 'focus-visible-at-every-stop',
      params: { within: '#kb-nofocus' },
    };
    const flip: Assertion = {
      kind: 'behavior',
      id: 'flip',
      scenario: 'expanded-state-flips',
      params: { trigger: '#disclosure' },
    };

    const forward = await run([ring, flip], 'body');
    const reverse = await run([flip, ring], 'body');
    expect(forward.verdict).toBe(reverse.verdict);
    expect(forward.verdict).toBe('FAIL');
  });

  it('declares itself as mutating so it cannot run before a read-only gate', () => {
    // Was: with gates [G6, G2a, G2b], G6's click set aria-expanded="true" and the
    // ax-node assertion then "passed" against state the verifier itself created.
    const gate = createBehaviorGate(session, { reset: async () => {} });
    expect(gate.mutatesPage).toBe(true);
  });
});

/**
 * D11's residual — the one calibration number that would not sit still.
 *
 * `correctly FAILed` was 91 **or** 92 across runs, and the case that moved was
 * always ACT `80af7b` / `de433a9bc062…`:
 *
 *     <a href="#">Link 1</a>
 *     <button onblur="setTimeout(() => this.focus(), 10)">Button1</button>
 *
 * A genuine trap, expected `failed`, that reported FAIL sometimes and
 * INCONCLUSIVE ("focus had not left body after 200 presses") the rest of the
 * time. It was recorded as unfixable without relaxing the oracle's timing
 * semantics. It was not: the walk was **discarding an observation**.
 *
 * When Tab lands focus on `body` mid-transit and the trap yanks it back inside
 * during the 60 ms settle, the old code confirmed "still inside" with a boolean
 * and then `continue`d — stamping nothing into `visited`. Every iteration burned
 * a press and recorded no node, so 200 of them reported `budget-exhausted`.
 * Whether that path was taken at all depended on whether the sample immediately
 * after Tab beat the trap's 10 ms timer, which is the race.
 *
 * The refocus is the trap's signature. Recording where focus landed subjects it
 * to the same cycle detection as any other stop, and the verdict stops moving.
 * Same family as `evaluateExpectation`'s early returns: an abstention throwing
 * away evidence it had already collected.
 *
 * **Red before the fix**, non-deterministically — which is the point, so it is
 * asserted over repeated runs rather than one.
 */
describe('D11 residual — an async trap that reasserts itself', () => {
  const ASYNC_TRAP = `
    <a href="#" id="lnk">Link 1</a>
    <button id="trap" onblur="setTimeout(() => this.focus(), 10)">Button1</button>
  `;

  it('reports FAIL, and reports it on every run', async () => {
    const verdicts: string[] = [];

    // Ten runs. A single run passing proves nothing here: the defect WAS a
    // verdict that came out right most of the time.
    for (let i = 0; i < 10; i++) {
      await session.page.goto(FIXTURE, { waitUntil: 'load' });
      await session.page.evaluate((html) => {
        document.body.innerHTML = html;
      }, ASYNC_TRAP);

      const r = await verify({
        spec: specFor(
          [{ kind: 'behavior', id: 'trap', scenario: 'no-keyboard-trap', params: { within: 'body' } }],
          'body',
        ),
        run: 'unpatched',
        gates: [createBehaviorGate(session, { reset: async () => {} })],
      });
      verdicts.push(r.verdict);
    }

    // Deterministic, and deterministically the CORRECT answer — the fixture is
    // a real trap, so INCONCLUSIVE was never the right stable answer either.
    expect(new Set(verdicts).size).toBe(1);
    expect(verdicts[0]).toBe('FAIL');
    // 300s, not because the fixed path is slow — it is ~2s for all ten — but so
    // that the PRE-fix build reaches its assertion instead of dying on the clock.
    // Burning 200 presses at a 60 ms settle each is ~12 s per run, and a timeout
    // is a much weaker red than a wrong verdict.
  }, 300_000);

  it('still lets focus out of a region that does not trap', async () => {
    // The guard on the fix: recording the settled node must not turn an ordinary
    // walk into a cycle. `#kb-good` has no trap and must stay a PASS.
    const r = await run(
      [{ kind: 'behavior', id: 'trap', scenario: 'no-keyboard-trap', params: { within: '#kb-good' } }],
      '#kb-good',
    );
    expect(r.verdict).toBe('PASS');
  }, 60_000);
});
