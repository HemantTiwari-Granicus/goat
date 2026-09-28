import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createSimulatorGate,
  verify,
  type PageSession,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/simulator-wrap.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'R3-1', url: 'https://t.example.com/R3-1', title: 'r3', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'R3', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

const reset = async () => {
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
};

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

function runSimulator(selector: string, expectPhrases: string[], maxWalkSteps?: number) {
  return verify({
    spec: specFor([{ kind: 'announcement', id: 'order', steps: [], expectPhrases }], selector),
    run: 'unpatched',
    gates: [createSimulatorGate(session, { reset, ...(maxWalkSteps === undefined ? {} : { maxWalkSteps }) })],
  });
}

describe('R3 — simulator walks exactly one pass', () => {
  it('passes DOM order from a plain container whose entry node is its first descendant', async () => {
    const result = await runSimulator('#plain', ['Alpha', 'Beta']);
    expect(result.verdict).toBe('PASS');
    expect(result.target[0]?.actual).toEqual(['link, Alpha', 'link, Beta']);
  });

  it('keeps a landmark entry and its closing boundary while passing DOM order', async () => {
    const result = await runSimulator('#landmark', ['Alpha', 'Beta']);
    expect(result.verdict).toBe('PASS');
    expect(result.target[0]?.actual).toEqual([
      'navigation, Primary',
      'link, Alpha',
      'link, Beta',
      'end of navigation, Primary',
    ]);
  });

  it('fails reversed DOM order in a plain container without wrapping', async () => {
    const result = await runSimulator('#plain', ['Beta', 'Alpha']);
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.reason).toMatch(/out of order/);
  });

  it('fails reversed DOM order in a named landmark without wrapping', async () => {
    const result = await runSimulator('#landmark', ['Beta', 'Alpha']);
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.reason).toMatch(/out of order/);
  });

  it('keeps distinct structural boundary events on a nested node', async () => {
    const result = await runSimulator('#nested', [
      'navigation',
      'Outer navigation',
      'region',
      'Inner section',
      'Nested content',
      'After nested content',
    ]);
    expect(result.verdict).toBe('PASS');
    expect(result.target[0]?.actual).toEqual([
      'navigation, Outer navigation',
      'region, Inner section',
      'paragraph',
      'Nested content',
      'end of paragraph',
      'end of region, Inner section',
      'link, After nested content',
      'end of navigation, Outer navigation',
    ]);
  });

  it('records the entry event once, rather than again after wrapping', async () => {
    const result = await runSimulator('#plain', ['Alpha', 'Beta']);
    expect(result.verdict).toBe('PASS');
    const actual = result.target[0]?.actual;
    expect(Array.isArray(actual)).toBe(true);
    expect((actual as string[]).filter((line) => line.includes('Alpha'))).toHaveLength(1);
  });

  it('stays inconclusive when the walk budget expires before wraparound', async () => {
    // A deliberately small injected budget reaches this branch without making
    // the suite spend five seconds driving 500 unrelated links.
    const result = await runSimulator('#budget', ['Start'], 5);
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.target[0]?.reason).toMatch(/did not complete a full pass within its budget/);
  });

  it('re-synchronises a setup-mutated entry node before deciding that it wrapped', async () => {
    const result = await verify({
      spec: specFor(
        [
          {
            kind: 'announcement',
            id: 'dynamic-entry',
            steps: [
              { do: 'click', selector: '#dynamic-first' },
              { do: 'waitFor', selector: '#dynamic-ready' },
            ],
            expectPhrases: ['button, A, B', 'Tail'],
          },
        ],
        '#dynamic-entry',
      ),
      run: 'unpatched',
      gates: [createSimulatorGate(session, { reset })],
    });

    expect(result.verdict).toBe('PASS');
    // The same DOM node and utterance occur before VSR refreshes its internal
    // accessibility record. The following link proves that this was not a
    // completed wraparound with an omitted remainder.
    expect(result.target[0]?.actual).toEqual([
      'button, A, B',
      'Change equivalent utterance',
      'end of button, A, B',
      'link, Tail',
    ]);
  });

  it('stays inconclusive when the public cursor never leaves a repeated entry event', async () => {
    const result = await runSimulator('#ambiguous-entry', ['Solo']);
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.target[0]?.reason).toMatch(/repeated its entry node before advancing/);
  });

  it('stays inconclusive when a delayed post-departure mutation rebuilds the reading tree', async () => {
    const result = await verify({
      spec: specFor(
        [
          {
            kind: 'announcement',
            id: 'post-departure',
            steps: [{ do: 'click', selector: '#post-starter' }],
            expectPhrases: ['Alpha', 'Beta'],
          },
        ],
        '#post-departure',
      ),
      run: 'unpatched',
      gates: [createSimulatorGate(session, { reset })],
    });

    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.target[0]?.reason).toMatch(/readable DOM changed while the virtual cursor was walking/);
    await expect(session.page.locator('#post-departure').getAttribute('data-mutated')).resolves.toBe('true');
    await expect(session.page.locator('#post-tail').count()).resolves.toBe(1);
  }, 15_000);

  it('drains a mutation that races the final spoken-phrase read before accepting wraparound', async () => {
    const result = await verify({
      spec: specFor(
        [
          {
            kind: 'announcement',
            id: 'final-drain',
            steps: [{ do: 'click', selector: '#final-drain-arm' }],
            expectPhrases: ['Alpha', 'Beta'],
          },
        ],
        '#final-drain',
      ),
      run: 'unpatched',
      gates: [createSimulatorGate(session, { reset })],
    });

    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.target[0]?.reason).toMatch(/readable DOM changed while the virtual cursor was walking/);
    await expect(session.page.locator('#final-drain').getAttribute('data-mutated')).resolves.toBe('true');
    await expect(session.page.locator('#final-drain a').allTextContents()).resolves.toEqual(['Beta', 'Alpha']);
  });
});
