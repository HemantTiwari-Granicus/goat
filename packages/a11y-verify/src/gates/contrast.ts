import { assertionsOfKind, type AssertionSpec } from '@wcag-bot/assertion-spec';
import type { Page } from 'playwright';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import { collapseNodes } from './collapse.js';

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
          const large = s.fontPx >= 24 || (s.bold && s.fontPx >= 18.66);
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
  return page.evaluate((sel) => {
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

    return Array.from(document.querySelectorAll(sel)).map((el) => {
      const cs = getComputedStyle(el);
      const descriptor = describe(el);
      const fontPx = parseFloat(cs.fontSize) || 16;
      const bold = Number(cs.fontWeight) >= 700;
      const base = {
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
  }, selector);
}
