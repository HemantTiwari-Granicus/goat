import { describe, it, expect } from 'vitest';
import { TRANSFORMS, type TransformResult } from '../src/transforms/index.js';
import { measureHouseStyle } from '../src/house-style.js';
import type { HouseStyle, Refusal, SourceFile } from '../src/types.js';

/**
 * Every transform, attacked in three directions.
 *
 *   1. **applies** — the reported defect is fixed, and the output says exactly
 *      what changed
 *   2. **refuses** — the case RESULTS.md says must escalate, escalates, with the
 *      refusal kind that names why
 *   3. **does not report a change it did not make** — the direction a
 *      false-PASS gate never asks about. Round 6: appending an attribute that is
 *      already there emits a duplicate the parser discards, and the change log
 *      claims it anyway. That shipped once (DMSMVR-4196).
 *
 * The third is the one worth the effort. A transform that refuses too much costs
 * an escalation; a transform that reports a change it did not make costs the
 * trust the whole pipeline runs on, and every gate downstream is green while it
 * does it.
 */

const html = (body: string): SourceFile[] => [{ path: 'containers/app/page.html', text: body }];

function run(name: string, files: readonly SourceFile[], params: Record<string, string>, style?: HouseStyle): TransformResult {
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
const after = (r: TransformResult, path = 'containers/app/page.html'): string => {
  const edit = ok(r).edits.find((e) => e.path === path);
  if (!edit) throw new Error(`no edit for ${path}`);
  return edit.after;
};

// ---------------------------------------------------------------------------
describe('name-card-icon-buttons (DMSMVR-4569)', () => {
  const cards = html(`<section id="s">
  <div class="card" data-card="Notes" data-adds="Note"><h2>Notes</h2>
    <button class="add" data-icon="Add"><svg></svg></button></div>
  <div class="card" data-card="Approvals" data-adds="Activity"><h2>Approvals</h2>
    <button class="add" data-icon="Add"><svg></svg></button></div>
</section>`);

  it('applies: names each button from what it CREATES, not from the card heading', () => {
    const out = after(run('name-card-icon-buttons', cards, { section: 's' }));
    expect(out).toContain('aria-label="Add Note"');
    // The near-miss, pinned. The "Approvals" card's "+" adds an Activity. The
    // first version singularised the heading — right three times of four, and
    // every gate passed the fourth, because `namePattern: '.+'` verifies that a
    // name exists and never that it describes the control.
    expect(out).toContain('aria-label="Add Activity"');
    expect(out).not.toContain('Add Approval');
  });

  it('refuses the WHOLE ticket when one card has no "creates" signal, rather than naming the rest', () => {
    const partial = html(`<section id="s">
  <div class="card" data-card="Notes" data-adds="Note"><button class="add" data-icon="Add"><svg></svg></button></div>
  <div class="card" data-card="Approvals"><h2>Approvals</h2><button class="add" data-icon="Add"><svg></svg></button></div>
</section>`);
    const r = refused(run('name-card-icon-buttons', partial, { section: 's' }));
    expect(r.kind).toBe('signal-missing');
    expect(r.reason).toContain('Approvals');
    // The refusal names the trap explicitly, because the next person to read
    // this will be tempted by exactly the heuristic that was removed.
    expect(r.reason).toContain('"Approvals" card adds an Activity');
    // And the ticket escalates WHOLE — the Notes button, which is resolvable,
    // is not named either. A partial fix FAILs anyway and buys nothing.
    expect(r).not.toHaveProperty('edits');
  });

  it('does not report a change it did not make: a button that already has a name is skipped, not claimed', () => {
    const named = html(`<section id="s">
  <div class="card" data-card="Notes" data-adds="Note">
    <button class="add" data-icon="Add" aria-label="Existing"><svg></svg></button></div>
</section>`);
    const r = refused(run('name-card-icon-buttons', named, { section: 's' }));
    expect(r.kind).toBe('target-not-found');
    expect(r.evidence.join(' ')).toContain('already carries a name');
  });

  it('does not report a change it did not make: a duplicate <section id> is ambiguous, not "the first one"', () => {
    const twice = html(`<section id="s"><div class="card" data-card="A" data-adds="Note">
  <button class="add" data-icon="Add"><svg></svg></button></div></section>
<section id="s"><div class="card" data-card="B" data-adds="Note">
  <button class="add" data-icon="Add"><svg></svg></button></div></section>`);
    expect(refused(run('name-card-icon-buttons', twice, { section: 's' })).kind).toBe('ambiguous-target');
  });

  it('a card with no "+" button is out of scope, and a card between two others does not lend its noun', () => {
    // The measured bug: one lazy regex from the card tag to the button walked
    // past intervening cards, so a read-only card made the NEXT card's button
    // inherit the wrong noun — shipping "Add Task" on a button that adds an
    // Activity, with the change log naming a card that has no button at all.
    const mixed = html(`<section id="s">
  <div class="card" data-card="ReadOnly" data-adds="Nothing"><h2>ReadOnly</h2></div>
  <div class="card" data-card="Activities" data-adds="Activity"><button class="add" data-icon="Add"><svg></svg></button></div>
</section>`);
    const r = ok(run('name-card-icon-buttons', mixed, { section: 's' }));
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0]).toContain('Activities');
    expect(after(r)).toContain('aria-label="Add Activity"');
    expect(after(r)).not.toContain('Add Nothing');
  });

  it('does not report a change it did not make: a visually-hidden child cannot go in a self-closing tag', () => {
    // Inserting after `/>` produces a SIBLING, which names nothing and reads as
    // a fix in the change log — the same class as the discarded duplicate
    // attribute, arriving through the emission form instead of the name.
    const style = measureHouseStyle([{ path: 'a.tsx', text: '<VisuallyHidden>x</VisuallyHidden>' }]);
    const selfClosing = html(`<section id="s"><div class="card" data-card="Notes" data-adds="Note">
  <button class="add" data-icon="Add" /></div></section>`);
    const r = refused(run('name-card-icon-buttons', selfClosing, { section: 's' }, style));
    expect(r.kind).toBe('attribute-conflict');
    expect(r.reason).toContain('self-closing');
  });

  it('follows house style: emits a visually-hidden child where that is the majority idiom', () => {
    const style = measureHouseStyle([
      { path: 'a.tsx', text: '<VisuallyHidden>x</VisuallyHidden><VisuallyHidden>y</VisuallyHidden>' },
    ]);
    expect(style.mechanism).toBe('visually-hidden');
    const out = after(run('name-card-icon-buttons', cards, { section: 's' }, style));
    expect(out).toContain('<VisuallyHidden>Add Note</VisuallyHidden>');
    expect(out).not.toContain('aria-label=');
  });
});

// ---------------------------------------------------------------------------
describe('name-toolbar-actions (DMSMVR-4913)', () => {
  const toolbar = html(`<section id="t"><div class="toolbar">
  <button class="action" data-action="Edit">Edit</button>
  <button class="action" data-action="Restore"><svg></svg></button>
</div></section>`);

  it('applies: names the icon-only button', () => {
    const r = ok(run('name-toolbar-actions', toolbar, { section: 't' }));
    expect(r.changes).toHaveLength(1);
    expect(after(r)).toContain('data-action="Restore" aria-label="Restore"');
  });

  it('does not report a change it did not make: a button with visible text is left alone', () => {
    // Adding aria-label to a control that has visible text OVERRIDES that text.
    // That is DMSMVR-4209 arriving from the other direction: a name that is not
    // what is on screen, announced instead of the real label.
    expect(after(run('name-toolbar-actions', toolbar, { section: 't' }))).toContain(
      '<button class="action" data-action="Edit">Edit</button>',
    );
  });

  it('refuses when an icon-only button carries no derivable action name', () => {
    const nameless = html(`<section id="t"><div class="toolbar">
  <button class="action"><svg></svg></button>
</div></section>`);
    const r = refused(run('name-toolbar-actions', nameless, { section: 't' }));
    expect(r.kind).toBe('signal-missing');
  });

  it('refuses when there is nothing to name, rather than emitting an empty patch', () => {
    const done = html(`<section id="t"><button class="action" data-action="Restore" aria-label="Restore"><svg></svg></button></section>`);
    expect(refused(run('name-toolbar-actions', done, { section: 't' })).kind).toBe('target-not-found');
  });
});

// ---------------------------------------------------------------------------
describe('strip-generic-aria-label (DMSMVR-4209)', () => {
  const wrappers = html(`<section id="w"><div class="nutshell">
  <div aria-label="record-title">Quarterly Review</div>
  <div role="status" aria-label="live region">x</div>
</div></section>`);

  it('applies: removes the label from the roleless wrapper and records it as an attribute change', () => {
    const r = ok(run('strip-generic-aria-label', wrappers, { section: 'w' }));
    expect(after(r)).toContain('<div>Quarterly Review</div>');
    expect(r.attributeChanges).toEqual([
      expect.objectContaining({ op: 'remove', name: 'aria-label', value: 'record-title' }),
    ]);
  });

  it('does not touch an element that has a role — the name may be the only one the widget has', () => {
    expect(after(run('strip-generic-aria-label', wrappers, { section: 'w' }))).toContain(
      '<div role="status" aria-label="live region">',
    );
  });

  it('refuses rather than reporting a no-op when nothing carries aria-label', () => {
    const clean = html(`<section id="w"><div>plain</div></section>`);
    expect(refused(run('strip-generic-aria-label', clean, { section: 'w' })).kind).toBe('target-not-found');
  });

  it('stays inside its section — the measured out-of-scope rewrite', () => {
    // A whole-file regex once removed an aria-label from a <span> in an
    // unrelated ticket's section, and every gate stayed green because the
    // oracle only inspects the subtree the assertions name.
    const two = html(`<section id="w"><div aria-label="mine">a</div></section>
<section id="other"><div aria-label="not-mine">b</div></section>`);
    const out = after(run('strip-generic-aria-label', two, { section: 'w' }));
    expect(out).toContain('aria-label="not-mine"');
    expect(out).not.toContain('aria-label="mine"');
  });
});

// ---------------------------------------------------------------------------
describe('insert-skip-link (DMSMVR-4196)', () => {
  const page = html(`<nav id="nav"><a href="#a">A</a></nav>
<div id="main" class="region"><p>content</p></div>`);

  it('applies: link before the nav, target after it, focusable with role=main', () => {
    const out = after(run('insert-skip-link', page, { nav: 'nav', main: 'main' }));
    expect(out.indexOf('class="skip"')).toBeLessThan(out.indexOf('<nav id="nav">'));
    expect(out).toContain('role="main"');
    expect(out).toContain('tabindex="-1"');
  });

  it('REFUSES when the target already carries role or tabindex — the duplicate the parser discards', () => {
    // Appending emits `role="region" ... role="main"`, the parser keeps the
    // FIRST, and the transform reports the element was made focusable with
    // role=main. That is how DMSMVR-4196 shipped a false-PASS the first time.
    const taken = html(`<nav id="nav"><a href="#a">A</a></nav><div id="main" role="region" tabindex="0"></div>`);
    const r = refused(run('insert-skip-link', taken, { nav: 'nav', main: 'main' }));
    expect(r.kind).toBe('attribute-conflict');
    // The reason now names the CONFLICTING values and what they would have to
    // become, because "already carries role" was true of the idempotent case
    // too and could not distinguish them.
    expect(r.reason).toContain('role="region" (would need "main")');
    expect(r.reason).toContain('tabindex="0" (would need "-1")');
  });

  it('PROCEEDS when the target already carries exactly what it would set — idempotence is not conflict', () => {
    // Measured against real Apex: `<StyledMainContent id="main-content"
    // tabIndex={-1} role="main">` is already the transform's end state, so the
    // only thing missing is the link. Refusing there declined a ticket the
    // transform can fully and safely solve.
    const ready = html(`<nav id="nav"><a href="#a">A</a></nav><div id="main" role="main" tabindex="-1"></div>`);
    const r = ok(run('insert-skip-link', ready, { nav: 'nav', main: 'main' }));
    expect(r.edits).toHaveLength(1);
    expect(r.edits[0]!.after).toContain('href="#main"');
    // It must NOT claim an attribute edit it did not make — that is the
    // report-a-change-it-did-not-make class this repo has shipped once already.
    expect(r.attributeChanges).toHaveLength(0);
    expect(r.changes.join(' ')).toContain('already focusable');
  });

  it('emits className, not class, when patching JSX', () => {
    // `class` in a .tsx file is dropped by React, so the skip link renders
    // unstyled — permanently visible instead of visible-on-focus. No gate can
    // see it: same name, same role, same focus behaviour.
    const jsx = [{ path: 'src/App.tsx', text: `<div className="wrap"><div className="headerContainer">h</div><div id="main">m</div></div>` }];
    const r = ok(run('insert-skip-link', jsx, { nav: 'headerContainer', main: 'main' }));
    const after = r.edits.map((e) => e.after).join('');
    expect(after).toContain('className="');
    expect(after).not.toMatch(/<a[^>]*\sclass=/);
  });

  it('REFUSES when the skip target contains the nav — the wrapper-div bug that shipped', () => {
    const wrapper = html(`<div id="main"><nav id="nav"><a href="#a">A</a></nav><p>content</p></div>`);
    const r = refused(run('insert-skip-link', wrapper, { nav: 'nav', main: 'main' }));
    expect(r.kind).toBe('target-not-found');
    expect(r.reason).toContain('CONTAINS');
  });

  it('refuses when a bypass link already exists rather than adding a second one', () => {
    const already = html(`<a href="#main">Skip</a><nav id="nav"></nav><div id="main"></div>`);
    expect(refused(run('insert-skip-link', already, { nav: 'nav', main: 'main' })).kind).toBe('existing-behaviour');
  });

  it('does not match data-id as id', () => {
    const decoy = html(`<nav id="nav"></nav><div data-id="main">not it</div>`);
    expect(refused(run('insert-skip-link', decoy, { nav: 'nav', main: 'main' })).kind).toBe('target-not-found');
  });

  it('spans two files when the nav and the target live apart, and says the containment check could not run', () => {
    const split: SourceFile[] = [
      { path: 'containers/app/nav.html', text: '<nav id="nav"><a href="#a">A</a></nav>' },
      { path: 'containers/app/main.html', text: '<div id="main"><p>content</p></div>' },
    ];
    const r = ok(run('insert-skip-link', split, { nav: 'nav', main: 'main' }));
    expect(r.edits.map((e) => e.path).sort()).toEqual(['containers/app/main.html', 'containers/app/nav.html']);
    expect(r.notes.join(' ')).toContain('could not be checked structurally');
  });
});

// ---------------------------------------------------------------------------
describe('apply-roving-tabindex (DMSMVR-5055, -5110 — and the refusal, -5192)', () => {
  const composite = html(`<ul id="list"><li><a href="#1">one</a></li><li><a href="#2">two</a></li></ul>
<script>console.log('unrelated');</script>`);

  it('applies: injects the APG recipe with the boundary held', () => {
    const out = after(run('apply-roving-tabindex', composite, { composite: 'list' }));
    expect(out).toContain('wcag-bot:roving-tabindex list');
    expect(out).toContain("if (next >= items.length || next < 0) return;");
  });

  it('REFUSES when the composite already binds keydown — a second listener cannot undo the first', () => {
    // The load-bearing refusal. Injecting alongside DMSMVR-5192's leaky handler
    // left focus escaping exactly as before while the transform reported
    // success. That shipped.
    const leaky = html(`<ul id="list"><li><a href="#1">one</a></li></ul>
<script>
  const root = document.getElementById('list');
  root.addEventListener('keydown', (e) => { /* leaks past the last item */ });
</script>`);
    const r = refused(run('apply-roving-tabindex', leaky, { composite: 'list' }));
    expect(r.kind).toBe('existing-behaviour');
    expect(r.evidence.join(' ')).toContain('keydown');
  });

  it('REFUSES when the keydown binding is in a DIFFERENT file from the markup', () => {
    // The generalisation the file layer forces: in a repo the handler and the
    // markup are routinely apart, and a same-string guard would find nothing
    // and inject happily next to the bug.
    const split: SourceFile[] = [
      { path: 'containers/app/nav.html', text: '<ul id="list"><li><a href="#1">one</a></li></ul><script></script>' },
      { path: 'containers/app/nav.js', text: "document.getElementById('list').addEventListener('keydown', onKey);" },
    ];
    expect(refused(run('apply-roving-tabindex', split, { composite: 'list' })).kind).toBe('existing-behaviour');
  });

  it('detects a querySelector binding too, not just getElementById', () => {
    const qs = html(`<ul id="list"><li><a href="#1">a</a></li></ul>
<script>const el = document.querySelector('#list'); el.addEventListener("keydown", f);</script>`);
    expect(refused(run('apply-roving-tabindex', qs, { composite: 'list' })).kind).toBe('existing-behaviour');
  });

  it('does NOT refuse because an unrelated element nearby binds keydown', () => {
    // Round 6: the guard used a 400-character window over the whole file and
    // refused a composite that binds nothing, because an unrelated
    // `getElementById` sat next to it. A whole-file regex is not a scope.
    const neighbour = html(`<ul id="list"><li><a href="#1">a</a></li></ul><div id="other"></div>
<script>
  var a = document.getElementById('list');
  var b = document.getElementById('other');
  b.addEventListener('keydown', f);
</script>`);
    expect(ok(run('apply-roving-tabindex', neighbour, { composite: 'list' })).changes).toHaveLength(1);
  });

  it('does not report a change it did not make: refuses to inject the same recipe twice', () => {
    const once = after(run('apply-roving-tabindex', composite, { composite: 'list' }));
    const twice = run('apply-roving-tabindex', [{ path: 'containers/app/page.html', text: once }], { composite: 'list' });
    expect(refused(twice).kind).toBe('no-change');
  });

  it('refuses when the composite element does not exist at all', () => {
    expect(refused(run('apply-roving-tabindex', composite, { composite: 'nope' })).kind).toBe('target-not-found');
  });

  it('refuses when the same id exists in two files — ambiguity is an escalation, not a ranking problem', () => {
    const dupes: SourceFile[] = [
      { path: 'containers/a.html', text: '<ul id="list"></ul><script></script>' },
      { path: 'containers/b.html', text: '<ul id="list"></ul><script></script>' },
    ];
    expect(refused(run('apply-roving-tabindex', dupes, { composite: 'list' })).kind).toBe('ambiguous-target');
  });

  it('refuses when there is no <script> to inject into — a bundled app needs authoring, not a recipe', () => {
    const bundled = html(`<ul id="list"><li><a href="#1">a</a></li></ul>`);
    expect(refused(run('apply-roving-tabindex', bundled, { composite: 'list' })).kind).toBe('target-not-found');
  });
});

// ---------------------------------------------------------------------------
describe('focus-region-on-open (DMSMVR-4195)', () => {
  const overlay = html(`<button id="go">Search</button><div id="overlay" class="hidden"><a href="#r">r</a></div>
<script></script>`);

  it('applies: injects the delegated focus-on-open recipe', () => {
    const out = after(run('focus-region-on-open', overlay, { trigger: 'go', region: 'overlay' }));
    expect(out).toContain('wcag-bot:focus-region-on-open overlay');
    expect(out).toContain('requestAnimationFrame');
  });

  it('does not report a change it did not make: refuses when the trigger id does not exist', () => {
    // The fixture version injected without checking, so a stale id produced a
    // listener that could never fire, a clean patch, and a reported success —
    // a ticket "fixed" by adding dead code.
    expect(refused(run('focus-region-on-open', overlay, { trigger: 'missing', region: 'overlay' })).kind).toBe(
      'target-not-found',
    );
  });

  it('does not report a change it did not make: refuses to inject the same recipe twice', () => {
    const once = after(run('focus-region-on-open', overlay, { trigger: 'go', region: 'overlay' }));
    const twice = run('focus-region-on-open', [{ path: 'containers/app/page.html', text: once }], {
      trigger: 'go',
      region: 'overlay',
    });
    expect(refused(twice).kind).toBe('no-change');
  });

  it('refuses a missing param rather than defaulting to the spec target', () => {
    const r = refused(run('focus-region-on-open', overlay, { region: 'overlay' }));
    expect(r.kind).toBe('missing-param');
    expect(r.reason).toContain('trigger');
  });
});
