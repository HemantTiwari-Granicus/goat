# MOS-1929 — Dialog must close on Escape — EVIDENCE

Provenance: **agent**. No template attempt (this seat is the agent arm by design).

## 1. The invoker/params the classifier could not fill (THE point of this seat)

`scratchpad/classify/MOS-1929.out.json` named `pattern:dialog-focus-management` and then
refused with `missing-required-param` on `invoker`, because the raw ticket
(`MOS-1929.raw.json`) never names the control that opens the dialog. Discovered directly
from the `components-dialog--playground` story DOM (Playwright dump of the iframe, both
closed and open states — see §3 for how):

| Pattern param | Selector discovered | Where it came from |
|---|---|---|
| `invoker` | `button[aria-label="Open Dialog"]` | The Playground story's own "Open Dialog" button (`packages/storybook/stories/components/Dialog/Dialog.stories.tsx`), rendered by `#mosaic/components/Button` with `aria-label` = its `label` prop. |
| `within` / `dialog` | `.MuiDialog-container` | See §4 — `[role="dialog"]` (the MUI Paper) is too narrow: MUI's `FocusTrap` puts initial focus on the modal's container div, which is the Paper's ancestor, not the Paper itself. `.MuiDialog-container` is MUI's stable, documented class (`dialogClasses.container`), not a hashed one. |

The story opens the dialog **only** via that invoker button; `open` is local component state
(`useState(false)` in the story), not exposed through Storybook args, so the dialog is
**closed by default** and there is no `--args` way to force it open (checked — the story's
`argTypes` only cover `dialogContent`/`dialogTitle`/`primaryBtnLabel`/`secondaryBtnLabel`).

## 2. Component read: what was actually broken

`packages/mosaic/src/components/Dialog/Dialog.tsx` wraps MUI's `Dialog` (`StyledDialog`) but
never passed an `onClose` prop through. MUI's `Dialog` only calls `escapeKeyDown` dismissal
logic *through* `onClose` — with no `onClose`, `Escape` is a no-op and the dialog traps a
keyboard user inside it forever (WCAG 2.1.1 Keyboard / 2.1.2 No Keyboard Trap, as the ticket
cites). `DialogTypes.tsx` had no `onClose` in `DialogProps` at all. The `Drawer` component
(`packages/mosaic/src/components/Drawer/Drawer.tsx`) already has this exact `onClose?`
convention, confirming the fix shape is consistent with the rest of the library.

## 3. Fix

Three files, minimal diff, existing style (`git log --oneline develop..HEAD` and full diff in
§9):

- `Dialog.tsx` / `DialogTypes.tsx`: add `onClose?: MUIDialogProps["onClose"]` and pass it
  straight through to `StyledDialog`'s `onClose`. MUI does the rest — `escapeKeyDown` calls
  it, and MUI's own `FocusTrap` already restores focus to whatever had focus before the modal
  opened once the dialog actually unmounts.
- `Dialog.stories.tsx` (Playground): wire the story's existing `handleClose` into the new
  `onClose` prop, so the fix is exercised by the same story the acceptance harness targets.
- `Dialog.test.tsx`: two new unit tests (see §7).

## 4. Scope note — ticket vs. spec (as instructed)

The ticket (MOS-1929) only asks for Escape-to-close. The classified spec key
(`pattern:dialog-focus-management`) asserts the fuller APG modal contract: focus trapped
while open, Escape closes, and focus **returns to the invoker** on close. Manually exercising
the fixed component (Playwright, ad hoc) showed the SAME one-line fix (`onClose` passthrough)
also satisfies the return-focus leg, because MUI's `FocusTrap` already remembers and restores
the pre-open focus target — it just never got a chance to run because the dialog never
closed. So the scope was widened per the ticket's instructions: the delivered fix and its
tests cover trap + Escape + focus-return, not only Escape, but no unrelated code was touched
(Dialog component only).

## 5. A structural discovery in the verifier's own template (worth recording)

Compiling the naive single spec (`spec-v1-naive-single-spec.json`, `--param
within=[role="dialog"] --param dialog=[role="dialog"]`) and running it hit two problems in
sequence, both diagnosed and worked around without weakening any param:

**5a. Assertion sequencing conflict.** `createBehaviorGate` (`packages/a11y-verify/src/gates/behavior.ts`)
calls `reset()` — full page reload + replay `substrate.setup` — before **every** assertion in
the spec, independently. `pattern:dialog-focus-management` builds three assertions against
ONE `substrate.setup`, but they need opposite starting states on this story:

- `trap` (`focus-trapped-in-dialog`) and `esc` (`escape-closes`) never click anything
  themselves — they check `isVisible(dialog)` and abstain (`undecided`) if it is not already
  open. They need `substrate.setup` to open the dialog first.
- `restore` (`focus-returns-to-invoker`) clicks the invoker **itself**, then later needs to
  click it **again** conceptually (Escape closes, and the check is "focus returned to
  invoker" — no second click, but the FIRST click must land on an invoker that is not already
  hidden under the open modal's backdrop). Measured directly: clicking
  `button[aria-label="Open Dialog"]` while the MUI backdrop already covers it times out
  Playwright's actionability check (`locator.click: Timeout 3000ms exceeded`) — the pointer
  event lands on the backdrop, not the button. So `restore` needs `substrate.setup` to leave
  the dialog **closed**.

One static `setup` array cannot satisfy both. Verdict priority (`packages/a11y-verify/src/verdict.ts`,
step 2b before step 4) means a FAIL always wins over an INCONCLUSIVE, so the "open" setup let
the **baseline** arm reach a clean FAIL (via `esc`), but stranded the **fix** arm at
INCONCLUSIVE (`restore` abstains under the same setup on both refs — a harness artifact, not
a regression).

**Fix**: compiled the *same* catalogue key/params through the *same* `compileFromKey` +
`withSpecId` (`@wcag-bot/gate0`, `@wcag-bot/assertion-spec` — no bespoke compiler, no invented
assertions) into **two** specs, split by the setup each needs:

- `spec-open.json` — `substrate.setup`: click invoker, wait for dialog. Assertions: `trap`,
  `esc`.
- `spec-closed.json` — `substrate.setup`: wait for the invoker only (dialog stays shut).
  Assertion: `restore` (which opens and closes it itself).

Script: `compile-spec-MOS-1929.mjs` (archived alongside this file). It is a thin wrapper
around `compile-spec.mjs`'s own approach — `compileFromKey` then `withSpecId` — filtering
`spec.assertions` by `id` and recomputing the tamper-evident hash over the filtered content
each time (not editing a hash in place). Every selector in both specs is one this fix's own
`git diff` can be checked against; nothing was invented to make a FAIL happen.

**5b. `within`/`dialog` selector too narrow.** With the sequencing fixed, the `restore`
assertion still failed on *both* arms with `focus never entered it (focus is on div)`.
Diagnosed directly (Playwright): after clicking the invoker, `document.activeElement` is
`.MuiDialog-container` (MUI's `FocusTrap` root, `tabIndex=-1`), not a descendant of
`[role="dialog"]` (the Paper) — `.MuiDialog-container` is the Paper's *ancestor*, so
`root.contains(activeElement)` was false against `[role="dialog"]`. This is MUI's normal
first-focus behaviour when no dialog content declares `autoFocus`; it is unrelated to the bug.
Switched `within`/`dialog` to `.MuiDialog-container` (MUI's stable, documented class,
`dialogClasses.container` — not a hash), which contains the Paper and is the true modal
boundary MUI itself traps focus within. Re-verified `contains: true` before rerunning the
harness. This selector change is a **more correct** test of the same three assertions, not a
weakening — trap/escape/restore all still exercise the entire dialog region including its
buttons.

## 6. Verifier runs — verbatim summaries (full transcripts in `logs/`)

Both compiled specs, run against the SAME two refs (`baseline-ref develop`,
`fix-ref MOS-1929-dialog-escape-close`), port `10034`, story
`components-dialog--playground`:

### 6a. `spec-open.json` (trap + esc) — `logs/acceptance-open-trap-esc.log`

```
====================================================================================================
spec 6e1991b105972a499c2798ff3fc77fb4  target .MuiDialog-container
baseline: FAIL — trap[pass]: focus cycled within the dialog without escaping | esc[fail]: still visible after Escape
fix     : PASS — trap[pass]: focus cycled within the dialog without escaping | esc[pass]: Escape dismissed the element in place
----------------------------------------------------------------------------------------------------
PASS — baseline FAILed and the fix arm PASSed
====================================================================================================
```

**Exit code: 0.**

### 6b. `spec-closed.json` (restore) — `logs/acceptance-closed-restore.log`

```
====================================================================================================
spec 85f0e131417827ff0ea7ac446c4b97f6  target .MuiDialog-container
baseline: FAIL — restore[fail]: still open after Escape
fix     : PASS — restore[pass]: focus moved into the dialog and returned to the invoker
----------------------------------------------------------------------------------------------------
PASS — baseline FAILed and the fix arm PASSed
====================================================================================================
```

**Exit code: 0.**

Both runs: `pnpm install --frozen-lockfile` + `pnpm --filter @simpleview/sv-mosaic build:esm`
succeeded on both refs' temporary worktrees; Storybook started on port `10034` cleanly for
each arm; every temp worktree (`/var/folders/.../wcag-mosaic-{baseline,fix}-*`) was removed
by the harness itself after each arm (visible in the logs' `removing temp worktree` lines);
port `10034` freed between and after both runs (`lsof -i :10034` empty — checked before each
run in this session).

### Compile commands (exact, reproducible)

```bash
node eval/mosaic/compile-spec-MOS-1929.mjs \
  --key pattern:dialog-focus-management \
  --port 10034 \
  --story components-dialog--playground \
  --param 'within=.MuiDialog-container' \
  --param 'dialog=.MuiDialog-container' \
  --param 'invoker=button[aria-label="Open Dialog"]' \
  --out-open spec-open.json \
  --out-closed spec-closed.json
```

### Acceptance commands (exact, reproducible)

```bash
node eval/mosaic/acceptance.mjs \
  --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1929 \
  --story components-dialog--playground \
  --spec .../spec-open.json \
  --baseline-ref develop --fix-ref MOS-1929-dialog-escape-close --port 10034

node eval/mosaic/acceptance.mjs \
  --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1929 \
  --story components-dialog--playground \
  --spec .../spec-closed.json \
  --baseline-ref develop --fix-ref MOS-1929-dialog-escape-close --port 10034
```

### Iterations

1. Naive single spec (`within`/`dialog` = `[role="dialog"]`, one `substrate.setup`) — not run
   to completion against the real harness after tracing the sequencing conflict in §5a by
   reading `behavior.ts` + measuring the obscured-invoker click failure directly; would have
   produced baseline FAIL / fix INCONCLUSIVE (exit 5), which the "never weaken params to force
   a FAIL" rule does not license papering over.
2. Split into `spec-open` / `spec-closed`, still `[role="dialog"]` — ran real harness on
   `spec-open`: **exit 0** (trap PASS/PASS, esc FAIL→PASS). Ran `spec-closed`: **exit 0 exit
   code from the harness itself, but verdict was FIX-STILL-FAILS (baseline FAIL, fix FAIL)** —
   `restore` failed on both arms with "focus never entered it", diagnosed as the `[role=dialog]`
   selector being too narrow (§5b).
3. Switched `within`/`dialog` to `.MuiDialog-container`, recompiled both specs, reran both:
   **exit 0 / PASS on both** (§6a, §6b).

Total verifier iterations to a clean, honest FAIL→PASS on every assertion: **3** (within the
4-iteration budget). No parameter was weakened to force a result — both changes (splitting
setup by assertion group; using the true focus-trap boundary selector) made the spec *more*
accurate to what the pattern is actually supposed to test, and are documented here so they
are not silently rediscovered next time this key is used against a modal with a full-screen
backdrop.

## 7. Unit tests — target suite, new tests, develop-fail proof

New tests in `packages/mosaic/src/__tests__/components/Dialog/Dialog.test.tsx`:

- `should call onClose when the Escape key is pressed` — renders the dialog open with an
  `onClose` mock, fires `Escape`, asserts the mock was called with `(event, "escapeKeyDown")`.
- `should close and return focus to the invoker when Escape is pressed` — a small harness
  component with a real invoker button and local `open` state (mirroring the story), clicks
  the invoker, presses `Escape`, asserts the dialog unmounts (`waitFor`, MUI's exit
  transition) and that the invoker button has focus again.

**Develop-fail proof** (`git checkout develop -- Dialog.tsx DialogTypes.tsx`, new test file
kept from this branch, `git checkout HEAD --` to restore afterward — full transcript in
`logs/unit-tests-fail-on-develop.log`):

```
 ✓ should render the dialog title and content
 ✓ should render a list of buttons
 ✗ should call onClose when the Escape key is pressed
 ✗ should close and return focus to the invoker when Escape is pressed

 Test Files  1 failed (1)
      Tests  2 failed | 2 passed (4)
```

Both new tests fail against `develop`'s Dialog source (`onClose` never called; dialog never
unmounts, so `waitFor(...not.toBeInTheDocument())` times out) and pass against this branch's
fix — confirmed by restoring `HEAD`'s `Dialog.tsx`/`DialogTypes.tsx` and rerunning (all 4
green, see §8).

Working tree verified clean (`git status --short` → only untracked `scratchpad/`) both before
and after the develop-fail proof — the swap-and-restore never left the branch dirty.

## 8. Target suite + full suite, green

```
$ CI=true pnpm --filter @simpleview/sv-mosaic test -- Dialog.test
 ✓ src/__tests__/components/Dialog/Dialog.test.tsx (4 tests) 299ms
 Test Files  1 passed (1)
      Tests  4 passed (4)

$ CI=true pnpm --filter @simpleview/sv-mosaic test
 Test Files  120 passed | 1 skipped (121)
      Tests  719 passed | 18 skipped (737)
```

(719 passed / 18 skipped is unchanged in shape from `develop` plus the 2 new Dialog tests —
no other test file's pass/skip count moved.)

## 9. Branch state

```
$ git log --oneline develop..HEAD
23631d59 fix(Dialog): close on Escape and restore focus to invoker (MOS-1929)

$ git diff --stat develop..HEAD
 .../__tests__/components/Dialog/Dialog.test.tsx    | 46 +++++++++++++++++++++-
 packages/mosaic/src/components/Dialog/Dialog.tsx   |  3 +-
 .../mosaic/src/components/Dialog/DialogTypes.tsx   |  7 ++++
 .../stories/components/Dialog/Dialog.stories.tsx   |  1 +
 4 files changed, 55 insertions(+), 2 deletions(-)
```

One commit. Fix + story wiring + tests only — no other files touched, no new dependencies, no
`git stash` used anywhere in this run.

## 10. User clone untouched

```
$ cd /Users/Shared/sv-kubernetes/containers/sv-mosaic && git status --short && git rev-parse HEAD
5a5bad076d07d6a59b2240241373fbfe0ab5bed3
```

Empty `git status`, HEAD still `5a5bad07` on `develop` — never touched. All verification ran
either in this worktree directly or in the acceptance harness's own **temporary** `git
worktree add --detach` checkouts (in `/var/folders/.../wcag-mosaic-{baseline,fix}-*`), which
the harness created from and removed against this worktree's refs, never the user's clone.

## 11. Hygiene

- Storybook: every instance started during this run (manual inspection on port `10099`, and
  both acceptance-harness instances on port `10034`) was stopped before the next step;
  `lsof -i :10034` and `lsof -i :10099` both empty at the end of this session.
- Temp worktrees: all `wcag-mosaic-{baseline,fix}-*` directories were created and removed by
  `acceptance.mjs` itself (visible in the logs); `git worktree list` in this worktree's repo
  shows only the long-lived per-ticket worktrees that predate this run, nothing new left
  behind.
- Scratch scripts written into the bot repo (`Wcag bot/packages/a11y-verify/dump-dialog.mjs`,
  `manual-check.mjs`, `diag-restore.mjs`) to inspect the story DOM and diagnose §5 were deleted
  after use. `compile-spec-MOS-1929.mjs` was archived into this evidence folder and then also
  removed from the bot repo, since it is evidence artifacts for this ticket, not a permanent
  addition to that repo.
- This `scratchpad/` directory is untracked in this branch (`git status --short` shows `??
  scratchpad/`) — it is evidence only and is not part of the PR diff (§9).

---

# Re-verification — 2026-08-21

Re-ran both recorded invocations against an unchanged branch tip. Both specs
were already committed in this directory, so nothing needed rebuilding.

```
spec 6e1991b105972a499c2798ff3fc77fb4  target .MuiDialog-container   (open state)
baseline: FAIL — trap[pass] | esc[fail]: still visible after Escape
fix     : PASS — trap[pass] | esc[pass]: Escape dismissed the element in place
PASS — exit 0
```

```
spec 85f0e131417827ff0ea7ac446c4b97f6  target .MuiDialog-container   (closed state)
baseline: FAIL — restore[fail]: still open after Escape
fix     : PASS — restore[pass]: focus moved into the dialog and returned to the invoker
PASS — exit 0
```

Both match the record. This ticket carries a genuine oracle FAIL→PASS on two
independent specs.
