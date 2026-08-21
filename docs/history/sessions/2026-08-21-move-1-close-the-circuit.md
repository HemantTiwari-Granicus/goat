# 2026-08-21 — Move 1 of close-the-circuit, plus a red build nobody had noticed

Worked [plans/2026-08-20-close-the-circuit.md](../../plans/2026-08-20-close-the-circuit.md) in its
own order: §8 hygiene first, then Move 1. Two findings came out of it that change what the repo can
claim, and both are stated below before the work log.

## The two findings

### 1. `pnpm test` on main was red, and had been for a day

Not a flake. Two independent causes, and the second was hiding behind the first.

**`eval/brief-lint` read its real-brief corpus from a session scratchpad under `/private/tmp`.**
macOS deleted it. Fifteen tests failed with `ENOENT`. `C1-telemetry.md`,
`C6-structured-outputs.md` and `R1-root-sweep.md` are **permanently gone** — a whole-home search
found no copy and no bundle in `~/wcag-bot-backups/` holds one. `C5-brief-template.md` survives
only because its template *input* was committed for an unrelated reason, so the corpus is now one
*rendered* brief where it was four hand-written ones.

**This is the second recorded instance of the STABLE-5 evidence loss, four days later, same cause.**
The plan's §2 lesson — evidence is a deliverable, and a deliverable never lives only in a
scratchpad — was already written down and had not yet been applied anywhere.

**Turbo cancels sibling tasks when one fails**, and each cancelled task's log ends with a bare
`[ELIFECYCLE] Test failed` printed after its own green output. That cascade is what §8 read as
at-vocab having "a green suite with a red exit". at-vocab is fine — 293/293, exit 0 standalone.
The real failure was `eval-brief-lint`, and behind it a second one: `gate0`'s cross-package test
took 5,013ms against vitest's 5,000ms default under turbo load, and 385ms standalone on the same
tree in the same minute.

### 2. Three of the five STABLE-5 fixes carry an oracle FAIL→PASS. Two do not, and never could

Every acceptance run was re-run today against its branch tip. Every one reproduced its recorded
verdict — two of them byte-identical including the abstention reason. The instruments are
deterministic. What the aggregate shows had not been written down anywhere:

| Ticket | Acceptance re-run | Reproduces record | What the fix actually rests on |
|---|---|---|---|
| MOS-1850 | `PASS` exit 0 | yes, after rework | oracle FAIL→PASS |
| MOS-1912 | `BASELINE-VACUOUS-PASS` exit 3 | yes, same reason | component test FAIL→PASS |
| MOS-1913 | `PASS` exit 0 | yes | oracle FAIL→PASS |
| MOS-1917 | `INCONCLUSIVE` exit 5 | yes, byte-identical | AX-tree / unit test |
| MOS-1929 | `PASS` exit 0, two specs | yes | oracle FAIL→PASS |

MOS-1912's defect state (a checked row) is unreachable through story args. MOS-1917's defect class
is invisible to the rules plane — axe does not resolve `aria-describedby` ID references under
`aria-valid-attr-value`, so it returns `inapplicable` on both arms, not `pass`.

Each bundle stated its own limit honestly on 2026-08-15. Nobody had added them up. **"Five verified
sv-mosaic fixes" is three oracle-verified fixes and two component-test-verified fixes**, and the
roadmap and north-star should say the second thing.

## Move 1 step 1 — durable evidence, done

All five bundles are now committed onto their fix branches, in the worktree, with today's re-run
logs beside them. Each is a standalone commit, droppable with one `git reset` if the host repo
should not carry it into a PR. MOS-1917's lost `spec.json` was rebuilt from the JSON quoted in its
own bundle and re-hashed to the recorded id `1756b1ca` unchanged — the bundle was self-sufficient,
which is the durability design working.

## The MOS-1850 rework — GATE A's missing drill

Shri's finding: the fix wrote to `inputProps`, which `@mui/material@7.3.8` deprecates in favour of
`slotProps.input`.

Measured by rendering the installed version rather than reading documentation:

```
inputPropsReachesInput: true
slotPropsReachesInput:  true
whenBothGiven:          "slotProps wins"
```

So the fix worked, the oracle's PASS was correct, and the VoiceOver review was correct. **It is not
a false pass.** It is worse than a style defect all the same: MUI resolves
`slotProps.input ?? inputProps`, so any later caller passing `slotProps.input` for an unrelated
reason silently discards the accessible name, and no test in the package would fail.

**Authoring lesson, and it is a new one.** The agent chose `inputProps` *because* it matched a
neighbour — `RadioButton.tsx:40` uses it to forward `required`. That neighbour is the package's one
remaining deprecated holdout; twelve other files already use `slotProps`. D-culture rule 1 says
"read 2–3 neighbouring components and match idiom". **Matching a neighbour is not enough when the
neighbour is stale** — the rule needs a deprecation check beside it.

Also removed, per the 08-21 directives: the `warnOnceInDev` helper and both call sites (a
dev-warning system is not part of an accessible-name defect), the two doc blocks explaining the
agent to its reviewer, and the two tests that existed only to assert the removed warning.

Re-verified end to end: `vitest` 16/16, `tsc --noEmit` clean, `eslint` clean, and the acceptance
harness `baseline FAIL → fix PASS`, exit 0.

## The oversized diffs were line endings

MOS-1850 had stripped CRLF from ten files that carry it on `develop`. Every line then re-rendered
as changed.

| | before | after |
|---|---|---|
| MOS-1850 | 859/718, 13 files | 80/16, 11 files |
| MOS-1913 | 792/467, 11 files | 334/9, 11 files |

**This also explains the 08-21 "commented-out code" false alarm.** That block was in `Section.tsx`,
one of MOS-1913's three CRLF-stripped files. The correction already traced it to "the agent rewrote
the enclosing return block"; the actual mechanism is line endings, and it is mechanically
detectable rather than a judgment call.

MOS-1912, MOS-1917 and MOS-1929 have no CRLF churn.

## The trivial-test sweep — one offender, not five

Rule 5 was applied to all five branches. MOS-1912, MOS-1913, MOS-1917 and MOS-1929 add only tests
that pin new behaviour. **MOS-1850 was the only branch with tests asserting unchanged behaviour**,
and they were the two dev-warning tests. The batch-wide directive was right to write down, and the
batch-wide problem was narrower than it looked.

Two comment judgments were left for Shri rather than made unilaterally on approved branches:
MOS-1917's four-line note on why the popper stays mounted (worth keeping — without it someone
"tidies" the always-mounted popper and the dangling reference returns), and MOS-1929's new `onClose`
JSDoc carrying WCAG citations where host prop docs are descriptive.

## Everything else that landed

- The 2026-08-16→08-21 working tree is committed: `@wcag-bot/at-vocab` (4,397 lines, untracked
  since 08-16), the B1 `claude-code` provider with the spawn seam it now shares with cursor, and
  the docs half of both weeks.
- The real-brief corpus moved into the repo with three guards that make silent shrinkage
  impossible: the manifest cannot be empty, manifest and directory must agree in both directions,
  and C5 must stay byte-identical to `renderBrief(c5Input)`.
- Five pinned calibration numbers moved with the corpus. Each is recorded at its assertion. One
  needs naming here: **holdout `caught 10/12 → 12/12`, which is worse, not better.** "Caught in
  every context" is a trivial bar when there is one context. The two known survivors did not get
  fixed; they became unobservable.
- §8's two stale doc references corrected: INDEX.md's 08-20 cost line now leads with the v2 mean
  (108,087 / $0.0538), and the screen-reader plan no longer routes through the deleted 7-candidate
  slate dry-run.

## The guard that would have caught both mechanical findings

`scripts/check-diff-hygiene.mjs --repo <path> --base <ref>`, with 52 tests in
`eval/diff-hygiene`. FAIL is reserved for findings with no judgment in them — line-ending churn,
and whitespace inflating a diff 2x or more. Comment volume, disabled-looking code and deprecated
identifiers are warnings that name the lines and stay out of the way, because "does the host
comment this sort of thing" is a judgment about a codebase and this script makes none.

Against the pre-rework MOS-1850 it reproduces both manual findings exactly: ten files `crlf -> lf`,
859/718 against 152/11, a 9.67x inflation, and `inputProps` named with MUI's own replacement text.

**Then it found a class the manual sweep had missed.** MOS-1912, MOS-1917 and MOS-1929 had
*appended LF lines* into files that are uniformly CRLF, leaving four files mixed. The manual sweep
looked only for files stripped of CRLF outright. Those four are fixed on their branches, target
tests re-run green, and all five branches now pass.

Two design choices, both from getting them wrong first:

- **Index only the packages the changed files import**, resolved from each file's own directory.
  Walking `<repo>/node_modules` instead indexed 454 names on a pnpm workspace, none of them MUI's,
  and missed the single case the check was written for — while printing "454 names indexed", which
  reads as thorough. An index that cannot reach the package under test is a check that cannot fail.
- **Keep only deprecations that name a migration.** `lib.dom` marks dozens of legacy members
  `@deprecated` with nothing but an MDN link. `name`, `value` and `description` drowned the real
  hit 12 to 0.

Three states are reported separately, because collapsing them would hide a broken install behind a
quiet result: no package resolved, packages resolved but no rule to apply, and rules applied with
no hit. The admitted gap is written at the top of `deprecations.mjs` — the index covers imports of
the *changed* files, so a prop declared in an untouched types file is out of reach. After the
rework, MOS-1850 is itself an example: `Checkbox.tsx` no longer imports `@mui/material` directly.

The brief template gains rules 9–12 from the 08-21 directives, and a line telling the fixer to
clear every hygiene FAIL. That change moved the C5 fixture, which the morning's byte-pin caught
immediately, and two grounding numbers with it — min density 0.114 → 0.091, filler 0.031 → 0.025.
Density is measured against a context built from the whole brief, so a longer standing-rules block
enlarges the denominator without adding ticket vocabulary. The lint did not change; the corpus did.

## Instrument state

`pnpm test` 44/44 exit 0 · `pnpm typecheck` 36/36 · phase2 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED ·
phase4 38/38 decidable. The two new task counts are `eval-diff-hygiene`.

## What is next, and who owns it

| # | Item | Owner |
|---|---|---|
| 1 | Phase-A QE session convention — still open, still blocking what "first-pass" means | **Shri** |
| 2 | Authorize push + PRs for the five | **Shri** |
| 3 | The two comment judgments above | **Shri** |
| 4 | B3-minimal — wire `FixerPort → oracle → evidence → wcag drive` | bot |
| 5 | ~~D-culture rules into the brief template, plus a deprecation check and a CRLF guard~~ — done, this session | bot |
| 6 | B4 classifier accounting, so a per-ticket dollar number is complete | bot |
