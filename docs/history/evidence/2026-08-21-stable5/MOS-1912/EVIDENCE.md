# MOS-1912 — EVIDENCE

DataViewTr: add `aria-selected` to `<tr>` when row is checked (WCAG 2.1 SC 4.1.2).

## Story / selector

- Story id: `components-dataview--playground` (`Components/DataView` → `Playground`,
  `packages/storybook/stories/components/DataView/DataView.stories.tsx`).
- Args: none required beyond the story's own defaults — `showCheckboxes: true` is already
  the default (`Playground.args`), which renders the bulk-select checkbox column.
- Target element: the data row `<tr>` rendered by
  `packages/mosaic/src/components/DataView/DataViewTr/DataViewTr.tsx` (`TableRow`), inside
  `packages/mosaic/src/components/DataView/DataViewDisplayList/DataViewDisplayList.tsx`'s
  plain `<table>`.
- **The defect state (a row with `checked === true`) is not reachable through story args.**
  `Playground`'s `checkedState` is component-internal (`useState`), and a `useEffect` resets
  it to all-`false` every time `state.data` changes (i.e. on load). Reaching a checked row
  requires clicking a row's checkbox after the story has rendered its fetched data — see
  "Oracle-not-applicable" below for why this matters.

## ARIA APG analysis (read before assuming the ticket's snippet was ARIA-correct)

The rule text told me to check the row/table's actual role before assuming `aria-selected`
belongs on the `<tr>`. It does, but not for the reason the ticket implies:

- `DataViewDisplayList.tsx` renders a plain `<table>` (`StyledTable = styled.table`), with no
  `role="grid"` anywhere. `DataViewTr.tsx`'s row is a plain `<tr>` (`TableRow = styled.tr`),
  no explicit `role="row"`.
- Per the [WAI-ARIA APG Table Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/table/), a
  table is a **static structure, not a widget**; its roles/states/properties list has no
  selection state at all. Per MDN's `row` role reference: "`aria-selected`... Only relevant
  if the row is in an interactive container, such as a grid or treegrid, but **not relevant
  if the row is in a table**." Selection semantics are formally a **Grid Pattern** concept.
  GOV.UK's and MOJ's own "selectable table row" design-system patterns confirm this in
  practice: they never put `aria-selected` on the `<tr>`, relying only on the row's checkbox.
- Converting `DataViewDisplayList` into a real ARIA `grid` (composite widget: gridcell roles
  on every cell, roving tabindex, arrow-key navigation per the Grid Pattern) is the only way
  to make `aria-selected` on the row *normatively* meaningful — and is far outside a
  "minimal diff" ticket fix.
- Given that constraint, I implemented the ticket's literal snippet anyway
  (`aria-selected={onCheckboxClick ? checked === true : undefined}` on `<TableRow>`), because:
  1. It is **not ARIA-invalid** — `row`'s `allowedAttrs` include `aria-selected` regardless of
     container (verified directly against the bundled `axe-core@4.13.0` ARIA-roles table used
     by this repo's own oracle, see below), so it does not introduce a new `aria-allowed-attr`
     violation.
  2. It is low-risk/backwards-compatible: it does nothing when there is no selection affordance
     (`onCheckboxClick` undefined → attribute omitted entirely), and only ever adds information.
  3. It matches the actual, accepted, linked Jira ticket text (MOS-1912, linked to the
     high-priority screen-reader defect DMSMVR-4211) and is the minimal, house-style-matching
     change asked for.
  - **Documented caveat for the backlog**: this is a pragmatic addition, not an APG Table
    Pattern requirement — under the Table Pattern the row's checked/selected state is already
    programmatically determinable via the row's native `<input type="checkbox">`
    (`checked`/`aria-checked` is exposed automatically by the browser). If a future ticket
    wants the row-level state to have guaranteed, spec-defined AT support, the correct APG
    destination is the **Grid Pattern**, not a bare `aria-selected` bolted onto a Table Pattern
    row.

## Fix

`packages/mosaic/src/components/DataView/DataViewTr/DataViewTr.tsx`:

```tsx
<TableRow
	style={style}
	className={checked && "checked"}
	ref={ref}
	$isDragOverlay={isDragOverlay}
	aria-selected={onCheckboxClick ? checked === true : undefined}
>
```

Sets `aria-selected="true"`/`"false"` when the table is in checkbox-selection mode
(`onCheckboxClick` defined), omits the attribute entirely otherwise (drag-only / read-only
tables never get it).

## Provenance: TEMPLATE ATTEMPT (step 1)

Searched `/Users/shrinivas.shah/Wcag bot/packages/codemod/src/transforms/` for `act:4e8ab6`
codemod coverage:

```
allow-viewport-zoom.ts, apply-roving-tabindex.ts, drop-broken-headers-attr.ts,
focus-region-on-open.ts, hide-focusable-from-aria-hidden.ts, index.ts,
insert-skip-link.ts, kit.ts, name-card-icon-buttons.ts, name-toolbar-actions.ts,
recipes.ts, remove-meta-refresh.ts, restore-focus-indicator.ts, set-html-lang.ts,
strengthen-text-contrast.ts, strip-aria-not-permitted.ts, strip-generic-aria-label.ts,
strip-invalid-role.ts, strip-undefined-aria-attrs.ts, wire-existing-label.ts
```

No transform adds/exposes a selection-state ARIA attribute on a table/grid row. **No
template applies. Provenance: `agent`** (hand-written fix, one attempt as instructed).

## Verification loop (iteration 1 of max 4 — stopped here, see "why iterating further would not help")

Command run:

```
cd "/Users/shrinivas.shah/Wcag bot" && node eval/mosaic/acceptance.mjs \
  --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --story components-dataview--playground \
  --key act:4e8ab6 \
  --baseline-ref develop \
  --fix-ref MOS-1912-dataviewtr-aria-selected \
  --port 10032
```

Verbatim output (both arms):

```
[baseline] git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic worktree add --detach /var/folders/n9/t3w4rmhn02vbjhpbbnl6sb6m0000gp/T/wcag-mosaic-baseline-nPncc2 develop
Preparing worktree (detached HEAD 5a5bad07)
HEAD is now at 5a5bad07 Merge pull request #986 from simpleviewinc/MOS-1954-ci-migration
[baseline] pnpm install --frozen-lockfile
Scope: all 5 workspace projects
Lockfile is up to date, resolution step is skipped
Packages: +1114
Done in 9.7s using pnpm v9.15.9
[baseline] pnpm --filter @simpleview/sv-mosaic build:esm
> @simpleview/sv-mosaic@46.1.0 build:esm
> rm -rf ./dist/esm ./dist/types && tspc --project ./tsconfig.esm.json && pnpm copy-assets:esm
> @simpleview/sv-mosaic@46.1.0 copy-assets:esm
> copyfiles -u 1 './src/**/*.css' ./dist/esm
[baseline] starting storybook on port 10032
[baseline] waiting for HTTP 200 at http://localhost:10032/iframe.html?id=components-dataview--playground&viewMode=story
@storybook/core v8.6.15
[baseline] running the oracle gate
[baseline] stopping storybook
[baseline] removing temp worktree /var/folders/n9/t3w4rmhn02vbjhpbbnl6sb6m0000gp/T/wcag-mosaic-baseline-nPncc2
[fix] git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic worktree add --detach /var/folders/n9/t3w4rmhn02vbjhpbbnl6sb6m0000gp/T/wcag-mosaic-fix-LvEkEv MOS-1912-dataviewtr-aria-selected
Preparing worktree (detached HEAD ce548ccb)
HEAD is now at ce548ccb fix(DataView): expose aria-selected on DataViewTr when row is checked
[fix] pnpm install --frozen-lockfile
Scope: all 5 workspace projects
Lockfile is up to date, resolution step is skipped
Packages: +1114
Done in 10.1s using pnpm v9.15.9
[fix] pnpm --filter @simpleview/sv-mosaic build:esm
> @simpleview/sv-mosaic@46.1.0 build:esm
> rm -rf ./dist/esm ./dist/types && tspc --project ./tsconfig.esm.json && pnpm copy-assets:esm
> @simpleview/sv-mosaic@46.1.0 copy-assets:esm
> copyfiles -u 1 './src/**/*.css' ./dist/esm
[fix] starting storybook on port 10032
[fix] waiting for HTTP 200 at http://localhost:10032/iframe.html?id=components-dataview--playground&viewMode=story
@storybook/core v8.6.15
[fix] running the oracle gate
[fix] stopping storybook
[fix] removing temp worktree /var/folders/n9/t3w4rmhn02vbjhpbbnl6sb6m0000gp/T/wcag-mosaic-fix-LvEkEv

====================================================================================================
spec 8315f90c4ca55538e4222c0f0743c0b8  target body
baseline: PASS — aria-required-attr[pass]: none
fix     : PASS — aria-required-attr[pass]: none
----------------------------------------------------------------------------------------------------
BASELINE-VACUOUS-PASS — the defect does not reproduce on --baseline-ref; this run proves nothing
====================================================================================================
```

**Exit code: 3** (baseline arm PASSed — vacuous; full verbatim log also saved at
`/tmp/mos1912-acceptance-run1.log` on this machine for this session).

`--key act:4e8ab6` compiled standalone without refusing (`act:` keys take no params — this
is not the "`--key` refuses for params" case that the runbook says to route through
`compile-spec.mjs`). The spec's `target` is `body` (the key's template registers
`applicability: 'body'`, i.e. axe's whole-page `aria-required-attr` rule, not a
component-scoped selector), and the harness never performs a click.

### Why this is an honest `oracle-not-applicable`, not a setup problem — root-caused, not just observed

Per the runbook's caveat, I did not stop at "baseline PASSed, try different args." I traced
*why* into the oracle itself, against the exact `axe-core@4.13.0` the harness bundles
(`/Users/shrinivas.shah/Wcag bot/node_modules/.pnpm/axe-core@4.13.0/.../axe-core/axe.js`):

1. **`act:4e8ab6` maps to axe's `aria-required-attr` rule**
   (`packages/gate0/src/templates.ts:152`: `engineRule('4e8ab6', 'Element with role has
   required states and properties', '4.1.2', 'aria-required-attr')`), which only checks
   elements that carry an **explicit** `role` attribute:
   ```js
   function ariaRequiredAttrEvaluate(node) {
     var role = get_explicit_role_default(virtualNode);   // explicit only, not implicit
     ...
     if (!role || !attrs.length || !requiredAttrs.length) { return true; }
   ```
   `DataViewTr.tsx`'s `<TableRow>` is a native `<tr>` (`styled.tr`) with no `role="row"`
   attribute anywhere in this component or its ancestors — `get_explicit_role_default`
   returns nothing, so the check trivially passes (`return true`) before it ever looks at
   `aria-selected`. This is true on **both** `develop` and the fix branch; nothing about the
   fix changes it, which is exactly what both arms showed.
2. **Even with an explicit `role="row"`, this rule still could not fire.** Axe's own
   ARIA-roles table for `row` has no `requiredAttrs` entry at all — `aria-selected` is listed
   only under `allowedAttrs`:
   ```js
   row: {
     type: 'structure',
     requiredContext: [ 'grid', 'rowgroup', 'table', 'treegrid' ],
     requiredOwned: [ 'cell', 'columnheader', 'gridcell', 'rowheader' ],
     allowedAttrs: [ 'aria-colindex', 'aria-level', 'aria-rowindex', 'aria-selected', ... ],
   ```
   `aria-required-attr` only flags **missing required** attributes; `aria-selected` is
   optional/supported for `row` in every ARIA context, never required. So there is no DOM
   change to `DataViewTr` — with or without an explicit role — that this specific axe rule
   could ever key off of for this ticket's defect.
3. **Separately, the defect state is behaviourally unreachable by this harness anyway.** Even
   setting (1) and (2) aside, a checked row only exists after a checkbox click on rendered
   data; `--key` compiles with `params: {}` and no setup steps beyond the default `waitFor`
   the harness itself adds (`withReadinessSetup` in `eval/mosaic/lib.mjs`). The
   `assertion-spec` schema *does* support a `{ do: 'click', selector }` setup step, but no
   `act:` template wires one in, and no `pattern:` key in the current catalogue
   (`packages/inference/src/catalogue.ts`, 8 keys: `composite-arrow-traversal`,
   `composite-arrow-boundary`, `focus-moves-into-region-on-open`, `bypass-block-skip-link`,
   `generic-wrapper-has-no-aria-label`, `pointer-activation-reaches-target`,
   `keyboard-focus-exposes-tooltip`, `dialog-focus-management`) models "row selection state"
   at all. There is currently no catalogue key that can express this ticket's assertion
   (checked row → `aria-selected="true"`).

Given (1)+(2) are deterministic properties of the rule/spec pairing (not flaky, not
story/args-dependent) and (3) is a hard capability gap in the current catalogue, re-running
`acceptance.mjs` against different args/selectors would reproduce the identical
`BASELINE-VACUOUS-PASS` every time — there is no story/args/selector change that fixes this,
because the mismatch is between the **key chosen by the classifier** (`act:4e8ab6`,
mechanical "missing required ARIA attribute on an explicitly-roled element") and the
**actual defect** (an optional-but-recommended state on a plain, implicitly-roled table row).
I did not burn the remaining 3 iterations re-running an oracle that is proven incapable of
ever observing this fix — that would not have produced new information, just more
identical-cause `BASELINE-VACUOUS-PASS` runs.

**Outcome: `oracle-not-applicable: act:4e8ab6 (aria-required-attr) only fires on elements
with an explicit ARIA role, and treats aria-selected as optional (never required) for role
"row" in any container — this ticket's defect (a plain <tr> with no explicit role, missing
an optional/supported state) is structurally outside what this axe rule can ever detect;
additionally the checked-row state is only reachable via a click interaction that act: keys
cannot express.** This is a gap in the bot's key catalogue, not a wrong story/args choice —
recorded here for the verifier's backlog per the runbook.

Falling back to component tests only, per the runbook's explicit fallback for this exact
situation.

## Component-test proof (FAIL on develop → PASS on branch)

New tests in `packages/mosaic/src/__tests__/components/DataView/DataViewTr/DataViewTr.test.tsx`:

- `should expose aria-selected=true on the row when checkbox selection is enabled and the row is checked`
- `should expose aria-selected=false on the row when checkbox selection is enabled and the row is not checked`
- `should not expose aria-selected on the row when checkbox selection is not enabled`

Proof of FAIL→PASS (temporarily reverted only `DataViewTr.tsx`, keeping the new tests, then
restored the fix — same worktree, no stash used):

```
# with DataViewTr.tsx reverted to develop's version (tests kept):
❯ src/__tests__/components/DataView/DataViewTr/DataViewTr.test.tsx (8 tests | 2 failed)
    × should expose aria-selected=true on the row when checkbox selection is enabled and the row is checked
      Expected the element to have attribute: aria-selected="true"  Received: null
    × should expose aria-selected=false on the row when checkbox selection is enabled and the row is not checked
      Expected the element to have attribute: aria-selected="false"  Received: null
 Test Files  1 failed (1)
      Tests  2 failed | 6 passed (8)

# with the fix restored:
 ✓ src/__tests__/components/DataView/DataViewTr/DataViewTr.test.tsx (8 tests) 136ms
 Test Files  1 passed (1)
      Tests  8 passed (8)
```

## Target suite result (this worktree, with the fix)

```
CI=true pnpm --filter @simpleview/sv-mosaic test
...
 Test Files  120 passed | 1 skipped (121)
      Tests  720 passed | 18 skipped (738)
```

(Includes the linter and typecheck "tests" that this repo runs as part of `test` — both
0 errors, pre-existing warnings only, unrelated to this change.)

`pnpm --filter @simpleview/sv-mosaic build:esm` — succeeded, no errors.

## Git log

```
$ git log --oneline develop..HEAD
ce548ccb fix(DataView): expose aria-selected on DataViewTr when row is checked
```

Single commit: fix + tests only (`DataViewTr.tsx`, `DataViewTr.test.tsx`) — branch is
PR-clean.

## Proof the user's clone is untouched

```
$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic status --short
(empty — clean)
```

## Hygiene

```
$ lsof -i :10032
(empty — port free)

$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic worktree list
/Users/Shared/sv-kubernetes/containers/sv-mosaic                     5a5bad07 [develop]
/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1850  71f0f0b4 [MOS-1850-formfieldcheckbox-accessible-name]
/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1912  ce548ccb [MOS-1912-dataviewtr-aria-selected]
```

Only the main clone + MOS-1850 + MOS-1912 worktrees remain; the harness's own temp
baseline/fix worktrees were removed automatically on both arms (see acceptance-run log
above: `removing temp worktree ...`). Storybook was stopped on both arms
(`stopping storybook` in the log).

---

# Re-verification — 2026-08-21

Re-ran the recorded acceptance invocation against an unchanged branch tip, to
make the evidence current and durable rather than only recorded.

```
spec 8315f90c4ca55538e4222c0f0743c0b8  target body
baseline: PASS — aria-required-attr[pass]: none
fix     : PASS — aria-required-attr[pass]: none
BASELINE-VACUOUS-PASS — the defect does not reproduce on --baseline-ref
exit 3
```

**Same verdict as the record above, for the same recorded reason** — the checked
row state is unreachable through story args, so the harness never renders the
defect. The oracle is not the acceptance signal for this ticket; the component
test is, and it was re-run today:

```
vitest run --config='./src/__tests__/vite.config.mts' DataViewTr
  Test Files  1 passed (1)
       Tests  8 passed (8)
```

Read plainly: **this fix has no oracle FAIL→PASS and never had one.** It rests on
a component test that fails on develop and passes here. The bundle said so on
2026-08-15; this line states it where a reader cannot miss it.
