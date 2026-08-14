import picomatch from 'picomatch';
import { DEFAULT_DENIED_WRITE_PATHS, type Scope } from './schema.js';

/**
 * Enforce a spec's write boundary against an actual patch.
 *
 * The schema has carried `allowedWritePaths`, `deniedWritePaths`,
 * `maxFilesChanged` and `maxLinesChanged` since the beginning, and until now
 * **nothing read them.** `schema.ts` states the intent — *"compiled into mount
 * permissions, which is how 'the agent may not edit the test that defines its
 * own success' becomes structural"* — and review confirmed there was no
 * consumer anywhere outside the schema's own tests. A declared boundary that
 * nothing checks is a comment.
 *
 * That gap has already cost something measurable: a deterministic transform in
 * `eval/phase2/fix.mjs` silently stripped an `aria-label` from a section the
 * ticket never mentioned, and **every gate stayed green**, because the oracle
 * only inspects the subtree the assertions name. G5 is the gate that would see
 * such a change in the page; this is the check that sees it in the diff.
 *
 * Deliberately pure: it takes a description of a patch, not a filesystem. That
 * keeps it usable from the fixer, a future runner, a pre-commit check and the
 * eval harness alike, and testable without touching disk.
 */

export interface PatchFile {
  /** Repo-relative, POSIX separators. */
  readonly path: string;
  /** Lines added plus lines removed for this file. */
  readonly linesChanged: number;
}

/**
 * **Who authored a patch.** Read downstream — by the SCM adapter that opens the
 * PR — never by a gate.
 *
 * Three producers, and the distinction is a product decision rather than a
 * technical one: *an AI-authored patch never auto-merges; it always ends in a
 * human PR.* A deterministic transform is `codemod:<transform-name>`; a patch a
 * model wrote is `model:<host>`, e.g. `model:cursor-agent`; a ledger replay is
 * `replay:<recordId>` and also never auto-merges (a recurrence usually means
 * something upstream keeps reintroducing the defect). Nothing about
 * verification changes — the oracle does not care who wrote the patch, which is
 * the whole reason a second provider could be added behind one seam — so this
 * field exists for the **merge** decision and for the PR body, and for nothing
 * else.
 *
 * It lives here, in the package with no dependencies, because the runner emits
 * it and the SCM adapter consumes it and neither may import the other.
 *
 * **Absent is not "codemod".** A patch carrying no provenance is a patch from a
 * provider that predates this field or forgot to set it, and the safe reading of
 * an unknown author is the one that cannot auto-merge — so a consumer treats
 * absence as model-authored. Stating that here rather than in each consumer is
 * what keeps the fail-safe direction from being re-decided per adapter.
 */
export type PatchProvenance = `codemod:${string}` | `model:${string}` | `replay:${string}`;

/**
 * Skill ids ride `PatchProvenance` as a suffix: `model:cursor-agent+skills:id1,id2`.
 *
 * Sorted, comma-joined, deterministic. The SCM classifier only cares whether the
 * string starts with `codemod:`; the skills suffix stays on the model-authored
 * (human PR) side. Absence of the marker means no skill was in the prompt.
 */
export const SKILLS_PROVENANCE_MARKER = '+skills:';

/**
 * Recalled exemplar ticket keys ride provenance as `+recall:T1,T2` (LEARNING.md
 * §5). Sorted, comma-joined, deterministic. Visible in the step-7 line and the
 * PR body via the existing provenance renderer.
 */
export const RECALL_PROVENANCE_MARKER = '+recall:';

/**
 * Stamp skill ids onto an author provenance. Empty input is a no-op. Re-stamping
 * replaces any prior `+skills:` suffix so the field stays idempotent.
 */
export function withSkillIds(
  provenance: PatchProvenance,
  skillIds: readonly string[],
): PatchProvenance {
  const ids = [
    ...new Set(
      skillIds
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    ),
  ].sort();
  const base = stripMarker(provenance, SKILLS_PROVENANCE_MARKER);
  if (ids.length === 0) return base;
  return `${base}${SKILLS_PROVENANCE_MARKER}${ids.join(',')}` as PatchProvenance;
}

/** Skill ids recorded on a provenance string, or empty when none. */
export function skillIdsFromProvenance(
  provenance: string | undefined,
): readonly string[] {
  return idsFromMarker(provenance, SKILLS_PROVENANCE_MARKER);
}

/** Stamp recalled ticket keys onto provenance. Idempotent. */
export function withRecallTickets(
  provenance: PatchProvenance,
  tickets: readonly string[],
): PatchProvenance {
  const ids = [
    ...new Set(
      tickets
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    ),
  ].sort();
  const base = stripMarker(provenance, RECALL_PROVENANCE_MARKER);
  if (ids.length === 0) return base;
  return `${base}${RECALL_PROVENANCE_MARKER}${ids.join(',')}` as PatchProvenance;
}

/** Recalled ticket keys on a provenance string, or empty when none. */
export function recallTicketsFromProvenance(
  provenance: string | undefined,
): readonly string[] {
  return idsFromMarker(provenance, RECALL_PROVENANCE_MARKER);
}

function stripMarker(provenance: PatchProvenance, marker: string): PatchProvenance {
  const i = provenance.indexOf(marker);
  if (i < 0) return provenance;
  const after = provenance.slice(i + marker.length);
  const next = after.indexOf('+');
  const without =
    next < 0 ? provenance.slice(0, i) : `${provenance.slice(0, i)}${after.slice(next)}`;
  return without.replace(/\+$/, '') as PatchProvenance;
}

function idsFromMarker(provenance: string | undefined, marker: string): readonly string[] {
  if (typeof provenance !== 'string' || provenance.trim() === '') return [];
  const i = provenance.indexOf(marker);
  if (i < 0) return [];
  // Stop at the next `+` marker so skills and recall can coexist in either order.
  const rest = provenance.slice(i + marker.length);
  const next = rest.indexOf('+');
  const payload = next < 0 ? rest : rest.slice(0, next);
  return payload
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export type ScopeViolation =
  | { kind: 'path-not-allowed'; path: string }
  | { kind: 'path-denied'; path: string; pattern: string }
  | { kind: 'too-many-files'; changed: number; limit: number }
  | { kind: 'too-many-lines'; changed: number; limit: number };

export interface ScopeCheck {
  readonly ok: boolean;
  readonly violations: readonly ScopeViolation[];
  /** One line per violation, in the shape a refusal comment should quote. */
  readonly reasons: readonly string[];
}

/**
 * Check a patch against a scope. Refuses on the first thing that is wrong in
 * *every* dimension, rather than short-circuiting, so a caller can report all
 * of it at once instead of making the fixer discover the limits one run at a
 * time.
 */
export function checkScope(scope: Scope, files: readonly PatchFile[]): ScopeCheck {
  const violations: ScopeViolation[] = [];

  const denied = scope.deniedWritePaths ?? DEFAULT_DENIED_WRITE_PATHS;
  const isAllowed = picomatch(scope.allowedWritePaths as string[]);

  for (const file of files) {
    // Normalise before matching: a patch that reports `./src/x` or a Windows
    // separator must not slip past a glob written for POSIX paths.
    const path = normalise(file.path);

    // Deny wins over allow, always. The allow list has to be broad enough to
    // match an unknown repo's layout, so the deny list is the only thing
    // keeping it from admitting the verifier's own source.
    const hit = denied.find((pattern) => picomatch(pattern)(path));
    if (hit) {
      violations.push({ kind: 'path-denied', path, pattern: hit });
      continue;
    }
    if (!isAllowed(path)) violations.push({ kind: 'path-not-allowed', path });
  }

  if (files.length > scope.maxFilesChanged) {
    violations.push({
      kind: 'too-many-files',
      changed: files.length,
      limit: scope.maxFilesChanged,
    });
  }

  const totalLines = files.reduce((n, f) => n + f.linesChanged, 0);
  if (totalLines > scope.maxLinesChanged) {
    violations.push({
      kind: 'too-many-lines',
      changed: totalLines,
      limit: scope.maxLinesChanged,
    });
  }

  return {
    ok: violations.length === 0,
    violations,
    reasons: violations.map(describe),
  };
}

/**
 * `a/../b` resolves to `b`, `./b` to `b`, and backslashes to forward slashes.
 *
 * Without this a traversal segment could satisfy an allow glob by its literal
 * prefix while pointing somewhere else entirely — the boundary would be
 * checking a string rather than a location.
 */
function normalise(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

function describe(v: ScopeViolation): string {
  switch (v.kind) {
    case 'path-denied':
      return `${v.path} is explicitly denied by the write boundary (matched ${v.pattern})`;
    case 'path-not-allowed':
      return `${v.path} is outside the spec's allowed write paths`;
    case 'too-many-files':
      return `the patch touches ${v.changed} files; this spec allows ${v.limit}`;
    case 'too-many-lines':
      return `the patch changes ${v.changed} lines; this spec allows ${v.limit}`;
  }
}
