import type { Locator } from 'playwright';

/**
 * True when a locator's ARIA snapshot describes a DESCENDANT rather than the
 * element itself.
 *
 * Playwright omits roleless "generic" containers from the snapshot, so the
 * snapshot of such a container is really its children's. Parsing the first node
 * line then asserts the expectation against a descendant — a plain `<div>`
 * satisfying `role: 'tab'`, or three ARIA-AT priority-1 assertions passing
 * against a bare wrapper.
 *
 * This lives in its own module because it was once implemented inside a single
 * gate, and a later shared reader re-opened the defect by not calling it. Any
 * code path that turns a selector into an accessible node must go through here.
 */
export async function isRetargetedToDescendant(locator: Locator, yaml: string): Promise<boolean> {
  const trimmed = yaml.trim();
  if (trimmed === '') return false;

  // A node with a role always produces exactly one root. More than one means the
  // element contributed nothing of its own — including the case where a leading
  // text node pushes the real element to the second line.
  const topLevel = trimmed.split('\n').filter((line) => /^-\s/.test(line));
  if (topLevel.length > 1) return true;

  const children = locator.locator(':scope > *');
  const count = await children.count();
  if (count === 0) return false;

  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    parts.push((await children.nth(i).ariaSnapshot()).trim());
  }
  const present = parts.filter(Boolean);
  if (present.length === 0) return false;

  // Deduplicate before comparing.
  //
  // `:scope > *` PIERCES shadow DOM, so a custom element with both a shadow
  // subtree and slotted light children reports the same accessible child
  // twice: `combined` became "X\nX" while the host's own snapshot was "X", the
  // comparison failed, and the guard declined to fire. The wrapper's snapshot —
  // which is really its descendant's — was then read as the wrapper's own.
  //
  // Measured on a roleless `<sv-tab>` wrapping a `<slot>`: three ARIA-AT
  // priority-1 assertions (role, name, state) all PASSED against an element
  // whose real computed role is `generic`. That is the majority evidence route
  // — 317 of 395 assertions go through the ARIA snapshot, not CDP — and it is
  // the component-harness shape the first adopter uses.
  //
  // Two identical *light-DOM* siblings cannot be confused with this: a roleless
  // parent of two children yields two top-level lines, which the check above
  // already catches.
  const unique = [...new Set(present)];
  if (unique.join('\n') === trimmed) return true;

  // The retarget signature directly: the element's entire snapshot IS one of
  // its children's. Catches a host whose shadow and slotted subtrees differ,
  // where deduplication alone would not line the strings up.
  return unique.some((child) => child === trimmed);
}

/** Reason string used wherever retargeting is detected, so it reads identically. */
export const RETARGET_REASON =
  'this selector has no accessible role of its own, so the snapshot describes a ' +
  'descendant — target the element that carries the role';
