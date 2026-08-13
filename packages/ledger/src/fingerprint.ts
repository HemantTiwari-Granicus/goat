/**
 * Node fingerprint (LEARNING.md §1 / Decision B).
 *
 * Deterministic structural hash of the failing node from **structured** facts
 * only: tag, role, attribute *names* (not values), parent landmark kind.
 *
 * Never absolute URLs or filesystem paths. Never parsed from prose or HTML
 * snippets — parsing prose into an identity key is the vibes failure §1
 * forbids, and class-tier recall ranks on this key.
 */
import { createHash } from 'node:crypto';

const LANDMARKS = new Set([
  'main',
  'navigation',
  'nav',
  'complementary',
  'aside',
  'banner',
  'header',
  'contentinfo',
  'footer',
  'form',
  'search',
  'region',
]);

/** Structured failing-node facts. Attribute *names* only; values discarded. */
export interface NodeFacts {
  readonly tag: string;
  readonly role: string | null;
  readonly attributeNames: readonly string[];
  readonly parentLandmark: string | null;
}

/** @deprecated Prefer {@link NodeFacts}. Same shape. */
export type NodeFingerprintInput = NodeFacts;

/**
 * Canonical string form (inspectable in a diff), then a short content hash so
 * ordering/normalisation quirks cannot invent two identities for one node.
 */
export function fingerprintNode(input: NodeFacts): string {
  const tag = normaliseToken(input.tag) || 'unknown';
  const role = input.role === null || input.role === undefined ? '' : normaliseToken(input.role);
  const attrs = uniqueSorted(
    input.attributeNames.map(normaliseToken).filter((a) => a.length > 0 && !isNoiseAttr(a)),
  );
  const landmark = normaliseLandmark(input.parentLandmark);

  const canonical = [
    `tag=${tag}`,
    `role=${role || '-'}`,
    `attrs=${attrs.join(',') || '-'}`,
    `landmark=${landmark || '-'}`,
  ].join('|');

  const digest = createHash('sha256').update(canonical).digest('hex').slice(0, 16);
  return `${tag}|role=${role || '-'}|attrs=${attrs.join(',') || '-'}|landmark=${landmark || '-'}#${digest}`;
}

/**
 * Fingerprint from structured facts only.
 *
 * Accepts the same bag as {@link fingerprintNode} plus optional aliases used by
 * the ledger writer. **Does not parse HTML snippets or free-text `actual`
 * strings** — Decision B. Callers that still hold a snippet must extract
 * structured fields first (runner `captureNodeFacts`).
 */
export function fingerprintFromEvidence(evidence: {
  readonly tag?: string | null;
  readonly role?: string | null;
  readonly attributeNames?: readonly string[];
  readonly parentLandmark?: string | null;
}): string {
  return fingerprintNode({
    tag: evidence.tag?.trim() || 'unknown',
    role: evidence.role?.trim() || null,
    attributeNames: evidence.attributeNames ?? [],
    parentLandmark: evidence.parentLandmark ?? null,
  });
}

/**
 * Attribute names from an opening-tag snippet. Values are ignored.
 *
 * Kept for tests and offline fixtures that already hold markup. **Not used on
 * the recall path** — Decision B routes fingerprints through structured facts.
 */
export function attributeNamesFromSnippet(snippet: string): string[] {
  const names: string[] = [];
  const body = snippet.replace(/^<\s*\/?\s*[A-Za-z][\w:-]*/u, '');
  const re = /\s+([:@A-Za-z_][\w:.-]*)(?:=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gu;
  for (const m of body.matchAll(re)) {
    const name = m[1];
    if (name) names.push(name);
  }
  return uniqueSorted(names.map(normaliseToken).filter(Boolean));
}

export function normaliseLandmark(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const t = normaliseToken(value);
  if (!t) return null;
  if (t === 'nav') return 'navigation';
  if (t === 'header') return 'banner';
  if (t === 'footer') return 'contentinfo';
  if (t === 'aside') return 'complementary';
  return LANDMARKS.has(t) ? t : null;
}

function normaliseToken(value: string): string {
  return value.trim().toLowerCase();
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Framework / presentational noise that must not mint a new identity. */
function isNoiseAttr(name: string): boolean {
  return (
    name === 'class' ||
    name === 'style' ||
    name === 'id' ||
    name.startsWith('data-') ||
    name.startsWith('on')
  );
}
