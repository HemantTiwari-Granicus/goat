/**
 * Structured failing-node facts for the ledger fingerprint (LEARNING.md §1,
 * Decision B).
 *
 * Collected at step 5 from the live DOM. **Not part of the oracle verdict** and
 * must not enter calibration / eval baselines — only the ledger writer reads it.
 * Attribute *names* only; values are discarded. Never parses ticket prose.
 */
export interface NodeFacts {
  readonly tag: string;
  readonly role: string | null;
  /** Attribute names only. Values are discarded before fingerprinting. */
  readonly attributeNames: readonly string[];
  /** Parent landmark kind, or null when unknown / none. */
  readonly parentLandmark: string | null;
}

/**
 * Read structured facts for the first element matching `selector`.
 * Returns null when nothing matches or the page cannot answer.
 */
export async function captureNodeFacts(
  page: { evaluate: (fn: (sel: string) => unknown, sel: string) => Promise<unknown> },
  selector: string,
): Promise<NodeFacts | null> {
  if (!selector || !selector.trim()) return null;
  try {
    const raw = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el || !(el instanceof Element)) return null;
      const tag = el.tagName.toLowerCase();
      const roleAttr = el.getAttribute('role');
      const names: string[] = [];
      for (const attr of Array.from(el.attributes)) {
        names.push(attr.name);
      }
      let landmark: string | null = null;
      let cur: Element | null = el.parentElement;
      const landmarkRoles = new Set([
        'main',
        'navigation',
        'complementary',
        'banner',
        'contentinfo',
        'form',
        'search',
        'region',
      ]);
      const fromTag: Record<string, string> = {
        main: 'main',
        nav: 'navigation',
        aside: 'complementary',
        header: 'banner',
        footer: 'contentinfo',
        form: 'form',
      };
      while (cur) {
        const r = (cur.getAttribute('role') || '').toLowerCase();
        const t = cur.tagName.toLowerCase();
        if (r && landmarkRoles.has(r)) {
          landmark = r;
          break;
        }
        if (fromTag[t]) {
          landmark = fromTag[t]!;
          break;
        }
        cur = cur.parentElement;
      }
      return {
        tag,
        role: roleAttr && roleAttr.trim() !== '' ? roleAttr.trim() : null,
        attributeNames: names,
        parentLandmark: landmark,
      };
    }, selector);
    if (!raw || typeof raw !== 'object') return null;
    const o = raw as {
      tag?: unknown;
      role?: unknown;
      attributeNames?: unknown;
      parentLandmark?: unknown;
    };
    if (typeof o.tag !== 'string' || !o.tag) return null;
    return {
      tag: o.tag,
      role: typeof o.role === 'string' ? o.role : null,
      attributeNames: Array.isArray(o.attributeNames)
        ? o.attributeNames.filter((n): n is string => typeof n === 'string')
        : [],
      parentLandmark: typeof o.parentLandmark === 'string' ? o.parentLandmark : null,
    };
  } catch {
    return null;
  }
}
