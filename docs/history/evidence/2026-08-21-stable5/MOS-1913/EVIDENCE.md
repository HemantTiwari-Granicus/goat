# MOS-1913 — Evidence

Form section nav: move focus to target heading on keyboard activation (WCAG 2.4.3 / 2.1.1).

- Repo (real, isolated worktree): `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1913`
- Branch: `MOS-1913-form-nav-focus-to-section` (off `develop` @ `5a5bad07`)
- User's main clone (never modified): `/Users/Shared/sv-kubernetes/containers/sv-mosaic`
- Classifier key: `pattern:focus-moves-into-region-on-open`, `trigger`="a section nav link in the Form
  component", `region`="the target section" — accepted, not abstained.
- Iteration count: **1** verifier iteration (baseline FAIL → fix PASS on the first acceptance run).
- Provenance: **agent**. Checked `/Users/shrinivas.shah/Wcag bot` for a codemod for
  `pattern:focus-moves-into-region-on-open` first (per the TEMPLATE ATTEMPT step); no applicable
  codemod was found for this fix shape, so the fix was written by hand against the ticket + APG
  guidance.

## Root cause (read from the code, not assumed)

`packages/mosaic/src/components/Form/Section/Section.tsx` (heading is an `h3` via
`CardHeading`/`Typography`, not literally an `h2` as the ticket's prose guessed — the actual
component was used, per "adapt to what the code actually does"):

1. The section heading had no way to receive programmatic focus (no `tabIndex={-1}`, no exposed ref).
2. `useScrollSpy`'s `goToSection` (called from `Form.tsx`'s `onNav` handler) only called
   `section.elem.scrollIntoView(...)` — it never moved focus.
3. `CardHeading` was always given `aria-controls="panel1a-content"` — a literal string with no
   matching id anywhere in the DOM, and identical (thus non-unique) across every section on the page.
   (It also was not even wired through to the DOM, since `CardHeadingProps` didn't declare an
   `aria-controls` prop for `CardHeading` to forward — dead code before this fix.)

## Fix (fix + tests only, PR-clean)

Commits on the branch (`git log --oneline develop..HEAD`):

```
9388ce78 test(Form): cover section nav focus management (MOS-1913)
5a2142ec fix(Form): move focus to section heading on section nav activation
```

Files changed by the fix commit:
- `packages/mosaic/src/components/Card/CardTypes.ts` — add `ariaControls?` / `titleAttrs?` to
  `CardHeadingProps`.
- `packages/mosaic/src/components/Card/CardHeading.tsx` — forward `ariaControls` to the heading
  wrapper's `aria-controls`, forward `titleAttrs` (incl. a `ref`) to the title element.
- `packages/mosaic/src/components/Form/Section/Section.tsx` — give the heading `tabIndex={-1}`, a
  stable `id`, and a `ref`; register that heading element via `registerRef`; give the section's
  content panel a matching, per-section unique `id` and wire it as `aria-controls`.
- `packages/mosaic/src/components/Form/Section/SectionTypes.ts`,
  `packages/mosaic/src/utils/hooks/useScrollSpy/ScrollSpyTypes.ts`,
  `packages/mosaic/src/utils/hooks/useScrollSpy/useScrollSpy.ts` — thread an optional `headingElem`
  through `registerRef`, and focus it (`.focus({ preventScroll: true })`, so the existing smooth
  `scrollIntoView` isn't fought) at the end of `goToSection`.

Scroll behavior, collapse/expand behavior, and visual DOM are otherwise unchanged.

## Story used for verification

- Story id: `components-form--playground` (`packages/storybook/stories/components/Form/Playground.stories.tsx`)
- Args: `showSections:3` (renders all 3 built-in sections so the SideNav — `sideNavItems.length > 1` —
  and multiple `data-testid="section-test-id"` sections are present)

## Compiled-spec command + param selectors

Read the pattern's declared param names (`trigger`, `region`) from
`/Users/shrinivas.shah/Wcag bot/packages/gate0/src/patterns.ts` (`focus-moves-into-region-on-open`,
`targetParam: 'region'`), then mapped the classifier's prose slots onto concrete selectors that exist
in the Playground story's DOM:

- `trigger` ("a section nav link in the Form component") →
  `[data-testid="section-wrapper"] li:nth-of-type(2) button` — the SideNav's 2nd link
  (`SideNavGroup`'s `data-testid="section-wrapper"` `<ul>`, `SideNavItem`'s `<li>`/`<button>`; the
  button has no `href` since `Form` passes no `attrs.href` to nav items, confirming the ticket's "no
  native anchor-navigation fallback" claim).
- `region` ("the target section") → `[data-testid="section-test-id"]:nth-of-type(2)` — the 2nd
  `Section`'s `CardWrapper` (structural `nth-of-type`, not an id, because `Layout.tsx`/`generateLayout`
  assigns sections random `nanoid()` ids when the story doesn't set one explicitly).

```bash
cd "/Users/shrinivas.shah/Wcag bot" && node eval/mosaic/compile-spec.mjs \
  --key "pattern:focus-moves-into-region-on-open" \
  --port 10033 \
  --story "components-form--playground" \
  --args "showSections:3" \
  --param 'trigger=[data-testid="section-wrapper"] li:nth-of-type(2) button' \
  --param 'region=[data-testid="section-test-id"]:nth-of-type(2)' \
  --out spec.json

# wrote spec.json
# specId 87f940cd71d84cc642b20ed5de06bd46
# target [data-testid="section-test-id"]:nth-of-type(2)
# harnessUrl http://localhost:10033/iframe.html?id=components-form--playground&viewMode=story&args=showSections:3
```

Full compiled spec: `spec.json` (this directory).

## Acceptance run (verbatim, both arms + exit codes)

```bash
cd "/Users/shrinivas.shah/Wcag bot" && node eval/mosaic/acceptance.mjs \
  --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --story "components-form--playground" \
  --args "showSections:3" \
  --spec spec.json \
  --baseline-ref develop \
  --fix-ref MOS-1913-form-nav-focus-to-section \
  --port 10033
```

Full verbatim run: `acceptance-run1.log` (this directory). Tail (the decision block):

```
====================================================================================================
spec 87f940cd71d84cc642b20ed5de06bd46  target [data-testid="section-test-id"]:nth-of-type(2)
baseline: FAIL — opens[fail]: [data-testid="section-test-id"]:nth-of-type(2) opened but focus is on button
fix     : PASS — opens[pass]: focus moved into [data-testid="section-test-id"]:nth-of-type(2) (focus is on h3#section-heading-bQ8bCHtsubzgjVAV5h32I)
----------------------------------------------------------------------------------------------------
PASS — baseline FAILed and the fix arm PASSed
====================================================================================================
```

Exit code: **0** (`echo "EXIT_CODE=$?"` printed `EXIT_CODE=0`) — required baseline FAIL → fix PASS, on
the **first** attempt (1 verifier iteration).

- `baseline` arm: built `develop` (`5a5bad07`, via a temporary detached worktree the script created
  and removed itself) and correctly reproduced the defect — focus stayed on the nav `<button>`.
- `fix` arm: built `MOS-1913-form-nav-focus-to-section` (`9388ce78`, this branch, also via the
  script's own temporary detached worktree — the branch's commits are visible from the main clone
  through the shared `.git` object store) and correctly showed focus landing on
  `h3#section-heading-<nanoid>` inside the target section.
- The teardown log lines (`stopping storybook`, `removing temp worktree ...`) appear for both arms
  with no `TEARDOWN` failures printed — hygiene was clean on this run without needing manual cleanup.

## Unit tests: new tests, suite numbers, develop-fail proof

New test file: `packages/mosaic/src/__tests__/components/Form/Form.sectionNavFocus.test.tsx`
(committed in `9388ce78`). New test names (`describe("Form section nav focus management")`):

1. `keeps focus on the nav control before activation is the failing state we're fixing` — a
   focus-mechanics sanity check (not defect-sensitive by itself; passes both before and after).
2. `moves focus to the target section's heading when a section nav link is activated`
3. `moves focus to a different heading for each section, matching the activated link`
4. `wires each section's aria-controls to its own real, unique content id instead of the hardcoded placeholder`

### Develop-fail proof (no stash — `git checkout <ref> -- <files>`, run, `git checkout HEAD -- <files>`)

Swapped only the changed source files to `develop`'s versions (test file untouched, from the fix
commit) and re-ran the new test file:

```bash
git checkout develop -- \
  packages/mosaic/src/components/Card/CardHeading.tsx \
  packages/mosaic/src/components/Card/CardTypes.ts \
  packages/mosaic/src/components/Form/Section/Section.tsx \
  packages/mosaic/src/components/Form/Section/SectionTypes.ts \
  packages/mosaic/src/utils/hooks/useScrollSpy/ScrollSpyTypes.ts \
  packages/mosaic/src/utils/hooks/useScrollSpy/useScrollSpy.ts

CI=true pnpm --filter @simpleview/sv-mosaic test -- src/__tests__/components/Form/Form.sectionNavFocus.test.tsx
```

Result on `develop`'s source (full output: `unit-tests-develop-baseline.log`):

```
Test Files  1 failed (1)
     Tests  3 failed | 1 passed (4)
```

3 of 4 new tests FAIL against `develop` — exactly the tests that assert the fixed behavior (focus
moves to the heading; unique `aria-controls`). The 4th ("keeps focus on the nav control...") is a
setup sanity check unrelated to the defect and passes regardless, as expected.

Restored the fix (no stash):

```bash
git checkout HEAD -- \
  packages/mosaic/src/components/Card/CardHeading.tsx \
  packages/mosaic/src/components/Card/CardTypes.ts \
  packages/mosaic/src/components/Form/Section/Section.tsx \
  packages/mosaic/src/components/Form/Section/SectionTypes.ts \
  packages/mosaic/src/utils/hooks/useScrollSpy/ScrollSpyTypes.ts \
  packages/mosaic/src/utils/hooks/useScrollSpy/useScrollSpy.ts
```

Result on the fix (full output: `unit-tests-fix.log`):

```
Test Files  1 passed (1)
     Tests  4 passed (4)
```

### Full target suite (green, no regressions)

```bash
CI=true pnpm --filter @simpleview/sv-mosaic test
```

```
Test Files  121 passed | 1 skipped (122)
     Tests  721 passed | 18 skipped (739)
```

This run includes the package's own `src/__tests__/quality/types.test.ts` (`tsc --noEmit`) and
`src/__tests__/quality/linter.test.ts` (`eslint .`), both green — the new `ariaControls`/`titleAttrs`
props on `CardHeadingProps` and the `headingElem` addition to `registerRef` type-check cleanly, and
`pnpm --filter @simpleview/sv-mosaic build:esm` (`tspc`) was also run standalone and succeeded.

## Git state

```
$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1913 log --oneline develop..HEAD
9388ce78 test(Form): cover section nav focus management (MOS-1913)
5a2142ec fix(Form): move focus to section heading on section nav activation

$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1913 status --short
(clean — no output)

$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic status --short
(clean — no output; the user's main clone was never modified, only read and used transiently by the
acceptance script via its own temporary, self-removed detached worktrees under $TMPDIR)
```

## Hygiene

- Storybook: both arms' Storybook processes were stopped by the script itself
  (`[baseline] stopping storybook` / `[fix] stopping storybook` in `acceptance-run1.log`); no
  `TEARDOWN` failure lines were printed.
- Port 10033: confirmed free after the run (`lsof -i :10033` → no output).
- Temp worktrees: both were removed by the script itself
  (`[baseline] removing temp worktree ...` / `[fix] removing temp worktree ...`); confirmed no
  leftovers with `git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic worktree list` (only the
  4 pre-existing long-lived ticket worktrees, MOS-1913 included, remain).
- No `git stash` was used anywhere in this session; the develop-fail proof used
  `git checkout <ref> -- <files>` / `git checkout HEAD -- <files>` exclusively.

## Abstention

Not applicable — the fix reached an honest FAIL→PASS on the first verifier iteration (1 of the
allowed 4), so no abstention was needed.

---

# Re-verification — 2026-08-21

`Form.tsx`, `Layout.tsx` and `Section.tsx` had lost the CRLF line endings they
carry on `develop`, so the diff re-rendered every line as changed. Restoring
them took the diff from 792/467 to 334/9 across the same 11 files, with no
content change. This section re-establishes the FAIL→PASS on the corrected tip.

The original `spec.json` and run log were lost with the session scratchpad. The
spec recompiles to the same id from the invocation recorded above:

```
specId 87f940cd71d84cc642b20ed5de06bd46
target [data-testid="section-test-id"]:nth-of-type(2)
```

`spec.json` and `acceptance-rerun-2026-08-21.log` are now committed in this
directory rather than left in a scratchpad.

```
baseline: FAIL — opens[fail]: [data-testid="section-test-id"]:nth-of-type(2) opened but focus is on button
fix     : PASS — opens[pass]: focus moved into [data-testid="section-test-id"]:nth-of-type(2)
PASS — baseline FAILed and the fix arm PASSed
exit 0
```

Target suite: `vitest run --config='./src/__tests__/vite.config.mts' Form` —
238 passed, 18 skipped, 40 files.
