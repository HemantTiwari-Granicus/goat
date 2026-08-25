# MOS-1850 re-run, 2026-08-25 — the bot ran end to end and abstained

**Disposition: ABSTAINED, with a false justification and a defective diff left in the tree.**

This is a **re-run** of batch-one T1, whose fix Shri approved on 2026-08-21. Ground truth
therefore exists, which is the whole reason to run it. It is **not** a new capability data point,
and it does not move the ledger denominator.

The ticket is **prescriptive** — the description names the fix ("aria-label on the input",
"replace `<div>` label text wrappers with `<span>`"). Per the launch plan's own rule, a
prescriptive ticket measures cost, not capability.

**Zero false passes.** Every gate that ran returned an honest verdict. The oracle twice declined
to grade rather than reporting a pass it could not support. The failure here is entirely on the
fix seat.

---

## 1. What ran, what it cost, how long it took

Engine: headless Claude Code 2.1.237, seat `claude-haiku-4-5-20251001`, `--max-budget-usd 2` per
call. Baseline: sv-mosaic `develop @ 5a5bad07`, fresh worktree `MOS-1850-rerun`.

| # | stage | wall | calls | cost USD | verdict |
|---|---|---:|---:|---:|---|
| 1 | intake | ~1s | 0 | — | pulled live from jira.granicus.com |
| 2 | triage | 39.3s | 1 | 0.060242 | `act:e086e5`, target "the checkboxes", 1st attempt |
| 3 | fix r1 | 490s | 1 (77 turns) | 0.764855 | — |
| 4 | oracle r1 | 70s | 0 | — | **exit 3** BASELINE-VACUOUS-PASS |
| 5 | hygiene r1 | 2s | 0 | — | **exit 1**, 2 FAILs |
| 6 | fix r2 | 416s | 1 (82 turns) | 0.767920 | — |
| 7 | oracle r2 | 93s | 0 | — | **exit 5** INCONCLUSIVE |
| 8 | hygiene r2 | 2s | 0 | — | exit 0 |
| 9 | fix r3 | 207s | 1 (39 turns) | 0.308418 | **ABSTAIN** — `story: NONE` |
| 10 | hygiene r3 | 2s | 0 | — | **exit 1**, 2 FAILs |
| 11 | repo tests | 23s | 0 | — | exit 0 — 717 passed, 18 skipped |
| 12 | adjudication oracle | 61s | 0 | — | **exit 4** FIX-STILL-FAILS |
| | **total** | **1406s = 23m 26s** | **4** | **1.901434** | |

Tokens across the four model calls, read from `modelUsage` (the ADR 0005 App. A authority):

| | input | output | cache read | cache write | effective |
|---|---:|---:|---:|---:|---:|
| totals | 9,946 | 53,253 | 11,861,833 | 212,946 | **12,137,978** |

**Cost comparison, stated with its caveat.** The 2026-08-20 headless Haiku anchor is
$0.0834/ticket (v1) on one call and no verifier loop. This run is **$1.90 — 23x that** — for
three fix calls, three gate runs and an abstention. The comparison is indicative, not
attributable: that batch ran one call per ticket with no feedback rounds, and this one ran three
calls carrying gate verdicts. n=1; the 08-20 session's own MOS-1901 moved 3.4x on an unchanged
ticket.

**The $5 per-ticket stop never fired.** Spend reached $1.90 of $5. The per-call
`--max-budget-usd 2` never fired either. Nothing in this run tested the cap.

---

## 2. The ticket, and the classification

Pulled live, verbatim, into `MOS-1850.ticket.json`. Title: *"FormFieldCheckbox component has
accessibility issues"*. It reports two things:

1. `<div>` inside `<label>` — invalid nesting that fragments the label in the a11y tree.
2. Some checkboxes have **no visible text at all**, so no accessible name exists.

Triage returned `act:e086e5` — *every form field exposes a non-empty accessible name* — with
`target: "the checkboxes"`, accepted on the first attempt. **This is the same key batch one
landed on.** Triage is not where this run failed.

---

## 3. What the fix seat did, round by round

### Round 1 — $0.765, 77 turns, 490s

One file changed. Semantic content, three lines:

```tsx
inputProps={{
	"aria-label": props.label,
}}
```

Reported `story: formfields-formfieldcheckbox--playground`, `args: NONE`.

**Oracle: exit 3.** Baseline PASS, fix PASS, `BASELINE-VACUOUS-PASS — the defect does not
reproduce on --baseline-ref; this run proves nothing`. Every option in that story's `mockOptions`
has label text, so the defect is not present there. Batch one measured the identical result on
the identical story on 2026-08-15.

**Hygiene: exit 1, two FAILs.** The file is CRLF at `5a5bad07`; the agent rewrote it as LF, so
all 58 lines re-rendered as changed. `61/58 with whitespace, 3/0 without (39.67x)`.

`git diff --check` was **clean** throughout — it checks trailing whitespace, not line endings.

### Round 2 — $0.768, 82 turns, 416s

Fed both verdicts verbatim. Line endings restored. Added a new story `NoLabelText` to
`FormFieldCheckbox.stories.tsx` with three options whose labels are `""`.

**The component change is byte-identical to round 1.** Given a verdict saying the run proved
nothing, the seat changed the story and not the fix.

**Oracle: exit 5, INCONCLUSIVE.** Two independent failures in one run:

```
baseline: ERROR — locator.waitFor: Timeout 30000ms exceeded.
fix     : FAIL — hasAccessibleName[fail]
```

- The baseline arm errored because `5a5bad07` holds only `Playground` and `KitchenSink`. A story
  the fix invents does not exist in the baseline worktree the harness checks out.
- The fix arm **failed on the seat's own branch, on the seat's own story.**

**Hygiene: exit 0** — but it also passed a stray `Checkbox.tsx-e` file (a BSD `sed -i` artifact)
that the seat left behind. The gate counted it and classified it non-source.

### Round 3 — $0.308, 39 turns, 207s — ABSTAIN

Fed the exit-5 verdict, with the two facts separated explicitly and abstention offered as a
correct answer. The seat abstained:

> story: NONE
> summary: The defect of checkboxes with empty labels cannot be graded through any story on the
> baseline. The baseline only provides Playground and KitchenSink stories, which use mockOptions
> with proper labels. […]

It also: reverted its own round-2 story, deleted the stray file, and changed the component to

```tsx
inputProps={props.label ? { "aria-label": props.label } : {}}
```

**Hygiene: exit 1, two FAILs — the line endings were broken again**, after round 2 had fixed
them. Third occurrence of one defect on one ticket.

---

## 4. The abstention's stated reason is false — measured, not argued

The seat claimed the defect cannot be graded on any baseline story. Run on
`components-checkbox--playground` with `--args "label:"` — **an existing baseline story, using
only its existing controls**:

```
baseline: FAIL — hasAccessibleName[fail]
fix     : FAIL — hasAccessibleName[fail]
FIX-STILL-FAILS — baseline FAILed as expected, but the fix arm FAILs too
```

Exit 4. The defect reproduces on unmodified `develop @ 5a5bad07`, on a story that has always
been there. The seat never looked at the standalone `Checkbox` story; it stayed inside
`FormFieldCheckbox` because that is the name in the ticket title.

This matters more than a plain "I don't know". An abstention routes to an engineer **with its
reason attached**, and this one would have told that engineer something untrue: that the defect
is not reproducible through Storybook. North-star §2 buys abstention as honest and free. A
*wrongly justified* abstention is neither.

## 5. Root cause of the fix failure — one sentence

**The seat derived the accessible name from the field that is empty in the defect case.**
`props.label` is `""` exactly when a checkbox has no visible text, so `aria-label={props.label}`
produces `aria-label=""` — not a name — and round 3's guard then removes the attribute
altogether. What was needed was a way for a *caller* to supply a name the component does not
already have. The seat never added one, across three rounds and $1.84.

**It is not the MUI deprecation.** `inputProps` is deprecated in `@mui/material@7.3.8` in favour
of `slotProps.input`, and the 2026-08-21 rework session measured both:
`inputPropsReachesInput: true`, `slotPropsReachesInput: true`, `whenBothGiven: "slotProps wins"`.
The attribute reaches the input either way. The fix failed on its value, not its spelling.

## 6. Functionality plane

`CI=true pnpm --filter @simpleview/sv-mosaic test` — **exit 0, 717 passed, 18 skipped**. The fix
seat's round-1 claim of "all 717 tests pass" was accurate.

Worth stating plainly: 717 tests pass on a change that fixes nothing. That plane detects
regression, and there was none. It is not evidence of a fix and was never meant to be.

## 7. Artifacts

All in this directory:

- `MOS-1850.ticket.json` — the live pull · `intake-driver.mjs` — the 21-line bridge
- `classify-result.json` — triage with its accounting
- `fix-prompt.txt`, `fix-prompt-r2.txt`, `fix-prompt-r3.txt` — the three prompts, verbatim
- `fix-r1.envelope.json`, `fix-r2.envelope.json`, `fix-r3.envelope.json` — raw `claude -p` envelopes
- `oracle-r1.txt`, `oracle-r2.txt`, `oracle-adjudication.txt`
- `hygiene-r1.txt`, `hygiene-r2.txt`, `hygiene-r3.txt` · `repo-tests.txt`

Branch: `MOS-1850-rerun-r1` in
`/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1850-rerun`, three commits, local
only. **Nothing pushed, no PR opened.** The branch is a failed-run artifact, not a candidate fix.
