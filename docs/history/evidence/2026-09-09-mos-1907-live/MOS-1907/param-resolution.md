# MOS-1907 — resolving `selector` and `count` by measuring the live story

**Date:** 2026-09-09 · **Operator:** wcag-bot operator seat (no bot source changed)

## Why this file exists

`wcag classify --live` produced

```json
{ "key": "pattern:generic-wrapper-has-no-aria-label",
  "params": { "selector": "the <td> cells" }, "abstained": false }
```

(`docs/history/evidence/2026-09-09-batch/MOS-1907/classify-result.json`).

Two things are wrong with that as a compilable spec:

1. `"the <td> cells"` is English, not a CSS selector. `eval/mosaic/README.md`
   §"`--key` vs `--spec`" makes params real selectors, and resolving prose into a
   selector is a separate step that is **measured, never guessed**.
2. The template at `packages/gate0/src/patterns.ts:295-321` declares **two**
   required params — `selector` and `count`. The classifier filled one. That gap
   is a separate, already-reported bot defect (another agent is fixing it); this
   file only records how the operator filled the two slots by hand.

## Substrate under measurement

| | |
|---|---|
| repo | `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1907-live` |
| branch | `MOS-1907-dataview-td-aria-label` |
| base commit | `d0880692` (`origin/develop` at 2026-09-09T16:2x) |
| story | `components-dataview--playground` (title `Components/DataView`, export `Playground`) |
| args | **none** — `Playground.args` already sets `displayList: true`, `showCheckboxes: true`, `limit: 25`, `activeColumns: ["image","title","categories","created","rating"]` (`packages/storybook/stories/components/DataView/DataView.stories.tsx:1155`, `:751-758`) |
| iframe URL | `http://localhost:10021/iframe.html?id=components-dataview--playground&viewMode=story` |
| port | 10021 — from `packages/project-profile/profiles/sv-mosaic.json` `ui.port`, the same value `wcag drive` reads |

Stood up exactly the way `eval/mosaic/lib.mjs` does it (`installDeps` /
`buildEsm` / `startStorybookProcess`, lib.mjs:686-695, :520-536):

```
pnpm install --frozen-lockfile                                   # exit 0, 20s
pnpm --filter @simpleview/sv-mosaic build:esm                    # exit 0
pnpm --filter @simpleview/sv-mosaic-storybook exec storybook dev \
  -p 10021 --ci --no-open --disable-telemetry --exact-port --quiet
```

## What the DOM actually looks like

- `DataViewTd.tsx:30` puts `aria-label={ariaLabel}` on `StyledTd` (a `styled.td`).
- `DataViewTr.tsx:78-84` passes **both** `ariaLabel={column.label}` **and**
  `expandCell={true}` for every data column, and passes neither for the drag,
  bulk-check and actions cells.
- `expandCell` becomes a real class token on the `<td>`
  (`DataViewTd.tsx:24-29`, and `DataViewTd.styled.tsx` styles `&:not(.expandCell)`).
- `DataViewTBody.tsx` puts `data-testid="mos:DataView:tableBody"` on the `<tbody>`
  (`testIds.DATA_VIEW_TBODY`, `packages/mosaic/src/utils/testIds.ts:53`).

So "the data cells" is expressible **structurally**, without mentioning
`aria-label` at all. That matters: `td[aria-label]` would match 125 elements
today and **0** after the fix, and this repo's own `dom` gate turns a `count`
mismatch into a FAIL (`packages/a11y-verify/src/gates/dom.ts:122-131`) — so a
selector keyed on the defect attribute would not go green, it would go red for
the wrong reason, and with `count` omitted entirely it would go *vacuously*
green (`dom.ts:136-142`, `count: 0` passes). Structural selector it is.

## The measurement

Script: `scratchpad/measure.mjs` (reproduced below), 5 independent page loads,
each one waiting on `td.expandCell` the same way `withReadinessSetup`
(`packages/assertion-spec/src/index.ts:80-90`) waits on the spec's target
selector — this story has a deliberate 500 ms artificial delay
(`DataView.stories.tsx:54  const ARTIFICIAL_DELAY = 500`), so a naive count
taken at `load` would read 0.

```js
const CANDIDATES = [
  'td[aria-label]',
  'td.expandCell',
  'td:has(> div[data-testid="mos:DataView:tdInner"])',
  'tbody[data-testid="mos:DataView:tableBody"] td.expandCell',
  'td', 'th', 'th[scope="col"]',
  'tbody[data-testid="mos:DataView:tableBody"] tr',
];
// per load: await page.goto(URL, {waitUntil:'load'});
//           await page.waitForSelector('td.expandCell', {timeout: 30_000});
//           page.locator(sel).evaluateAll(els => ({
//             count: els.length,
//             withAriaLabel: els.filter(e => e.getAttribute('aria-label') !== null).length }))
```

Raw output, verbatim:

```
STABLE   "td[aria-label]"                                         count=[125,125,125,125,125] withAriaLabel=[125,125,125,125,125]
STABLE   "td.expandCell"                                          count=[125,125,125,125,125] withAriaLabel=[125,125,125,125,125]
STABLE   "td:has(> div[data-testid=\"mos:DataView:tdInner\"])"    count=[200,200,200,200,200] withAriaLabel=[125,125,125,125,125]
STABLE   "tbody[data-testid=\"mos:DataView:tableBody\"] td.expandCell" count=[125,125,125,125,125] withAriaLabel=[125,125,125,125,125]
STABLE   "td"                                                     count=[212,212,212,212,212] withAriaLabel=[125,125,125,125,125]
STABLE   "th"                                                     count=[12,12,12,12,12] withAriaLabel=[0,0,0,0,0]
STABLE   "th[scope=\"col\"]"                                      count=[0,0,0,0,0] withAriaLabel=[0,0,0,0,0]
STABLE   "tbody[data-testid=\"mos:DataView:tableBody\"] tr"       count=[25,25,25,25,25] withAriaLabel=[0,0,0,0,0]

--- sample td.expandCell outerHTML (load 1) ---
<td class="sc-kAkpmZ eUAGiH
				expandCell



			" aria-label="Image"><div class="


				" data-testid="mos:DataView:tdInner"><img class="transform_thumbnail" src="https://res.cloudinary.com/simpleview/image/upload/c_fill,h_75,w_75/v1542821844/clients/grandrapids/_OD_0354_c78fbb66-c75a-4804-9430-9af38ed8e9d5.jpg"></div></td>

--- sample td.expandCell class attribute ---
"sc-kAkpmZ eUAGiH \n\t\t\t\texpandCell\n\t\t\t\t\n\t\t\t\t\n\t\t\t\t\n\t\t\t"

--- distinct aria-label values on td[aria-label] ---
["Image","Title","Categories","Created","Rating"]

--- sample first th outerHTML ---
<th><span>Name</span></th>
```

**Count is stable, and the arithmetic checks out.** 25 rows × 5 active columns =
125. `tbody[...] tr` = 25 confirms the page-1 row count (`limit: 25`, dataset is
304 rows — `example/rawData.json`), and the five distinct `aria-label` values are
exactly the five `activeColumns` labels. The 500 ms delay does **not** make the
count unstable once the readiness wait is applied: the rows arrive in one React
commit, so "one `td.expandCell` exists" and "all 125 exist" are the same moment.
Without the wait it would be unstable — 0 then 125 — which is precisely why
`withReadinessSetup` is on this path.

The other numbers, for the record: `td` = 212 and
`td:has(> div[data-testid="mos:DataView:tdInner"])` = 200 because every row also
carries a drag cell, a bulk-check cell and an actions cell (200 = 25 × 8), plus
12 further `<td>` outside the tbody.

## Resolved params

```
selector = tbody[data-testid="mos:DataView:tableBody"] td.expandCell
count    = 125
```

Chosen over bare `td.expandCell` (identical count) because the story renders a
**second, unrelated table** — see the `<th>` probe below — and scoping to the
DataView tbody by its stable test id means the spec cannot silently start
counting someone else's cells. Chosen over `td[aria-label]` because that selector
matches nothing after a correct fix, which is this repo's founding defect class:
an assertion that goes green by disappearing.

**The property this pins:** *the 125 data cells of the DataView list still exist
and none of them carries `aria-label`.* Baseline must FAIL on the second clause
(125/125 carry it today); a correct fix must keep the first clause true.

## `<th>` probe — why the second half of this ticket is NOT covered

Script `scratchpad/probe-th.mjs`, same substrate:

```
[0] <th><span>Name</span></th>
[1] <th><span>Description</span></th>
[2] <th><span>Default</span></th>
[3] <th><span>Control </span></th>
[4] <th class="sc-ggpjZP PfHRN bulk"></th>
[5] <th class="sc-ggpjZP PfHRN bulk" colspan="1"><label class="MuiFormControlLabel-root ...
[6] <th class="sc-ggpjZP PfHRN"><span class="columnHeader">Actions</span></th>
[7] <th class="sc-ggpjZP PfHRN "><span class="columnHeader" data-testid="mos:DataView:thInner">Image<svg ...
[8] <th class="sc-ggpjZP PfHRN sortable active "><span class="columnHeader" data-testid="mos:DataView:thInner">Title<svg ...
[9] <th class="sc-ggpjZP PfHRN "><span class="columnHeader" data-testid="mos:DataView:thInner">Categories<svg ...
[10] <th class="sc-ggpjZP PfHRN sortable "><span class="columnHeader" data-testid="mos:DataView:thInner">Created<svg ...
[11] <th class="sc-ggpjZP PfHRN "><span class="columnHeader" data-testid="mos:DataView:thInner">Rating<svg ...

DataView column-header th (th:has(> span[data-testid="mos:DataView:thInner"])) = 5
th inside the DataView root = 0
```

Facts this establishes:

- `th[scope="col"]` = **0** today, i.e. the second defect the ticket names is
  genuinely present on this substrate.
- Only 8 of the 12 `<th>` belong to the DataView header row (2 bulk/drag + 1
  actions + 5 columns); `[0]`-`[3]` are an unrelated table the story renders.
- `[data-testid="mos:DataView:root"] th` = 0 — the DataView root test id is not
  an ancestor of the table, so scoping a future `th` spec needs the tbody/thead
  hierarchy, not the root id.

### Coverage limitation — read this before reading any green result

**This run verifies ONLY the `<td>` `aria-label` half of MOS-1907.**

The ticket bundles a second, independent property: `scope="col"` on the `<th>`
column headers (and visually-hidden labels on the empty reorder/bulk header
cells). The Gate 0 catalogue **cannot express** that property — known gap
`act-d0f69e-table-header-cells`. `pattern:generic-wrapper-has-no-aria-label`
asserts the *absence* of `aria-label`; nothing in the catalogue asserts the
*presence* of `scope="col"` on a set of `<th>`.

So a `PASS` from this spec means "the 125 data cells no longer carry
`aria-label`". It does **not** mean MOS-1907 is fixed. The `scope="col"` change,
the visually-hidden header labels, and the four Playwright locator updates in
`packages/e2e/pages/Components/DataView/DataViewPage.ts` are outside the oracle's
reach and need human review.

(Note also that the ticket's file paths are stale — it says
`containers/e2e-tests/pages/...`, but on `d0880692` that file is
`packages/e2e/pages/Components/DataView/DataViewPage.ts`. The repo was
reorganised into `packages/` by the CI-migration merge `5a5bad07`.)
