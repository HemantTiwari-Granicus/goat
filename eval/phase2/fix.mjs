/**
 * The fixer — deterministic transforms only, no model.
 *
 * Two rules decide what belongs here, and they are the ones that let a fix ship
 * before G5 exists (ARCHITECTURE / ROADMAP §4):
 *
 *  1. **A transform applies a known pattern; it does not author logic.** Adding
 *     an accessible name, deleting an attribute, and injecting the APG
 *     roving-tabindex recipe are all bounded rewrites with a single correct
 *     shape. Writing bespoke overlay state management is not.
 *  2. **If the transform cannot derive its inputs deterministically, it
 *     refuses.** A refusal costs an escalation. A guessed accessible name is a
 *     confident lie that passes every gate — `namePattern: '.+'` is satisfied by
 *     "button".
 *
 * Each transform returns `{ ok: true, html, changes }` or `{ ok: false, reason }`.
 */

/**
 * Standard APG roving-tabindex recipe. Boundary-holding by construction.
 *
 * Delegated from `document` and re-reading its items on every keypress, rather
 * than binding to the composite at parse time. The parse-time version bound
 * nothing at all when the composite is rendered later — which is every React
 * app, i.e. the actual target. It would have silently no-opped in Apex while
 * passing against a static fixture: a transform that appears to work and does
 * nothing is worse than one that refuses.
 */
const ROVING_RECIPE = (compositeId) => `
  (function () {
    var ID = ${JSON.stringify(compositeId)};
    var ITEMS = 'a, button, [role="option"]';
    var itemsOf = function (root) { return Array.prototype.slice.call(root.querySelectorAll(ITEMS)); };

    // Keep exactly one tab stop as items come and go.
    var seed = function () {
      var root = document.getElementById(ID);
      if (!root) return;
      var items = itemsOf(root);
      if (!items.length) return;
      if (items.some(function (el) { return el.getAttribute('tabindex') === '0'; })) return;
      items.forEach(function (el, i) { el.setAttribute('tabindex', i === 0 ? '0' : '-1'); });
    };
    seed();
    if (typeof MutationObserver === 'function') {
      new MutationObserver(seed).observe(document.documentElement, { childList: true, subtree: true });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      var root = document.getElementById(ID);
      if (!root || !root.contains(document.activeElement)) return;
      var items = itemsOf(root);
      var i = items.indexOf(document.activeElement);
      if (i < 0) return;
      var next = e.key === 'ArrowDown' ? i + 1 : i - 1;
      e.preventDefault();
      // The boundary holds. This is the line the hand-written version in
      // DMSMVR-5110 got wrong, which shipped as the DMSMVR-5192 regression.
      if (next >= items.length || next < 0) return;
      items.forEach(function (el) { el.setAttribute('tabindex', '-1'); });
      items[next].setAttribute('tabindex', '0');
      items[next].focus();
    });
  })();`;

/**
 * Standard "opening a region moves focus into it" recipe.
 * Delegated for the same reason as ROVING_RECIPE: the trigger may not exist
 * when this script runs.
 */
const FOCUS_ON_OPEN_RECIPE = (triggerId, regionId) => `
  (function () {
    var TRIGGER = ${JSON.stringify(triggerId)};
    var REGION = ${JSON.stringify(regionId)};
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('#' + TRIGGER) : null;
      if (!t) return;
      // Wait for the app's own handler to REVEAL the region, not merely for
      // the next task. setTimeout(0) fired before an async reveal, and
      // focusing inside a display:none container is a silent no-op — the
      // transform reported success and changed nothing.
      var deadline = Date.now() + 1000;
      var attempt = function () {
        var region = document.getElementById(REGION);
        var visible = region && region.getClientRects().length > 0;
        if (!visible) {
          if (Date.now() < deadline) requestAnimationFrame(attempt);
          return;
        }
        var first = region.querySelector('a, button, input, [tabindex]');
        if (first) first.focus();
      };
      requestAnimationFrame(attempt);
    });
  })();`;

/**
 * Restrict a whole-file rewrite to one `<section id="...">`.
 *
 * Measured bug: `strip-generic-aria-label` ran over the entire file and removed
 * an `aria-label` from a `<span>` in an unrelated ticket's section. The oracle
 * still PASSed — the 4209 assertion only inspects `#t4209` — so nothing in the
 * verdict path could see it. **G5 is the gate that catches an out-of-scope
 * change, and G5 is blocked**, which means a fixer with a loose regex has no
 * backstop at all today.
 *
 * Transforms that take explicit element ids (roving tabindex, focus-on-open,
 * skip link) are already scoped by construction. The pattern-matching ones are
 * not, and must be.
 */
function withinSection(html, sectionId, rewrite) {
  const needle = `<section id="${sectionId}">`;
  const open = html.indexOf(needle);
  if (open < 0) return { ok: false, reason: `no <section id="${sectionId}">` };

  // A duplicate id means the window is ambiguous. The old code silently took
  // the first, rewrote it, and reported success while the second instance kept
  // the defect — a partial fix presented as a complete one.
  if (html.indexOf(needle, open + 1) >= 0) {
    return {
      ok: false,
      reason: `<section id="${sectionId}"> appears more than once, so the rewrite window is ambiguous`,
    };
  }

  // Find the MATCHING close, counting nested <section> tags.
  //
  // `indexOf('</section>')` returned the first close tag, which a nested
  // section terminates early. Everything after it was never scanned: cards
  // went unseen, so they never reached `unresolved`, and the transform's own
  // escalation guard was silently disabled — it shipped a partial fix and
  // called it success. Nested <section> is legal HTML5 and routine in card
  // markup. An unclosed section had the mirror problem: the window ran on to a
  // SIBLING's close tag and rewrote the neighbour.
  const TAG = /<section\b[^>]*>|<\/section>/g;
  TAG.lastIndex = open;
  let depth = 0;
  let close = -1;
  for (let m = TAG.exec(html); m; m = TAG.exec(html)) {
    if (m[0].startsWith('</')) {
      depth--;
      if (depth === 0) {
        close = m.index;
        break;
      }
    } else {
      depth++;
    }
  }
  if (close < 0) {
    return { ok: false, reason: `<section id="${sectionId}"> is not closed` };
  }

  const head = html.slice(0, open);
  const body = html.slice(open, close);
  const tail = html.slice(close);
  const result = rewrite(body);
  if (!result.ok) return result;
  return { ok: true, html: head + result.body + tail, changes: result.changes };
}

/** Element ids reach RegExp by concatenation; a literal `.` in an id is legal HTML. */
const rx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const INJECT_AT = '</script>';

function inject(html, code) {
  const at = html.lastIndexOf(INJECT_AT);
  if (at < 0) return null;
  return html.slice(0, at) + code + '\n' + html.slice(at);
}

export const TRANSFORMS = {
  /**
   * Icon-only buttons in summary cards. DMSMVR-4569.
   *
   * **Derives the noun from what the button creates, never from the card
   * heading.** The first version singularised the heading, which is right three
   * times in four and confidently wrong the fourth: the "Approvals" card's "+"
   * adds an *Activity*, and the human wrote "Add Activity" where this produced
   * "Add Approval". Every gate passed it — `namePattern: '.+'` verifies that a
   * name exists, never that it describes the control — so the error would have
   * merged silently.
   *
   * In apex the signal is real: the button's `onClick` is a
   * `common.navigate` callback naming the drawer type it opens. Where that
   * signal is missing the transform **refuses the whole ticket** rather than
   * naming some buttons: WCAG is conjunctive, so a partial fix FAILs anyway,
   * and a plausible wrong name is worse than an escalation.
   */
  'name-card-icon-buttons': (html, { section }) =>
    withinSection(html, section, (body) => {
    const changes = [];
    const unresolved = [];
    // Match each card's OWN span, then look for the button inside it. The
    // previous form used one regex with a lazy `[\s\S]*?` between the card tag
    // and the button, which walks straight past intervening cards: a read-only
    // card with no "+" button made the next card's button inherit the wrong
    // card's noun. Demonstrated end to end — a button that adds an Activity
    // shipped announcing "Add Task", with the change log naming a card that has
    // no button at all, and the verdict PASS because `namePattern: '.+'`
    // verifies that a name exists and never that it describes the control.
    const CARD = /<div class="card" data-card="([^"]+)"([^>]*)>/g;
    const bounds = [];
    for (let m = CARD.exec(body); m; m = CARD.exec(body)) {
      bounds.push({ card: m[1], attrs: m[2], start: m.index, tagEnd: m.index + m[0].length });
    }
    let out = '';
    let cut = 0;
    for (let i = 0; i < bounds.length; i++) {
      const b = bounds[i];
      // This card ends where the next one begins — never later.
      const end = i + 1 < bounds.length ? bounds[i + 1].start : body.length;
      const inner = body.slice(b.tagEnd, end);
      const btn = /<button class="add" data-icon="([^"]+)">/.exec(inner);
      if (!btn) continue; // a card with no "+" button is simply not in scope

      const adds = /data-adds="([^"]+)"/.exec(b.attrs);
      if (!adds) {
        unresolved.push(b.card);
        continue;
      }
      const name = `${btn[1]} ${adds[1]}`;
      changes.push(`${b.card}: aria-label="${name}"`);
      const at = b.tagEnd + btn.index;
      out += body.slice(cut, at) + `<button class="add" data-icon="${btn[1]}" aria-label="${name}">`;
      cut = at + btn[0].length;
    }
    out += body.slice(cut);
    if (unresolved.length) {
      return {
        ok: false,
        reason:
          `cannot derive what the "+" button creates for: ${unresolved.join(', ')}. ` +
          `The card heading is not the answer — the "Approvals" card adds an Activity. ` +
          `Escalating rather than guessing a name that would pass every gate.`,
      };
    }
    if (!changes.length) return { ok: false, reason: 'no unnamed card icon buttons matched' };
    return { ok: true, body: out, changes };
  }),

  /**
   * Toolbar icon actions. DMSMVR-4913.
   * Only buttons whose content is an icon: one that already has visible text
   * has a name, and adding aria-label would override it — the exact defect
   * DMSMVR-4209 reports in the other direction.
   */
  'name-toolbar-actions': (html, { section }) =>
    withinSection(html, section, (body) => {
    const changes = [];
    const out = body.replace(
      /<button class="action" data-action="([^"]+)">(\s*<svg[\s\S]*?<\/svg>\s*)<\/button>/g,
      (whole, action, icon) => {
        changes.push(`${action}: aria-label="${action}"`);
        return `<button class="action" data-action="${action}" aria-label="${action}">${icon}</button>`;
      },
    );
    if (!changes.length) return { ok: false, reason: 'no icon-only toolbar actions matched' };
    return { ok: true, body: out, changes };
  }),

  /**
   * Delete aria-label from generic containers. DMSMVR-4209.
   * Scoped to div/span with no role: removing it from a element that has a role
   * could strip the only name a widget has.
   */
  'strip-generic-aria-label': (html, { section }) =>
    withinSection(html, section, (body) => {
    const changes = [];
    const out = body.replace(/<(div|span)([^>]*?)\saria-label="([^"]+)"([^>]*)>/g, (whole, tag, pre, label, post) => {
      if (/\brole=/.test(pre + post)) return whole; // has a role — the name may be load-bearing
      changes.push(`removed aria-label="${label}" from <${tag}>`);
      return `<${tag}${pre}${post}>`;
    });
    if (!changes.length) return { ok: false, reason: 'no generic containers carry aria-label' };
    return { ok: true, body: out, changes };
  }),

  /**
   * Insert a skip link and make the main region focusable. DMSMVR-4196.
   * The link and target are placed so the target follows the nav — the ordering
   * the shipped fix got wrong.
   */
  'insert-skip-link': (html, { nav, main }) => {
    const navTag = new RegExp(`<nav id="${rx(nav)}">`);
    if (!navTag.test(html)) return { ok: false, reason: `no <nav id="${nav}">` };
    const mainTag = new RegExp(`(<div id="${rx(main)}")([^>]*)>`);
    const mainMatch = mainTag.exec(html);
    if (!mainMatch) return { ok: false, reason: `no <div id="${main}">` };

    // Appending `tabindex`/`role` blindly emitted a duplicate attribute, which
    // the HTML parser DISCARDS (first occurrence wins) — so the element kept
    // its old `role="region" tabindex="0"` while the transform reported it had
    // been made focusable with role="main". A transform claiming a change it
    // did not make is exactly how DMSMVR-4196 shipped a false-PASS first time.
    const existing = mainMatch[2] ?? '';
    const hasRole = /\brole=/.test(existing);
    const hasTabindex = /\btabindex=/.test(existing);
    if (hasRole || hasTabindex) {
      return {
        ok: false,
        reason:
          `#${main} already carries ${[hasRole && 'role', hasTabindex && 'tabindex'].filter(Boolean).join(' and ')}. ` +
          `Overwriting an existing role or tab stop is a semantic change this transform ` +
          `cannot make safely — escalating rather than emitting a duplicate attribute the ` +
          `parser would silently drop.`,
      };
    }

    let out = html.replace(navTag, `<a href="#${main}" class="skip">Skip to main content</a><nav id="${nav}">`);
    out = out.replace(mainTag, `$1$2 tabindex="-1" role="main">`);
    return {
      ok: true,
      html: out,
      changes: [`inserted skip link before #${nav}`, `made #${main} focusable with role="main"`],
    };
  },

  /**
   * APG roving tabindex. DMSMVR-5055, -5110.
   *
   * Refuses when the composite already has key handling. This transform is
   * *additive*, and adding a second keydown listener does not repair a wrong
   * first one — both run, and the existing handler still moves focus wherever
   * it did before. Measured: injecting alongside DMSMVR-5192's leaky handler
   * left focus escaping exactly as it had, while the transform reported success.
   *
   * Repairing existing behaviour means rewriting logic whose shape is unknown,
   * which is authoring, not applying a recipe. So it escalates instead.
   */
  'apply-roving-tabindex': (html, { composite }) => {
    // Scoped to ONE statement, not a 400-character window over the whole file.
    // The wide window matched across unrelated declarations: given
    // `var a = getElementById('list-a'); var b = getElementById('list-b');
    //  b.addEventListener('keydown', ...)` it refused `list-a`, which binds
    // nothing, with the claim that it already binds keydown.
    //
    // Two shapes count as existing key handling: a variable assigned from
    // getElementById(id) that later takes a keydown listener, and a direct
    // `getElementById(id).addEventListener('keydown'`.
    const direct = new RegExp(
      `getElementById\\(\\s*['"]${rx(composite)}['"]\\s*\\)\\s*\\.addEventListener\\(\\s*['"]keydown['"]`,
    );
    const assigned = new RegExp(
      `(?:var|let|const)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*document\\.getElementById\\(\\s*['"]${rx(composite)}['"]\\s*\\)`,
    );
    const assignedName = assigned.exec(html)?.[1];
    const bindsViaVar =
      assignedName !== undefined &&
      new RegExp(`\\b${assignedName}\\.addEventListener\\(\\s*['"]keydown['"]`).test(html);

    if (direct.test(html) || bindsViaVar) {
      return {
        ok: false,
        reason:
          `#${composite} already binds keydown. This transform only adds behaviour, and a second ` +
          `listener cannot undo what the first one does — the defect is wrong logic, not missing logic.`,
      };
    }
    const out = inject(html, ROVING_RECIPE(composite));
    if (!out) return { ok: false, reason: 'no <script> block to inject into' };
    return { ok: true, html: out, changes: [`applied APG roving tabindex to #${composite}`] };
  },

  /** Move focus into a region when its trigger opens it. DMSMVR-4195. */
  'focus-region-on-open': (html, { trigger, region }) => {
    const out = inject(html, FOCUS_ON_OPEN_RECIPE(trigger, region));
    if (!out) return { ok: false, reason: 'no <script> block to inject into' };
    return { ok: true, html: out, changes: [`focus moves into #${region} when #${trigger} opens it`] };
  },
};

/** Apply a named transform. Unknown names refuse rather than no-op silently. */
export function applyFix(html, name, params = {}) {
  const t = TRANSFORMS[name];
  if (!t) return { ok: false, reason: `no transform named ${name}` };
  return t(html, params);
}
