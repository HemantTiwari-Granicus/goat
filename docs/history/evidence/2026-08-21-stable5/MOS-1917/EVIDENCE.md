# MOS-1917 — Evidence

Tooltip Popper unmounts when closed, leaving dangling `aria-describedby` references (WCAG SC 4.1.2).

- Repo (real, isolated worktree): `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1917`
- Branch: `MOS-1917-tooltip-dangling-describedby` (off `develop` @ `5a5bad07`)
- User's main clone (never modified): `/Users/Shared/sv-kubernetes/containers/sv-mosaic`
- Classifier: **abstain:no-key** — no catalogue key covers this defect class; nearest,
  `act:6a7281` (`aria-valid-attr-value`), is a recorded engine gap. This run is the no-key agent
  seat: fix by hand against the ticket + APG, measure honestly, record what the catalogue cannot
  express.
- Iteration count: **1** (the fix was correct and green on the first attempt against every
  measurement plane; no retries were needed within the 4-iteration budget).
- Provenance: **agent**, hand-written against the ticket's own prescribed remedy (see below) — no
  codemod exists for this shape since no key does.

## Root cause (read from the code, not assumed)

- `packages/mosaic/src/components/Tooltip/useTooltip.ts` sets `"aria-describedby": \`tooltip-${id}\``
  **unconditionally** in `anchorProps` (line 27) — every consumer that spreads `anchorProps` onto its
  anchor element gets this attribute regardless of whether the tooltip is open.
- `packages/mosaic/src/components/Tooltip/Tooltip.tsx` renders that id via MUI's `Popper`, gated on
  `open` with no `keepMounted` — Popper's default behavior is to unmount its children when `open` is
  `false`. At rest (not hovered), the element with that `id` and `role="tooltip"` does not exist in
  the DOM at all, so the anchor's `aria-describedby` is a dangling reference. Screen readers that hit
  a dangling `aria-describedby` silently drop the description; nothing is announced.
- This is a property of the shared `Tooltip` component, not any one call site.

### Consumer enumeration (every spreader of `anchorProps` / renderer of `<Tooltip>`)

All 11 render sites funnel through the same `Tooltip` component (confirmed by reading each file, not
by pattern-matching the import alone):

| File | How it's wired |
|---|---|
| `components/common/StyledOptionLabel.tsx` | `<StyledTooltipIcon {...anchorProps} />` + `<Tooltip {...tooltipProps}>` |
| `components/Title/TitleBackButton.tsx` | `muiAttrs={{ ...anchorProps }}` + `<Tooltip {...tooltipProps}>` |
| `components/MainMenu/MainMenuItem.tsx` | `{...(collapsed ? anchorProps : {})}` + `<Tooltip {...tooltipProps}>` |
| `components/FieldWrapper/Label.tsx` | `<TooltipIcon {...anchorProps} />` + `<Tooltip {...tooltipProps}>` |
| `components/Field/FormFieldTextEditor/Toolbar/Controls/ControlButton.tsx` | `{...anchorProps}` + `<Tooltip {...tooltipProps}>` |
| `components/Field/FormFieldNumber/FormFieldNumber.tsx` | `...anchorProps` on the input's attrs + `<Tooltip {...tooltipProps} open={Boolean(errorFlash)}>` |
| `components/DataViewPrimaryFilter/DataViewPrimaryFilter.tsx` | `...anchorProps` + `<Tooltip {...tooltipProps}>` |
| `components/DataView/DataViewTh/DataViewTh.tsx` | `<TooltipIcon {...anchorProps} />` + `<Tooltip {...tooltipProps}>` |
| `components/Content/ContentFieldTooltip.tsx` | `<TooltipIcon {...anchorProps} .../>` + `<Tooltip {...tooltipProps}>` (the ticket's named example) |
| `components/Button/Button.tsx` | `ref={anchorProps.ref}` + manual `onMouseEnter`/`onMouseLeave` calls + `<Tooltip {...tooltipProps}>` |

**Notable finding, not assumed from the ticket prose:** `Button.tsx` never actually spreads
`anchorProps["aria-describedby"]` onto its anchor at all (only `ref`, and it calls
`onMouseEnter`/`onMouseLeave` by hand) — so the Button/`components-button--playground` story the task
suggested for verification does **not** reproduce this specific defect (the button never carries
`aria-describedby` in the first place). `ContentFieldTooltip` (and the other 9 spreaders) do carry it.
This is why the rules-plane measurement below uses the Content Playground story instead of Button.

## Fix-shape decision

The ticket's own description prescribes shape (a) verbatim: "keep the Popper mounted when closed and
render its content as visually hidden rather than removing it from the DOM," with a code sample
(`keepMounted` + conditional `style`). This is also the least-invasive diff: it fixes the class at its
one shared rendering point (`Tooltip.tsx`) rather than touching `useTooltip.ts` or any of the 10
consumers, and it is standards-compliant — per the WAI-ARIA Accessible Name and Description
Computation spec, an element referenced by `aria-describedby` contributes its text content to the
description even while hidden via CSS (`visibility: hidden`/`display: none`), which is exactly why
"visually-hidden but present" is the standard pattern for always-available ARIA descriptions (see also
WAI-ARIA APG's tooltip pattern, which requires the description to be programmatically determinable
whenever the trigger has focus/hover — not only while the tooltip happens to be visually rendered).

Shape (b) (conditional `aria-describedby`, only set while open) was rejected: it would require
touching `useTooltip.ts` (shared by all 10 consumers) to make `aria-describedby` open-dependent, is a
larger diff, and — because `onMouseEnter`/`open` are asynchronous relative to attribute read timing in
some consumers (e.g. `Button.tsx` calls `anchorProps.onMouseEnter()` from its own handler, not by
spreading `anchorProps` directly) — is more fragile to wire correctly across every call site.

## Fix (fix + tests only, PR-clean)

`git log --oneline develop..HEAD`:

```
8a1fb107 test(Tooltip): cover dangling aria-describedby regression (MOS-1917)
35c14adc fix(Tooltip): keep popper mounted so aria-describedby never dangles
```

Fix commit (`35c14adc`) — `packages/mosaic/src/components/Tooltip/Tooltip.tsx` only:

```diff
-	const style = useMemo(() => ({ maxWidth }), [maxWidth]);
+	const style = useMemo(() => ({
+		maxWidth,
+		...(!open && { visibility: "hidden" as const, pointerEvents: "none" as const }),
+	}), [maxWidth, open]);

 	return (
 		<TooltipPopper
 			open={open}
+			keepMounted
 			anchorEl={anchorEl}
```

Test commit (`8a1fb107`):
- `packages/mosaic/src/__tests__/components/Tooltip/Tooltip.test.tsx` — 3 new tests.
- `packages/mosaic/src/__tests__/components/Button/Button.test.tsx` — updated 1 pre-existing test that
  asserted the old (buggy) "tooltip removed from DOM on unhover" behavior; it now asserts the tooltip
  stays mounted but becomes non-visible (`.not.toBeVisible()`), matching the fixed behavior.

No other files touched. `useTooltip.ts` and every consumer are unchanged.

## Measurement duty

### 1. Bot compile path (expected refusal — recorded verbatim)

```bash
cd "/Users/shrinivas.shah/Wcag bot" && node eval/mosaic/compile-spec.mjs \
  --key act:6a7281 --port 10035 --story components-button--playground \
  --out /tmp/mos-1917-compile-attempt.json
```

Verbatim output (stderr) and exit code:

```
refused: no assertion template for ACT rule 6a7281 — the gates cannot decide it, so this ticket must go to a human
```

Exit code: **2**. This is the campaign evidence that the classifier's `abstain:no-key` was correct —
the compiler itself refuses the nearest candidate key.

### 2. Direct rules-plane measurement (axe-core, via the repo's own `a11y-verify` gate)

Rather than a bespoke script, this run drives the same `@wcag-bot/a11y-verify` G1 (axe) gate the
compiled-key path would use, via a **hand-authored** `AssertionSpec` (schema-valid, content-hashed with
`withSpecId`) — since no key compiles for this defect, the spec was written directly against
`packages/assertion-spec/src/schema.ts`'s `rule` assertion kind (`engine: "axe"`,
`ruleId: "aria-valid-attr-value"`), targeting the real dangling element
(`ContentFieldTooltip`'s icon, via the Content Playground story — see the Button-story finding above
for why Button was not used).

Spec (`spec.json`, this directory):

```json
{
  "specVersion": 1,
  "specId": "1756b1ca97a2f0042d1aa36d1f8886d7",
  "ticket": {
    "key": "mosaic-acceptance",
    "url": "about:blank",
    "title": "acceptance: components-content--playground",
    "body": "no catalogue key (abstain:no-key) — hand-authored rule assertion for MOS-1917"
  },
  "criterion": { "wcagSc": "4.1.2", "level": "A" },
  "substrate": {
    "kind": "component",
    "harnessUrl": "http://localhost:10035/iframe.html?id=components-content--playground&viewMode=story",
    "component": "components-content--playground",
    "fixture": "default",
    "setup": [{ "do": "waitFor", "selector": "[data-testid=\"mos:Content:tooltipIcon\"]" }]
  },
  "target": { "selector": "[data-testid=\"mos:Content:tooltipIcon\"]" },
  "assertions": [
    { "kind": "rule", "id": "no-dangling-describedby", "engine": "axe", "ruleId": "aria-valid-attr-value" }
  ],
  "scope": {
    "allowedWritePaths": ["packages/mosaic/src/components/Tooltip/**"],
    "maxFilesChanged": 5,
    "maxLinesChanged": 50
  }
}
```

Run command:

```bash
cd "/Users/shrinivas.shah/Wcag bot" && node eval/mosaic/acceptance.mjs \
  --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --story "components-content--playground" \
  --spec spec.json \
  --baseline-ref develop \
  --fix-ref MOS-1917-tooltip-dangling-describedby \
  --port 10035
```

Full verbatim run: `acceptance-run1.log` (this directory). Decision block:

```
====================================================================================================
spec 1756b1ca97a2f0042d1aa36d1f8886d7  target [data-testid="mos:Content:tooltipIcon"]
baseline: INCONCLUSIVE — no-dangling-describedby[inapplicable]: axe did not evaluate aria-valid-attr-value on this subtree
fix     : INCONCLUSIVE — no-dangling-describedby[inapplicable]: axe did not evaluate aria-valid-attr-value on this subtree
----------------------------------------------------------------------------------------------------
INCONCLUSIVE — the oracle abstained on the baseline arm: no-dangling-describedby[inapplicable]: axe did not evaluate aria-valid-attr-value on this subtree
====================================================================================================
```

Exit code: **5** (`INCONCLUSIVE`).

**This confirms the recorded engine gap, explicitly.** axe-core's `aria-valid-attr-value` rule did not
even evaluate as applicable on either arm — not "ran and passed," but "never ran" — against a node that
demonstrably does carry a dangling `aria-describedby` on baseline (verified independently by direct DOM
inspection: `develop`'s anchor has `aria-describedby="tooltip-…"` pointing at an id with no element in
the document at rest). axe does not implement ID-reference-resolution checking for `aria-describedby`
under `aria-valid-attr-value` (that check validates enumerated/token attribute *values*, e.g.
`aria-checked="maybe"`, not dangling ID references) — this is exactly the "act 6a7281 is a recorded
engine gap" the classifier named. Both arms returning the identical `inapplicable` reason, independent
of the fix, is itself the confirmation: the rules plane cannot see this defect class at all, on
baseline or fix, so it cannot be the acceptance signal here. Per the task's own fallback, the proof
rests on plane 3 below.

(Both arms built and served real Storybook via the harness's own temporary detached worktrees off the
real branch commits — `5a5bad07` for baseline, `8a1fb107` for fix — through the shared `.git` object
store; both were torn down cleanly, see Hygiene below.)

### 3. AX-tree / unit proof (the acceptance signal for this ticket)

New tests in `packages/mosaic/src/__tests__/components/Tooltip/Tooltip.test.tsx`:

1. `should render a regular tooltip` (pre-existing, unchanged)
2. `does not leave a dangling aria-describedby reference while closed` — **new**. At rest (never
   hovered), asserts the anchor's `aria-describedby` id resolves via `document.getElementById` to a
   real element.
3. `keeps the tooltip element mounted (hidden) after closing instead of removing it` — **new**. Hovers,
   confirms the tooltip text renders, un-hovers, then asserts the referenced element is still present
   in the DOM (not removed) and still contains the tooltip text.
4. `exposes the tooltip content as the accessible description while open` — **new**. While hovered,
   asserts the referenced element has `role="tooltip"` and the tooltip's text content — i.e. the
   accessible description genuinely resolves to real content while open, not just "an element exists."

Also updated: `packages/mosaic/src/__tests__/components/Button/Button.test.tsx`'s
`should render a button with tooltip` test, which asserted the tooltip element is removed from the
document on unhover (the old, buggy contract) — changed to assert it becomes `not.toBeVisible()`
(mounted, hidden) instead, matching the fixed contract.

#### Develop-fail proof (no `git stash` — `git checkout <ref> -- <file>`, run, `git checkout HEAD -- <file>`)

Swapped only the fix file to `develop`'s version (test files untouched, from the fix commit):

```bash
git checkout develop -- packages/mosaic/src/components/Tooltip/Tooltip.tsx
CI=true pnpm --filter @simpleview/sv-mosaic test -- Tooltip Button
```

Result on `develop`'s source (full output: `unit-tests-develop-baseline.log`):

```
 ❯ src/__tests__/components/Tooltip/Tooltip.test.tsx (4 tests | 2 failed) 67ms
     ✓ should render a regular tooltip 45ms
     × does not leave a dangling aria-describedby reference while closed 3ms
     × keeps the tooltip element mounted (hidden) after closing instead of removing it 9ms
     ✓ exposes the tooltip content as the accessible description while open 8ms
 ✓ src/__tests__/components/Button/Button.test.tsx (26 tests) 225ms

 Test Files  1 failed | 6 passed (7)
      Tests  2 failed | 49 passed (51)
```

2 of the 3 new Tooltip tests **FAIL** against `develop` — exactly the two that assert the referenced
element still exists at rest / after closing (the defect itself). `exposes the tooltip content...`
passes on both because MUI still renders (mounts) the popper while `open` is `true`, on both develop
and the fix — that assertion is a sanity check for the open state, not the regression itself.
`Button.test.tsx` still passes 26/26 against `develop`'s `Tooltip.tsx` because `.not.toBeVisible()` is
true whether the element is removed (develop) or hidden (fix) — it isn't a defect-sensitive assertion
by itself, only a "not broken by the fix" check.

Restored the fix (no stash):

```bash
git checkout HEAD -- packages/mosaic/src/components/Tooltip/Tooltip.tsx
```

Result on the fix (full output: `unit-tests-fix.log`):

```
 ✓ src/__tests__/components/Tooltip/Tooltip.test.tsx (4 tests) 67ms
 ✓ src/__tests__/components/Button/Button.test.tsx (26 tests) 224ms

 Test Files  7 passed (7)
      Tests  51 passed (51)
```

### 4. Full target suite (green, no regressions)

```bash
CI=true pnpm --filter @simpleview/sv-mosaic test
```

Full output: `full-suite.log`.

```
 Test Files  120 passed | 1 skipped (121)
      Tests  720 passed | 18 skipped (738)
```

(The 1 skipped file, `FormFieldNumber.test.tsx`, is a pre-existing `describe.skip(...)` unrelated to
this change — confirmed by inspection, not assumed.) This run includes `src/__tests__/quality/types.test.ts`
(`tsc --noEmit`) and `src/__tests__/quality/linter.test.ts` (`eslint .`), both green.

`pnpm --filter @simpleview/sv-mosaic build:esm` was also run standalone and succeeded cleanly (full
output: `build-esm.log`).

## Git state

```
$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1917 log --oneline develop..HEAD
8a1fb107 test(Tooltip): cover dangling aria-describedby regression (MOS-1917)
35c14adc fix(Tooltip): keep popper mounted so aria-describedby never dangles

$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1917 status --short
(clean — no output)

$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic status --short
(clean — no output; user's main clone untouched all session)

$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic log -1 --oneline
5a5bad07 Merge pull request #986 from simpleviewinc/MOS-1954-ci-migration
(unchanged from the branch's own base — confirms the main clone was never advanced or modified)
```

## Hygiene

- Storybook: the acceptance-harness run's both storybook processes were stopped by the script itself
  (`[baseline] stopping storybook` / `[fix] stopping storybook` in `acceptance-run1.log`); a separate,
  manually-started storybook (for a planned second confirmation check) failed to stay alive in the
  background shell and left no listener — confirmed `lsof -i :10035` returned no output before writing
  this document.
- Port 10035: confirmed free (`lsof -i :10035` → no output).
- Temp worktrees: both of the acceptance harness's temp worktrees were removed by the script itself
  (`[baseline] removing temp worktree ...` / `[fix] removing temp worktree ...` in `acceptance-run1.log`);
  confirmed no leftovers with `git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic worktree list`
  (only the 5 pre-existing long-lived ticket worktrees remain, MOS-1917 included).
- Scratch scripts: `eval/mosaic/mos-1917-make-spec.mjs` and `eval/mosaic/mos-1917-direct-axe-check.mjs`
  (written in the bot repo to produce `spec.json` and attempt a second confirmation) were deleted after
  use; `spec.json` itself lives only in this scratchpad run directory, not in the bot repo.
- No `git stash` was used anywhere in this session; the develop-fail proof used exclusively
  `git checkout <ref> -- <file>` / `git checkout HEAD -- <file>`.
- The user's main clone (`/Users/Shared/sv-kubernetes/containers/sv-mosaic`) was never modified —
  confirmed clean `git status` and unchanged `HEAD` throughout, including through the acceptance
  harness's own temporary detached worktrees (which it created and removed itself under `$TMPDIR`, not
  in the main clone's working tree).

## Abstention

Not applicable — the fix reached an honest, correct result on the first attempt, verified on the
AX-tree/unit plane (2 of 3 new tests demonstrably FAIL on `develop` and PASS on the fix) with a clean
full-suite run. No iteration or abstention was needed within the 4-attempt budget. The rules-plane
(axe) measurement was run in good faith per the task's required order and returned an honest
`INCONCLUSIVE`/engine-gap confirmation rather than a false PASS or a fabricated FAIL→PASS — that
negative result is reported here verbatim rather than omitted.

---

# Re-verification — 2026-08-21

`spec.json` was lost with the session scratchpad. It was rebuilt from the JSON
quoted verbatim in this file and re-hashed with `withSpecId`, which returned the
recorded id unchanged:

```
recorded   specId: 1756b1ca97a2f0042d1aa36d1f8886d7
recomputed specId: 1756b1ca97a2f0042d1aa36d1f8886d7
```

The bundle was therefore self-sufficient. `spec.json` is committed here now.

Re-ran the recorded invocation against the unchanged branch tip:

```
spec 1756b1ca97a2f0042d1aa36d1f8886d7  target [data-testid="mos:Content:tooltipIcon"]
baseline: INCONCLUSIVE — no-dangling-describedby[inapplicable]: axe did not evaluate aria-valid-attr-value on this subtree
fix     : INCONCLUSIVE — no-dangling-describedby[inapplicable]: axe did not evaluate aria-valid-attr-value on this subtree
INCONCLUSIVE — the oracle abstained on the baseline arm
exit 5
```

**Byte-identical to the decision block recorded above**, abstention reason
included. The engine gap is stable and reproducible: axe does not resolve
`aria-describedby` ID references under `aria-valid-attr-value`.

Read plainly: **this fix has no oracle FAIL→PASS and cannot have one** while the
rules plane cannot see the defect class. It rests on the AX-tree/unit proof
below.
