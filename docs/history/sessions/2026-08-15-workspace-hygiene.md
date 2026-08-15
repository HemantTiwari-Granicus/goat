# Workspace hygiene: fix `pnpm-workspace.yaml` (repo reorg Phase 3, step 1)

**Date:** 2026-08-15
**Scope:** `docs/plans/2026-08-15-repo-reorg.md` §5 Phase 3, step 1 only — the `pnpm-workspace.yaml`
manifest. Step 2 (branch GC) and step 3 (worktree protocol docs) are explicitly out of scope for
this session.
**Baseline commit:** `57e93b4311a04308386e5aeb2a1b6202e8fae052` (pinned baseline, 1843 tests).
**Worktree:** `.worktrees/reorg-p3-workspace`, branch `work/reorg-p3-workspace`.

## Summary of the change

```diff
 packages:
   - "eval/*"
-  - 'packages/*'
-  - 'adapters/*'
-  - 'services/*'
+  - "packages/*"
 allowBuilds:
   # esbuild is vitest's bundler; its postinstall links the platform binary.
-  accessibility-checker: set this to true or false
-  chromedriver: set this to true or false
+  accessibility-checker: false
+  chromedriver: false
   esbuild: true
-  puppeteer: set this to true or false
+  puppeteer: false
```

Final file:

```yaml
packages:
  - "eval/*"
  - "packages/*"
allowBuilds:
  # esbuild is vitest's bundler; its postinstall links the platform binary.
  accessibility-checker: false
  chromedriver: false
  esbuild: true
  puppeteer: false
```

---

## 1. Dead globs — `adapters/*` and `services/*`

Verified directly, not assumed:

```
$ ls -la adapters services
ls: adapters: No such file or directory
ls: services: No such file or directory
```

Neither directory exists anywhere in the repository. `git log --follow -p -- pnpm-workspace.yaml`
shows they were present from the very first commit that created this file (`4d2d787`, "WCAG oracle:
gates G1-G4/G6/G7...") and were never populated — dead scaffolding from the initial workspace setup.
Removed both lines.

**Quote normalization:** the four `packages:` entries mixed double quotes (`"eval/*"`) and single
quotes (`'packages/*'`, `'adapters/*'`, `'services/*'`). After removing the two dead globs, the
remaining two entries (`eval/*`, `packages/*`) are now both double-quoted. There is no other
hand-written YAML file in the repo (`pnpm-lock.yaml` is generated) to check against for a house
style, so I matched the pre-existing `"eval/*"` style rather than inventing one.

**Effect on workspace resolution:** none, as expected for globs that matched zero directories.
`pnpm install` reported `Scope: all 22 workspace projects` both before this edit (run against the
unedited placeholder file, see §3) and after it — byte-identical member count.

---

## 2. The three `allowBuilds` placeholders — decided `false`, `false`, `false`

### What `allowBuilds` actually does (checked, not assumed)

I was not fully certain `allowBuilds` was current, correctly-shaped pnpm config rather than a
misremembered key, so I checked pnpm's own documentation rather than guess:

> `allowBuilds` is a map from package name patterns to booleans, replacing older options like
> `onlyBuiltDependencies`, `neverBuiltDependencies`, `ignoredBuiltDependencies`, and
> `ignoreDepScripts`. Approved dependencies are added with a value of `true`, unapproved ones with
> `false`. When `allowBuilds` is set to `true`, build scripts (preinstall/install/postinstall) run
> automatically; otherwise they are blocked. — [pnpm Settings (pnpm-workspace.yaml)](https://pnpm.io/settings), [pnpm approve-builds](https://pnpm.io/cli/approve-builds)

This is pnpm's default-since-v10 supply-chain guard: a dependency's lifecycle scripts do not run
unless explicitly allow-listed. `false` is a real, meaningful "reviewed and declined" state, not a
no-op placeholder.

I also have a **local, causal control case** proving the map/boolean shape is live in this exact
pnpm version (11.21.0) on this exact file: `esbuild: true` was already set, and after `pnpm install`
the real platform binary exists and is executable —

```
$ find node_modules/.pnpm -maxdepth 1 -iname "esbuild*"
node_modules/.pnpm/esbuild@0.28.2
$ ls -la node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/
-rwxr-xr-x  1 shrinivas.shah  staff  10590882 Aug 11 14:47 esbuild
```

That 10.5 MB binary only exists because `esbuild`'s postinstall ran, which only happens because it
is allow-listed `true`. This confirms the mechanism is real and consumed by this pnpm install, not
dead YAML.

### Per-package evidence

For each of the three, I checked, in this order: every `package.json` in the workspace (root,
`packages/*`, `eval/*`), `pnpm-lock.yaml`, the installed `node_modules` tree, and `pnpm why <pkg>`
(pnpm's own authoritative dependency-graph query) — plus a full-repo case-insensitive text search
(docs, ADRs, scripts) for any reference at all, including non-import usages like shelling out to a
binary.

**`accessibility-checker` (IBM Equal Access) → `false`**

- Zero hits in any `package.json`, `pnpm-lock.yaml`, or `node_modules` (checked before *and* after
  `pnpm install`).
- `pnpm why accessibility-checker` → empty output (control case `pnpm why esbuild` correctly prints
  the real dependency chain, confirming the command works and an empty result means "not present,"
  not "command broken").
- **Primary-source explanation found in `decisions/0002-fingerprint-identity-blocks-g5.md`** (ADR
  0002, resolved 2026-08-12): IBM Equal Access was evaluated as a candidate for the G5
  non-regression gate's node-identity strategy. It was installed once, its source read directly
  (`BaselineManager.js` reduces every issue to `{ ruleId, xpath }` — positional, the exact weakness
  the ADR was trying to avoid), measured against a sibling-insertion attack, and **rejected**:
  > "Positional, by construction. IBM inherits the identical weakness, so delegating to it would
  > have imported the blocker rather than solving it. **The dependency was removed after the
  > measurement** — it pulls 92 packages including puppeteer and chromedriver, its ignored build
  > scripts broke `pnpm build`, and its only value here was this one-time source inspection."
- The commit that removed the dependency (`9b8b017`) is the *same commit* that added the three
  `set this to true or false` placeholder lines — direct evidence these placeholders are leftover
  scaffolding from that removal, never cleaned up.
- The only remaining trace in the codebase is the string literal `'equal-access'` as one arm of a
  TypeScript discriminated union (`packages/a11y-verify/src/types.ts`,
  `packages/assertion-spec/src/schema.ts`) — a type-level placeholder for the design that was
  decided *against*, not runtime code that imports the package.
- **Decision: `false`.** Nothing installs it, nothing needs it, and the team's own ADR is on record
  rejecting it. `false` documents that verdict instead of silently pre-authorizing a package the
  repo has already decided not to use.

**`chromedriver` → `false`**

- Zero hits anywhere (manifests, lockfile, node_modules, source, docs) except the dead
  `pnpm-workspace.yaml` line itself and the same ADR 0002 passage above.
- `pnpm why chromedriver` → empty output.
- No Selenium/WebDriver usage anywhere (`grep -rni selenium` across the repo: zero hits) — the only
  thing that would plausibly want chromedriver.
- It was purely a **transitive** dependency of `accessibility-checker` (per the ADR's "it pulls 92
  packages including puppeteer and chromedriver"), never referenced independently. With the parent
  removed, it has no path into the dependency tree at all.
- **Decision: `false`,** for the same reason as `accessibility-checker`.

**`puppeteer` → `false`**

- Zero hits anywhere except the dead line and ADR 0002.
- `pnpm why puppeteer` → empty output.
- **This is the one the task asked me to resolve by identifying the oracle's actual browser
  driver**, since a browser-download postinstall could plausibly be load-bearing. Checked directly:
  `packages/a11y-verify/package.json` depends on `playwright` (`^1.62.1`) and `@axe-core/playwright`,
  not puppeteer. Source confirms it:
  `packages/a11y-verify/src/substrate/playwright.ts:2`: `import { chromium, firefox, webkit } from
  'playwright';` — and real tests launch real browsers through it directly, e.g.
  `packages/a11y-verify/test/engine-rules.test.ts:43` and
  `packages/a11y-verify/test/live-apex-findings.test.ts:16`: `browser = await chromium.launch();`.
  Puppeteer is imported nowhere in the tree.
- **Decision: `false`.** The oracle's real browser dependency is Playwright, which is unaffected by
  this flag (see §4 below) — puppeteer was only ever along for the ride as
  `accessibility-checker`'s transitive dependency.

### Why `false` and not the safety-first `true`

The task's own guidance is: when evidence is inconclusive, default to `true` (a needless download
costs time; a missing binary costs a broken clone). That default is for *uncertainty*. This is not
an uncertain case — I have five independent, converging, empirical sources (manifests, lockfile,
installed tree, `pnpm why`, and a first-party ADR explaining the exact history) that all agree these
three packages are not, and currently cannot be, part of the dependency graph. `pnpm`'s own
build-script gating exists specifically so an unreviewed package doesn't get to run arbitrary
install-time code; writing `true` for three packages nothing here uses would pre-authorize exactly
that, for no present benefit. If one of these is ever reintroduced as a real dependency, that is the
correct moment for a human to flip its flag deliberately, with the reasoning attached to that change
— not to inherit a blanket pre-approval sitting dormant since 2026-08-12.

---

## 3. Verification — install, build, typecheck, test

### `git diff --check`

```
$ git diff --check
(clean — no output, exit 0)
```

### `pnpm install --prefer-offline` — BEFORE editing (control, run against the unedited placeholder file)

```
Scope: all 22 workspace projects
✓ Lockfile passes supply-chain policies (verified 3h ago)
Lockfile is up to date, resolution step is skipped
Progress: resolved 1, reused 0, downloaded 0, added 0
Packages: +111
++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
[... 111 packages cloned from store, then per-workspace-package bin-link WARN
     lines for not-yet-built dist/ files, expected pre-build and unrelated to
     this change ...]
Done in 735ms using pnpm v11.21.0
```

Notably: **this succeeded with the literal string `set this to true or false` as the value for
three `allowBuilds` keys** — pnpm did not error on the malformed value. This is further evidence the
map is only consulted for packages that are actually part of the resolved graph; since none of the
three appear there, pnpm never evaluates their (nonsensical) values at all.

### `pnpm install --prefer-offline` — AFTER editing

```
Scope: all 22 workspace projects
✓ Lockfile passes supply-chain policies (verified 3h ago)
Lockfile is up to date, resolution step is skipped
Already up to date
[... same bin-link WARN lines, expected/unrelated ...]
Done in 415ms using pnpm v11.21.0
```

`Scope: all 22 workspace projects` — identical member count before and after. `git status --short`
after this install shows only `M pnpm-workspace.yaml`; **`pnpm-lock.yaml` did not change**
(`git diff --stat` shows only the one file, 4 insertions/6 deletions, all in
`pnpm-workspace.yaml`).

### `pnpm build`

```
$ pnpm -r build
Scope: 21 of 22 workspace projects
eval/review-ledger build$ tsc -p tsconfig.json
packages/aria-at-data build$ tsc -p tsconfig.json
packages/assertion-spec build$ tsc -p tsconfig.json
packages/aria-at-data build: Done
eval/review-ledger build: Done
packages/assertion-spec build: Done
packages/gate0 build$ tsc -p tsconfig.json
packages/gate0 build: Done
packages/a11y-verify build$ tsc -p tsconfig.json
packages/inference build$ tsc -p tsconfig.json
packages/inference build: Done
packages/a11y-verify build: Done
packages/runner build$ tsc -p tsconfig.json
packages/mcp-server build$ tsc -p tsconfig.json
packages/mcp-server build: Done
packages/runner build: Done
packages/codemod build$ tsc -p tsconfig.json
packages/jira-adapter build$ tsc -p tsconfig.json
packages/scm-adapter build$ tsc -p tsconfig.json
packages/jira-adapter build: Done
packages/scm-adapter build: Done
packages/codemod build: Done
packages/fix-agent build$ tsc -p tsconfig.json
packages/fix-agent build: Done
packages/cli build$ tsc -p tsconfig.json
packages/cli build: Done
```

13 build steps, all `Done`, zero errors. (`Scope: 21 of 22` = the 21 real workspace members other
than the root package; `packages/act-corpus`, and the eval gate directories with no `build` script,
are silently skipped by `pnpm -r`, exactly as before this change — unrelated to this edit.)

### `pnpm typecheck`

```
$ pnpm -r typecheck
Scope: 21 of 22 workspace projects
eval/review-ledger typecheck$ tsc -p tsconfig.json --noEmit
packages/aria-at-data typecheck$ tsc -p tsconfig.json --noEmit
packages/assertion-spec typecheck$ tsc -p tsconfig.json --noEmit
packages/aria-at-data typecheck: Done
eval/review-ledger typecheck: Done
packages/assertion-spec typecheck: Done
packages/gate0 typecheck$ tsc -p tsconfig.json --noEmit
packages/gate0 typecheck: Done
packages/a11y-verify typecheck$ tsc -p tsconfig.json --noEmit
packages/inference typecheck$ tsc -p tsconfig.json --noEmit
packages/inference typecheck: Done
packages/a11y-verify typecheck: Done
packages/mcp-server typecheck$ tsc -p tsconfig.json --noEmit
packages/runner typecheck$ tsc -p tsconfig.json --noEmit
packages/mcp-server typecheck: Done
packages/runner typecheck: Done
packages/jira-adapter typecheck$ tsc -p tsconfig.json --noEmit
packages/scm-adapter typecheck$ tsc -p tsconfig.json --noEmit
packages/codemod typecheck$ tsc -p tsconfig.json --noEmit
packages/jira-adapter typecheck: Done
packages/scm-adapter typecheck: Done
packages/codemod typecheck: Done
eval/e2e typecheck$ tsc -p tsconfig.json --noEmit
packages/fix-agent typecheck$ tsc -p tsconfig.json --noEmit
packages/fix-agent typecheck: Done
eval/e2e typecheck: Done
eval/fix-agent typecheck$ tsc -p tsconfig.json --noEmit
packages/cli typecheck$ tsc -p tsconfig.json --noEmit
packages/cli typecheck: Done
eval/fix-agent typecheck: Done
```

15 typecheck steps, all `Done`, zero errors.

### `pnpm test`

Ran via `pnpm -r test`. Full raw log captured 521 lines; reproduced below is every summary block
(none omitted or cherry-picked) plus the arithmetic. Individual per-test-name lines (hundreds of
`✓ ...` lines) are elided for length — every one of them reported `✓`, and the run's aggregate exit
code (confirmed by an independent second full run) was `0`.

Per-package `vitest` summaries, in the order they finished:

| Package | Test Files | Tests |
|---|---:|---:|
| `packages/aria-at-data` | 1 | 17 |
| `packages/assertion-spec` | 4 | 64 |
| `eval/review-ledger` | 1 | 45 |
| `packages/gate0` | 5 | 84 |
| `packages/inference` | 6 | 126 |
| `packages/a11y-verify` | 33 | 461 |
| `eval/mosaic` | 1 | 60 |
| `packages/mcp-server` | 6 | 64 |
| `packages/runner` | 8 | 120 |
| `packages/jira-adapter` | 9 | 166 |
| `packages/codemod` | 13 | 253 |
| `packages/scm-adapter` | 7 | 147 |
| `eval/e2e` | 1 | 12 |
| `packages/fix-agent` | 10 | 171 |
| `packages/cli` | 1 | 32 |
| `eval/fix-agent` | 1 | 21 |
| **Sum** | **107** | **1843** |

```
17+64+45+84+126+461+60+64+120+166+253+147+12+171+32+21 = 1843
```

**1843 — matches the pinned baseline exactly. Nothing moved.**

`eval/phase3` runs a *different* script (`node score.mjs --self-test`, not vitest) with its own
"checks" unit, separate from the 1843 vitest count: it reported **35/35 checks passed**, also fully
green. Not summed into 1843 since it is a different measurement instrument (this matches the reorg
plan's own framing of the phase gates as separate "measurement instruments," §5 Phase 4.3).

No failures anywhere:

```
$ grep -niE "FAIL|✗|[0-9]+ failed|Error:|Unhandled" test-output.log
(only false positives: test *names* that describe the oracle's own FAIL verdict vocabulary,
 e.g. "✓ ... reports a confident FAIL without one" — an assertion that PASSED, not a failure)
$ grep -niE "ELIFECYCLE|Command failed|exit code [1-9]" test-output.log
(no output)
```

Ran the full `pnpm test` a second, independent time to confirm stability and capture the literal
process exit code:

```
$ pnpm test > /dev/null 2>&1 ; echo "EXIT_CODE=$?"
EXIT_CODE=0
```

Longest single step: `eval/fix-agent`'s `phase5-fallback.mjs` baseline test, 192.46s (it drives a
real end-to-end run, not a browser). Total wall time for the full `pnpm -r test` run was a little
under 4 minutes.

---

## 4. Browser cache on this machine — and the caveat this task asked me to surface explicitly

**This machine already has Playwright's browsers cached:**

```
$ ls ~/Library/Caches/ms-playwright
.links  chromium-1234  chromium_headless_shell-1234  ffmpeg-1011  firefox-1538  webkit-2336
```

(dated 2026-08-11/12 — installed in a prior session, not by me, not by this task).

**`packages/a11y-verify` contains real tests that launch real browsers** — confirmed by source
(`chromium.launch()` in `packages/a11y-verify/test/engine-rules.test.ts` and
`packages/a11y-verify/test/live-apex-findings.test.ts`; `sessionFor(engine, ...)` in
`packages/a11y-verify/test/engine-tab-delivery.test.ts`, which even carries the comment "If this
fails: `pnpm exec playwright install <engine>`"). These are part of the 461 tests that passed in
`packages/a11y-verify`, and thus part of the 1843 total.

**This is exactly the failure mode the task warned about — a green run on this machine does not
prove a clean machine would be green** — with one important clarification specific to this repo:

- Playwright browser binaries are **not** fetched via an npm postinstall lifecycle script at all.
  Checked directly: `node_modules/.pnpm/playwright@1.62.1/node_modules/playwright/package.json` has
  **no `scripts` key whatsoever** — there is nothing for `pnpm`'s `allowBuilds` gate to block or
  allow here. Browser installation is a separate, explicit CLI step:
  `pnpm --filter @wcag-bot/a11y-verify exec playwright install --with-deps chromium firefox`.
- This is **already documented** by the team as a required, non-automatic prerequisite —
  `docs/INSTALL.md` and `decisions/0004-platform-support.md` both record it, including two measured
  failure modes it exists to route around (bare `npx playwright install` resolves no binary in this
  workspace layout; chromium-only skips a Firefox-specific adversarial test on purpose).
- **Consequence: this is a pre-existing condition, not something this change touches or fixes.**
  `accessibility-checker`/`chromedriver`/`puppeteer` are unrelated to Playwright's browser
  provisioning. A fresh clone of this repo, on a machine without `~/Library/Caches/ms-playwright`
  populated and without that `playwright install` step having been run, would very likely fail a
  subset of `packages/a11y-verify`'s 461 tests — **the same way it would have failed before this
  session's edit.** I am flagging it because the task asked me to say so explicitly if it exists,
  not because my change introduces or resolves it.

For completeness, the caches specific to the three packages I *did* decide on are absent, which is
additional (though not load-bearing, since none of the three are installed) evidence they are not
in active local use on this machine either:

```
$ find ~/.cache -maxdepth 2 -iname "*puppeteer*" ; find ~/Library/Caches -maxdepth 2 -iname "*puppeteer*"
(no output)
$ find ~/.cache -maxdepth 2 -iname "*chromedriver*" ; find ~/Library/Caches -maxdepth 2 -iname "*chromedriver*"
(no output)
$ find ~/Library/pnpm/store -maxdepth 6 -iname "*puppeteer*" -o -iname "*chromedriver*" -o -iname "*accessibility-checker*"
(no output — these three have never been fetched into this machine's pnpm content-addressable
 store, in this or any other project)
```

---

## 5. What I could not verify

- **No clean-machine / fresh-container test was run for this change.** All evidence for the
  `accessibility-checker`/`chromedriver`/`puppeteer` decision comes from this machine's existing
  lockfile, installed tree, and pnpm's dependency resolver (`pnpm why`) — which is authoritative for
  "is this package anywhere in the resolved graph" regardless of machine, but I did not additionally
  spin up a fresh container to reconfirm. I judged this unnecessary here because the evidence is
  convergent from five independent angles (manifests, lockfile, installed tree, `pnpm why`, and a
  first-party ADR narrating the exact removal) — this is different in kind from the Playwright
  browser-cache situation in §4, where the same physical binaries genuinely differ between this
  machine and a fresh clone. The team's own prior art for that class of check is the clean Debian
  arm64 container documented in `decisions/0004-platform-support.md`; I relied on their measurement
  there rather than re-deriving it, since re-deriving it is out of this task's scope.
- **I did not test what happens if one of the three packages is reintroduced as a real dependency
  with its flag at `false`** (e.g., confirm pnpm's exact "ignored build scripts" warning text at the
  moment of reintroduction). Doing so would mean adding a dependency, which is outside this task's
  file-scope rule (only `pnpm-workspace.yaml` and this report). I'm relying on pnpm's documented
  semantics (§2) rather than a live reproduction of that specific moment.
- **Sibling concurrent jobs:** the task notes other jobs are running in sibling worktrees. My
  `--prefer-offline` install and `pnpm why` queries read the shared local pnpm store
  (`~/Library/pnpm/store/v11`); I have no visibility into whether a sibling job wrote to it
  concurrently. The lockfile was reported unchanged and reused entirely from cache/store
  ("Lockfile is up to date" / "Already up to date"), which is consistent with no interference, but
  I cannot rule out timing effects outside my own process.
- **Root cause of *why* the placeholders were never resolved is inferred, not directly stated.** The
  ADR and commit message explain that the dependency causing the problem was removed; they do not
  explicitly say "and that's why we forgot to delete these three lines." That inference is strongly
  supported by the diff (same commit adds all three placeholder lines while performing the removal)
  but is my reconstruction, not a quoted admission.

---

## Files touched

- `pnpm-workspace.yaml` — the only source file modified.
- `docs/history/sessions/2026-08-15-workspace-hygiene.md` — this report (new file; `docs/history/`
  and `docs/history/sessions/` created, did not exist before).
- `pnpm-lock.yaml` — **unchanged** (verified via `git status`/`git diff --stat` after `pnpm
  install`; no diff to show).
