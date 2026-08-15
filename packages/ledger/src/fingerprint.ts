/**
 * Node fingerprint (LEARNING.md §1).
 *
 * Deterministic structural hash of the failing node from baseline evidence:
 * tag, role, attribute *names* (not values), parent landmark kind.
 * Never absolute URLs or filesystem paths (the specId lesson). Must survive a
 * checkout moving.
 *
 * ## KNOWN GAP (F1/F2) — the fingerprint is degenerate on production evidence
 *
 * This function is correct on the shape its own tests feed it. It is
 * measurably NOT discriminating on the shape production evidence actually
 * has: most gates put a plain **string** in an assertion's `actual` (nothing
 * to read a role or attribute names off), and the one object payload that
 * exists — `summarise()` in `packages/a11y-verify/src/ax/node.ts` — returns
 * `{ role, name, states? }` with **no `tag` field at all**. So in real runs
 * `tag` is permanently `'unknown'` and `parentLandmark` is permanently
 * `null` unless a caller separately supplies `node` hints (which nothing in
 * this repo's runner wiring does yet). Two structurally unrelated tickets can
 * and do collapse to the identical fingerprint — pinned as a defect, not a
 * spec, by `packages/ledger/test/ledger.test.ts`'s "DEFECT PIN (F1/F2)" block.
 *
 * **Consequence for LEARNING.md §1: the class tier (same rule key + same node
 * fingerprint) is UNUSABLE today.** Any L1 recall work that ranks or filters
 * by fingerprint is ranking by a near-constant and must treat a class-tier
 * hit as no more informative than a rule-tier one until this is fixed.
 *
 * **The real fix is out of scope for the ledger package.** It means adding a
 * `tag` (and ideally a few more discriminating fields) to the oracle's
 * `summarise()` output in `@wcag-bot/a11y-verify`, which changes AX snapshot
 * output and risks moving the calibration hash and the oracle's measured
 * numbers (CALIBRATION.md) — that needs its own change with its own
 * number-neutrality proof, never bundled into a ledger fix. When it lands,
 * the DEFECT PIN test above must FAIL LOUDLY and be replaced, not relaxed.
 *
 * **Two more open gaps, worth naming here rather than losing:**
 * - **F10 — a run that dies before the runner reaches step 12 leaves NO row
 *   at all.** `packages/mcp-server/src/operations.ts`'s `unavailable` /
 *   `no-fixer` / `runner-error` statuses never reach `deps.ledger`, so the
 *   ledger under-counts exactly the failures LEARNING.md §2 calls
 *   first-class. `ledgerOutcomeLine` in `activate.ts` names this state
 *   explicitly ("no record … the run ended before the ledger step") so it is
 *   at least visible, but nothing back-fills the row.
 * - **Concurrent append is unverified.** Two runs appending to one tenant's
 *   `records.jsonl` both call `fs.appendFile`, and Node's docs do not commit
 *   to that being an atomic boundary for arbitrary payload sizes on every
 *   platform — a record here is small (well under a typical pipe/page
 *   buffer), so an interleaved write is unlikely, but "unlikely" is not
 *   "measured". No test in this branch exercises two concurrent writers.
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

export interface NodeFingerprintInput {
  readonly tag: string;
  readonly role: string | null;
  /** Attribute names only. Values are discarded. */
  readonly attributeNames: readonly string[];
  /** Parent landmark kind, or null when unknown / none. */
  readonly parentLandmark: string | null;
}

/**
 * Canonical string form (inspectable in a diff), then a short content hash so
 * ordering/normalisation quirks cannot invent two identities for one node.
 */
export function fingerprintNode(input: NodeFingerprintInput): string {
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
  // Human-readable prefix for triage; digest for identity.
  return `${tag}|role=${role || '-'}|attrs=${attrs.join(',') || '-'}|landmark=${landmark || '-'}#${digest}`;
}

/** Attribute names from an opening-tag snippet. Values are ignored. */
export function attributeNamesFromSnippet(snippet: string): string[] {
  const names: string[] = [];
  // `name="..."` / `name='...'` / bare `name` (boolean attrs). Stop at `>` /
  // `/>`. Never treat the tag name as an attribute.
  const body = snippet.replace(/^<\s*\/?\s*[A-Za-z][\w:-]*/u, '');
  const re = /\s+([:@A-Za-z_][\w:.-]*)(?:=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gu;
  for (const m of body.matchAll(re)) {
    const name = m[1];
    if (name) names.push(name);
  }
  return uniqueSorted(names.map(normaliseToken).filter(Boolean));
}

/**
 * Best-effort extraction from baseline assertion `actual` payloads (AX summarise
 * shape: `{ role, name, states? }`) plus optional DOM snippet / tag hints.
 */
export function fingerprintFromEvidence(evidence: {
  readonly tag?: string | null;
  readonly role?: string | null;
  readonly attributeNames?: readonly string[];
  readonly parentLandmark?: string | null;
  readonly snippet?: string | null;
  readonly actuals?: readonly unknown[];
}): string {
  let tag = evidence.tag?.trim() || '';
  let role = evidence.role?.trim() || '';
  const attrs = [...(evidence.attributeNames ?? [])];
  if (evidence.snippet) {
    attrs.push(...attributeNamesFromSnippet(evidence.snippet));
    if (!tag) {
      const m = /^<\s*([A-Za-z][\w:-]*)/u.exec(evidence.snippet.trim());
      if (m?.[1]) tag = m[1];
    }
  }
  for (const actual of evidence.actuals ?? []) {
    if (!actual || typeof actual !== 'object') continue;
    const o = actual as Record<string, unknown>;
    if (!role && typeof o['role'] === 'string') role = o['role'];
    if (o['states'] && typeof o['states'] === 'object' && o['states'] !== null) {
      attrs.push(...Object.keys(o['states'] as object).map((k) => `aria-${k}`));
    }
  }
  return fingerprintNode({
    tag: tag || 'unknown',
    role: role || null,
    attributeNames: attrs,
    parentLandmark: evidence.parentLandmark ?? null,
  });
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
