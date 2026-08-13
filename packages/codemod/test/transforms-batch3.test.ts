import { describe, it, expect } from 'vitest';
import { TRANSFORMS, type TransformResult } from '../src/transforms/index.js';
import { measureHouseStyle } from '../src/house-style.js';
import type { HouseStyle, Refusal, SourceFile } from '../src/types.js';
import { contrastRatio, parseColor } from '../src/html/color.js';

/**
 * Phase 4 batch 3 — the rest of the rules Gate 0 can decide.
 *
 * As in batch 2, `eval/phase4/verify-transforms.mjs` is the real proof: it runs
 * these against W3C ACT corpus markup and requires the shipped oracle to turn
 * FAIL into PASS. What lives here is what a browser check cannot see cheaply —
 * the refusal boundaries, and the cases where doing nothing is the correct
 * answer. For `wire-existing-label` that boundary IS the feature.
 */

const html = (body: string): SourceFile[] => [{ path: 'containers/app/page.html', text: body }];

function run(name: string, files: readonly SourceFile[], params: Record<string, string> = {}, style?: HouseStyle): TransformResult {
  const transform = TRANSFORMS[name];
  if (!transform) throw new Error(`no transform ${name}`);
  return transform({ files, params, houseStyle: style ?? measureHouseStyle(files) });
}
const ok = (r: TransformResult) => {
  if (!r.ok) throw new Error(`expected a patch, got ${r.kind}: ${r.reason}`);
  return r;
};
const refused = (r: TransformResult): Refusal => {
  if (r.ok) throw new Error(`expected a refusal, got changes: ${r.changes.join(' | ')}`);
  return r;
};
const after = (r: TransformResult): string => ok(r).edits[0]!.after;

describe('remove-meta-refresh', () => {
  it('removes a refresh that interrupts the reader', () => {
    const r = run('remove-meta-refresh', html('<head><meta http-equiv="refresh" content="30" /></head>'));
    expect(after(r)).toBe('<head></head>');
  });

  it('keeps a zero delay — that is a redirect, and it interrupts nobody', () => {
    const r = run('remove-meta-refresh', html('<meta http-equiv="refresh" content="0; URL=\'/next\'" />'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('keeps a delay beyond 20 hours, and removes one at exactly 20 hours', () => {
    // ACT passes a delay GREATER than 72000s. Exactly 72000 still fails, and an
    // inclusive comparison here would leave corpus case af2a6e7b… broken.
    expect(refused(run('remove-meta-refresh', html('<meta http-equiv="refresh" content="90000" />'))).kind).toBe('target-not-found');
    expect(after(run('remove-meta-refresh', html('<meta http-equiv="refresh" content="72000; /x" />')))).toBe('');
  });

  it('leaves a non-refresh meta alone', () => {
    const r = run('remove-meta-refresh', html('<meta http-equiv="content-type" content="30" />'));
    expect(refused(r).kind).toBe('target-not-found');
  });
});

describe('drop-broken-headers-attr', () => {
  const table = (rows: string) => html(`<table>${rows}</table>`);

  it('removes headers pointing at an id that does not exist', () => {
    const r = run('drop-broken-headers-attr', table('<tr><th id="a">A</th></tr><tr><td headers="typo">1</td></tr>'));
    expect(after(r)).toContain('<td>1</td>');
  });

  it('removes headers naming a cell in a different table', () => {
    const r = run('drop-broken-headers-attr', html('<table><tr><th id="a">A</th></tr></table><table><tr><td headers="a">1</td></tr></table>'));
    expect(after(r)).toContain('<td>1</td>');
  });

  it('removes a self-reference — a cell is not its own header', () => {
    const r = run('drop-broken-headers-attr', table('<tr><td id="x" headers="x">1</td></tr>'));
    expect(after(r)).toContain('<td id="x">1</td>');
  });

  it('removes headers pointing at a non-cell element', () => {
    const r = run('drop-broken-headers-attr', table('<tr><td><span id="h">A</span></td></tr><tr><td headers="h">1</td></tr>'));
    expect(after(r)).toContain('<td>1</td>');
  });

  it('keeps a headers attribute that resolves correctly', () => {
    const r = run('drop-broken-headers-attr', table('<tr><th id="a">A</th></tr><tr><td headers="a">1</td></tr>'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('never repairs a typo — the intended target is a guess', () => {
    const r = run('drop-broken-headers-attr', table('<tr><th id="headerOfColumn1">A</th></tr><tr><td headers="headOfColumn1">1</td></tr>'));
    // The td loses its broken headers; the th keeps its own id, which was never
    // the defect. Asserting the *string* is gone would fail on the th and would
    // have been a test that only passed by accident.
    expect(after(r)).toContain('<td>1</td>');
    expect(after(r)).not.toContain('headers=');
    expect(after(r)).toContain('<th id="headerOfColumn1">');
  });
});

describe('strip-aria-not-permitted', () => {
  it('removes an attribute the role does not support', () => {
    const r = run('strip-aria-not-permitted', html('<button aria-sort="">Sort</button>'));
    expect(after(r)).toBe('<button>Sort</button>');
  });

  it('removes a non-global attribute from an element with no role at all', () => {
    const r = run('strip-aria-not-permitted', html('<audio controls aria-orientation="horizontal"></audio>'));
    expect(after(r)).toBe('<audio controls></audio>');
  });

  it('KEEPS the same attribute where the role does support it', () => {
    // The destructive direction. aria-sort is legitimate on a column header,
    // and removing it there deletes the only announcement that a table is sorted.
    const r = run('strip-aria-not-permitted', html('<th role="columnheader" aria-sort="ascending">Year</th>'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('keeps global attributes on anything', () => {
    const r = run('strip-aria-not-permitted', html('<audio aria-label="clip" aria-hidden="true"></audio>'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('leaves an element alone when its role cannot be determined', () => {
    const r = run('strip-aria-not-permitted', html('<my-widget aria-sort="ascending">x</my-widget>'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('never removes an attribute the table has no entry for', () => {
    const r = run('strip-aria-not-permitted', html('<div aria-someday="1">x</div>'));
    expect(refused(r).kind).toBe('target-not-found');
  });
});

describe('restore-focus-indicator', () => {
  const css = (t: string): SourceFile[] => [{ path: 'app.css', text: t }];

  it('removes an outline suppression that gives nothing back', () => {
    const r = run('restore-focus-indicator', css('a:focus { outline: none; }'));
    expect(after(r)).not.toContain('outline');
  });

  it('sees through a CSS comment sharing the declaration segment', () => {
    // A comment carries no semicolon, so it lands in the same split segment as
    // the declaration after it. This made the ACT corpus case refuse.
    const r = run('restore-focus-indicator', css('a:focus {\n\t/* never do this */\n\toutline: none;\n}'));
    expect(after(r)).not.toContain('outline: none');
  });

  it('KEEPS a block that replaces the ring with another indicator', () => {
    const r = run('restore-focus-indicator', css('a:focus { outline: none; box-shadow: 0 0 0 3px #005fcc; }'));
    expect(refused(r).kind).toBe('target-not-found');
    expect(refused(r).evidence.join(' ')).toContain('satisfies 2.4.7');
  });

  it('never invents a replacement indicator', () => {
    const r = run('restore-focus-indicator', css('a:focus { outline: 0 }'));
    expect(after(r)).not.toMatch(/outline\s*:\s*\d+px/);
  });

  it('leaves a non-focus rule alone', () => {
    const r = run('restore-focus-indicator', css('a:hover { outline: none; }'));
    expect(refused(r).kind).toBe('target-not-found');
  });
});

describe('wire-existing-label', () => {
  it('promotes a wrapping label to aria-label on a custom-role widget', () => {
    const r = run('wire-existing-label', html('<label>first name <div role="textbox"></div></label>'));
    expect(after(r)).toContain('aria-label="first name"');
  });

  it('repairs a label[for] pointing at a non-labelable element', () => {
    const r = run('wire-existing-label', html('<label for="f">first name</label><div role="textbox" id="f"></div>'));
    expect(after(r)).toContain('aria-label="first name"');
  });

  it('leaves a correctly labelled control alone', () => {
    // Adding aria-label to a real <input> would OVERRIDE the visible label —
    // DMSMVR-4209 from the other direction.
    const r = run('wire-existing-label', html('<label for="f">first name</label><input id="f" />'));
    expect(refused(r).kind).toBe('signal-missing');
  });

  it('refuses when no label text exists — writing one is authoring', () => {
    expect(refused(run('wire-existing-label', html('<input disabled />'))).kind).toBe('signal-missing');
  });

  it('refuses when the label element is empty', () => {
    const r = run('wire-existing-label', html('<label for="f"></label><div role="textbox" id="f"></div>'));
    expect(refused(r).kind).toBe('signal-missing');
  });

  it('does not treat a nearby div as a label', () => {
    // Proximity is not association. Reading it as one is a guess that always
    // looks plausible in a diff.
    expect(refused(run('wire-existing-label', html('<div>last name</div><input />'))).kind).toBe('signal-missing');
  });

  it('does not reuse a widget\'s own content as its name', () => {
    // For a textbox, content is the VALUE. Promoting it would announce what the
    // user typed as the field's name.
    expect(refused(run('wire-existing-label', html('<div role="textbox">first name</div>'))).kind).toBe('signal-missing');
  });
});

describe('strengthen-text-contrast', () => {
  const at = (style: string) => html(`<p style="${style}">Some text</p>`);

  it('darkens text on a light background until it clears 4.5:1', () => {
    const r = run('strengthen-text-contrast', at('color: #AAA; background: white'));
    const m = /color:\s*(#[0-9a-f]{6})/i.exec(after(r));
    const fixed = parseColor(m![1]!)!;
    expect(contrastRatio(fixed, parseColor('#ffffff')!)).toBeGreaterThanOrEqual(4.5);
  });

  it('leaves text that already passes alone', () => {
    const r = run('strengthen-text-contrast', at('color: #333; background: #FFF'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('preserves hue rather than jumping to black', () => {
    const r = run('strengthen-text-contrast', at('color: #7a9cc6; background: #fff'));
    const m = /color:\s*(#[0-9a-f]{6})/i.exec(after(r))!;
    const c = parseColor(m[1]!)!;
    expect(c.b).toBeGreaterThan(c.r); // still blue
    expect(m[1]!.toLowerCase()).not.toBe('#000000');
  });

  it('refuses a gradient background — there is no single colour to measure', () => {
    const r = run('strengthen-text-contrast', at('color: #AAA; background: linear-gradient(to right, #FFF, #00F)'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('refuses an image background', () => {
    const r = run('strengthen-text-contrast', at("color: #555; background: black url('/x.jpg')"));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('refuses a partly transparent text colour', () => {
    const r = run('strengthen-text-contrast', at('color: rgba(0,0,0,.3); background: #FFF'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('refuses when opacity composites the whole element', () => {
    const r = run('strengthen-text-contrast', at('color: #000; background: #FFF; opacity: .3'));
    expect(refused(r).kind).toBe('target-not-found');
  });
});

describe('the colour maths', () => {
  it('matches the WCAG reference ratios', () => {
    expect(contrastRatio(parseColor('#000')!, parseColor('#fff')!)).toBeCloseTo(21, 5);
    expect(contrastRatio(parseColor('#fff')!, parseColor('#fff')!)).toBeCloseTo(1, 5);
    // 3.87, computed from the WCAG formula — the ACT corpus case 8edb5419…
    // fails 4.5:1 on exactly this pair.
    expect(contrastRatio(parseColor('#777')!, parseColor('#eee')!)).toBeCloseTo(3.86, 1);
  });

  it('returns null rather than guessing at an unparseable colour', () => {
    expect(parseColor('var(--brand)')).toBeNull();
    expect(parseColor('linear-gradient(red, blue)')).toBeNull();
    expect(parseColor('')).toBeNull();
  });
});

describe('the registry', () => {
  it('exposes all seventeen transforms', () => {
    expect(Object.keys(TRANSFORMS)).toHaveLength(17);
  });
});
