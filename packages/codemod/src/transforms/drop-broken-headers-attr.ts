/**
 * Remove a `headers` attribute that points nowhere useful. ACT `a25f45`,
 * SC 1.3.1, oracle `td-headers-attr`.
 *
 * `headers` exists to say which header cells describe a data cell, for tables
 * too irregular for row/column inference. When its ids do not resolve — a typo,
 * a header in a *different* table, an id on a `<span>` rather than a cell — a
 * screen reader announces the cell with no header context at all, and the table
 * is read as a grid of bare numbers.
 *
 * **The fix is to delete the attribute, not to repair it.** `headers="headOfColumn1"`
 * beside a `<th id="headerOfColumn1">` is obviously a typo, and repairing it is
 * exactly the authoring this project keeps out of the fix path: the "obvious"
 * target is a guess, and a `headers` pointing confidently at the *wrong* header
 * is worse than none, because it is announced as fact. With the attribute gone
 * the browser falls back to implicit row/column association, which is what a
 * table without `headers` has always used.
 *
 * Four ways the corpus breaks it, and all four resolve to the same delete:
 *
 *   - an id that exists nowhere                          (`de7be114…`)
 *   - an id belonging to a cell in another table         (`5299339c…`)
 *   - a cell naming itself                               (`a376cd9a…`)
 *   - an id on a `<span>` inside a cell, not on the cell (`48a474d8…`)
 *
 * Scoping is per `<table>` extent rather than per document, because "the same
 * table" is the rule. A second table's ids are as unreachable as a misspelling.
 */

import { getAttribute, removeAttribute } from '../html/attrs.js';
import { applyEdits, elementExtent, type RangeEdit } from '../html/edit.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { rejectSectionParam, type Transform } from './kit.js';

export const dropBrokenHeadersAttr: Transform = (context) => {
  const scoped = rejectSectionParam(context, 'it scopes by <table> extent, which is the boundary this rule defines');
  if (scoped) return scoped;

  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    const fileEdits: RangeEdit[] = [];

    for (const table of eachOpenTag(file.text).filter((t) => t.name === 'table')) {
      const extent = elementExtent(file.text, 'table', table.index, table.index + table.tag.length);
      if (!extent) {
        notes.push('skipped a <table> with no matching close tag — its extent, and so "the same table", is undecidable');
        continue;
      }
      const body = extent.inner;
      const base = table.index + table.tag.length;

      // Ids of the CELLS in this table. An id on a <span> inside a cell is not a
      // cell id — 48a474d8 is exactly that, and treating the id as reachable
      // because it exists somewhere is how this check quietly passes.
      // Cells belonging to a NESTED table are not this table's cells. Including
      // them made the outer and inner passes both decide to remove the same
      // attribute, producing two identical RangeEdits — which `applyEdits`
      // correctly refuses, turning the whole run into an io-error.
      const nested: { start: number; end: number }[] = [];
      for (const t of eachOpenTag(body).filter((t) => t.name === 'table')) {
        const e = elementExtent(body, 'table', t.index, t.index + t.tag.length);
        nested.push({ start: t.index, end: e ? e.end : t.index + t.tag.length });
      }
      const cells = eachOpenTag(body)
        .filter((t) => t.name === 'td' || t.name === 'th')
        .filter((t) => !nested.some((n) => t.index >= n.start && t.index < n.end));
      const cellIds = new Map<string, number>();
      for (const c of cells) {
        const id = getAttribute(c.tag, 'id')?.value;
        if (id !== undefined && id.trim() !== '') cellIds.set(id, c.index);
      }

      for (const cell of cells) {
        const headers = getAttribute(cell.tag, 'headers');
        if (headers?.value === undefined) continue;

        const tokens = headers.value.trim().split(/\s+/).filter((t) => t !== '');
        const ownId = getAttribute(cell.tag, 'id')?.value;
        const unresolved = tokens.filter((t) => !cellIds.has(t));
        // A cell is not its own header. axe's `td-headers-attr` fails this, and
        // it is the one break that an "does the id exist in this table" check
        // gets wrong — the id resolves perfectly, to the wrong kind of thing.
        const selfReferential = ownId !== undefined && tokens.includes(ownId);

        if (tokens.length > 0 && unresolved.length === 0 && !selfReferential) continue;

        const next = removeAttribute(cell.tag, 'headers');
        if (next.tag === cell.tag) continue;

        const at = base + cell.index;
        fileEdits.push({ start: at, end: at + cell.tag.length, replacement: next.tag });
        const why =
          tokens.length === 0
            ? 'it was empty'
            : selfReferential && unresolved.length === 0
              ? `it named the cell's own id "${ownId}", and a cell is not its own header`
              : `${unresolved.map((u) => `"${u}"`).join(', ')} ${unresolved.length === 1 ? 'is not a cell' : 'are not cells'} in this table`;
        changes.push(
          `removed headers="${headers.value}" from <${cell.name}> — ${why}; the table falls back to implicit row/column association`,
        );
        attributeChanges.push({ path: file.path, op: 'remove', name: 'headers', value: headers.value, element: cell.tag });
      }
    }

    if (fileEdits.length === 0) continue;
    const applied = applyEdits(file.text, fileEdits);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);
    changedFiles.push({ path: file.path, before: file.text, after: applied.text });
  }

  if (changes.length === 0) {
    return refuse(
      'target-not-found',
      'every headers attribute resolves to another cell in its own table',
      notes.length ? notes : ['scanned every <table> in the supplied files'],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
