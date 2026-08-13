/**
 * The two injected recipes, carried over verbatim from `eval/phase2/fix.mjs`.
 *
 * Both are **delegated from `document` and re-read their elements on every
 * event**, rather than binding to the composite at parse time. The parse-time
 * version bound nothing at all when the composite is rendered later — which is
 * every React app, i.e. the actual target. It would have silently no-opped in
 * Apex while passing against a static fixture: a transform that appears to work
 * and does nothing is worse than one that refuses.
 *
 * Each carries a marker so a second run can see the first one. An idempotent
 * codemod that cannot tell it has already run reports a change on every
 * invocation and eventually installs two competing listeners — the DMSMVR-5192
 * shape, self-inflicted.
 */

import { detectEol } from '../text.js';

export const MARKER = 'wcag-bot:';

export const rovingMarker = (compositeId: string): string => `/* ${MARKER}roving-tabindex ${compositeId} */`;
export const focusOnOpenMarker = (regionId: string): string => `/* ${MARKER}focus-region-on-open ${regionId} */`;

/** Standard APG roving-tabindex recipe. Boundary-holding by construction. */
export const ROVING_RECIPE = (compositeId: string): string => `
  ${rovingMarker(compositeId)}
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

/** Standard "opening a region moves focus into it" recipe. */
export const FOCUS_ON_OPEN_RECIPE = (triggerId: string, regionId: string): string => `
  ${focusOnOpenMarker(regionId)}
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

export const INJECT_BEFORE = '</script>';

/**
 * Where a recipe goes.
 *
 * A `<script>` block is the injection point for a server-rendered page, and it
 * is the *only* one this layer knows. A bundled app has no such block, and
 * placing a recipe into a module means choosing an entry point and an import —
 * authoring, not applying. So it refuses rather than picking a file.
 *
 * The seam joining `code` back onto the file's own bytes uses this file's
 * detected EOL (`text.ts`), not a hard-coded `\n` — a CRLF host file otherwise
 * gets exactly one foreign LF line at the injection point. The recipe body
 * itself keeps its own internal `\n`s: it is synthesized JS, not bytes read off
 * disk, and a JS engine does not care either way.
 */
export function injectBeforeLastScript(text: string, code: string): { ok: true; text: string } | { ok: false } {
  const at = text.lastIndexOf(INJECT_BEFORE);
  if (at < 0) return { ok: false };
  const eol = detectEol(text);
  return { ok: true, text: `${text.slice(0, at)}${code}${eol}${text.slice(at)}` };
}
