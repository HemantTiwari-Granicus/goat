/**
 * `renderDossierForBrief` — the dossier's brief-ready text block, under a hard
 * byte budget.
 *
 * **The truncation rule this module exists to enforce: when a budget forces a
 * cut, the DOSSIER is what gets cut — never the ticket, never the
 * assertions.** This module can only honour that rule by construction, not by
 * discipline: it receives nothing BUT a `ComponentDossier` and a byte budget —
 * it has never seen ticket text or assertion text, so there is nothing else
 * here for it to shorten. A caller composing a full brief keeps that guarantee
 * by reserving the dossier's own allocation up front (e.g.
 * `dossierBudget = totalBudget - ticketBytes - assertionBytes`) and calling
 * this with exactly that `maxBytes` — this function then guarantees its
 * OUTPUT never exceeds `maxBytes`, whatever the dossier's raw size, so the
 * rest of the caller's budget is never touched to make room for discovery.
 *
 * `maxBytes` is REQUIRED, not defaulted: `packages/fix-agent/src/types.ts`
 * fixes `MAX_PROMPT_BYTES = 120_000` as the whole prompt's ceiling (Linux's
 * `MAX_ARG_STRLEN`, see that file's own comment) — this package does not
 * import or duplicate that number, because how much of a 120K prompt a
 * dossier should be allowed is a brief-composition policy decision for
 * whoever assembles the brief (explicitly out of scope here — see the ticket:
 * "Do not wire this into ... any brief tooling"). Forcing the caller to state
 * a number rather than inheriting a silent default keeps that policy call
 * visible at the call site instead of buried in this package.
 *
 * Sections are dropped least-essential-first when the full render does not
 * fit: `knownQuirks` (free-text notes) before `consumers` (blast-radius
 * evidence) before `propChain` (navigation to the fix); the header (path, sha,
 * repo, harness address) is the last thing cut, and only ever at the raw byte
 * level, because it is the smallest and highest-value part of the block.
 */
import type { ComponentDossier, HarnessAddress, PropChainEntry, Researched } from './types.js';

export interface RenderDossierOptions {
  /** Hard ceiling on the rendered UTF-8 byte length. The result NEVER exceeds this. */
  readonly maxBytes: number;
}

export interface RenderedDossier {
  readonly text: string;
  /** True whenever `text` is not the full, untruncated render. */
  readonly truncated: boolean;
  /** `Buffer.byteLength(text, 'utf8')` — always `<= maxBytes` (given `maxBytes >= 0`). */
  readonly bytes: number;
}

function bytesOf(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}

/**
 * Truncate `text` to at most `maxBytes` UTF-8 bytes without splitting a
 * multi-byte codepoint.
 *
 * Verified empirically (not assumed) that this needs its own boundary walk:
 * `Buffer.subarray(0, n).toString('utf8')` on a cut that lands INSIDE a
 * multi-byte sequence does not cleanly drop the partial bytes — it emits one
 * U+FFFD replacement character (3 bytes) per broken lead byte, which can make
 * the RE-ENCODED string longer, in bytes, than the slice that produced it.
 * Cutting a 7-byte prefix of `"hello \u{1F600}"` (mid-emoji) redecodes to 9
 * bytes, not <= 7. Walking back to the nearest sequence boundary before
 * decoding is what keeps the output's byte length monotonic with the cut
 * point, which is required for the loop in `renderDossierForBrief` to
 * guarantee it never exceeds `maxBytes`.
 */
export function truncateToUtf8ByteBudget(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return text;
  let cut = maxBytes;
  // A UTF-8 continuation byte has its top two bits set to '10' (0x80..0xBF).
  // Walk back off any continuation bytes so `cut` lands on a sequence start.
  while (cut > 0 && (buf[cut]! & 0xc0) === 0x80) cut--;
  return buf.subarray(0, cut).toString('utf8');
}

function renderHarnessAddress(field: Researched<HarnessAddress>): string {
  if (field.status === 'unknown') return `_unknown${field.reason ? ` — ${field.reason}` : ' — not investigated'}_`;
  return field.value.kind === 'storybook'
    ? `Storybook story \`${field.value.storyId}\``
    : `Dev-server route \`${field.value.route}\``;
}

function renderHeader(dossier: ComponentDossier): string {
  return [
    '## Component dossier',
    '',
    `- **Path:** \`${dossier.componentPath}\``,
    `- **As of commit:** \`${dossier.derivedAtSha}\``,
    `- **Repo:** ${dossier.repoRoot}`,
    `- **Harness:** ${renderHarnessAddress(dossier.harnessAddress)}`,
  ].join('\n');
}

function renderStringList(title: string, field: Researched<readonly string[]>): string {
  if (field.status === 'unknown') {
    return `### ${title}\n\n_unknown${field.reason ? ` — ${field.reason}` : ' — not investigated'}_`;
  }
  if (field.value.length === 0) return `### ${title}\n\n_(none found)_`;
  return `### ${title}\n\n${field.value.map((v) => `- ${v}`).join('\n')}`;
}

function renderPropChain(field: Researched<readonly PropChainEntry[]>): string {
  if (field.status === 'unknown') {
    return `### Prop chain\n\n_unknown${field.reason ? ` — ${field.reason}` : ' — not investigated'}_`;
  }
  if (field.value.length === 0) return '### Prop chain\n\n_(none found)_';
  return `### Prop chain\n\n${field.value
    .map((e) => `- **${e.component}** (\`${e.file}\`): ${e.props.length > 0 ? e.props.join(', ') : '_(no props tracked)_'}`)
    .join('\n')}`;
}

const TRUNCATION_NOTE =
  '\n\n_[dossier truncated to fit its byte budget — this is a partial render; the ticket and ' +
  'assertions in this brief are NOT affected]_';

/**
 * Sections in KEEP-priority order (most important first). Truncation drops
 * from the end of this list, one section at a time, before ever touching the
 * header or falling back to a raw byte cut.
 */
function prioritizedSections(dossier: ComponentDossier): readonly { readonly name: string; readonly text: string }[] {
  return [
    { name: 'propChain', text: renderPropChain(dossier.propChain) },
    { name: 'consumers', text: renderStringList('Consumers', dossier.consumers) },
    { name: 'knownQuirks', text: renderStringList('Known quirks', dossier.knownQuirks) },
  ];
}

export function renderDossierForBrief(dossier: ComponentDossier, opts: RenderDossierOptions): RenderedDossier {
  const maxBytes = opts.maxBytes;
  // No non-empty string has zero or fewer bytes, so a non-positive budget can
  // only ever be honoured by the empty string. Handled up front rather than
  // falling out of the loop below so the function stays total for any input,
  // including a negative `maxBytes`, without throwing.
  if (maxBytes <= 0) return { text: '', truncated: true, bytes: 0 };

  const header = renderHeader(dossier);
  const sections = prioritizedSections(dossier);

  const assemble = (kept: readonly string[]): string => [header, ...kept].join('\n\n');

  for (let keep = sections.length; keep >= 0; keep--) {
    const truncated = keep < sections.length;
    const candidate = assemble(sections.slice(0, keep).map((s) => s.text));
    const withNote = truncated ? candidate + TRUNCATION_NOTE : candidate;
    const bytes = bytesOf(withNote);
    if (bytes <= maxBytes) {
      return { text: withNote, truncated, bytes };
    }
  }

  // Not even the bare header (plus a truncation note) fits. Try the header
  // alone, no note — still `truncated: true`, since real content is missing.
  const headerBytes = bytesOf(header);
  if (headerBytes <= maxBytes) {
    return { text: header, truncated: true, bytes: headerBytes };
  }

  // Last resort: the budget cannot fit even the identity line. Hard-cut at
  // the byte level (UTF-8-boundary-safe) rather than throw — a caller that
  // sized the budget this tight still gets SOMETHING back within budget,
  // never an exception and never a render that silently exceeds `maxBytes`.
  const hard = truncateToUtf8ByteBudget(header, maxBytes);
  return { text: hard, truncated: true, bytes: bytesOf(hard) };
}
