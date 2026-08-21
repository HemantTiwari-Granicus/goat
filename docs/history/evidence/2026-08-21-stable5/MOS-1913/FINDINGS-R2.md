# Round-2 Findings (MOS-1913, 9388ce78..2b7bdc5f)

## Verdict
**NOT SUBMITTABLE**

## 1) useId format vs selector usage (colon safety trace)

Composed id producers are all in `packages/mosaic/src/components/Form/Section/Section.tsx`:
- wrapper id: ``section-${sectionInstanceId}``
- panel id: ``section-panel-${sectionInstanceId}``
- heading id: ``section-heading-${sectionInstanceId}``

Consumption sites and lookup mechanisms:
- `aria-controls` attribute wiring: `CardHeading ariaControls={panelId}` in `Section.tsx` (attribute assignment; safe).
- DOM id assignment: `CardContent id={panelId}` and `titleAttrs.id = headingId` in `Section.tsx` (attribute assignment; safe).
- DOM lookup by id string: `document.getElementById(controlsA/B)` in `packages/mosaic/src/__tests__/components/Form/Form.sectionNavFocus.test.tsx` (safe for `:r1:`-style ids).
- Scroll-spy lookup: `sectionRefs.current.get(id)` in `packages/mosaic/src/utils/hooks/useScrollSpy/useScrollSpy.ts` (Map/ref based, not selector based).

**BLOCKING selector-based consumption exists** in `packages/mosaic/src/__tests__/components/Form/Form.sectionIdScoping.test.tsx`:
- `document.querySelectorAll(\`[id="${id}"]\`)`

Even though this is a test-only call, it is still selector parsing with interpolated id text; per this round's selector rule, this must be removed/reworked before submit.

## 2) Does scoping reach all three id families?

Yes. Branch search for `section-panel-`, `section-heading-`, and ``section-${`` shows only `Section.tsx`, and each family now composes from `sectionInstanceId` (`formId + "-" + section id`):
- `section-panel-${sectionInstanceId}`
- `section-heading-${sectionInstanceId}`
- `section-${sectionInstanceId}`

No unscoped composition site for these three families was found.

## 3) Two-form regression test quality

`packages/mosaic/src/__tests__/components/Form/Form.sectionIdScoping.test.tsx` checks both required dimensions:
- **Uniqueness:** set-size checks for wrapper ids, heading ids, and `aria-controls` values.
- **Resolution:** each `aria-controls` value is asserted to resolve to exactly one element.

So it does not only check uniqueness; it also checks one-to-one resolution.

## 4) Keyboard test quality

`packages/mosaic/src/__tests__/components/Form/Form.sectionNavFocus.test.tsx` does use keyboard activation on the real nav control:
- obtains the actual nav button (`closest("button")`),
- focuses it,
- triggers `await user.keyboard("{Enter}")`,
- asserts `document.activeElement` is the target `<h3>` heading.

Space-key reasoning:
- For native `<button>`, Enter and Space are native activation keys, both routed through click activation semantics.
- Since the component path is native button + click handler (`onClick` in SideNav item), an Enter-path keyboard test is generally sufficient to prove "keyboard activation path" for this implementation shape.
- A dedicated Space case would add extra regression coverage if the nav element type changes in future, but its absence is not a functional break in the current code.

## 5) Delta hygiene

`git diff --check 9388ce78..2b7bdc5f` reports trailing-whitespace issues (non-zero) across touched files, including:
- `packages/mosaic/src/components/Form/Form.tsx`
- `packages/mosaic/src/components/Form/Layout/Layout.tsx`
- `packages/mosaic/src/components/Form/Section/Section.tsx`

Files touched by the range are:
- `packages/mosaic/src/__tests__/components/Form/Form.sectionIdScoping.test.tsx`
- `packages/mosaic/src/__tests__/components/Form/Form.sectionNavFocus.test.tsx`
- `packages/mosaic/src/components/Form/Form.tsx`
- `packages/mosaic/src/components/Form/Layout/Layout.tsx`
- `packages/mosaic/src/components/Form/Layout/LayoutTypes.ts`
- `packages/mosaic/src/components/Form/Section/Section.tsx`
- `packages/mosaic/src/components/Form/Section/SectionTypes.ts`
- `packages/mosaic/src/utils/hooks/useScrollSpy/ScrollSpyTypes.ts`

No unrelated file outside that set appears in the commit delta.

## Must change first

1. Remove/rework the selector-based id resolution call in `Form.sectionIdScoping.test.tsx`:
   - `document.querySelectorAll(\`[id="${id}"]\`)`
2. Make `git diff --check 9388ce78..2b7bdc5f` clean (remove trailing whitespace issues).

## git status --short

```
?? .refute/
```
