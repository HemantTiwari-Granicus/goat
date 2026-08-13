/**
 * A line diff, only as clever as it needs to be.
 *
 * Two consumers: `checkScope`, which reads `linesChanged` (added + removed) and
 * refuses a patch above the spec's ceiling; and review, which reads the hunks.
 *
 * The eval harness used to count changed lines as a *multiset* symmetric
 * difference — every line present in one side and not the other. That is a fine
 * magnitude and a useless position: it cannot say *where*, so it cannot produce
 * a hunk, and moving a line reads as two changes. Common prefix/suffix trimming
 * plus an LCS over the remainder gives both, and on files this size costs
 * nothing. The LCS is quadratic, so it is bounded and falls back to the multiset
 * count when a file is too large — a wrong hunk list would be worse than none.
 */

import { splitLines } from './text.js';

export interface LineDiff {
  readonly linesAdded: number;
  readonly linesRemoved: number;
  readonly hunks: readonly {
    readonly beforeStart: number;
    readonly beforeLines: readonly string[];
    readonly afterStart: number;
    readonly afterLines: readonly string[];
  }[];
  /** False when the file was too large to align; counts are still exact-ish. */
  readonly positioned: boolean;
}

/**
 * Above this many *changed* lines on either side, skip the alignment.
 *
 * The table is `(n+1)(m+1)` Int32s, so the ceiling is a memory budget as much as
 * a time one: 2000 × 2000 is 16MB, and it applies to the middle after the common
 * prefix and suffix are trimmed — which for a codemod's diff is a handful of
 * lines, not a file.
 */
const LCS_LINE_CEILING = 2000;

/**
 * Split for ANALYSIS, not reconstruction — see `text.ts`. A target file can be
 * CRLF throughout regardless of the host OS running this bot, and it must diff
 * exactly as its LF twin would rather than reporting a changed line for every
 * one a stray `\r` happened to land on.
 */
export function diffLines(before: string, after: string): LineDiff {
  const a = splitLines(before);
  const b = splitLines(after);

  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
    tail++;
  }

  const aMid = a.slice(head, a.length - tail);
  const bMid = b.slice(head, b.length - tail);

  if (aMid.length === 0 && bMid.length === 0) {
    return { linesAdded: 0, linesRemoved: 0, hunks: [], positioned: true };
  }

  if (aMid.length > LCS_LINE_CEILING || bMid.length > LCS_LINE_CEILING) {
    const { added, removed } = multisetCounts(aMid, bMid);
    return {
      linesAdded: added,
      linesRemoved: removed,
      hunks: [
        {
          beforeStart: head + 1,
          beforeLines: aMid,
          afterStart: head + 1,
          afterLines: bMid,
        },
      ],
      positioned: false,
    };
  }

  const ops = align(aMid, bMid);

  const hunks: { beforeStart: number; beforeLines: string[]; afterStart: number; afterLines: string[] }[] = [];
  let linesAdded = 0;
  let linesRemoved = 0;
  let ai = head;
  let bi = head;
  let open: { beforeStart: number; beforeLines: string[]; afterStart: number; afterLines: string[] } | null = null;

  for (const op of ops) {
    if (op.kind === 'same') {
      if (open) {
        hunks.push(open);
        open = null;
      }
      ai++;
      bi++;
      continue;
    }
    open ??= { beforeStart: ai + 1, beforeLines: [], afterStart: bi + 1, afterLines: [] };
    if (op.kind === 'remove') {
      open.beforeLines.push(op.line);
      linesRemoved++;
      ai++;
    } else {
      open.afterLines.push(op.line);
      linesAdded++;
      bi++;
    }
  }
  if (open) hunks.push(open);

  return { linesAdded, linesRemoved, hunks, positioned: true };
}

type Op = { kind: 'same' | 'remove' | 'add'; line: string };

/** Textbook LCS backtrack. Deterministic tie-break: prefer removals first. */
function align(a: readonly string[], b: readonly string[]): Op[] {
  const n = a.length;
  const m = b.length;
  // (n+1) x (m+1) table, flattened.
  const table = new Int32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => table[i * (m + 1) + j] ?? 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * (m + 1) + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: 'same', line: a[i] as string });
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      ops.push({ kind: 'remove', line: a[i] as string });
      i++;
    } else {
      ops.push({ kind: 'add', line: b[j] as string });
      j++;
    }
  }
  while (i < n) ops.push({ kind: 'remove', line: a[i++] as string });
  while (j < m) ops.push({ kind: 'add', line: b[j++] as string });
  return ops;
}

function multisetCounts(a: readonly string[], b: readonly string[]): { added: number; removed: number } {
  const bag = new Map<string, number>();
  for (const line of a) bag.set(line, (bag.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of b) {
    const n = bag.get(line) ?? 0;
    if (n > 0) bag.set(line, n - 1);
    else added++;
  }
  let removed = 0;
  for (const n of bag.values()) removed += n;
  return { added, removed };
}
