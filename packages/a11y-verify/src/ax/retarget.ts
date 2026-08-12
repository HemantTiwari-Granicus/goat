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
  const combined = parts.filter(Boolean).join('\n');
  return combined !== '' && combined === trimmed;
}

/** Reason string used wherever retargeting is detected, so it reads identically. */
export const RETARGET_REASON =
  'this selector has no accessible role of its own, so the snapshot describes a ' +
  'descendant — target the element that carries the role';
