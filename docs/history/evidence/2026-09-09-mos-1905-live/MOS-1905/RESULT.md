# MOS-1905 — `wcag drive` live run, 2026-09-09

**Ticket:** Add onClose/Escape key support to Drawers component to fix WCAG SC 2.1.1
**Key:** `pattern:dialog-focus-management` · **specId** `ff088e194915f0ab54b1a55b59577fe5`
**Branch:** `MOS-1905-drawers-escape-close` in
`/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1905-live`, base `d0880692`
**Outcome:** `drive escalated — state ESCALATED` · exit 1 · nothing pushed, no PR.

Params were resolved by measuring the live story, not by reading the ticket — see
[param-resolution.md](./param-resolution.md).

---

## 1. What ran, and what it returned

| step | command | result |
|---|---|---|
| compile (as the recipe writes it) | `wcag compile --key … --param … --out spec-asrecipe.json` | exit 0, but the spec is **dead on arrival** — §4.1 |
| compile (working) | `wcag compile --input compile-input.json --out spec.json` | exit 0, specId `ff088e194915f0ab54b1a55b59577fe5` |
| baseline sanity | `eval/mosaic/acceptance.mjs --target-repo … --story components-drawers--playground --spec spec.json --baseline-ref d0880692` | **exit 4** (not 3 — baseline is not vacuous) |
| drive | `run-drive.sh` → `wcag drive --ticket MOS-1905 --ledger … --profile sv-mosaic` | **exit 1**, `ESCALATED` |
| host suite | `CI=true pnpm --filter @simpleview/sv-mosaic test` | exit 0, **726 passed / 18 skipped** (121 files, 1 skipped) |

### Oracle verdict lines, verbatim (`run1/baseline-oracle.txt`)

```
acceptance exit 4

baseline arm:
  ok:       true
  verdict:  FAIL
  evidence: trap[pass]: focus cycled within the dialog without escaping | esc[fail]: still visible after Escape | restore[inconclusive]: could not click #storybook-root > .App > button (locator.click: Timeout 5000ms exceeded.)

fix arm:
  ok:       true
  verdict:  FAIL
  evidence: trap[pass]: focus cycled within the dialog without escaping | esc[fail]: still visible after Escape | restore[inconclusive]: could not click #storybook-root > .App > button (locator.click: Timeout 5000ms exceeded.)
```

### Drive's own last words (`drive.log`)

```
drive escalated — state ESCALATED, accounting COMPLETE
reason: non-monotonic-progress: |failing| did not strictly decrease — the loop is not converging
DRIVE EXIT=1
```

`lastFailingCount: 2` on both arms — the failing set is `{esc: fail, restore: inconclusive}`, and
`restore` is counted as failing (`ledger/driver-checkpoints/MOS-1905.checkpoint.json`).

### Accounting

| | |
|---|---|
| accountingStatus | `COMPLETE` (`unavailableTokenCount: 0`, `unavailableDollarCount: 0`) |
| model calls | 3 (`callCount`) — all in the `fix` stage; triage and brief cost $0 |
| tokens | **2,513,622** committed, cap 12,000,000 |
| spend | **$1.0114002**, cap $12 |
| seat model | `claude-sonnet-5` ($1.0077092) + `claude-haiku-4-5` ($0.003691) |
| oracle runs | 1 of the 4 allowed (`run1/round-01/oracle-runs.count` = 1) |
| rounds | 1 |
| seat wall-clock | 411,452 ms (`envelope.json` `duration_ms`), 47 turns, `stop_reason: end_turn` |

### Repo state

```
$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1905-live status --short
(empty)
$ git -C … diff --stat d0880692..HEAD
 .../mosaic/src/__tests__/components/Drawers/Drawers.test.tsx  | 11 +++++++++++
 packages/mosaic/src/components/Drawers/Drawers.tsx            | 10 ++++++++++
 packages/mosaic/src/components/Drawers/DrawersTypes.ts        |  1 +
 3 files changed, 22 insertions(+)
```

Working tree clean; the round is committed as `d75d345c MOS-1905 round 1` (drive commits each
round with `git add -A`). Diff hygiene PASSED. No temp worktree and no Storybook process leaked;
port 10021 free.

---

## 2. Which of the triad failed on the baseline

Not a bare "baseline FAILed". Measured, per assertion:

| assertion | scenario | baseline | what it means |
|---|---|---|---|
| `trap` | `focus-trapped-in-dialog` | **pass** | MUI's `FocusTrap` already contains focus. A 25-press Tab walk never left the panel. **This third was never broken and the ticket never said it was.** |
| `esc` | `escape-closes` | **fail** — `still visible after Escape` | The ticket's property, and the only one. |
| `restore` | `focus-returns-to-invoker` | **inconclusive** — `could not click #storybook-root > .App > button` | Undecidable on this component, permanently. §4.3. |

So the baseline FAIL is carried by exactly one assertion, and it is the right one. That is a
stronger statement than "baseline FAILed", and it is the statement the run is entitled to.

---

## 3. The fix, and why the oracle did not move

The seat produced **exactly the ticket's three changes and nothing else** (`run1/round-01/reply.txt`):

- `DrawersTypes.ts` — `onClose?: () => void;`
- `Drawers.tsx` — `onClose={i === bools.length - 1 ? onTopmostClose : undefined}`, where
  `onTopmostClose` calls `props.onClose?.()` only when `reason === "escapeKeyDown"`
- `Drawers.test.tsx` — one test asserting Escape invokes `onClose` on the topmost drawer

The oracle stayed at exit 4 because **the ticket's fix adds a prop the story never passes.**
`Drawers.stories.tsx:93` renders `<Drawers drawers={state.drawers}>` with no `onClose`, so
`props.onClose?.()` is a no-op on the live page and the panel still does not close.

This was measured by hand before drive ran, and then reproduced by drive itself:

| arm | trap | esc | restore | verdict | source |
|---|---|---|---|---|---|
| baseline `d0880692` | pass | **fail** | inconclusive | **FAIL** | `verify-baseline-live.log`, and `run1/baseline-oracle.txt` |
| + the ticket, exactly (prop + handler) | pass | **fail** | inconclusive | **FAIL** — unchanged | `run1/round-01/oracle-01.log` (drive's own fix arm on the seat's diff) |
| + story passes `onClose={removeDrawer}` (**not** in the ticket) | pass | **pass** | inconclusive | **INCONCLUSIVE** | `verify-handfix-B-story-wired.log`, diff in `handfix-B.diff` |

(`verify-handfix-A-ticket-faithful.log` is the same ticket-faithful arm measured against the
earlier two-step spec `b0fea368…`, before §4.4's readiness step was added — there `trap` reads
`inconclusive` for the race reason, and `esc` still reads `fail`. Kept as the receipt for §4.4.)

**Exit 0 is unreachable for this ticket through this key**, no matter how correct the fix:
`computeVerdict` step 4 (`packages/a11y-verify/src/verdict.ts`, "Undecidable assertions block a
pass") turns the permanent `restore` abstention into INCONCLUSIVE. The ceiling is INCONCLUSIVE,
which is `acceptance.mjs` exit **5**, not 0 and not 4.

---

## 4. Bot defects found (distinct from an abstention or a fix that did not work)

### 4.1 `pattern:dialog-focus-management` cannot be compiled to a runnable spec by either shipped compiler

`targetParam: 'within'` (`packages/gate0/src/patterns.ts:225`) makes the spec's target the dialog.
`withReadinessSetup` (`packages/assertion-spec/src/index.ts:80-90`) then unconditionally emits
`waitFor <target>`. For this key the target is, by the key's own semantics, an element that does
not exist until the invoker is clicked. Reproduced with the exact recipe command:

```
$ node packages/cli/dist/cli.js compile --key pattern:dialog-focus-management \
    --param 'within=body > .MuiDrawer-root:last-of-type .MuiDrawer-paper' … --out spec-asrecipe.json
COMPILED — specId 8b00b61ff4920ed293db124274ee169b → …/spec-asrecipe.json

$ node packages/cli/dist/cli.js verify --spec …/spec-asrecipe.json
INCONCLUSIVE (substrate) — locator.waitFor: Timeout 30000ms exceeded.
Call log:
  - waiting for locator('body > .MuiDrawer-root:last-of-type .MuiDrawer-paper').first() to be visible
```

`eval/mosaic/compile-spec.mjs` has the same hole (same `withReadinessSetup`, no setup flag). The
only way through is `wcag compile --input <file>` (`packages/cli/src/commands.ts:463-470`) with a
hand-written `substrate.setup`, which is how `eval/phase2/run.mjs:158` does it for DMSMVR-4584 —
by calling `compileFromKey` directly, a seam neither CLI exposes. The fix that made
`withReadinessSetup` mandatory on 2026-09-08 closed one race and opened this.

### 4.2 `wcag compile --out` prints a specId that is not the specId of the file it just wrote

```
printed by the CLI          : 8b00b61ff4920ed293db124274ee169b
inside spec-asrecipe.json   : 396939beea090fe0e6c77bccf595ade5
computeSpecId(file contents): 396939beea090fe0e6c77bccf595ade5
```

`packages/cli/src/commands.ts:483-486` replaces `compiled.spec` with `withReadinessSetup(...)` —
which recomputes the hash via `withSpecId` — but keeps `compiled.specId`. Line 495 writes
`result.spec` (new id); line 496 prints `result.specId` (old id). The `else` branch at line 500
prints the stale id too. `--json` is correct because it serialises `result.spec`.

Triggered **only when a readiness step is actually added** — i.e. exactly on the specs this
command repairs for the caller. The printed line is what an operator copies into a ledger or a
brief, and `verify` reports `! specId does not match` by comparing against the file.

### 4.3 The triad's three assertions need mutually exclusive substrate states on a modal dialog

`focus-returns-to-invoker` **clicks the invoker itself** (`behavior.ts:311`), so it needs the
dialog **closed** after reset. `focus-trapped-in-dialog` (`behavior.ts:242-244`) and
`escape-closes` (`behavior.ts:282-284`) both abstain unless the dialog is **open** after reset.
G6 resets to the post-`setup` state before every assertion (`behavior.ts:82`; both reset closures
re-apply setup — `eval/mosaic/lib.mjs:659-662`, `packages/runner/src/run.ts:1058-1061`). One
substrate setup, two contradictory requirements.

For a *modal* dialog — the only kind this key is for — the contradiction is unresolvable, because
the modal's own backdrop covers the invoker. Verbatim Playwright call log:

```
- attempting click action
  - element is visible, enabled and stable
  - <div aria-hidden="true" data-testid="mos:Drawer:backdrop" class="MuiBackdrop-root MuiModal-backdrop …">
    from <div role="presentation" data-testid="mos:Drawer:root" …>…</div> subtree intercepts pointer events
  - retrying click action
```

Consequence: on any MUI-shaped modal, `pattern:dialog-focus-management` can reach FAIL but can
never reach PASS. That is a key that **cannot certify a fix**, which is the mirror image of a
check that cannot fail — and it is invisible from the FAIL side, so a baseline reproducing looks
like a healthy start.

### 4.4 A readiness step that waits for the panel races the panel's contents

`Drawers.tsx:76-77` renders `null` children while the animation state is `opening`
(`ANIMATION_DURATION = 250`, `Drawers.styled.tsx:2`). Measured, replicating
`applySetup`'s own call (`packages/a11y-verify/src/substrate/playwright.ts:171`):

```
immediately after waitFor(visible): { className: "… MuiDrawer-paper … opening opening …", childCount: 0, html: "" }
after waitFor(.open):               { className: "… MuiDrawer-paper … open open …",       childCount: 100 }
```

`focus-trapped-in-dialog` enters the scope with `root.querySelectorAll('*')` + `el.focus()`
(`behavior.ts:1357-1365`), so against a 0-child panel it returns `could-not-enter` → inconclusive.
Before the third setup step was added, the baseline read
`trap[inconclusive]: could not place focus inside …` — a harness artifact that looks exactly like
a statement about the component. Removed by waiting for the `open` class. **This one is generic:**
any animated overlay in any host repo hits it, and the setup vocabulary has no "wait for content"
verb, only `waitFor <selector>`.

### 4.5 The fix seat can read the bot's own evidence directory — and on this run it did

`scripts/fix-oracle.mjs:291` prints `spec: <absolute path>` into the seat's oracle transcript, and
that path is inside `docs/history/evidence/2026-09-09-mos-1905-live/MOS-1905/`. The seat listed
that directory and read the operator's analysis. Its own report says so
(`run1/round-01/reply.txt`, verbatim):

> "confirmed this matches independent pre-existing measurement in this worktree's
> `docs/history/evidence/2026-09-09-mos-1905-live/MOS-1905/param-resolution.md` (specId
> `ff088e194915f0ab54b1a55b59577fe5`): even a story rewired to pass `onClose` only reaches
> `INCONCLUSIVE`, never `PASS` …"

The seat runs with `cwd` set to the target worktree, but nothing confines it there, and the goat
repo root reaches it in the brief anyway (`fix-prompt.txt:95`, `:141`). The evidence directory is
where every prior run's conclusions live, including future ones for the same ticket. Note the
seat's own phrase "this worktree's" — it believed the file was part of the repo it was fixing.

**What this costs this run:** the seat's *abstention rationale* is contaminated. Its diff is not
(the diff is the ticket, and derivable from the ticket alone), and its "the story never passes
`onClose`" observation is derivable from `Drawers.stories.tsx:93` alone. But the specific claim
that a rewired story still only reaches INCONCLUSIVE is the operator's measurement, read off
disk, not the seat's.

---

## 5. Did the triad push the seat beyond the ticket?

**Measured answer: no, not on this run — and the reasons it did not are all accidents.**

The pressure to over-reach is real and is written into the brief. `fix-brief.ts:335-341` puts the
key's assertion in front of the seat as the goal, then says in the next breath
(`fix-brief.ts:342-345`):

> "That asserted property is the goal. The ticket prose is context; the property is what a
> deterministic oracle checks on the rendered page."

and `fix-brief.ts:398` heads a whole section "Run the oracle yourself. Do not report until it is
green." The `accepted.asserts` field is *specified* to state what the key asserts, in the
catalogue's own words (`fix-brief.ts:58`) — so for a triad key the seat is told, by construction,
that focus containment and focus restoration are part of the goal, on a ticket that asks for
neither.

It did not act on that. `git diff d0880692..HEAD` adds 22 lines across the three files the ticket
names, and contains no focus-trap code, no focus-restore code, and no change to the story. Three
things held it back, and none of them is "the bot knows the ticket is the unit of the contract":

1. **The profile's write scope.** `sourceRoots: ["packages/mosaic/src"]`, so the seat declined to
   touch `packages/storybook/stories/**` — quoting its own report, the story is "outside my
   permitted edit scope of `packages/mosaic/src`". A scope rule, not a scope judgement.
2. **One round.** Drive escalated on `non-monotonic-progress` after round 1, having spent 1 of 4
   permitted oracle runs. The seat never met the second-round prompt that quotes the previous
   round's verdict back at it, which is where the pressure to satisfy the oracle compounds.
3. **§4.5.** It had read the operator's note saying the oracle was structurally unreachable.

So this is one clean observation, not a property of the system. What the run *does* establish is
the structural point, independent of the seat's behaviour:

- The key states three properties; the ticket states one.
- One of the other two (`trap`) was **already true on the baseline** — the oracle carries an
  assertion that could never fail here and can only mislead a reader into thinking more was
  verified.
- The other (`restore`) can **never** be decided on this component (§4.3), so it converts every
  correct fix into an INCONCLUSIVE.
- And the one property that *is* the ticket cannot go green without editing a file the ticket does
  not mention, in a directory the profile forbids.

`docs/bottlenecks.md` B4 records a key covering **less** than its ticket, and calls that the
expensive direction because it fails open. This is the inverse — a key covering **more** — and it
fails closed, but it fails closed in a way that is easy to misread as the fix not working. Exit 4
here does not mean "the fix is wrong". It means "the fix is right and the oracle cannot say so".
Anyone reading `oracle-exit: 4` without §3 would conclude the opposite.
