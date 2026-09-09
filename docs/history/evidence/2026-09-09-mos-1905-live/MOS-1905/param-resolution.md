# MOS-1905 — resolving `within`, `dialog` and `invoker` by measuring the live story

**Date:** 2026-09-09 · **Operator:** wcag-bot operator seat (no bot source changed)

## Why this file exists

`wcag classify --live` produced

```json
{ "key": null, "params": {}, "abstained": true,
  "abstainKey": "abstain:too-vague", "abstentionCode": "too-vague" }
```

(`docs/history/evidence/2026-09-09-batch/MOS-1905/classify-result.json`), with the reason,
verbatim:

> "This describes Escape not closing the Drawer overlay, which per
> pattern:dialog-focus-management's own known-limitation note is the key that owns 'Escape does
> not close it' tickets even when only that half is reported. The 'dialog'/'within' slots are
> namable ('the Drawer panel'/'the topmost Drawer'), but the required 'invoker' slot (the control
> that opens the Drawer) is never named anywhere in the ticket, so the key cannot be compiled.
> Needs the reporter to identify what triggers the Drawer's opening."

The key is right. `invoker` is a property of the **substrate**, not of the ticket prose, so it is
resolved the documented way — by measuring the live story (`eval/mosaic/README.md`
§"`--key` vs `--spec`": params are real CSS selectors, and resolving prose into a selector is a
separate step that is **measured, never guessed**).

## Substrate under measurement

| | |
|---|---|
| repo | `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1905-live` |
| branch | `MOS-1905-drawers-escape-close` |
| base commit | `d0880692` (`origin/develop` at 2026-09-09) |
| story | `components-drawers--playground` (title `Components/Drawers`, export `Playground`) |
| args | **none** — `Playground` takes no args (`packages/storybook/stories/components/Drawers/Drawers.stories.tsx:15`) |
| iframe URL | `http://localhost:10021/iframe.html?id=components-drawers--playground&viewMode=story` |
| port | 10021 — `packages/project-profile/profiles/sv-mosaic.json` `ui.port` |

Stood up exactly the way `eval/mosaic/lib.mjs` does it (`installDeps` / `buildEsm` /
`startStorybookProcess`, lib.mjs:686-695, :520-536):

```
pnpm install --frozen-lockfile                                   # exit 0, 19.1s
pnpm --filter @simpleview/sv-mosaic build:esm                    # exit 0
pnpm --filter @simpleview/sv-mosaic-storybook exec storybook dev \
  -p 10021 --ci --no-open --disable-telemetry --exact-port --quiet
```

## What the DOM actually looks like

Closed state — `#storybook-root` holds one visible control:

```
<div class="App"><h1>Drawer Demo</h1><p>From Form:{}</p><button>Add Form</button>
 <div aria-hidden="true" class="MuiBackdrop-root MuiBackdrop-invisible …" style="opacity: 0; visibility: hidden;"></div></div>
```

`button` alone is **not** usable as the invoker: the Storybook preview shell renders three further
`<button>Set string</button>` elements inside hidden `<td>`s, so `button` matches 4 while closed
and 9 with a drawer open.

Open state — MUI portals the drawer to `document.body`, after `#storybook-docs` and the two
`<script>` tags:

```
<div class="MuiDrawer-root MuiDrawer-anchorRight MuiDrawer-modal MuiModal-root …"
     role="presentation" data-testid="mos:Drawer:root">
  <div class="MuiBackdrop-root MuiModal-backdrop …" data-testid="mos:Drawer:backdrop">
  <div tabindex="0" data-testid="sentinelStart">
  <div class="… MuiDrawer-paper MuiDrawer-paperAnchorRight open open …"
       role="dialog" aria-modal="true" tabindex="-1">
    …the Page/Form the story renders…
  <div tabindex="0" data-testid="sentinelEnd">
```

`role="dialog"` + `aria-modal="true"` sit on the **paper**, not on `mos:Drawer:root` — the test id
is on the MUI `Modal` root, which is the full-viewport `role="presentation"` layer. So the panel is
the paper, and the panel is what the two open-state assertions must name.

## The measurement

Script `scratchpad/measure2.mjs`, 5 independent page loads, each one: load → `waitFor` the invoker
→ read counts → click the invoker → `waitFor` the paper → read counts → click the drawer's own
"Open new form" button to stack a second drawer → read counts.

Raw output, verbatim:

```
closed invoker              [1,1,1,1,1]      # storybook-root > .App > button
closed invoker_loose        [1,1,1,1,1]      # .App > button
closed paper                [0,0,0,0,0]      # .MuiDrawer-paper
closed paper_topmost        [0,0,0,0,0]      # body > .MuiDrawer-root:last-of-type .MuiDrawer-paper
closed paper_testid_scoped  [0,0,0,0,0]      # [data-testid="mos:Drawer:root"] .MuiDrawer-paper
closed role_dialog          [0,0,0,0,0]
closed drawer_root          [0,0,0,0,0]
open1  invoker              [1,1,1,1,1]
open1  paper                [1,1,1,1,1]
open1  paper_topmost        [1,1,1,1,1]
open1  paper_testid_scoped  [1,1,1,1,1]
open1  role_dialog          [1,1,1,1,1]
open1  drawer_root          [1,1,1,1,1]
open2  invoker              [1,1,1,1,1]
open2  paper                [2,2,2,2,2]
open2  paper_topmost        [1,1,1,1,1]
open2  paper_testid_scoped  [2,2,2,2,2]
open2  role_dialog          [2,2,2,2,2]
open2  drawer_root          [2,2,2,2,2]

--- STACKED (2 drawers) ---
all .MuiDrawer-paper : ["paperIndex=0 classes=\"stacked,stacked\" rect=0",
                        "paperIndex=1 classes=\"open,open\" rect=320"]
paper_topmost matches: ["paperIndex=1 classes=\"open,open\" rect=320"]
paper_testid_scoped  : ["paperIndex=0 classes=\"stacked,stacked\" rect=0",
                        "paperIndex=1 classes=\"open,open\" rect=320"]
```

Every count is stable across all five loads.

## Resolved params

```
within  = body > .MuiDrawer-root:last-of-type .MuiDrawer-paper
dialog  = body > .MuiDrawer-root:last-of-type .MuiDrawer-paper
invoker = #storybook-root > .App > button
```

**Why `:last-of-type` and not the Mosaic test id.** The ticket's own change #2 says the handler
goes on "the topmost (last) rendered MUI Drawer only". With two drawers stacked,
`[data-testid="mos:Drawer:root"] .MuiDrawer-paper` matches **both** papers, and every G6 helper
takes `.first()` (`behavior.ts:1888`, `:1866`, `:1904`) — which is the *bottom*, `stacked` drawer,
i.e. exactly the drawer the ticket says must **not** get the handler. `body >
.MuiDrawer-root:last-of-type .MuiDrawer-paper` measured 1 match in both the 1-drawer and the
2-drawer state, and in the 2-drawer state it is the paper carrying the `open` class at `x=320` —
the topmost one. Chosen by measurement, not by preference.

**Why `#storybook-root > .App > button` and not `button`.** Measured above: `button` matches 4
closed / 9 open because of the Storybook shell's hidden "Set string" controls. `.App > button` is
also 1, but the scoped form cannot start matching a control the preview shell adds later.

## The substrate needs TWO extra setup steps, and both were measured

### 1. The dialog does not exist at load

`pattern:dialog-focus-management` has `targetParam: 'within'` (`patterns.ts:225`), so the spec's
target is the drawer panel — an element that by the key's own semantics is absent until the invoker
is clicked. `withReadinessSetup` (`packages/assertion-spec/src/index.ts:80-90`) unconditionally
emits `waitFor <target>`, so the spec `wcag compile --key … --param …` writes is dead on arrival:

```
$ node packages/cli/dist/cli.js verify --spec .../spec-asrecipe.json
INCONCLUSIVE (substrate) — locator.waitFor: Timeout 30000ms exceeded.
Call log:
  - waiting for locator('body > .MuiDrawer-root:last-of-type .MuiDrawer-paper').first() to be visible
```

Fixed the way `eval/phase2/run.mjs:158` fixes it for DMSMVR-4584 — drive the substrate to the state
under test — through `wcag compile --input <file>`, the one CLI path that accepts a hand-written
`substrate.setup` (`packages/cli/src/commands.ts:463-470`).

### 2. The panel is visible ~250 ms before its contents mount

`Drawers.tsx:76-77` renders `null` children while the animation state is `opening`, and
`Drawers.styled.tsx:2  ANIMATION_DURATION = 250`. So `waitFor` on the paper resolves against an
**empty** panel. Measured (`scratchpad/raceprobe.mjs`), replicating `applySetup`'s own call
(`packages/a11y-verify/src/substrate/playwright.ts:171`):

```
immediately after waitFor(visible): { "className": "… MuiDrawer-paper … opening opening …",
                                      "childCount": 0, "html": "" }
after waitFor(.open):               { "className": "… MuiDrawer-paper … open open …",
                                      "childCount": 100 }
```

`focus-trapped-in-dialog` enters the scope with
`root.querySelectorAll('*')` + `el.focus()` (`behavior.ts:1357-1365`), so against a 0-child panel it
returns `could-not-enter` → `inconclusive`. That is a harness race, not a statement about the
component, and it is removed by waiting for the `open` class — which `Drawers.tsx:72` sets from
`calculateAnimationState` precisely when the content is rendered.

Final `substrate.setup`:

```json
[ { "do": "click",   "selector": "#storybook-root > .App > button" },
  { "do": "waitFor", "selector": "body > .MuiDrawer-root:last-of-type .MuiDrawer-paper" },
  { "do": "waitFor", "selector": "body > .MuiDrawer-root:last-of-type .MuiDrawer-paper.open" } ]
```

`specId ff088e194915f0ab54b1a55b59577fe5` · `spec.json` in this directory.

## Coverage — the key covers MORE than the ticket, and one third of it is undecidable here

The key compiles a **triad** (`patterns.ts:232-243`): `focus-trapped-in-dialog` +
`escape-closes` + `focus-returns-to-invoker`. MOS-1905 asks for **only** the Escape third.

Measured on the untouched baseline (`verify-baseline-live.log`):

```
FAIL — specId ff088e194915f0ab54b1a55b59577fe5 (8547ms, chromium, http://localhost:10021/…)
  G6   fail         3 assertion(s)
  pass         trap
  fail         esc
  inconclusive restore — could not click #storybook-root > .App > button (locator.click: Timeout 5000ms exceeded.)
  · assertion esc failed: expected "… is dismissed by Escape", got "still visible after Escape"
```

- `trap` **already PASSes** on `origin/develop`. MUI's `FocusTrap` renders `sentinelStart` /
  `sentinelEnd` around the paper, and a 25-press Tab walk never left it (measure2.mjs). So one
  third of the triad was never broken and the ticket never claimed it was.
- `esc` **FAILs**, and that is exactly the ticket's property. The baseline FAIL is not a bare
  "something failed" — it is the assertion MOS-1905 is about.
- `restore` is **undecidable on this component, permanently**. Verbatim Playwright call log:

  ```
  - attempting click action
    - element is visible, enabled and stable
    - <div aria-hidden="true" data-testid="mos:Drawer:backdrop" class="MuiBackdrop-root MuiModal-backdrop …">
      from <div role="presentation" data-testid="mos:Drawer:root" …>…</div> subtree intercepts pointer events
    - retrying click action
  ```

  `focus-returns-to-invoker` **clicks the invoker itself** (`behavior.ts:311`), so it needs the
  dialog **closed** at reset. `focus-trapped-in-dialog` and `escape-closes` both bail with
  `inconclusive` unless the dialog is **open** at reset (`behavior.ts:242-244`, `:282-284`). G6
  resets to the post-`setup` state before every assertion (`behavior.ts:82`, and both reset
  closures re-apply setup: `eval/mosaic/lib.mjs:659-662`, `packages/runner/src/run.ts:1058-1061`).
  One substrate setup, two mutually exclusive requirements — and for a *modal* dialog, whose
  backdrop covers the invoker by design, there is no setup that satisfies both.

### The ceiling, measured before any model spend

A ticket-faithful fix was applied by hand (`scratchpad/handfix-B.diff`), `build:esm` re-run,
Storybook restarted, and the same spec re-verified:

| arm | trap | esc | restore | verdict |
|---|---|---|---|---|
| baseline `d0880692` | pass | **fail** | inconclusive | **FAIL** |
| + `onClose` prop on `DrawersProps` + handler on the last `<Drawer>` (the ticket, exactly) | pass | **fail** | inconclusive | **FAIL** — *unchanged* |
| + story passes `onClose={removeDrawer}` (NOT in the ticket) | pass | **pass** | inconclusive | **INCONCLUSIVE** |

Two things fall out, and both are about the verifier rather than the component:

1. **The whole ticket, implemented exactly as written, moves nothing.** The ticket adds a *prop*;
   `Playground` never passes it (`Drawers.stories.tsx:93`), so `props.onClose?.()` is a no-op and
   Escape still leaves the panel up. The oracle only turns green once the **story** is rewired —
   a file the ticket does not mention, in `packages/storybook/stories/**`, outside the spec's own
   `scope.allowedWritePaths` (`**/src/**`, `src/**`).
2. **PASS is unreachable.** `computeVerdict` step 4 (`verdict.ts`, "Undecidable assertions block a
   pass") turns the permanent `restore` abstention into `INCONCLUSIVE` no matter how correct the
   Escape fix is. The best obtainable outcome for MOS-1905 through this key is `INCONCLUSIVE`, and
   `INCONCLUSIVE` is `acceptance.mjs` exit code 5 — not exit 0, and not exit 4.
