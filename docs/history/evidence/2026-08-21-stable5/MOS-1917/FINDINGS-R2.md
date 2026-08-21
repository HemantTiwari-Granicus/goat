# FINDINGS-R2 — MOS-1917 fix-round delta (`8a1fb107..18a58dce`)

## Scope and artifacts reviewed
- `packages/mosaic/src/components/Field/FormFieldTextEditor/Toolbar/Controls/ControlButton.tsx`
- `packages/mosaic/src/components/Tooltip/Tooltip.tsx`
- `packages/mosaic/src/__tests__/components/Tooltip/Tooltip.test.tsx`
- `packages/mosaic/src/__tests__/components/Field/FormFieldTextEditor/Toolbar/Controls/ControlButton.test.tsx`

## In-progress findings log
- Delta hygiene check: range touches 4 files (includes `Tooltip.tsx`, not only `ControlButton.tsx` + 2 tests).
- `git diff --check 8a1fb107..18a58dce`: no whitespace errors reported.
- Targeted tests run: `pnpm --filter @simpleview/sv-mosaic test -- src/__tests__/components/Tooltip/Tooltip.test.tsx src/__tests__/components/Field/FormFieldTextEditor/Toolbar/Controls/ControlButton.test.tsx` -> 2 files passed, 5 tests passed.

## Probe-by-probe review
1. **Gate drops everything?**
   - In `ControlButton`, only the spread is gated (`{...(label ? anchorProps : {})}`), but `ref={setRef}` is still unconditional.
   - `setRef` is built via `useSpreadRefs([anchorProps.ref, providedRef])`, so the tooltip anchor ref is still written even on the label-less path.
   - On label-less render, what is dropped is `aria-describedby` plus hover handlers (`onMouseEnter`/`onMouseLeave`), which only drive tooltip open/close state in `useTooltip`.
   - No other `ControlButton` behavior consumes that hover state/ref for styling or measurement. Styling is from `StyledControlButton` props/CSS only, and `tooltipProps` are only consumed when `<Tooltip>` is rendered (`{label && <Tooltip .../>}`).
   - Conclusion: no ref/hover regression found on label-less path; change removes dangling describedby without removing a second consumer.

2. **Convention claim vs `MainMenuItem`**
   - `MainMenuItem` uses `{...(collapsed ? anchorProps : {})}` and independently gates tooltip with `{collapsed && <Tooltip .../>}`.
   - `ControlButton` now mirrors the same shape: the same condition (`label`) gates both anchor spread and tooltip render.
   - Subtle difference: `MainMenuItem` anchors tooltip on `StyledIcon` under `collapsed`; `ControlButton` anchors on the button under `label`. Shape matches; predicate/target differ by component purpose.

3. **Runtime `label` flips**
   - **truthy -> falsy:** same render drops anchor spread and tooltip branch together, so `aria-describedby` disappears while tooltip unmounts.
   - **falsy -> truthy:** same render adds both spread and tooltip branch together. Tooltip uses `keepMounted`, so closed/rest state keeps a real tooltip node for resolution.
   - No concrete ordering bug found where describedby points to an unmounted id. Rest-state tests assert accessible description immediately after render (no async wait), which is evidence against a portal-frame gap in this implementation.
   - Speculative only: no reproducible timing issue identified.

4. **Test quality of new pins**
   - Rest-state tooltip test asserts **both** mounted-but-hidden (`getByRole("tooltip", { hidden: true })`, `toBeInTheDocument`, `not.toBeVisible`) and resolvable exact description (`toHaveAccessibleDescription("Default tooltip test")`).
   - New `ControlButton` regression test covers both branches:
     - no label -> `aria-describedby` absent.
     - with label -> `aria-describedby` present and description resolves to `"Bold"`.
   - These tests would fail for the fixed bug shape where tooltip render is gated but describedby still leaks on label-less branch.

5. **Delta hygiene**
   - `git diff --check 8a1fb107..18a58dce`: clean.
   - Diff-stat sanity: 4 files changed, 100 insertions / 60 deletions.
   - File scope includes `Tooltip.tsx` beyond the stated 3 files. That file change is CRLF cleanup only: endpoint contents differ in raw bytes but are identical after CRLF->LF normalization (no logic delta).

## Verdict
- **SUBMITTABLE.** Reviewed delta holds: ControlButton gating aligns with tooltip rendering condition, no secondary ref/hover consumer regression found, and tests pin the contract that would catch the exact dangling-describedby bug class.

## git status --short
```
?? .refute/
```
