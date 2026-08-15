# eval/mosaic/acceptance.mjs — REPORT

## Continuation note

This session continued work a prior agent was killed mid-run on. The uncommitted state found in the
worktree (`eval/mosaic/` untracked, `pnpm-lock.yaml` modified) was reviewed against the brief below,
found sound, and finished rather than rewritten — see §1 (the lockfile decision) and §2 (the review)
for what was checked and why nothing was reverted.

## 0. Goal

Turn the manual acceptance loop proven on 2026-08-15
([docs/history/sessions/2026-08-15-overnight-2026-08-15.md](./2026-08-15-overnight-2026-08-15.md) — present in this
branch's history at `1b7110e` though not in this branch's own tree; fetch it with
`git show 1b7110e:docs/history/sessions/2026-08-15-overnight-2026-08-15.md`) into a repeatable script:
`eval/mosaic/acceptance.mjs`. It measures a fix on a **real** component — baseline arm FAIL → fix
arm PASS — through the bot's own oracle against a live Storybook.

## 1. The `pnpm-lock.yaml` change — reviewed, kept, justified

The prior agent's diff adds exactly one importer entry, `eval/mosaic`, linking the three workspace
packages it depends on (`@wcag-bot/a11y-verify`, `@wcag-bot/assertion-spec`, `@wcag-bot/gate0`) and
one devDependency, `vitest@^3.0.5`.

**This is not a new dependency.** `vitest@^3.0.5` is already the version pinned at the workspace
root (`package.json`'s own `devDependencies`) and used by every other package's `test` script.
`eval/e2e` (committed, `db14673`) already sets the precedent of declaring `vitest` directly in a
leaf `eval/*` package's own `devDependencies` at that same version, so pnpm hoists nothing new — it
links the existing root install into one more workspace member. Confirmed by running `pnpm install`
in this worktree: `Already up to date` — nothing had to be fetched, because nothing new is being
depended on.

Per the brief's instruction ("if it is deliberate, justify it in REPORT.md") — kept, no revert
needed.

## 2. What the prior agent had already built (reviewed against the brief)

- `eval/mosaic/lib.mjs` — arg parsing (`parseCliArgs`), the canonical iframe URL builder
  (`canonicalIframeUrl`), spec resolution from `--key`/`--spec` (`resolveSpec`), the exit-code table
  as a pure function (`decideOutcome`), and the process/network plumbing behind an injectable `deps`
  seam (`runArm`, `runAcceptance`).
- `eval/mosaic/acceptance.mjs` — the CLI entrypoint.
- `eval/mosaic/compile-spec.mjs` — a second, small CLI that compiles a `pattern:` key needing params
  (which `acceptance.mjs --key` structurally cannot, having no `--param` flag) into a spec file via
  `--spec`.
- `eval/mosaic/test/acceptance.test.mjs` — 51 tests, all against fakes at the `deps` seam; no
  browser, no git, no pnpm, no Storybook.

Verified line-by-line against the actual seams in this branch (not assumed from memory):

- `PlaywrightSubstrate`, `createStandardGates`, `verify`, `substrateUrl`, `applySetup` — all exported
  from `@wcag-bot/a11y-verify`'s `index.ts` with the exact signatures `lib.mjs` calls them with.
  `PlaywrightSubstrate.open()` already performs the HTTP-status check and
  `assertLandedOnRequestedOrigin` before the harness ever reads the page, and already replays
  `spec.substrate.setup` — `lib.mjs` does not duplicate either.
- `compileFromKey` (`@wcag-bot/gate0`) and `parseSpecStrict`/`withSpecId`
  (`@wcag-bot/assertion-spec`) — signatures match; `resolveSpec`'s refusal message for a `pattern:`
  key naming `compile-spec.mjs` matches what `compileFromKey` actually returns for
  `pattern:keyboard-focus-exposes-tooltip` (confirmed by running it — §4.1).
- `verify({ run: 'unpatched', … })` — each arm is verified as an independent, standalone scan (never
  a same-page before/after diff), matching how the overnight session measured both arms by hand and
  how `eval/phase5/live-ticket.mjs` uses the same package.
- The `fix/focus-selector-fallback` fix this branch already carries (`fdc47ca`, `d1218c1`,
  `2b10a9d` — the id-less-selector fix the overnight session diagnosed and fixed) is what makes
  `focus-exposes-description` decidable against real Mosaic markup at all; nothing in `eval/mosaic`
  needed to route around it.

No defects found in the design; nothing was reverted or rewritten. What was missing and added this
session: this file, `eval/mosaic/README.md`, and the real smoke run (§4).

## 3. Gates (this worktree)

```
$ pnpm build       # EXIT 0 — 21 of 22 workspace projects
$ pnpm typecheck   # EXIT 0 — 21 of 22 workspace projects
$ pnpm test        # EXIT 0 — 1753 tests, 0 failed, across every package including eval/mosaic
```

`eval/mosaic`'s own suite: **51/51 passed** (`vitest run`, `eval/mosaic/test/acceptance.test.mjs`) —
`parseCliArgs` (usage-error coverage for every required/optional flag, empty-vs-absent, unknown
flags), `canonicalIframeUrl`, `decideOutcome` (every combination of `{PASS,FAIL,INCONCLUSIVE,ok:false}
× {PASS,FAIL,INCONCLUSIVE,ok:false}`, plus the exhaustive "no abstain/error combination may produce
exit 0" property), `withReadinessSetup`, `resolveSpec` (key compile, pattern refusal, spec/URL
mismatch, tampered specId), and `runArm`/`runAcceptance` against fakes at the `deps` seam (temp
worktree lifecycle, ok:false funnelling on every failure mode, storybook stop/port-free running in
`finally` even when the arm never got that far).

## 4. Real smoke run — `/Users/Shared/sv-kubernetes/containers/sv-mosaic`, `develop` @ `5a5bad07`

### 4.1 `--key pattern:keyboard-focus-exposes-tooltip` — refuses, as the brief anticipated

```
node eval/mosaic/acceptance.mjs --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --story components-button--playground --args tooltip:string \
  --key pattern:keyboard-focus-exposes-tooltip --baseline-ref develop --fix-ref develop
```

Verbatim output:

```
usage error: --key pattern:keyboard-focus-exposes-tooltip did not compile to a standalone spec with no params (params: {} — this CLI has no --param flag): key pattern:keyboard-focus-exposes-tooltip requires param 'actions' (The group of controls (page actions, toolbar) that must expose a tooltip description on keyboard focus) — it was not supplied. Gate 0 will not default it: the gates fall back to the spec's target selector when a param is absent, so the spec would compile and verify the wrong scope
Produce a spec with the repo's own tooling instead: node eval/mosaic/compile-spec.mjs --key pattern:keyboard-focus-exposes-tooltip --port 10021 --story components-button--playground --args tooltip:string --param <name>=<value> ... --out <path>, then re-run with --spec <path> in place of --key.
EXIT:2
```

Exactly the documented shape: every `pattern:` key declares required params, and `--key` has no
`--param` flag by design (the CLI contract fixes the flag set). It failed loudly, named the exact
next command, and did not force a guess at `actions`.

### 4.2 Compiling the spec with the repo's own tooling

```
node eval/mosaic/compile-spec.mjs --key pattern:keyboard-focus-exposes-tooltip --port 10021 \
  --story components-button--playground --args tooltip:string \
  --param "actions=#storybook-root button" --out /tmp/mosaic-button-tooltip-spec.json
```

Verbatim output:

```
wrote /tmp/mosaic-button-tooltip-spec.json
specId d83ab778a8c1f557f498a0ec44bf7562
target #storybook-root button
harnessUrl http://localhost:10021/iframe.html?id=components-button--playground&viewMode=story&args=tooltip:string
EXIT:0
```

`#storybook-root button` is the selector the overnight session's manual harness used for the same
story (docs/history/sessions/2026-08-15-overnight-2026-08-15.md §1-2) — the `components-button--playground` story
renders exactly one button. The compiled spec's `assertions` is one `behavior`/
`focus-exposes-description` assertion with `actions: "#storybook-root button"`, matching that
session's scenario exactly.

### 4.3 The acceptance run

```
node eval/mosaic/acceptance.mjs --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --story components-button--playground --args tooltip:string \
  --spec /tmp/mosaic-button-tooltip-spec.json --baseline-ref develop --fix-ref develop
```

Verbatim output (stderr; ~87s total for both arms — worktree add, `pnpm install --frozen-lockfile`
~10s, `build:esm` ~9s, Storybook up + poll for HTTP 200, gate, teardown, ×2):

```
====================================================================================================
spec d83ab778a8c1f557f498a0ec44bf7562  target #storybook-root button
baseline: FAIL — tooltip[fail]: Browse Mosaic has an empty accessible description on focus
fix     : FAIL — tooltip[fail]: Browse Mosaic has an empty accessible description on focus
----------------------------------------------------------------------------------------------------
FIX-STILL-FAILS — baseline FAILed as expected, but the fix arm FAILs too
====================================================================================================
EXIT:4
```

**This is the expected result, stated in the brief before the run.** `--fix-ref develop` is the same
ref as `--baseline-ref`, so both arms measure the unfixed component; exit code 4
(`FIX_STILL_FAILS`) is correct, not a defect. What it proves:

1. **The defect reproduces.** The baseline arm's evidence — `"Browse Mosaic has an empty accessible
   description on focus"` — is the exact tooltip-on-focus defect the overnight session measured by
   hand against this same component, now reproduced by the script alone, no manual steps.
2. **The plumbing is real end to end**: temporary worktree creation on a real repo, real
   `pnpm install --frozen-lockfile` + `build:esm`, a real Storybook boot on an isolated port, the
   HTTP-200 poll, the oracle gate against CDP, teardown, and the same sequence repeated for the fix
   arm — twice, with no cross-arm state (each arm gets its own temp worktree and its own Storybook
   process on the same port, sequentially).
3. **The named failure mode did not fire.** Neither arm abstained; both produced a definite `FAIL`
   with a printed evidence string. Had the selector failed to resolve or the story never rendered the
   button, this would have been exit code 5 with the abstention named — not a silent pass.

No sv-mosaic fix branch exists yet, so a full 0-exit-code (FAIL→PASS) run was not attempted — doing
so would require writing a real fix to `~/src/sv-mosaic`, which is out of this ticket's scope (the
brief's smoke run is explicitly defined as this `develop`-vs-`develop` case, "to prove the plumbing
without needing a fix to exist").

### 4.4 Hygiene, verified after the run

```
$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic status --short
(no output — clean)
$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic worktree list
/Users/Shared/sv-kubernetes/containers/sv-mosaic  5a5bad07 [develop]
$ lsof -i :10021
(no output — port free)
$ cd "<this worktree>" && git status --short
 M pnpm-lock.yaml
?? eval/mosaic/
```

The target repo has zero uncommitted changes and zero leftover worktrees; port 10021 is free. This
worktree's own status is unchanged from before the run — the only pending changes are the ones this
session is about to commit.

## 5. Limitations

- **No real fix exists yet.** The 0-exit-code (`FAIL→PASS`) path is exercised only by the 51 unit
  tests against fakes (`runAcceptance (end-to-end over fakes)`), not by a real Storybook run. The
  brief's smoke-run acceptance criterion is explicitly the `develop`-vs-`develop` case for exactly
  this reason.
- **Sequential, not parallel, arms.** Both arms run on the same `--port` one after another (~87s for
  this pair). A future run measuring many tickets would want to either accept that cost or take a
  second `--port`-like flag for the other arm — out of scope here (the CLI contract is fixed as
  given).
- **`act:` catalogue keys are not exercised by the real smoke run** — only unit-tested (`resolveSpec`
  compiles `act:97a4e1` with no params). They need no `--param` flag, so they were expected to work
  and the effort went where the brief pointed: the `pattern:` key's documented refusal path.
- **`pnpm install --frozen-lockfile` on every arm costs ~10s** even though nothing changes between
  runs against the same ref; this is deliberate (the CLI contract does not offer a `--skip-install`
  escape hatch) and keeps every arm's environment provably reproducible from its ref alone.

## 6. Fix round — refuter findings (2026-08-15)

Four findings from adversarial review of the initial harness, all closed this round:

1. **BLOCKING — no top-level signal handling.** Storybook is spawned detached; cleanup lived only in
   `runArm`'s `finally`, so Ctrl-C could leave a live Storybook process and a temp worktree in the
   target repo. Fixed: `performEmergencyCleanup` in `lib.mjs` tracks active resources globally
   (Storybook process, temp worktrees, port); `acceptance.mjs` registers `SIGINT`/`SIGTERM` plus
   `uncaughtException`/`unhandledRejection` handlers that call it before exiting nonzero.
2. **BLOCKING — cleanup failures could not affect the exit code.** `runArm` recorded teardown
   failures as warnings that `decideOutcome` ignored, so a FAIL→PASS run with a leaked worktree
   could exit 0. Fixed: `teardownFailures` replaces `warnings`; any teardown failure forces exit
   code **6** (`CLEANUP-FAILED`) with stderr naming what leaked and the manual-removal command.
3. **FOLLOW-UP — README "zero writes" claim for the no-fix-ref path.** False: the path runs
   `pnpm install` + `build:esm`, writing gitignored `node_modules/` and `dist/`. README now says
   the path leaves the target repo git-clean (verified) but does write gitignored build outputs.
4. **HARDENING — unknown verdict strings fell through toward success.** `decideOutcome` now
   runtime-validates verdicts; anything outside `{PASS, FAIL, INCONCLUSIVE}` is exit 5 with loud
   stderr.

### 6.1 Tests added

`eval/mosaic/test/acceptance.test.mjs` now has **60 tests** (was 51):

- cleanup failure on an otherwise-successful run → exit 6, not 0
- unrecognized verdict on either arm → exit 5
- `performEmergencyCleanup` over fakes: stops Storybook, removes tracked worktrees, verifies port,
  idempotent on second call; **spawn-to-tracked window** — cleanup during the post-spawn ready-await
  still group-kills via `onSpawned` registration (fails on pre-fix code that registered only after
  `await deps.startStorybook`)

**Signal-path gap (documented honestly):** a true subprocess SIGINT test (spawn `acceptance.mjs`,
interrupt mid-Storybook-boot, assert cleanup) is not practical in the vitest fake suite — it would
need a long-running real Storybook boot. The trap's cleanup routine is tested directly via
`performEmergencyCleanup`; the handler wiring is straightforward `process.once` → that function.

### 6.5 Spawn-to-tracked window fix (micro, no live smoke re-run)

`startStorybookProcess` now registers the spawned child for emergency cleanup synchronously at
`spawn()` — before the 500 ms ready-await — via `onSpawned` / `setActiveServer`. Invariant stated
in source: no await may sit between spawn and cleanup registration.

**Live smoke not re-run** for this internal harness change; §6.3 remains the last recorded real run.
Gates: `pnpm build` / `pnpm typecheck` / `pnpm test` only.

### 6.2 Gates (this worktree, after fix round)

```
$ pnpm build       # EXIT 0
$ pnpm typecheck   # EXIT 0
$ pnpm test        # EXIT 0 — 1762 tests, 0 failed (eval/mosaic: 60/60)
```

### 6.3 Real smoke run — re-run after fix round

Same command as §4.3:

```
node eval/mosaic/acceptance.mjs --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --story components-button--playground --args tooltip:string \
  --spec /tmp/mosaic-button-tooltip-spec.json --baseline-ref develop --fix-ref develop
```

Verbatim output (stderr; ~90s total):

```
====================================================================================================
spec d83ab778a8c1f557f498a0ec44bf7562  target #storybook-root button
baseline: FAIL — tooltip[fail]: Browse Mosaic has an empty accessible description on focus
fix     : FAIL — tooltip[fail]: Browse Mosaic has an empty accessible description on focus
----------------------------------------------------------------------------------------------------
FIX-STILL-FAILS — baseline FAILed as expected, but the fix arm FAILs too
====================================================================================================
EXIT:4
```

Same expected result as §4.3: both arms measure unfixed `develop`, baseline FAIL is the real
defect, exit 4 is correct.

### 6.4 Hygiene, verified after the fix-round smoke run

```
$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic status --short
(no output — clean)
$ git -C /Users/Shared/sv-kubernetes/containers/sv-mosaic worktree list
/Users/Shared/sv-kubernetes/containers/sv-mosaic  5a5bad07 [develop]
$ lsof -i :10021
(no output — port free)
```

No leftover worktrees, port 10021 free, target repo git-clean.
