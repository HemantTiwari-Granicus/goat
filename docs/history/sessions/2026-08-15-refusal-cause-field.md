# Bug 1 — refusal cause as a structured field

Branch `fix/refusal-cause-field`, off `main` @ `1b7110e`. This picks up a session that was
killed mid-run with uncommitted work already in the worktree; this report documents what I kept,
what I changed, and every gate re-run against the final committed state.

## Where this started

`docs/history/handoffs/2026-08-15-handoff-bugs.md` "Bug 1": D2 added `disposition: 'infrastructure' | 'ticket' | null`
to `FIX-REFUSED`, recovered by `parseRefusalCause` reading a leading `[bracket]` off the rendered
`reason` string. `eval/phase5/fixer.mjs` — the fixer the phase5 eval actually injects — never
wrote that bracket, so the phase5 run's one real `FIX-REFUSED` (DMSMVR-5192) always classified as
`null`, and D2's feature was inert on the only run that exercises it end to end.

The handoff's own finding, which is the reframe this report follows: the fixer has **five**
refusal returns in **three shapes**, not one uniform shape, and two of the five already carry a
structured `kind` field. The fix is not "add a bracket at the colon-join site" (a third string
format that has to remember to be correct) — it is "carry the cause as a value wherever the
producer already has it, and make the runner prefer the value over parsing text."

## What I found already done, and kept

The prior agent's uncommitted diff (11 files) implemented exactly that reframe, correctly, before
being killed. I read every line against the brief and against the actual runtime behaviour (not
just the diff) rather than assuming it was right, and kept all of it:

- `FixOutcome` (`packages/runner/src/types.ts`) gained `cause?: AnyRefusalCause`, doc-commented
  with the precedence rule and why absence is not a guess.
- `AnyRefusalCause = ModelRefusalCause | CodemodRefusalKind` and `dispositionOfCause` (value-based
  lookup) were added to `packages/assertion-spec/src/refusal.ts`, with
  `dispositionOfRenderedRefusal` redefined in terms of `dispositionOfCause` so the two routes
  cannot answer differently for the same token.
- `refusalDispositionFromOutcome` (`packages/runner/src/run.ts`) is the **one place** precedence
  is decided: `cause` wins whenever present, full stop, even when unmapped; `reason`-parsing is
  the fallback for a producer with no field. Step 7 was switched to call it.
- Both real renderers (`fix-agent/src/provider.ts`, `codemod/src/runner-adapter.ts`) now set
  `cause` alongside their existing rendered bracket. `fallback.ts`'s composed two-provider reason
  deliberately still sets no `cause` (two providers can disagree on disposition).
- `eval/phase5/fixer.mjs`'s codemod-outcome branch (the colon-join shape) now sets
  `cause: outcome.kind` without changing the colon-joined `reason` text.
- The stale doc-comment claiming "reading the bracket is the only route" was rewritten in both
  `refusal.ts` and `run.ts` to describe the two routes and their precedence.
- Tests were added for: the value-lookup itself, the DMSMVR-5192 shape specifically, the
  end-to-end seam (a fixer whose `reason` has no bracket, exercised through `runTicket`, not just
  a unit on `dispositionOfCause`), and — the named failure mode — a fixer whose `cause` and
  `reason` **disagree**, asserting the field wins.

## What I changed

One real gap, found by checking what was actually *wired in* rather than trusting the diff's own
claims:

**`isAnyRefusalCause` was dead code with a false doc-comment.** It was defined and unit-tested in
`refusal.ts`, and its doc comment claimed it is "used at the runner's consume boundary before
trusting a `FixOutcome.cause`" — but nothing called it. `refusalDispositionFromOutcome` went
straight to `dispositionOfCause(outcome.cause)`, which is already total (an unmapped string
returns `null`, no crash), so the guard added no correctness — but the comment's claim was
verifiably false, and this repo's own history is full of exactly this shape of defect ("a
doc-comment claims X, X is not true, nobody re-checked"). I wired it into
`refusalDispositionFromOutcome` (`outcome.cause !== undefined && isAnyRefusalCause(outcome.cause)`
before the lookup), matching the "two guards on one trust boundary" pattern the file already uses
one function down (`isRefusalDisposition` re-narrowing `refusalDispositionFromReason`'s result).
No test outcome changes — `dispositionOfCause` already handled every case identically — but the
function is now actually on the path its comment describes, for the untyped `.mjs` producer the
comment specifically names.

## Producer / consumer enumeration

**Producers of a `FixOutcome` refusal (`ok: false`):**

| Site | Cause set? | Reason shape |
|---|---|---|
| `fix-agent/src/provider.ts` `refusalOutcome()` | Yes — `refusal.cause` (`ModelRefusalCause`) | `[cause] prose` via `renderRefusal` |
| `fix-agent/src/fallback.ts` composed two-provider reason | **No, deliberately** | free text, no bracket |
| `codemod/src/runner-adapter.ts` refusal branch | Yes — `outcome.kind` (`CodemodRefusalKind`) | `[kind] reason` |
| `eval/phase5/fixer.mjs` `:83` coverage-table refusal | **No, deliberately** | bare prose |
| `eval/phase5/fixer.mjs` `:103` no-recipe-selected refusal | **No, deliberately** | bare prose |
| `eval/phase5/fixer.mjs` `:124` codemod-outcome refusal | Yes (this fix) — `outcome.kind` | `kind: reason` colon-join, unchanged |

**Consumers of the cause / disposition:**

| Site | What it reads |
|---|---|
| `runner/src/run.ts` `refusalDispositionFromOutcome` (step 7) | The one precedence decision: `outcome.cause` first, `refusalDispositionFromReason(outcome.reason)` as fallback |
| `runner/src/run.ts` `refusalDispositionFromReason` | Fallback-only now; parses `[cause]` via `dispositionOfRenderedRefusal` |
| `eval/phase5/run.mjs` escalation printout | Prints `disp: <value>` — console only, **not persisted** into `results.json` |
| `jira-adapter` | Includes `disposition` generically as part of the whole serialized escalation object (per HANDOFF item 3) — nothing there reads the field by name or routes on it |
| `scm-adapter` | Refuses every non-`PR-READY` outcome uniformly; does not read `disposition` at all |

Confirmed by grep: `disposition` (the `RefusalDisposition` one) is read nowhere else in the
codebase. `ApplyOutcome`'s `kind?: string` (the codemod's step-8 write failure) is a separate,
untyped field on a separate escalation (`PATCH-NOT-APPLIED`), which has no `disposition` field at
all — out of scope for this bug, and untouched.

## The `:83` / `:103` decision

Both are genuine refusals with **no cause in either vocabulary** — they are facts about
`eval/phase5/fixer.mjs`'s own routing table, not about a codemod or model that ran and declined:

- `:83` — the compile key has no entry in `COVERAGE` at all. Nothing in `CodemodRefusalKind`
  describes "no transform exists for this key"; its members are about one *named* transform's own
  run (unknown name, missing param, target not found). This is a coverage gap in the eval
  harness's dispatch table.
- `:103` — a key is covered but nothing chose which recipe to run. Same reasoning: this is a fact
  about the harness's dispatch, not a codemod declining after reading the source.

**Decision: leave both honestly unclassified.** Inventing a vocabulary entry for either would be
exactly the silent vocabulary growth CLAUDE.md and the brief both warn against — a gap specific to
this eval harness's own routing, not a finding either real producer (`fix-agent`, `codemod`) needs
to express. `refusalDispositionFromOutcome` falls back to parsing `reason`, finds no bracket,
returns `null`, and the escalation reports `disposition: null` with the unclassified-cause advice
sentence. The decision and its rationale are recorded as a code comment at both sites in
`eval/phase5/fixer.mjs`, not just here.

Measured effect: DMSMVR-5071 and DMSMVR-4584 (the phase5 run's other two `FIX-REFUSED`-shaped
escalations — see phase2's REFUSED bucket) both hit `:83`/`:103` and both report
`disposition: null` in this run, same as before this fix. Only DMSMVR-5192, which takes the
codemod-outcome path, moves.

## What moved in `eval/phase5/results.json` — and what I deliberately did not commit

Running `node eval/phase5/run.mjs` from this worktree changes **all ten** `specId` values, not
just DMSMVR-5192's. I checked before assuming this was a legitimate result of the code change:

```
harnessUrl: BASELINE_URL   // eval/phase5/run.mjs:180, an absolute file:// URL from import.meta.url
```

`computeSpecId` hashes the whole spec, including that absolute path. This is HANDOFF's own **Bug
2** ("phase5 specIds encode the absolute checkout path"), reproduced exactly as it predicts: this
worktree's absolute path differs from wherever `results.json` was last committed from, so every
specId shifts, correlated with the directory, not the diff. It is unrelated to this change and I
did not fix Bug 2 here (out of scope for this task).

I also checked what the persisted schema actually contains: `results.json` records only `key`,
`compileKey`, `outcome`, `step`, `specId`, `steps`, `summary`. **`disposition` is not part of the
persisted artifact at all** — it only appears in `run.mjs`'s live console printout (the `disp:`
line, added by the prior agent, confirmed above to print `ticket` for DMSMVR-5192 and `null
(unclassified)` for the other two escalations). `summary` for DMSMVR-5192 is byte-identical before
and after this fix, exactly as the handoff predicted (D2 pinned the ticket-branch advice text, and
`existing-behaviour` was already in the classified vocabulary before this bug).

**Conclusion: nothing legitimate moved in the committed artifact.** I ran `git checkout --
eval/phase5/results.json` after each run rather than committing the Bug-2-induced specId churn,
which would misattribute a directory-dependent artifact drift to this change.

## Gates — exact numbers, on the final committed state (5 commits, clean tree)

| Gate | Result |
|---|---|
| `pnpm build` | exit 0, all 14 packages built |
| `pnpm typecheck` | exit 0, all packages clean |
| `pnpm test` | exit 0 — **1763/1763** passed across 15 workspaces (aria-at-data 17, assertion-spec 46, review-ledger 45, gate0 84, inference 126, a11y-verify 461, mcp-server 64, runner 118, jira-adapter 166, codemod 253, scm-adapter 147, e2e 12, fix-agent 171, cli 32, eval/fix-agent 21) |
| `node eval/phase2/run.mjs` | exit 0 — **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** (matches expected) |
| `node eval/phase5/run.mjs` | exit 0 — **7 PR-READY / 3 escalated / 0 false PASSes** (matches expected). DMSMVR-5192 `disp : ticket` (was `null`); DMSMVR-5071 and DMSMVR-4584 remain `disp : null (unclassified)` by the `:83`/`:103` decision above |
| `node eval/phase4/verify-transforms.mjs` | exit 0 — **38/38** decidable ACT failures handled correctly; `eval/phase4/results.json` unchanged |
| `packages/a11y-verify` `node scripts/calibrate-full.mjs` | exit 0 — **0/106** false-PASS (< 1% gate); `packages/act-corpus/data/derived/calibration-full.json` hash **`55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566`** — byte-identical to the committed artifact, confirmed both by `git status`/`git diff` (no change) and by hash comparison. **Not a blocking finding.** |

## Definition-of-done checklist

- [x] DMSMVR-5192 classifies as `ticket`, not `null` — shown above, both from the live phase5 run
  and by inspecting `refusalDispositionFromOutcome`'s behaviour on its exact `reason`/`cause` pair.
- [x] A test that fails if a fixer's refusal loses its cause on the way to the escalation:
  `packages/runner/test/escalations.test.ts` — "carries a structured cause across the colon-join
  shape that has no bracket to parse" — runs the colon-joined DMSMVR-5192 shape through `runTicket`
  end to end, not a unit on `dispositionOfCause`.
- [x] The disagree-case test (field vs. prose) passes with the field winning:
  `escalations.test.ts` — "prefers the structured cause over the rendered reason when the two
  disagree" — `cause: 'model-unavailable'` (infrastructure) vs. a `reason` bracket reading
  `[patch-empty]` (ticket); asserts `infrastructure`.
- [x] Vocabulary-growth guard: `escalations.test.ts` — "reports null, not a guess, when a
  structured cause names no token either map publishes" — an unmapped `cause` does not fall back
  to a `reason` that would parse as `ticket`.
- [x] Every gate green, numbers above.
- [x] `:85`/`:94` (now `:83`/`:103` after the prior agent's comments shifted lines) decision stated
  in writing here and as a code comment at both sites.
- [x] Doc-comment claiming "the bracket is the only route" corrected in both `refusal.ts` and
  `run.ts`.

## Limitations

- **Bug 2 is real and unfixed.** Confirmed by direct reproduction (all ten specIds moved when run
  from this worktree). Out of scope for this task; the handoff already has it as a separate item.
- **`isAnyRefusalCause`'s wiring is a defensive no-op.** `dispositionOfCause` was already total, so
  wiring the guard in changes no test outcome — it only makes the doc comment's claim true and
  matches an existing pattern in the same file. Worth flagging as exactly the kind of thing that
  looks finished (tested, documented) while not actually being wired in; I only caught it by
  grepping for call sites rather than trusting the diff.
- **DMSMVR-5071 and DMSMVR-4584 still report `disposition: null`.** This is correct per the `:83`/
  `:103` decision, not a residual defect — but it means two of the phase5 run's three escalations
  still carry no machine-readable disposition, same as before this fix. A triager reading either
  gets the honest "who owns this is unknown, read the reason" sentence, which is the intended
  outcome for a harness-level coverage gap.
- **Nothing routes behaviourally on `disposition` today** (per HANDOFF item 3, unchanged by this
  work): `jira-adapter` includes it generically in evidence, `scm-adapter` doesn't read it. This
  bug's value is entirely in what a human triager reads.
