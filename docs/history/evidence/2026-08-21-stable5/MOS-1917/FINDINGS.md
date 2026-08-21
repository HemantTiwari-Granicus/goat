# MOS-1917 Refutation Findings

## Scope checked

- Branch: `MOS-1917-tooltip-dangling-describedby`
- Diff baseline: `develop...HEAD`
- Files changed in diff:
  - `packages/mosaic/src/components/Tooltip/Tooltip.tsx`
  - `packages/mosaic/src/__tests__/components/Tooltip/Tooltip.test.tsx`
  - `packages/mosaic/src/__tests__/components/Button/Button.test.tsx`

## Findings

### BLOCKING 1 — Closed tooltip still yields non-empty accessible description (lying rest state)

The fix keeps the tooltip node mounted and only hides it visually (`visibility:hidden` + `pointer-events:none`) on the `Popper` root in `Tooltip.tsx`. Because `useTooltip` still sets `aria-describedby` unconditionally, this creates a persistent description source at rest.

I validated this behavior directly with `dom-accessibility-api` (resolved via the workspace's `@testing-library/dom` dependency): a button with `aria-describedby` pointing to a tooltip node still computes description text when the tooltip node is `visibility:hidden`, `display:none`, or `aria-hidden=true`; it becomes empty only when the referenced node is missing.

Observed outputs from that check:

- `visible: "Tip text"`
- `visibility-hidden: "Tip text"`
- `display-none: "Tip text"`
- `aria-hidden: "Tip text"`
- `missing-target: ""`

So this change swaps a dangling reference for a stale/always-on description source at rest, rather than producing an empty rest-state description.

### BLOCKING 2 — Class coverage claim is false: conditional tooltip rendering still allows dangling ids in another `useTooltip` consumer

`ControlButton` always spreads `anchorProps` (including unconditional `aria-describedby`) but only renders `<Tooltip {...tooltipProps}>` when `label` is truthy:

- `ControlButton.tsx`: anchor gets `{...anchorProps}` unconditionally, tooltip is gated by `{label && <Tooltip .../>}`.

A real call path passes no `label`:

- `ControlMenuDropdown.tsx`: default path (no custom `MenuButton`) renders `<ControlButton ... label={label}>` where `label` is optional.
- `ToolbarControlRow.tsx`: for array-form controls (`Array.isArray(control)`), it renders `<ControlMenuDropdown ... controls={control} .../>` without `label`.
- `textEditorUtils.ts`: `defaultControls` contains array-form groups, so this path is reachable in normal editor usage.

Result: anchors from this path still get `aria-describedby="tooltip-..."` while the target tooltip element is never rendered, so this defect class remains present outside the patched `Tooltip.tsx` behavior.

### FOLLOW-UP — Perf/DOM blast radius exists, but no concrete blocking runtime cost shown

What I verified:

- `Tooltip.tsx` passes `keepMounted`, `open`, `anchorEl`, and only one custom modifier (`offset`); it does not pass `disablePortal` (so MUI default `disablePortal=false` applies).
- MUI `BasePopper` behavior (upstream source) short-circuits Popper instance creation when `open` is false, and with `keepMounted` it sets closed poppers to `display: none`.

Implication:

- Closed tooltips still add persistent DOM subtrees (memory/DOM-size cost scales with tooltip count), but there is no evidence from this implementation that closed tooltips continue Popper positioning work on scroll/resize.
- I spot-checked repeated-render contexts (`MainMenuItem` list mapping, `DataViewTHead` column mapping, and option-label paths used by checkbox/radio/toggle). This is a real multiplier, but I did not find a concrete high-volume path in this diff that demonstrates blocking perf regression by itself.

Conclusion: follow-up risk, not a standalone blocker.

### Probe 3 check — Edited `Button.test.tsx` assertion is not itself a hidden contract break

- Old assertion in `Button.test.tsx`: tooltip became absent from query result after unhover (`not.toBeInTheDocument()`).
- New assertion: tooltip object remains but is not visible (`not.toBeVisible()`).

Cross-check:

- `Button.tsx` does not spread `anchorProps["aria-describedby"]` onto the button; it only wires `ref` + mouse handlers. So this test was not directly covering the MOS-1917 dangling-reference defect in the first place.
- Repository scan found no runtime code that depends on tooltip DOM removal.
- Other tests using `queryByRole("tooltip")` + `not.toBeInTheDocument()` are role-query assertions and can pass with hidden-but-mounted tooltips; they do not prove hard unmount reliance.

Conclusion: no independent blocker from this assertion rewrite alone.

### FOLLOW-UP — New Tooltip tests do not pin the hiding semantics

The three new tests in `Tooltip.test.tsx` do assert:

- Closed-state id resolves to an existing element.
- Element remains mounted after close.
- Open-state role/text are present.

But they do **not** assert:

- Closed-state invisibility (`not.toBeVisible()` on the tooltip element in this test file), or
- Closed-state accessible description emptiness at rest.

Therefore they would pass an implementation that keeps the tooltip mounted but fails to hide it correctly, and they do not detect the stale-description-at-rest problem identified in BLOCKING 1.

### FOLLOW-UP — Diff hygiene

- `git diff --name-only develop...HEAD` shows only the expected three files in scope.
- `git diff --stat develop...HEAD` is minimal (3 files, 61 insertions, 2 deletions).
- `git diff --check develop...HEAD` exits non-zero and reports trailing-whitespace issues on added lines in:
  - `packages/mosaic/src/components/Tooltip/Tooltip.tsx`
  - `packages/mosaic/src/__tests__/components/Tooltip/Tooltip.test.tsx`

## Verdict

**NOT SUBMITTABLE**

Must change before submit:

1. Fix rest-state AX semantics so closed tooltip references do not produce stale non-empty descriptions (BLOCKING 1).
2. Fix remaining conditional-render path(s) that still create unconditional `aria-describedby` without guaranteed tooltip target, especially the `ControlButton` / `ControlMenuDropdown` path (BLOCKING 2).
3. Tighten tests to guard the intended closed-state behavior, including a rest-state accessible-description assertion and a hiding assertion in Tooltip-focused tests.

## git status --short

```
?? .refute/
```

