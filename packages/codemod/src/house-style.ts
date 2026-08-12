/**
 * How does this repo give an icon-only control its name?
 *
 * ROADMAP §5 and PHASE5 §4 name this as the last multiplier: *"a
 * technically-correct `aria-label` in a codebase that uses `<VisuallyHidden>`
 * everywhere passes every gate and gets rejected in review."* The oracle cannot
 * see it — both forms produce the same accessible name, so every gate is green
 * either way — which makes it exactly the kind of thing that has to be decided
 * before the patch exists rather than caught after.
 *
 * **Counted, never inferred.** The instruction is "count existing usages, follow
 * the majority", and the corollary is the part that matters: *if you cannot
 * measure it, do not guess.* Three states, not two:
 *
 *   - one form is in the majority  → emit that form
 *   - the evidence is zero         → emit `aria-label` and SAY SO in the patch
 *   - the two are tied             → also unmeasured; a tie is not a majority
 *
 * The tie is not a technicality. A repo with three of each is a repo mid-
 * migration, and picking the wrong side of a migration is precisely the review
 * rejection this exists to avoid. Saying "I could not tell, here is the plain
 * form" is honest and cheap; a coin-flip that reads as a decision is not.
 */

import type { HouseStyle, SourceFile } from './types.js';

/** `aria-label="…"` and JSX's `aria-label={…}`. */
const ARIA_LABEL = /\baria-label\s*=/g;

/**
 * Components whose entire job is visually-hidden text. Matched as JSX/HTML
 * elements — `<VisuallyHidden>` — not as bare identifiers, so an import line or
 * a styled-component definition does not count as a usage.
 */
const VH_COMPONENT = /<\s*(VisuallyHidden|ScreenReaderOnly|SrOnly|SROnly|VisuallyHiddenText|A11yHidden)\b/g;

/** The class-based spelling, in `class` or JSX `className`. */
const VH_CLASS = /\bclass(?:Name)?\s*=\s*(?:"|'|\{`|\{")([^"'`}]*\b(visually-hidden|visuallyhidden|sr-only|screen-reader-only|screenreader-only)\b[^"'`}]*)/g;

export const PLAIN_FORM: HouseStyle['mechanism'] = 'aria-label';

/**
 * Measure over a file set. Deterministic in the set and independent of order:
 * the winner is decided by count, and the concrete spelling by count then
 * lexical order, so two runs over the same files give the same answer.
 */
export function measureHouseStyle(files: readonly SourceFile[]): HouseStyle {
  let ariaLabel = 0;
  const tokens = new Map<string, { kind: 'component' | 'class'; name: string; n: number }>();

  for (const file of files) {
    ariaLabel += count(file.text, ARIA_LABEL);
    for (const m of file.text.matchAll(VH_COMPONENT)) {
      bump(tokens, 'component', m[1] as string);
    }
    for (const m of file.text.matchAll(VH_CLASS)) {
      bump(tokens, 'class', m[2] as string);
    }
  }

  const visuallyHidden = [...tokens.values()].reduce((n, t) => n + t.n, 0);
  const counts = { ariaLabel, visuallyHidden };
  const base = { counts, filesScanned: files.length };

  if (ariaLabel === 0 && visuallyHidden === 0) {
    return {
      ...base,
      mechanism: PLAIN_FORM,
      measured: false,
      note:
        `house style could not be measured — neither aria-label nor a visually-hidden idiom appears in ` +
        `the ${files.length} file(s) scanned. Emitting the plain form (aria-label); if this repo hides ` +
        `label text in a component instead, this patch will need reworking in review.`,
    };
  }

  if (ariaLabel === visuallyHidden) {
    return {
      ...base,
      mechanism: PLAIN_FORM,
      measured: false,
      note:
        `house style is tied (${ariaLabel} aria-label vs ${visuallyHidden} visually-hidden across ` +
        `${files.length} file(s)), which is not a majority. Emitting the plain form (aria-label) rather ` +
        `than guessing which side of a migration this repo is on.`,
    };
  }

  if (ariaLabel > visuallyHidden) {
    return {
      ...base,
      mechanism: 'aria-label',
      measured: true,
      note:
        `house style: aria-label, by ${ariaLabel} usage(s) to ${visuallyHidden} across ` +
        `${files.length} file(s) scanned.`,
    };
  }

  const ranked = [...tokens.values()].sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1));
  const top = ranked[0] as { kind: 'component' | 'class'; name: string; n: number };
  const runnerUp = ranked[1];
  if (runnerUp && runnerUp.n === top.n) {
    return {
      ...base,
      mechanism: PLAIN_FORM,
      measured: false,
      note:
        `visually-hidden text is this repo's majority idiom (${visuallyHidden} vs ${ariaLabel} aria-label), ` +
        `but its spelling is ambiguous — ${ranked
          .filter((t) => t.n === top.n)
          .map((t) => t.name)
          .join(' and ')} are equally common. Emitting the plain form (aria-label) rather than inventing ` +
        `a spelling; a reviewer should pick one.`,
    };
  }

  return {
    ...base,
    mechanism: 'visually-hidden',
    token: { kind: top.kind, name: top.name },
    measured: true,
    note:
      `house style: visually-hidden text via ${top.kind === 'component' ? `<${top.name}>` : `class="${top.name}"`}, ` +
      `by ${visuallyHidden} usage(s) to ${ariaLabel} aria-label across ${files.length} file(s) scanned.`,
  };
}

/**
 * The markup that gives `element` the name `name`, in the measured style.
 *
 * Returns either an attribute to set on the open tag, or a child node to insert
 * as the control's first child. The caller has to handle both — which is the
 * point: a codemod that can only express one of them cannot follow house style
 * even when it has measured it correctly.
 */
export function nameEmission(style: HouseStyle, name: string): { kind: 'attribute'; name: 'aria-label'; value: string } | { kind: 'child'; markup: string } {
  if (style.mechanism === 'aria-label' || !style.token) {
    return { kind: 'attribute', name: 'aria-label', value: name };
  }
  const escaped = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (style.token.kind === 'component') {
    return { kind: 'child', markup: `<${style.token.name}>${escaped}</${style.token.name}>` };
  }
  return { kind: 'child', markup: `<span class="${style.token.name}">${escaped}</span>` };
}

function count(text: string, pattern: RegExp): number {
  let n = 0;
  for (const _ of text.matchAll(pattern)) n++;
  return n;
}

function bump(
  map: Map<string, { kind: 'component' | 'class'; name: string; n: number }>,
  kind: 'component' | 'class',
  name: string,
): void {
  const key = `${kind}:${name}`;
  const entry = map.get(key) ?? { kind, name, n: 0 };
  entry.n++;
  map.set(key, entry);
}
