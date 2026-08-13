/**
 * The colour maths WCAG 1.4.3 is defined in. Pure functions, no DOM.
 *
 * Deliberately small and deliberately strict: every parser returns `null`
 * rather than a best guess, because the transform built on this only acts when
 * it knows both colours exactly. A silently-wrong parse would compute a real
 * ratio from an imagined colour and "fix" a page that was fine.
 */

export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** 0–1. Anything below 1 makes the effective colour depend on what is behind it. */
  readonly a: number;
}

/** The sixteen CSS 2.1 names, plus the handful any real page uses. */
const NAMED: Readonly<Record<string, string>> = {
  black: '#000000', silver: '#c0c0c0', gray: '#808080', grey: '#808080',
  white: '#ffffff', maroon: '#800000', red: '#ff0000', purple: '#800080',
  fuchsia: '#ff00ff', green: '#008000', lime: '#00ff00', olive: '#808000',
  yellow: '#ffff00', navy: '#000080', blue: '#0000ff', teal: '#008080',
  aqua: '#00ffff', orange: '#ffa500', transparent: '#00000000',
};

export function parseColor(input: string): Rgb | null {
  const v = input.trim().toLowerCase();
  if (v === '') return null;

  const named = NAMED[v];
  if (named !== undefined) return parseColor(named);

  const hex = /^#([0-9a-f]{3,8})$/.exec(v);
  if (hex) {
    const h = hex[1] as string;
    const x = (s: string) => parseInt(s.length === 1 ? s + s : s, 16);
    if (h.length === 3 || h.length === 4) {
      return { r: x(h[0]!), g: x(h[1]!), b: x(h[2]!), a: h.length === 4 ? x(h[3]!) / 255 : 1 };
    }
    if (h.length === 6 || h.length === 8) {
      return {
        r: x(h.slice(0, 2)), g: x(h.slice(2, 4)), b: x(h.slice(4, 6)),
        a: h.length === 8 ? x(h.slice(6, 8)) / 255 : 1,
      };
    }
    return null;
  }

  const fn = /^rgba?\(([^)]+)\)$/.exec(v);
  if (fn) {
    const parts = (fn[1] as string).split(/[\s,/]+/).filter((p) => p !== '');
    if (parts.length < 3) return null;
    const n = (s: string) => (s.endsWith('%') ? (Number(s.slice(0, -1)) / 100) * 255 : Number(s));
    const [r, g, b] = [n(parts[0]!), n(parts[1]!), n(parts[2]!)];
    if (![r, g, b].every(Number.isFinite)) return null;
    const a = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? Number(parts[3].slice(0, -1)) / 100 : Number(parts[3]);
    return { r, g, b, a: Number.isFinite(a) ? a : 1 };
  }

  return null;
}

const channel = (c: number): number => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance. */
export const luminance = (c: Rgb): number =>
  0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);

/** WCAG contrast ratio, 1–21. */
export function contrastRatio(fg: Rgb, bg: Rgb): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export const toHex = (c: Rgb): string =>
  '#' + [c.r, c.g, c.b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

/**
 * Step a text colour away from its background until it clears `target`.
 *
 * Hue and saturation are held fixed and only lightness moves, so a brand colour
 * stays recognisably itself — a darker version of the same blue, not a
 * different colour. Returns `null` when the target is unreachable, which happens
 * for a mid-grey background where neither black nor white reaches 4.5:1;
 * inventing a colour that does not meet the bar would report a fix that is
 * still a failure.
 */
export function darkenOrLightenToMeet(fg: Rgb, bg: Rgb, target: number): Rgb | null {
  // Move away from the background: darker on a light background, lighter on a
  // dark one. Picking the wrong direction converges on the background.
  const towardsBlack = luminance(bg) > 0.5;
  const { h, s } = rgbToHsl(fg);

  // One percentage point of lightness at a time. 101 steps covers the range and
  // stops at the FIRST value that clears the bar, which is the smallest visual
  // change that fixes it — the point of stepping rather than jumping to
  // black or white.
  const start = rgbToHsl(fg).l;
  for (let i = 1; i <= 100; i++) {
    const l = towardsBlack ? start - i / 100 : start + i / 100;
    if (l < 0 || l > 1) break;
    const candidate = hslToRgb(h, s, l);
    if (contrastRatio(candidate, bg) >= target) return candidate;
  }

  // The extreme in that direction, if it clears the bar at all.
  const extreme = hslToRgb(h, s, towardsBlack ? 0 : 1);
  return contrastRatio(extreme, bg) >= target ? extreme : null;
}

export function rgbToHsl(c: Rgb): { h: number; s: number; l: number } {
  const [r, g, b] = [c.r / 255, c.g / 255, c.b / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6 : max === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6;
  return { h, s, l };
}

export function hslToRgb(h: number, s: number, l: number): Rgb {
  if (s === 0) {
    const v = l * 255;
    return { r: v, g: v, b: v, a: 1 };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number): number => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return { r: hue(h + 1 / 3) * 255, g: hue(h) * 255, b: hue(h - 1 / 3) * 255, a: 1 };
}
