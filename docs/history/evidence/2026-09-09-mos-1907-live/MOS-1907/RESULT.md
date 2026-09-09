# MOS-1907 — full `wcag drive` run, 2026-09-09

**Outcome:** `awaiting-pr-authorization` (drive exit 0). Baseline FAIL → fix PASS on the
oracle. **Nothing was pushed. No PR was opened. No `prepare-pr`.** Stopped at the human gate.

> ## COVERAGE LIMITATION — READ FIRST
>
> **This run verifies ONLY the `<td>` `aria-label` half of MOS-1907.**
>
> The ticket bundles a second, independent property — `scope="col"` on the `<th>` column
> headers — that the Gate 0 catalogue **cannot express** (known gap
> `act-d0f69e-table-header-cells`; the same gap made the classifier abstain `no-key` on
> MOS-1909 today, and `docs/history/sessions/2026-09-09-ticket-supply-bottlenecks.md:60`
> already records that it "silently halved MOS-1907"). Measured on the substrate before
> the fix: `th[scope="col"]` matched **0** elements, so that defect is genuinely present
> and genuinely unchecked.
>
> The fix seat *did* add `scope="col"` (and rewrote four e2e locators), but **no gate in
> this loop looked at either.** A green oracle here means "the 125 data cells no longer
> carry `aria-label`". It does **not** mean MOS-1907 is fixed.

---

## 1. Substrate and worktree

| | |
|---|---|
| worktree | `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1907-live` |
| branch | `MOS-1907-dataview-td-aria-label` |
| baseline ref | `d0880692` (`origin/develop` at run time) |
| story | `components-dataview--playground`, **no args** |
| port | 10021 (`packages/project-profile/profiles/sv-mosaic.json` → `ui.port`) |

**Deviation from the instructions, stated:** the worktree is at `.../MOS-1907-live`, not
`.../MOS-1907`. `.../MOS-1907` already exists (detached at `5a5bad07`) and holds **seven
uncommitted modified files from an earlier run on this same ticket** — the exact DataView
files. `git worktree add` would have refused it, and clobbering it would have destroyed
someone else's work. New path, new branch.

## 2. Resolved params — measured, not guessed

```
selector = tbody[data-testid="mos:DataView:tableBody"] td.expandCell
count    = 125
```

Full measurement, raw output and the reasoning in
[`param-resolution.md`](./param-resolution.md). Short version: 5 independent page loads,
each waiting on the target selector the way `withReadinessSetup`
(`packages/assertion-spec/src/index.ts:80-90`) does — the story carries a deliberate 500 ms
delay (`DataView.stories.tsx:54`). Count was **stable at 125 on all five loads**
(25 rows × 5 active columns; `tbody[...] tr` = 25 confirms the page size). `td[aria-label]`
also measured 125 and was **rejected** as the selector: it matches 0 after a correct fix,
which is either a `count`-mismatch FAIL for the wrong reason or, with `count` omitted, a
vacuous PASS (`packages/a11y-verify/src/gates/dom.ts:122-142`). A structural selector keeps
the same 125 elements on both arms.

The classifier had produced only `{"selector": "the <td> cells"}` — English, and one of the
template's two required params. Filling both was operator work.

## 3. Spec

`node packages/cli/dist/cli.js compile --key pattern:generic-wrapper-has-no-aria-label
--param 'selector=…' --param count=125 --ticket-key MOS-1907 --ticket-url … --ticket-title …
--url 'http://localhost:10021/iframe.html?id=components-dataview--playground&viewMode=story'
--kind component --component components-dataview--playground --out spec.json`

→ exit 0. On-disk `specId` **`af0a8f63a7567bb1e295200cd7b969de`** (self-verifying:
`verifySpecId` true). The CLI printed a *different* id — see Defect D1.

## 4. Baseline sanity check — before spending model money

```
node eval/mosaic/acceptance.mjs \
  --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1907-live \
  --story components-dataview--playground \
  --spec .../spec.json --baseline-ref d0880692
```

**Exit code 4** (`FIX-STILL-FAILS`) — the expected result with no `--fix-ref`, because the
"fix" arm serves the still-unfixed working tree. What matters is the baseline line:

```
baseline: FAIL — noname[fail]: td[0] has aria-label="Image"; td[1] has aria-label="Title";
  … ; td[124] has aria-label="Rating"
```

Offenders indexed `td[0]`…`td[124]` — **125 of them, enumerated**. That is the proof the
spec is not vacuous *and* that the failure is on the attribute clause, not the count clause:
the gate checks `count` first (`dom.ts:122-131`) and only reaches `attributeAbsent` once 125
matched. Not exit 3, so the defect reproduces. Full log: `baseline-sanity.log`.

## 5. `wcag drive`

`run-drive.sh` (in this directory) → `node packages/cli/dist/cli.js drive --ticket MOS-1907
--ledger .../ledger --profile sv-mosaic`. Provider `claude-code`, model `claude-sonnet-5`.
Backstops: `$12` / 12M tokens / 4 oracle runs (derived fix timeout
`4 × 95_000 + 600_000 = 980_000 ms`, `drive.ts:118-141`).

**Exit 0.** Final output, verbatim:

```
drive awaiting-pr-authorization — state REVIEWING, accounting COMPLETE
reason: G8 clean — waiting for a human to authorize the PR (NORTH-STAR §9)
evidence: /Users/shrinivas.shah/goat/docs/history/evidence/2026-09-09-batch-two/MOS-1907
stopped at the human gate. Nothing was pushed and no PR was opened.
```

One round. One fix-seat call. One oracle run inside the seat (exit 0 on its first attempt),
plus the driver's own verification run.

### Oracle verdicts, verbatim

Driver's verification run (`run1/round-log.json`, gate "the acceptance oracle", exit 0):

```
acceptance exit 0
baseline arm:
  ok:       true
  verdict:  FAIL
  evidence: noname[fail]: td[0] has aria-label="Image"; td[1] has aria-label="Title"; …
fix arm:
  ok:       true
  verdict:  PASS
  evidence: noname[pass]: 125 element(s) matched
            tbody[data-testid="mos:DataView:tableBody"] td.expandCell
            and satisfied every asserted attribute
```

`125 element(s) matched … and satisfied every asserted attribute` is the sentence that makes
this non-vacuous in both directions: the selector still finds all 125 cells **after** the
fix, and they are clean. A `td[aria-label]` selector could not have produced that line.

### Diff hygiene (`run1/round-01/hygiene.log`)

`PASSED — no blocking hygiene finding.` Two honest "quiet, not clean" notes: no files added,
and 0 deprecation rules to apply.

## 6. What the seat changed

```
$ git -C .../MOS-1907-live status --short
(clean)

$ git -C .../MOS-1907-live log --oneline -2
c6fe0add MOS-1907 round 1
d0880692 MOS-1850 FormFieldCheckbox Accessible Name (#996)

$ git -C .../MOS-1907-live diff --stat d0880692
 .../e2e/pages/Components/DataView/DataViewPage.ts  | 32 ++++++----------------
 .../components/DataView/DataView.test.tsx          |  8 +++---
 .../DataView/DataViewTHead/DataViewTHead.tsx       |  8 +++---
 .../components/DataView/DataViewTd/DataViewTd.tsx  |  2 --
 .../DataView/DataViewTd/DataViewTdTypes.ts         |  1 -
 .../components/DataView/DataViewTh/DataViewTh.tsx  |  1 +
 .../components/DataView/DataViewTr/DataViewTr.tsx  |  1 -
 7 files changed, 18 insertions(+), 35 deletions(-)
```

The working tree is clean because the driver commits each round before gating it
(`drive.ts:783-794`) — the hygiene gate diffs refs and is blind to an uncommitted tree.

Substance: `ariaLabel` prop and `aria-label={ariaLabel}` removed from `DataViewTd`; the prop
dropped from `DataViewTdTypes`; `ariaLabel={column.label}` dropped from `DataViewTr`;
`scope="col"` added to `DataViewTh`'s `StyledTh` and to all four `StyledTh` in
`DataViewTHead` (drag, bulk, bulk-actions, actions); the DataView unit test flipped from
`toHaveLength(2)` to `toHaveLength(0)` plus a new `toHaveAttribute("scope","col")`; and the
four `[aria-label='…'] div` Playwright locators in the e2e page object replaced with a
`getPositionOfColumn` + `data-testid` lookup.

The seat's `siblings:` line is present and specific (it names the contract, the single
caller, the non-data cells it deliberately left alone, and DataViewDisplayGrid as
not-sharing-the-contract). Not empty, so `siblingGap` did not fire.

**Not done, and nothing flagged it:** the ticket's last paragraph asks for visually-hidden
labels ("Select", "Drag to reorder") on the empty reorder/bulk header cells. Those `<th>`
now carry `scope="col"` and remain empty.

## 7. Accounting (`2026-09-09-batch-two/MOS-1907/accounting.json`)

```
"accounting": "exact"
committedTokens        6,699,348
committedDollars       $2.12101
callCount              3
unavailableTokenCount  0
unavailableDollarCount 0
stageDollars: triage $0 · brief $0 · fix $2.12101
```

The `$0` on triage/brief is a *claim the driver is entitled to make*, not a reassuring
default: triage, brief and compile are deterministic local transforms in `drive`
(`drive.ts:362-368`), and the file says so at the point it says zero.

Envelope (`run1/round-01/envelope.json`): one seat call, `duration_api_ms 395,937` (6.6 min),
`stop_reason end_turn`, `terminal_reason completed`. Split by model: `claude-sonnet-5`
$2.116891 (158 input, 35,128 output of which 15,737 thinking, 6,545,995 cache-read, 114,024
cache-write) and `claude-haiku-4-5` $0.004119 (the harness's own small calls). Well under the
$12 / 12M backstops; no cap was hit; no fix-timeout kill (the known trap did not fire).

## 8. Functionality plane — I ran it, the driver did not

```
$ CI=true pnpm --filter @simpleview/sv-mosaic test
Test Files  120 passed | 1 skipped (121)
Tests       725 passed | 18 skipped (743)
exit 0
```

Green. But see Defect D2: `wcag drive` never runs `profile.commands.test`.

## 9. Defects found in the bot

### D1 — `wcag compile` prints a specId that is not the specId it wrote

`packages/cli/src/commands.ts:477-486` computes `result = { ...compiled, spec:
withReadinessSetup(compiled.spec) }`. The readiness step changes the spec, so `withSpecId`
recomputes the hash **on `result.spec`** — but `result.specId` still carries the value
spread in from `compiled`, i.e. the pre-readiness hash. Line 496 then prints `result.specId`
while line 495 writes `result.spec`.

Measured on this run:

```
CLI stdout : COMPILED — specId 5d802b089aece45cbecf148534c7192c → …/spec.json
file        : "specId": "af0a8f63a7567bb1e295200cd7b969de"
computeSpecId(file)          → af0a8f63a7567bb1e295200cd7b969de   (file is self-consistent)
computeSpecId(file w/o setup)→ 5d802b089aece45cbecf148534c7192c   (what was printed)
```

Severity: the specId is the *tamper-evidence* handle — "if the fixer edits the spec to make
its own patch pass, the hash no longer matches"
(`packages/assertion-spec/src/index.ts:42-46`). An operator who records the id the tool
printed has recorded an id that matches no artifact, and a later mismatch check against the
logged value would read as tampering. The written file is correct; only the report is wrong.
One-line fix: print `result.spec.specId`.

### D2 — the functionality plane is not enforced on the `drive` path

Standing rule 1 (CLAUDE.md) lists four planes, the fourth being "**functionality** (the
target repo's own tests still pass)". The `sv-mosaic` profile carries the command
(`profiles/sv-mosaic.json` → `commands.test`), and the fix brief *asks* the seat to keep it
green. But `grep -n '\.commands' packages/cli/src/drive.ts` returns **nothing**: the driver
never reads it. Its gates are exactly two — the acceptance oracle and
`check-diff-hygiene.mjs` (`drive.ts:801-823`). Whether the host repo's tests still pass rests
entirely on the seat's self-report.

On this ticket that matters concretely: the seat **edited a unit test**
(`DataView.test.tsx`, flipping two assertions from `toHaveLength(2)` to `toHaveLength(0)`).
A seat that edits the test that defines its own success is the exact thing the write-boundary
machinery exists to prevent, and nothing in this run re-ran that test. I ran it by hand
(§8, green) — the driver would have reported `G8 clean` either way.

### D3 — the fix contains an off-by-one the loop cannot see

`packages/e2e/pages/Components/DataView/DataViewPage.ts:158-159`, added by the seat:

```ts
const position = await this.getPositionOfColumn(columnLabels[dataName], true);
const locator = this.dataviewTable.locator(
  `tr > td:nth-child(${position + 1}) [data-testid="${testIds.DATA_VIEW_TD_INNER}"]`);
```

`getPositionOfColumn(col, true)` already returns a **1-based `nth-child` position**
(`DataViewPage.ts:134-144`: `columns.indexOf(column) + 3`, with the comment naming the drag
and checkbox columns and the 0-based start). Both pre-existing call sites use it that way
without adjustment — `DataView.spec.ts:148` and `Columns.spec.ts:120` pass it straight into
`getRowLocators`, which does `td:nth-child(" + index + ")` (`DataViewPage.ts:225`).

Worked through on this story: `.columnHeaders` is `.columnHeader`, which matches the Actions
header span plus the five column headers, so `columns = [Actions, Image, Title, Categories,
Created, Rating]`; `indexOf("Title") = 2`, `+3 = 5`. The `<td>` order is drag(1), bulk(2),
actions(3), Image(4), **Title(5)**. So `position` is already correct and `position + 1`
selects **Categories**. (The construction is self-consistent whether or not the actions
column is rendered, because Actions appears in both lists.)

Invisible to every gate in the loop: the oracle only asks whether `td.expandCell` carries
`aria-label`; `check-diff-hygiene.mjs` reads line endings, diff size, stray files, comments
and deprecations; and `packages/e2e` is not covered by `CI=true pnpm --filter
@simpleview/sv-mosaic test` (vitest over `packages/mosaic/src/__tests__`) — its own scripts
are `test:chrome|firefox|webkit`, which nothing here runs. This is the
"green oracle is evidence about one instance" shape the brief itself warns about, landing in
the *collateral* part of the diff rather than the fixed part.

Not proven by execution — I did not run the Playwright suite — but the discrepancy with the
repo's own two call sites is textual and checkable in 30 seconds by a reviewer.

### D4 — the evidence directory ignores `WCAG_DRIVE_RUN_DIR` and is named after a finished campaign

`drive.ts:148` hardcodes `const EVIDENCE_SUFFIX = 'batch-two';` and `drive.ts:575-586`
builds the path as `docs/history/evidence/<today>-batch-two/<TICKET>/`. So the run's final
line pointed at `docs/history/evidence/2026-09-09-batch-two/MOS-1907` even though
`WCAG_DRIVE_RUN_DIR` was set to this directory. The operator therefore ends with the run's
artefacts split across two trees (prompts/oracle logs here, `spec/ticket/baseline/fix/
verification/accounting` there), and a second run of the same ticket on the same day
overwrites the first with no version marker. "batch-two" no longer names anything.

### D5 (latent, NOT hit today) — the default write-denylist now matches every sv-mosaic source file

`DEFAULT_DENIED_WRITE_PATHS` (`packages/assertion-spec/src/schema.ts:360-369`) includes
`packages/*/src/**`, written to keep a fixer out of *this* repo's own source. sv-mosaic moved
its library into `packages/mosaic/src` at merge `5a5bad07`. Verified with the same matcher
the scope check uses:

```
path packages/mosaic/src/components/DataView/DataViewTd/DataViewTd.tsx
  **/src/**          true    (allowedWritePaths)
  packages/*/src/**  true    (deniedWritePaths)
```

and `checkScope` states "**Deny wins over allow, always**"
(`packages/assertion-spec/src/scope.ts:126-141`). So the spec `wcag compile` emits for any
sv-mosaic ticket denies the only files that could fix it.

**It did not bite this run**, and I checked rather than assumed: `wcag drive` renders its
brief with `renderFixBrief` (`packages/fix-agent/src/fix-brief.ts:294`), which does not print
the boundary — the brief said "Source you may edit: packages/mosaic/src" and "You may edit
anything inside this worktree", both from the profile. `checkScope` is called only from the
codemod patch path (`packages/codemod/src/patch.ts:195,296`). The contradictory text lives in
`renderFixPrompt` (`packages/fix-agent/src/prompt.ts:306-315`, used by `provider.ts`, the
`wcag run` path), which tells that seat both "may write `**/src/**`" and "never write
`packages/*/src/**`", under a heading claiming it is "checked after you answer, and it
refuses" — an enforcement `schema.ts:401-403` says does not exist. Latent on drive; live the
moment the `run` path or scope enforcement is used against post-migration sv-mosaic.

### Not defects

- The classifier filling only `selector` and omitting `count` — already reported, being
  fixed by another agent.
- The classifier accepting a key that covers half the ticket — this is the
  `act-d0f69e-table-header-cells` catalogue gap, already recorded. Worth noting only that
  the *same* gap made MOS-1909 abstain honestly (`no-key`) while MOS-1907 was accepted with
  half the ticket dropped silently. Same day, same gap, two different behaviours; only the
  operator's reading caught the second.
- The ticket's stale paths (`containers/e2e-tests/...`) — the repo reorganised into
  `packages/` at `5a5bad07`. The seat found the right file anyway.

## 10. Hygiene after the run

- port 10021: free
- temporary `wcag-mosaic-*` worktrees: none left
- `MOS-1907-live`: `git status --short` empty, HEAD `c6fe0add`
- goat repo: I wrote only under `docs/history/evidence/2026-09-09-mos-1907-live/`; `drive`
  wrote `docs/history/evidence/2026-09-09-batch-two/`. No file under `packages/` was
  modified by me, and nothing in either repo was committed by me or stashed.
- **Nothing pushed. No PR opened or updated. `prepare-pr` was not run.**
