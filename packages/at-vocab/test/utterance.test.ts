/**
 * The worked examples from the reference document, round-tripped.
 *
 * Reference §3.2 and §3.4 print exact NVDA utterances for specific markup. They
 * are the only place in this whole model where a *complete predicted sentence*
 * is written down against a source citation, which makes them the closest thing
 * to ground truth this package has. They are asserted exactly, not
 * approximately: a moved string here means the projection no longer agrees with
 * the source-derived model, and that is a finding, never a test to relax.
 */
import { describe, expect, it } from 'vitest';
import {
  projectFocusUtterance,
  renderForEvidence,
  stateFromAria,
  type AxNodeFacts,
} from '../src/index.js';

/**
 * A node with everything absent. Tests fill in only what they are about, which
 * keeps each case readable and — more importantly — means a new required field
 * on `AxNodeFacts` breaks this helper once rather than every test silently
 * defaulting to whatever `undefined` renders as.
 */
function node(overrides: Partial<AxNodeFacts> & Pick<AxNodeFacts, 'role'>): AxNodeFacts {
  return {
    name: '',
    value: null,
    description: null,
    placeholder: null,
    keyShortcuts: null,
    errorMessage: null,
    roleDescription: null,
    current: null,
    level: null,
    posInSet: null,
    setSize: null,
    orientation: null,
    states: [],
    selectable: false,
    focusable: false,
    ...overrides,
  };
}

function nvdaSays(facts: AxNodeFacts): string {
  const p = projectFocusUtterance('nvda', facts);
  expect(p.complete, p.complete ? '' : `gaps: ${JSON.stringify(p.complete === false ? p.gaps : [])}`).toBe(true);
  return renderForEvidence(p);
}

describe('NVDA worked examples (reference §3.2)', () => {
  it('an empty, required, invalid search field speaks its placeholder in the value slot', () => {
    // §3.2, verbatim: `Search  edit  required  invalid entry  type query`
    const facts = node({
      role: 'textbox',
      name: 'Search',
      placeholder: 'type query',
      states: [
        { kind: 'required', value: true },
        { kind: 'invalid', value: true },
      ],
    });
    expect(nvdaSays(facts)).toBe('Search  edit  required  invalid entry  type query');
  });

  it('orders required before invalid entry regardless of the order they arrive in', () => {
    // The state order is a declared array, not map insertion order. If someone
    // alphabetises the table this stays green; if someone edits the array, it
    // goes red — which is the correct sensitivity.
    const reversed = node({
      role: 'textbox',
      name: 'Search',
      placeholder: 'type query',
      states: [
        { kind: 'invalid', value: true },
        { kind: 'required', value: true },
      ],
    });
    expect(nvdaSays(reversed)).toBe('Search  edit  required  invalid entry  type query');
  });

  it('a checked checkbox', () => {
    expect(
      nvdaSays(node({ role: 'checkbox', name: 'Subscribe', states: [{ kind: 'checked', value: true }] })),
    ).toBe('Subscribe  check box  checked');
  });

  it('an unchecked checkbox says "not checked", never just omits it', () => {
    expect(
      nvdaSays(node({ role: 'checkbox', name: 'Subscribe', states: [{ kind: 'checked', value: false }] })),
    ).toBe('Subscribe  check box  not checked');
  });
});

describe('NVDA worked examples (reference §3.4)', () => {
  it('a pressed toggle button', () => {
    expect(
      nvdaSays(node({ role: 'togglebutton', name: 'Mute', states: [{ kind: 'pressed', value: true }] })),
    ).toBe('Mute  toggle button  pressed');
  });

  it('a switch announces on/off, never checked/not checked', () => {
    const on = node({ role: 'switch', name: 'Notifications', states: [{ kind: 'checked', value: true }] });
    const off = node({ role: 'switch', name: 'Notifications', states: [{ kind: 'checked', value: false }] });
    expect(nvdaSays(on)).toBe('Notifications  switch  on');
    expect(nvdaSays(off)).toBe('Notifications  switch  off');
    expect(nvdaSays(on)).not.toContain('checked');
    expect(nvdaSays(off)).not.toContain('checked');
  });
});

describe('NVDA state filtering (reference §4.3)', () => {
  it('drops the role word for a named list item — silentRolesOnFocus', () => {
    // This is why arrowing a list does not say "list item" on every item, and
    // why a ticket demanding that it should is describing NVDA's design.
    expect(nvdaSays(node({ role: 'listitem', name: 'Inbox' }))).toBe('Inbox');
  });

  it('keeps the role word for an UNNAMED list item — the suppression is conditional', () => {
    expect(nvdaSays(node({ role: 'listitem' }))).toBe('list item');
  });

  it('suppresses `clickable` on a link but keeps it on plain text', () => {
    const link = node({ role: 'link', name: 'Docs', states: [{ kind: 'clickable', value: true }] });
    const text = node({ role: 'paragraph', name: 'Docs', states: [{ kind: 'clickable', value: true }] });
    expect(nvdaSays(link)).not.toContain('clickable');
    expect(nvdaSays(text)).toContain('clickable');
  });

  it('never says `not checked` on a role that cannot be checked', () => {
    const button = node({ role: 'button', name: 'Save', states: [{ kind: 'checked', value: false }] });
    expect(nvdaSays(button)).toBe('Save  button');
  });

  it('speaks `not selected` only while a multi-selection exists', () => {
    const alone = node({ role: 'option', name: 'Blue', states: [{ kind: 'selected', value: false }] });
    const multi = node({
      role: 'option',
      name: 'Blue',
      states: [{ kind: 'selected', value: false }],
      selectable: true,
      focusable: true,
    });
    expect(nvdaSays(alone)).not.toContain('not selected');
    expect(nvdaSays(multi)).toContain('not selected');
  });

  it('suppresses the value on roles in silentValuesForRoles', () => {
    const link = node({ role: 'link', name: 'Docs', value: 'https://example.test' });
    expect(nvdaSays(link)).toBe('Docs  link');
  });

  it('drops `read only` everywhere except edit fields and checkboxes', () => {
    expect(nvdaSays(node({ role: 'paragraph', name: 'x', states: [{ kind: 'readonly', value: true }] }))).not.toContain(
      'read only',
    );
    expect(nvdaSays(node({ role: 'textbox', name: 'x', states: [{ kind: 'readonly', value: true }] }))).toContain(
      'read only',
    );
  });

  it('drops haspopup on a combo box, where it is implied', () => {
    const combo = node({ role: 'combobox', name: 'Country', states: [{ kind: 'haspopup', value: 'listbox' }] });
    expect(nvdaSays(combo)).not.toContain('opens list');
  });
});

describe('aria-roledescription replaces the role word entirely', () => {
  it('for NVDA', () => {
    expect(nvdaSays(node({ role: 'button', name: 'Play', roleDescription: 'media control' }))).toBe(
      'Play  media control',
    );
  });
});

describe('aria-current', () => {
  it('maps known tokens and falls back to `current` for unknown ones', () => {
    expect(nvdaSays(node({ role: 'link', name: 'Home', current: 'page' }))).toBe('Home  link  current page');
    // A fallback documented in the source is a KNOWN outcome, not a gap — the
    // projection must stay complete here.
    expect(nvdaSays(node({ role: 'link', name: 'Home', current: 'nonsense' }))).toBe('Home  link  current');
  });
});

describe('JAWS ordering (reference §7.2)', () => {
  it('is always name → role → state, with the tutor hint last', () => {
    const p = projectFocusUtterance(
      'jaws',
      node({ role: 'checkbox', name: 'Subscribe', states: [{ kind: 'checked', value: true }] }),
    );
    expect(p.complete).toBe(true);
    expect(p.items.map((i) => i.slot)).toEqual(['name', 'role', 'state', 'tutor']);
    expect(p.items.map((i) => i.text)).toEqual([
      'Subscribe',
      'check box',
      'checked',
      'To check press Spacebar.',
    ]);
  });

  it('says `blank` for an empty edit where NVDA says only the placeholder', () => {
    const facts = node({ role: 'textbox', name: 'Search', placeholder: 'type query' });
    const jaws = projectFocusUtterance('jaws', facts);
    const nvda = projectFocusUtterance('nvda', facts);
    expect(jaws.items.map((i) => i.text)).toContain('blank');
    expect(nvda.items.map((i) => i.text)).not.toContain('blank');
  });

  it('folds the heading level into one phrase where NVDA emits two items', () => {
    const facts = node({ role: 'heading', name: 'Intro', level: 2 });
    const jaws = projectFocusUtterance('jaws', facts);
    const nvda = projectFocusUtterance('nvda', facts);
    expect(jaws.items.map((i) => i.text)).toEqual(['Intro', 'heading level 2']);
    expect(nvda.items.map((i) => i.text)).toEqual(['Intro', 'heading', 'level 2']);
  });

  it('has no role-word suppression — a named list item still says its role', () => {
    const p = projectFocusUtterance('jaws', node({ role: 'listitem', name: 'Inbox' }));
    expect(p.items.map((i) => i.text)).toEqual(['Inbox', 'list item']);
  });
});

describe('VoiceOver worked fixture F1 (reference §11.7)', () => {
  it('produces the words the reference predicts — as a set, with no claimed order', () => {
    // The reference's own prediction: words `Search` `text field` `required`
    // `invalid data` plus the interaction hint, explicitly marked "order:
    // calibrate". The same markup NVDA renders as
    // `Search  edit  required  invalid entry  type query` — every content word
    // different except the name.
    const facts = node({
      role: 'textbox',
      name: 'Search',
      placeholder: 'type query',
      states: [
        { kind: 'required', value: true },
        { kind: 'invalid', value: true },
      ],
    });
    const p = projectFocusUtterance('voiceover', facts);
    expect(p.complete).toBe(true);
    expect(p.ordering.level).toBe('calibrate');

    const words = p.items.map((i) => i.text);
    expect(words).toContain('Search');
    expect(words).toContain('text field');
    expect(words).toContain('required');
    expect(words).toContain('invalid data');
    expect(words.join(' ')).toContain('To enter text in this field, type.');

    // And none of the Windows readers' words for the same properties.
    expect(words).not.toContain('edit');
    expect(words).not.toContain('invalid entry');
  });

  it('renders as a set, never a sentence', () => {
    const p = projectFocusUtterance('voiceover', node({ role: 'button', name: 'Save' }));
    expect(renderForEvidence(p)).toMatch(/^\{ .* \} \(order not calibrated\)$/);
  });
});

describe('the error message is spoken last, and only when the element is invalid', () => {
  it('speaks it when aria-invalid is set', () => {
    const facts = node({
      role: 'textbox',
      name: 'Email',
      value: 'nope',
      errorMessage: 'Enter a valid email address',
      states: [{ kind: 'invalid', value: true }],
    });
    expect(nvdaSays(facts).endsWith('Enter a valid email address')).toBe(true);
  });

  it('withholds it when the element is not invalid', () => {
    const facts = node({
      role: 'textbox',
      name: 'Email',
      value: 'nope',
      errorMessage: 'Enter a valid email address',
    });
    expect(nvdaSays(facts)).not.toContain('Enter a valid email address');
  });
});

describe('stateFromAria is fail-closed', () => {
  it('returns Unknown for an unmodelled attribute rather than dropping it', () => {
    const r = stateFromAria('aria-flowto', 'x');
    expect(r.known).toBe(false);
  });

  it('returns Unknown for an out-of-vocabulary value', () => {
    const r = stateFromAria('aria-checked', 'sort-of');
    expect(r.known).toBe(false);
    if (!r.known) expect(r.query).toBe('aria-checked="sort-of"');
  });

  it('accepts the tri-state values', () => {
    for (const v of ['true', 'false', 'mixed']) {
      expect(stateFromAria('aria-checked', v).known).toBe(true);
    }
  });
});

describe('an unknown role makes the projection incomplete, never a confident sentence', () => {
  it('reports the gap and does not invent a role word', () => {
    const p = projectFocusUtterance('nvda', node({ role: 'wombat', name: 'Thing' }));
    expect(p.complete).toBe(false);
    if (!p.complete) {
      expect(p.gaps.map((g) => g.query)).toContain('role=wombat');
    }
    // The partial items are still there — but a caller cannot read them as a
    // full prediction without narrowing `complete` first, which is the point of
    // the discriminated union.
    expect(p.items.map((i) => i.text)).toEqual(['Thing']);
  });
});
