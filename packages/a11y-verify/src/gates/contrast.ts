import { assertionsOfKind, type AssertionSpec } from '@wcag-bot/assertion-spec';
import type { Page } from 'playwright';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import { collapseNodes } from './collapse.js';

// WCAG defines large bold text as at least 14pt. CSS absolute lengths resolve
// at 96px per inch, so the boundary is 14 * 96 / 72 CSS px. Keep the exact
// conversion instead of rounding to 18.66px: 18.66px is still below 14pt.
const LARGE_BOLD_TEXT_PX = (14 * 96) / 72;

/**
 * G7 — colour contrast.
 *
 * Deliberately never delegated to a model: measured LLM F1 on layout-class
 * accessibility issues is 0.48, near a coin flip, and contrast is the archetypal
 * layout question.
 *
 * The hard part is not the ratio arithmetic, it is knowing when the arithmetic
 * does not apply. Text over a gradient, a background image, a video, or a
 * partially transparent stack has no single background colour, so any number we
 * produced would be fiction. Those return `inconclusive` — which is also how
 * axe behaves (it reports them as `incomplete`, never as violations, and a gate
 * that only reads `violations` ships them green having never checked them).
 */

interface ContrastSample {
  /** Not rendered, so SC 1.4.3 does not apply to it. */
  readonly notRendered: string | undefined;
  readonly ratio: number | undefined;
  readonly foreground: string;
  readonly background: string;
  readonly fontPx: number;
  readonly bold: boolean;
  /** Set when a numeric ratio cannot be computed honestly. */
  readonly undeterminable: string | undefined;
  readonly descriptor: string;
}

export function createContrastGate(session: PageSession): Gate {
  return {
    id: 'G7',
    // One `page.evaluate` that walks matching elements and reads
    // `getComputedStyle`. It samples what is painted; it never sets a style,
    // toggles a class or focuses anything to provoke one.
    mutatesPage: false,

    appliesTo(spec: AssertionSpec) {
      return assertionsOfKind(spec, 'contrast').length > 0;
    },

    async run(ctx: GateContext): Promise<GateResult> {
      const started = Date.now();
      const outcomes: AssertionOutcome[] = [];

      for (const assertion of assertionsOfKind(ctx.spec, 'contrast')) {
        const samples = await sampleContrast(session.page, assertion.selector);

        if (samples.length === 0) {
            // Not `fail`: a selector matching nothing means the assertion did not
            // apply, which is a fact about the SPEC, not evidence the code is
            // broken. `computeVerdict` turns an undecided assertion into
            // INCONCLUSIVE, which escalates — the honest outcome for a stale or
            // mistargeted selector.
          outcomes.push({
            assertionId: assertion.id,
            status: 'inapplicable',
            expected: `contrast ratio >= ${assertion.minRatio}`,
            actual: undefined,
            reason: `no element matched ${assertion.selector}`,
          });
          continue;
        }

        const perNode: AssertionOutcome[] = samples.map((s) => {
          if (s.notRendered !== undefined) {
            return {
              assertionId: assertion.id,
              status: 'inapplicable' as const,
              expected: `contrast ratio >= ${assertion.minRatio}`,
              actual: undefined,
              reason: `not rendered (${s.notRendered}) — SC 1.4.3 applies to visible text`,
              nodes: [{ selector: s.descriptor }],
            };
          }
          if (s.undeterminable !== undefined) {
            return {
              assertionId: assertion.id,
              status: 'inconclusive' as const,
              expected: `contrast ratio >= ${assertion.minRatio}`,
              actual: s.undeterminable,
              reason:
                `contrast cannot be computed for this element (${s.undeterminable}) — ` +
                `resolve or waive it explicitly`,
              nodes: [{ selector: s.descriptor }],
            };
          }
          // The threshold in the spec is authoritative, but report the WCAG
          // large-text allowance so a FAIL is actionable rather than cryptic.
          const large = s.fontPx >= 24 || (s.bold && s.fontPx >= LARGE_BOLD_TEXT_PX);
          // The spec's minRatio may only TIGHTEN the WCAG floor, never relax it.
          // Taking it as authoritative let a spec set minRatio 3 on 12px text and
          // collect a PASS that 1.4.3 fails — the gate has the font metrics in
          // hand and would have been overruled by its own author.
          const wcagFloor = large ? 3 : 4.5;
          const threshold = Math.max(assertion.minRatio, wcagFloor);
          const ratio = s.ratio ?? 0;
          return {
            assertionId: assertion.id,
            status: ratio >= threshold ? ('pass' as const) : ('fail' as const),
            expected: `contrast ratio >= ${threshold}${threshold !== assertion.minRatio ? ` (WCAG floor for ${s.fontPx}px${s.bold ? ' bold' : ''}; spec asked ${assertion.minRatio})` : ''}`,
            actual:
              `${ratio.toFixed(2)}:1 (${s.foreground} on ${s.background}, ` +
              `${s.fontPx}px${s.bold ? ' bold' : ''}${large ? ', large text' : ''})`,
            nodes: [{ selector: s.descriptor }],
          };
        });

        outcomes.push(collapseNodes(assertion.id, perNode));
      }

      return {
        gate: 'G7',
        status: outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass',
        assertions: outcomes,
        durationMs: Date.now() - started,
      };
    },
  };
}

async function sampleContrast(page: Page, selector: string): Promise<ContrastSample[]> {
  return page.locator(selector).evaluateAll((els) => {
    // Chromium serialises modern syntaxes verbatim: `color(srgb 1 1 1)`,
    // `oklch(1 0 0)`, `oklab(...)`, `color-mix(...)`. None matches `rgba?(`,
    // so `parse` returned undefined and the background walk read that as
    // "nothing painted here, keep going" — compositing the text against an
    // ancestor's colour instead of the one actually behind it, and reporting
    // 21.00:1 on text whose painted ratio is 1.00:1.
    const UNREADABLE = /(^|\s)(color|oklch|oklab|lab|lch|hwb|color-mix)\(/;
    const parse = (c: string): [number, number, number, number] | undefined => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m?.[1]) return undefined;
      const parts = m[1].split(',').map((x) => parseFloat(x.trim()));
      const [r, g, b, a] = parts;
      if (r === undefined || g === undefined || b === undefined) return undefined;
      return [r, g, b, a ?? 1];
    };

    const luminance = ([r, g, b]: [number, number, number, number]): number => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };

    const describe = (el: Element): string =>
      el.tagName.toLowerCase() +
      (el.id ? `#${el.id}` : '') +
      (typeof el.className === 'string' && el.className.trim()
        ? `.${el.className.trim().split(/\s+/).join('.')}`
        : '');

    // Pierce shadow roots via Playwright's locator — `els` is exactly the set
    // it matched — rather than a hand-rolled re-root-and-rerun walk.
    // `document.querySelectorAll` stops at every shadow boundary, and
    // re-running the whole selector at each shadow root does not fix that
    // either: a selector with a light-DOM ancestor part (`#host .thing`, the
    // shape every real spec uses) never matches once re-rooted inside the
    // shadow tree, so that walk silently sampled a SUBSET of what the locator
    // matches. Measured: 2 matches, 1 sampled, PASS, with the unchecked node
    // at 1.14:1 — the exact defect this comment used to claim was closed. G2b
    // and G8 already use the locator as the one source of truth for "what
    // matches"; this gate now shares that same instrument instead of a second
    // one that can silently disagree with it.
    return els.map((el) => {
      const cs = getComputedStyle(el);
      const descriptor = describe(el);

      // SC 1.4.3 governs text that is VISIBLE. Measuring hidden text produced a
      // FAIL on a colour nobody can see, which sends a fixer to change styling
      // that is working as intended — and screen-reader-only text (clipped to
      // 1x1, or positioned off-screen) is deliberately invisible and has no
      // contrast requirement at all.
      //
      // Reported as `inapplicable`, not as a pass: nothing about this element
      // was verified, and `collapseNodes` treats undecided as undecided.
      const hiddenBy = (() => {
        // `aria-hidden="true"` on an ancestor does not, by itself, hide this
        // element from CONTRAST's point of view: aria-hidden governs the
        // accessibility tree, not painted visibility, so it is deliberately
        // absent from the checks below — unlike display/visibility/opacity/
        // [hidden], which do stop paint.
        for (let n: Element | null = el; n; n = n.parentElement) {
          const hs = getComputedStyle(n);
          const where = n === el ? 'this element' : `ancestor <${n.tagName.toLowerCase()}>`;
          if (hs.display === 'none') return `display:none on ${where}`;
          if (hs.visibility === 'hidden' || hs.visibility === 'collapse') {
            return `visibility:${hs.visibility} on ${where}`;
          }
          if (parseFloat(hs.opacity) === 0) return `opacity:0 on ${where}`;
          if (n.hasAttribute('hidden')) return `[hidden] on ${where}`;
        }
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return 'the element has no painted box';

        // The screen-reader-only idiom: a 1x1 box with `overflow:hidden` and a
        // zero clip. It is deliberately invisible and deliberately announced,
        // so SC 1.4.3 does not apply — but its box is 1x1, not 0x0, so the
        // zero-size check above misses it and the gate reported a contrast
        // FAIL on text no one can see.
        if (r.width <= 1 && r.height <= 1) return 'a 1x1 clipped box (screen-reader-only text)';
        const clip = cs.clip;
        if (clip && clip !== 'auto' && /rect\(\s*0\w*[,\s]+0\w*[,\s]+0\w*[,\s]+0\w*\s*\)/.test(clip)) {
          return 'clipped to nothing (screen-reader-only text)';
        }
        const clipPath = (cs as unknown as Record<string, string>)['clipPath'];
        if (clipPath && /inset\(\s*(?:50%|100%)/.test(clipPath)) {
          return 'clip-path hides it entirely (screen-reader-only text)';
        }
        return undefined;
      })();
      if (hiddenBy) {
        return {
          notRendered: hiddenBy,
          ratio: undefined,
          foreground: cs.color,
          background: '',
          fontPx: parseFloat(cs.fontSize) || 16,
          bold: Number(cs.fontWeight) >= 700,
          descriptor,
          undeterminable: undefined,
        };
      }
      // Font metrics must come from the node that PAINTS the glyphs.
      //
      // Reading them off the selected element let a wrapper with
      // `font-size: 32px` or `font-weight: 700` drop the WCAG floor from 4.5 to
      // 3 for 12px regular text inside it — at which point the only thing left
      // holding the line is `minRatio`, which the spec author controls. The
      // gate even printed its own contradiction: "WCAG floor for 32px" on
      // glyphs that were 12px. Take the SMALLEST/lightest text-bearing node, so
      // the floor is the strictest the content requires.
      let fontPx = parseFloat(cs.fontSize) || 16;
      let bold = Number(cs.fontWeight) >= 700;
      for (const d of Array.from(el.querySelectorAll('*'))) {
        if ((d.textContent ?? '').trim().length === 0) continue;
        // Only nodes that hold their own text set the floor; a wrapper whose
        // text all lives in children is not what gets painted.
        const ownsText = Array.from(d.childNodes).some(
          (n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0,
        );
        if (!ownsText) continue;
        const ds = getComputedStyle(d);
        const dPx = parseFloat(ds.fontSize) || fontPx;
        if (dPx < fontPx) {
          fontPx = dPx;
          bold = Number(ds.fontWeight) >= 700;
        } else if (dPx === fontPx && Number(ds.fontWeight) < 700) {
          bold = false;
        }
      }
      const base = {
        notRendered: undefined as string | undefined,
        foreground: cs.color,
        background: '',
        fontPx,
        bold,
        descriptor,
        ratio: undefined as number | undefined,
      };

      const hasText = (el.textContent ?? '').trim().length > 0;
      if (!hasText) {
        return { ...base, undeterminable: 'element contains no text' };
      }

      // The ratio arithmetic is exact, but it models flat colour compositing.
      // Every mechanism below changes the pixels actually painted without
      // changing `color`/`backgroundColor`, so computing a number here yields a
      // confident wrong answer — measured as 21.00:1 on text with a true ratio
      // near 1:1. Refuse instead.
      for (let n: Element | null = el; n; n = n.parentElement) {
        const s2 = getComputedStyle(n);
        const where = n === el ? 'this element' : `ancestor <${n.tagName.toLowerCase()}>`;
        if (parseFloat(s2.opacity) < 1) {
          return { ...base, undeterminable: `opacity ${s2.opacity} on ${where}` };
        }
        if (s2.filter && s2.filter !== 'none') {
          return { ...base, undeterminable: `filter "${s2.filter}" on ${where}` };
        }
        if (s2.mixBlendMode && s2.mixBlendMode !== 'normal') {
          return { ...base, undeterminable: `mix-blend-mode "${s2.mixBlendMode}" on ${where}` };
        }
      }
      // The same mechanisms, carried by a DESCENDANT.
      //
      // The walk above covers `el` and its ancestors, and the descendant check
      // further down compares `color` only — so an identically-coloured
      // `<span>` carrying `opacity: .03`, a filter, or a blend mode passed
      // straight through and G7 reported 21.00:1 on invisible text. The axis
      // nobody varied was WHICH NODE IN THE SUBTREE carries the mechanism.
      for (const d of Array.from(el.querySelectorAll('*'))) {
        if ((d.textContent ?? '').trim().length === 0) continue;
        const ds = getComputedStyle(d);
        const where = `descendant <${d.tagName.toLowerCase()}>`;
        if (parseFloat(ds.opacity) < 1) {
          return { ...base, undeterminable: `opacity ${ds.opacity} on ${where}` };
        }
        if (ds.filter && ds.filter !== 'none') {
          return { ...base, undeterminable: `filter "${ds.filter}" on ${where}` };
        }
        if (ds.mixBlendMode && ds.mixBlendMode !== 'normal') {
          return { ...base, undeterminable: `mix-blend-mode "${ds.mixBlendMode}" on ${where}` };
        }
        const dFill = (ds as unknown as Record<string, string>)['webkitTextFillColor'];
        if (dFill && dFill !== ds.color) {
          return { ...base, undeterminable: `-webkit-text-fill-color on ${where}` };
        }
      }

      // Mechanisms that were on no list at all. Each produced a confident
      // 21.00:1 on text whose true painted ratio is 1.00:1.
      for (let n: Element | null = el; n; n = n.parentElement) {
        const s3 = getComputedStyle(n);
        const where = n === el ? 'this element' : `ancestor <${n.tagName.toLowerCase()}>`;
        const backdrop = (s3 as unknown as Record<string, string>)['backdropFilter'];
        if (backdrop && backdrop !== 'none') {
          return { ...base, undeterminable: `backdrop-filter "${backdrop}" on ${where}` };
        }
        if (s3.backgroundBlendMode && s3.backgroundBlendMode !== 'normal') {
          return { ...base, undeterminable: `background-blend-mode on ${where}` };
        }
        if (UNREADABLE.test(s3.backgroundColor)) {
          return {
            ...base,
            undeterminable: `background "${s3.backgroundColor}" on ${where} is in a colour syntax this gate cannot read`,
          };
        }
      }
      if (UNREADABLE.test(cs.color)) {
        return { ...base, undeterminable: `color "${cs.color}" is in a colour syntax this gate cannot read` };
      }

      // A `<canvas>` under the text paints pixels this gate cannot model, and
      // an absolutely-positioned translucent element on top of it is invisible
      // to any parent-chain walk.
      if (el.querySelector('canvas') || el.closest('canvas')) {
        return { ...base, undeterminable: 'text sits over a <canvas>, whose pixels cannot be modelled' };
      }
      {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const mid = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          // `elementFromPoint` RETARGETS through shadow boundaries: for text
          // inside a shadow root it returns the HOST, which is neither `el`
          // nor a light-DOM ancestor of it. Treating that as an overlay made
          // this gate abstain on every shadow-DOM text node — safe, but a
          // false-FAIL on exactly the component-harness surface the first
          // adopter uses. Walk `el`'s ancestry THROUGH its shadow hosts before
          // calling anything an overlay.
          const shelters = (candidate: Element): boolean => {
            let n: Node | null = el;
            while (n) {
              if (n === candidate) return true;
              if (n instanceof Element && candidate.contains(n)) return true;
              const root = n.getRootNode();
              n = root instanceof ShadowRoot ? root.host : null;
            }
            return false;
          };
          if (mid && mid !== el && !el.contains(mid) && !shelters(mid)) {
            return {
              ...base,
              undeterminable:
                `another element (<${mid.tagName.toLowerCase()}>) is painted on top of this text`,
            };
          }
        }
      }

      // A pseudo-element can paint behind the text; a parent-chain walk cannot see it.
      for (const pseudo of ['::before', '::after']) {
        const ps = getComputedStyle(el, pseudo);
        if (ps.content && ps.content !== 'none') {
          const pbg = parse(ps.backgroundColor);
          if ((pbg && pbg[3] > 0) || ps.backgroundImage !== 'none') {
            return { ...base, undeterminable: `${pseudo} paints a background behind this text` };
          }
        }
      }
      // -webkit-text-fill-color overrides `color` for the painted glyphs.
      const fill = (cs as unknown as Record<string, string>)['webkitTextFillColor'];
      if (fill && fill !== cs.color) {
        return { ...base, undeterminable: `-webkit-text-fill-color (${fill}) overrides color` };
      }

      // `textContent` includes descendants, but the ratio uses THIS element's
      // `color`. A selector naming a component root — the normal shape of a
      // contrast ticket — would otherwise measure a colour no glyph is painted in.
      for (const child of Array.from(el.querySelectorAll('*'))) {
        if ((child.textContent ?? '').trim().length === 0) continue;
        if (getComputedStyle(child).color !== cs.color) {
          return {
            ...base,
            undeterminable:
              'text is painted in a descendant with a different colour — ' +
              'target the element that carries the text',
          };
        }
      }

      const fg = parse(cs.color);
      if (!fg) return { ...base, undeterminable: `unparseable colour ${cs.color}` };
      if (fg[3] < 1) {
        // A translucent foreground composites over whatever is behind it, which
        // varies per pixel. Refuse rather than invent a number.
        return { ...base, undeterminable: `foreground is translucent (${cs.color})` };
      }

      // Walk up for the first opaque background, refusing on anything that is
      // not a flat colour.
      let node: Element | null = el;
      let bg: [number, number, number, number] | undefined;
      while (node) {
        const s = getComputedStyle(node);
        if (s.backgroundImage !== 'none') {
          return {
            ...base,
            undeterminable: `background is an image or gradient (${s.backgroundImage.slice(0, 60)})`,
          };
        }
        const candidate = parse(s.backgroundColor);
        if (candidate && candidate[3] === 1) {
          bg = candidate;
          base.background = s.backgroundColor;
          break;
        }
        if (candidate && candidate[3] > 0) {
          return { ...base, undeterminable: `background is translucent (${s.backgroundColor})` };
        }
        node = node.parentElement;
      }

      if (!bg) {
        // Nothing opaque all the way up: the canvas colour is the browser's, not
        // the page's, so assuming white would be a guess.
        return { ...base, undeterminable: 'no opaque background found in the ancestor chain' };
      }

      const l1 = luminance(fg);
      const l2 = luminance(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      return { ...base, ratio, undeterminable: undefined };
    });
  });
}
