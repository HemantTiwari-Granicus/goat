import { describe, it, expect } from 'vitest';
import { decide, extractPhrase, createKeywordBaseline, normalise } from '../src/baseline.js';
import { CATALOGUE } from '../src/catalogue.js';
import { looksLikeSelector } from '../src/validate.js';

/**
 * **What these tests do and do not prove.**
 *
 * Every probe below was written here, from the same rule and scenario
 * vocabulary the catalogue was built from. None of it came from the eval
 * tickets, which were not read. So a green suite proves the DECISION PROCEDURE
 * works — required evidence gates, direction vetoes, ties abstaining, phrases
 * not selectors — and proves nothing about accuracy on real prose. That number
 * comes from the held-out measurement, and it is the only one that counts.
 *
 * This repo has shipped 25 false-PASSes that were green when written. Treat a
 * green run here as "the mechanism does what it says", never as evidence the
 * baseline is good.
 */

const key = (text: string) => decide(text).answer.key;

describe('it emits a key when the required evidence is present', () => {
  it.each([
    ['arrow keys do nothing in the main navigation, so keyboard users cannot navigate between the items', 'pattern:composite-arrow-traversal'],
    ['at the last item in the tab list the right arrow moves focus out of the tab list entirely', 'pattern:composite-arrow-boundary'],
    ['clicking the Save button opens the settings panel but focus does not move into the panel', 'pattern:focus-moves-into-region-on-open'],
    ['there is no skip link, so a keyboard user cannot bypass the navigation', 'pattern:bypass-block-skip-link'],
    ['all 4 record title container divs have an aria-label, so the wrapper announces the label instead of the content', 'pattern:generic-wrapper-has-no-aria-label'],
    ['clicking an option in the dropdown does nothing because the menu closes before the click reaches the item', 'pattern:pointer-activation-reaches-target'],
    ['focus escapes the modal dialog after the Close bulletin button opens it — you can tab out behind it and Escape does not close it', 'pattern:dialog-focus-management'],
    ['the icon button in the toolbar has no accessible name', 'act:97a4e1'],
    ['the helper text is light grey on white and fails the contrast ratio', 'act:afw4f7'],
    ['there is no visible focus indicator on the links in the footer', 'act:oj04fd'],
    ['once you tab into the date picker you are stuck; the tab key never leaves it', 'act:80af7b'],
    ['the html element is missing a lang attribute', 'act:b5c3f8'],
    ['the aria-labelledy attribute is misspelled and does not exist in ARIA', 'act:5f99a7'],
  ])('%s', (text, expected) => {
    expect(key(text)).toBe(expected);
  });
});

describe('it abstains rather than reaching', () => {
  it('says too-vague when no key\'s vocabulary is present', () => {
    const d = decide('This page needs to be more accessible before release.');
    expect(d.answer.key).toBe('abstain:too-vague');
    expect(d.answer.reason).toMatch(/deterministic baseline/);
  });

  it.each([
    ['keyboard users have to tab through every item in the results list', 'single-tabbable-in-composite'],
    ['the toast is never announced; there is no aria-live region', 'sc-4.1.3-status-messages'],
    ['the icon colour fails contrast against the background', 'sc-1.4.11-non-text-contrast'],
    ['the delete button is too small to tap on mobile', 'sc-2.5.5-target-size'],
    ['the aria-expanded attribute never changes when the section opens', 'expanded-state-flips'],
  ])('says no-key and names the class for: %s', (text, label) => {
    const d = decide(text);
    expect(d.answer.key).toBe('abstain:no-key');
    expect(d.answer.reason).toContain(label);
  });

  it('routes focus-return defects to the dialog key (no longer a no-key class)', () => {
    const d = decide(
      'when the dialog closes, focus is lost instead of returning to the button that opened it',
    );
    expect(d.answer.key).toBe('pattern:dialog-focus-management');
    expect(d.answer.params['invoker']).toMatch(/button/i);
  });

  it('says too-vague when it knows the key but the text names no target', () => {
    // A key with an empty required slot cannot be compiled. Naming the
    // near-miss in the reason keeps it visible without letting it count.
    const d = decide('The arrow keys do not move focus and nothing happens.');
    expect(d.answer.key).toBe('abstain:too-vague');
    expect(d.answer.reason).toContain('pattern:composite-arrow-traversal');
    expect(d.answer.reason).toContain('composite');
  });
});

describe('the direction traps', () => {
  it('routes absence to traversal and over-reach to the boundary key', () => {
    expect(key('the arrow keys do nothing in the menu')).toBe('pattern:composite-arrow-traversal');
    expect(key('the arrow keys move focus out of the menu past the last item')).toBe('pattern:composite-arrow-boundary');
  });

  it('never lets one arrow-key ticket satisfy both', () => {
    // The schema's own warning: for the boundary defect, every "does the arrow
    // move focus" assertion passes on the broken version.
    for (const text of ['the arrow keys do nothing in the menu', 'the arrow keys move focus out of the menu past the last item']) {
      const survivors = decide(text).scores.filter((s) => !s.eliminatedBy && s.score > 0).map((s) => s.key);
      expect(survivors).not.toEqual(expect.arrayContaining(['pattern:composite-arrow-traversal', 'pattern:composite-arrow-boundary']));
    }
  });

  it('keeps a modal out of the keyboard-trap key, where the verdicts invert', () => {
    expect(
      key(
        'focus is trapped in the modal dialog after the Open button and you cannot tab out of it',
      ),
    ).toBe('pattern:dialog-focus-management');
    expect(key('once you tab into the date picker you are stuck and cannot escape with the tab key')).toBe('act:80af7b');
  });

  it('keeps "remove this aria-label" off every naming rule', () => {
    const text = 'the 3 wrapper divs should not have an aria-label because the screen reader announces the label instead of the content';
    expect(key(text)).toBe('pattern:generic-wrapper-has-no-aria-label');
    const survivors = decide(text).scores.filter((s) => !s.eliminatedBy && s.score > 0).map((s) => s.key);
    expect(survivors).not.toContain('act:97a4e1');
    expect(survivors).not.toContain('act:c487ae');
  });

  it('keeps the entry direction and the containment direction apart', () => {
    expect(key('clicking the Open button shows the dialog but focus stays on the button')).toBe('pattern:focus-moves-into-region-on-open');
    expect(
      key(
        'while the dialog is open after the Open button you can tab out behind it and Escape does not close it',
      ),
    ).toBe('pattern:dialog-focus-management');
  });

  it('abstains ambiguous when two keys survive, and names the deciding fact', () => {
    // Constructed to satisfy two keys' required evidence at once.
    const d = decide(
      'The image button has no accessible name and the image inside it has no alt text either, ' +
        'so the input type="image" is announced as nothing.',
    );
    if (d.answer.key === 'abstain:ambiguous') {
      expect(d.answer.reason).toMatch(/What would decide:/);
    } else {
      // If a veto resolved it, the answer must at least not be the vetoed key.
      expect(d.answer.key).not.toBe('act:23a2a8');
    }
  });
});

describe('word boundaries', () => {
  it('does not let "tab" match "table" or "div" match "divide"', () => {
    expect(key('the table divides the results into columns')).toBe('abstain:too-vague');
  });

  it('tolerates the inflections tickets actually use', () => {
    expect(normalise('Doesn’t')).toBe("doesn't");
    expect(key('focus is trapped in the date picker when tabbing, and the user is stuck')).toBe('act:80af7b');
  });
});

describe('params', () => {
  it('extracts prose phrases, never selectors', () => {
    for (const e of CATALOGUE) {
      for (const p of e.params) {
        const phrase = extractPhrase('Focus is lost in the main navigation menu wrapper item dialog link container', p.name, -1);
        if (phrase) expect(looksLikeSelector(phrase), `${e.key}.${p.name} -> ${phrase}`).toBe(false);
      }
    }
  });

  it('prefers the phrase that carries the key\'s own vocabulary', () => {
    const d = decide('The helper text under the field is light grey on white and fails the contrast ratio.');
    // `target`, not `element`: every `act:` key names its one slot `target`, the
    // name the labels froze and the name the rest of the pipeline resolves it to.
    expect(d.answer.params['target']).toBe('The helper text');
  });

  it('fills both slots of a two-slot key from one sentence', () => {
    const d = decide('Clicking the Save button opens the settings panel but focus does not move into the panel.');
    expect(d.answer.params).toEqual({ trigger: 'the Save button', region: 'the settings panel' });
  });

  it('handles an article-less phrase', () => {
    const d = decide('There is no skip link, so keyboard users cannot bypass the navigation.');
    expect(d.answer.params['link']).toBe('skip link');
    expect(d.answer.params['bypasses']).toBe('the navigation');
  });

  it('reads a count only when the prose states one', () => {
    const stated = decide('all 4 record title container divs have an aria-label, so the wrapper announces the label instead of the content');
    expect(stated.answer.params['count']).toBe('4');
  });

  it('abstains rather than inventing the count Gate 0 requires', () => {
    // The single easiest param to invent and the most damaging to get wrong: it
    // pins the spec to a substrate. No fallback, no guess.
    const d = decide('the record title container has an aria-label so the wrapper div announces the label instead of the content');
    expect(d.answer.key).toBe('abstain:too-vague');
    expect(d.answer.reason).toContain('count');
  });

  it('fills dialog slots including the invoker from one sentence', () => {
    const d = decide(
      'focus escapes the modal dialog after the Close bulletin button opens it — you can tab out behind it and Escape does not close it',
    );
    expect(d.answer.params['within']).toBe('the modal dialog');
    expect(d.answer.params['dialog']).toBe('the modal dialog');
    expect(d.answer.params['invoker']).toBe('the Close bulletin button');
  });
});

describe('as an InferenceClient', () => {
  const client = createKeywordBaseline();

  it('runs with no credentials, no network and no host', async () => {
    const p = await client.classify({ ticketKey: 'X-1', text: 'the icon button has no accessible name' });
    expect(p.key).toBe('act:97a4e1');
    expect(p.abstained).toBe(false);
  });

  it('is never refused by the validator — the two arms share one membership test', async () => {
    const probes = [
      'the arrow keys do nothing in the main navigation',
      'there is no skip link on any page so users cannot bypass the navigation',
      'nothing here is about accessibility at all',
      '',
      'a'.repeat(5000),
      'aria-label aria-hidden role= contrast focus modal dialog arrow keys skip link table lang viewport meta refresh',
    ];
    for (const text of probes) {
      const p = await client.classify({ ticketKey: 'X', text });
      expect(p.abstentionCode, JSON.stringify(text.slice(0, 40))).not.toBe('refused');
    }
  });

  it('emits the same abstention namespace the model arm answers in', async () => {
    const p = await client.classify({ ticketKey: 'X', text: 'the toast is never announced; there is no aria-live region' });
    expect(p.abstainKey).toBe('abstain:no-key');
    expect(p.key).toBeNull();
    expect(p.abstained).toBe(true);
  });

  it('is deterministic — same text, same answer', async () => {
    const text = 'clicking the Save button opens the settings panel but focus does not move into the panel';
    const a = await client.classify({ ticketKey: 'X', text });
    const b = await client.classify({ ticketKey: 'X', text });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
