# Handoff — 2026-08-13

The short entry point. [ROADMAP.md](./ROADMAP.md) is the long view and was **rewritten 2026-08-13** —
no longer stale, and it carries the ranked Phase 4 backlog and the adapter gap. `NEXT.md` is superseded.

**Every defect D1–D15 is closed, and so is D9's residual.** What is left is reach (more transforms, the
two adapters) and one decision: nothing is merged to `main`.

---

## Where things are

**Branch `integrate-defects`** — 36 commits ahead of `phase3-5-spine`, which is 2 ahead of `main`;
**38 from `main`**, counted, not carried. (The previous handoff said 32 and the true count was 33 —
a small number nobody re-measured, in a repo whose own rule is that a number that moves is a finding.)
The last 15 commits are the last two sessions, `4615a1d..38dbd8d`.

```bash
pnpm install && pnpm build && pnpm test          # 954 tests, ~3 min
node eval/phase2/run.mjs                         # 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
node eval/phase5/run.mjs                         # 7 PR-READY / 3 escalated / 0 false PASSes
node eval/phase4/verify-transforms.mjs           # 38/38 decidable ACT corpus failures handled
cd packages/a11y-verify && node scripts/calibrate-full.mjs   # 0/106 false-PASS, 92/106 correctly FAILed
#   Run it TWICE and diff the two reports. They are byte-identical now, so any move is a finding.
#   Comparing one run against a number in a file is what hid D11 for eleven rounds.
```

| Package | What it is |
|---|---|
| `assertion-spec` · `aria-at-data` · `act-corpus` | the IR, the ARIA-AT corpus, the ACT corpus |
| `a11y-verify` | the oracle — G1, G2a, G2b, G3, G4, G5, G6, G7, G8 |
| `gate0` | `compileFromKey` — 23 `act:` + 7 `pattern:` templates |
| `inference` | prose → key. 33-key namespace incl. 3 `abstain:` keys. No LLM SDK, no credential |
| `codemod` | 17 transforms (16 markup, 1 CSS); a patch is data, only the runner writes — and now un-writes |
| `runner` | `runTicket` — PHASE5 §0's twelve steps, one escalation variant per cause |
| `mcp-server` · `cli` | the shipping form: 5 MCP tools, host-as-classifier; `wcag` on the CLI |

**Read in this order:** `CLAUDE.md` (fully — every line was paid for by a measured defect) ·
`DEFECTS.md` (the full record, D1–D15 and D9's residual, with evidence) · `CALIBRATION.md` (runs 12 and
13 matter most) · `ROADMAP.md` (the long view — what is built, what is not, and the ranked backlog) ·
`PHASE3.md` · `PHASE5.md` · `DEMO.md`.

---

## The goal, in one table

| | Step | State |
|---|---|---|
| 1 | A WCAG ticket enters the sprint and triggers the bot | ⬜ **NOT BUILT** — no Jira adapter |
| 2 | AI analyses the ticket | ✅ **BUILT** — host model classifies, answer validated against 33 keys |
| 3 | AI fixes the issue | ⚠️ **DIVERGED** — 17 deterministic codemods; no model in the fix path |
| 4 | Verify with Playwright / Guidepup | ✅ **BUILT** — 9 gates, ahead of the brief |
| 5 | Raise a PR | ⬜ **NOT BUILT** — `PR-READY` is a rendered string |

**Step 3 is the one to re-decide, not defend.** It was closed to the model because a generated fix on
`DMSMVR-5192` reported success while the defect remained. The oracle built since then reverts a fix
and requires the defect to return, and does not care who wrote the patch — so the expensive half of
"let AI fix it safely" is already done. The route to the stated goal is a second fix *provider* at
step 7 whose patch runs through steps 8–12 unchanged. ROADMAP §"The goal" has the three product
decisions that blocks on.

---

## START HERE — the next moves, in order

### 1. ✅ MERGED to `main` — 2026-08-13
38 commits, 886 tests, both eval gates green, D9's residual verified on live Apex. Merged `--no-ff`
so the integration stays reviewable and revertable as one unit (`git revert -m 1 <merge>`) — worth one
merge commit in a history that is otherwise linear. **There is no remote:** this is local only, and
publishing it is a separate decision nobody has made.

### 2. ✅ DONE — D9's two gaps are closed (`2b4799d`)
Both, plus a third the list did not name. See `DEFECTS.md` → *D9 residual*.

- **The reverter waits for the app now, not the disk** — both of step 10's writes settle, bounded by
  `deps.substrateSettleMs` (default 10 s; `0` re-checks once, the old behaviour). Not a sleep: each
  attempt is a real spec run, so it ends the moment the app agrees.
- **`{alreadyApplied}` + a reverter is now proven, not designed** — it escalates
  `SUBSTRATE-LEFT-REVERTED`, and it did so unchanged on `1ba93c1`. The test records a correct design
  rather than a fixed defect.
- **The re-apply side of the same race was fail-OPEN, and nothing had it written down.** The handoff
  called the revert gap "robustness, not safety" — true of that half. The other half: step 11 diffs the
  patched URL against the step-6 before-scan, so an app still serving the *reverted* build gets compared
  with a scan of the same unpatched page, finds nothing new, reports G5 clean and **ships**. Demonstrated
  on `1ba93c1` — the new case returns `PR-READY` where it must return the new
  `REAPPLY-NOT-OBSERVED`. 886 tests; both eval gates re-run and unchanged.
- **Verified live: 2 runs of DMSMVR-4196, both `PR-READY`, and neither settle needed a second
  re-check.** Apex recompiles in 394–575 ms; one re-check is a navigation plus gates over a
  727-element SPA. The rebuild finishes *inside* the navigation meant to catch it stale — so on this
  substrate the old single read was winning by margin, not by luck. The hole is real (fixture-proven,
  and reachable by any app that rebuilds slower than a page load); here the settle is insurance that
  costs nothing. Tree restored byte-identical, scratch branch deleted, credential deleted.

### 3. Reach — **17 transforms, and every rule the oracle can decide is now covered**
Up from 6 on 2026-08-13. Thirteen of the 35 backlog rules have a transform, and **no remaining
backlog rule has a Gate 0 template** — coverage is now bounded by the oracle, not by effort.

`node eval/phase4/verify-transforms.mjs` → **38 of 38 decidable ACT corpus failures handled
correctly**: 34 fixed and oracle-confirmed, 4 correctly refused. Ten further cases are declared
pre-existing oracle abstentions, counted neither way. Non-zero exit on any regression.

Added: `allow-viewport-zoom`, `set-html-lang` (covers b5c3f8 *and* bf051a),
`hide-focusable-from-aria-hidden`, `strip-invalid-role`, `strip-undefined-aria-attrs`,
`remove-meta-refresh`, `drop-broken-headers-attr`, `strip-aria-not-permitted`,
`restore-focus-indicator` (the only one that edits CSS), `wire-existing-label` (a split rule — it
repairs miswired labels and refuses to write missing ones), `strengthen-text-contrast` (arithmetic;
its diff must never auto-merge, because it always changes a visible brand colour).

**Why the remaining 22 are not more of the same.** None has a Gate 0 template. Five are in
`KNOWN_ENGINE_GAPS` — templates *removed* after calibration measured them false-PASSing (`6a7281`) or
never firing (`e6952f`/`3ea0c8` delegate to axe's `duplicate-id`, which axe ships **disabled**).
A transform for those can never reach PR-READY: the runner cannot reproduce a baseline the oracle
will not decide, so every run escalates at step 5. Each needs **a bespoke check first**, and the
check is the larger half. Building the transform first claims coverage the system does not have,
which `templates.ts` records as the actual defect the last round corrected.

Three properties of the phase-4 harness worth keeping:
- **A refusal counts as correct only when declared in advance** (`mustRefuse`), and an *unexpected
  fix* on a declared-refusal case fails too — that direction catches a transform inventing content.
- **Abstentions are declared with their measured reason.** A NEW one still fails the run.
- **A removal fix can make the rule inapplicable** — remove the only bad `role` and axe has nothing
  to evaluate, so the verdict is INCONCLUSIVE, not PASS. Those are confirmed by a second G8 `dom`
  assertion built from the transform's own `attributeChanges`, where absence is a FAIL.

Two findings the corpus produced that a self-authored fixture would have hidden: `maximum-scale=yes`
is a real failure (an unparseable scale is not "no limit"), and a CSS comment sharing a declaration
segment made `restore-focus-indicator` refuse a case the oracle had just reproduced.

Still missing: **no Jira adapter, no PR adapter** — the two ends of the Phase 5 loop, and now
unambiguously the largest gap. Phase 3 is k=1 with no variance estimate.

---

## What this session established

### D9 — the vacuity guard on a live single substrate ✅ CLOSED, VERIFIED LIVE
Decision taken: **revert-and-recheck**, over a second deployment and a staged copy. Step 10 takes an
injected `deps.revertPatch`; when the guard does not see the defect *and* `patchedUrl === baselineUrl`,
the runner reverts, re-runs the spec (which must FAIL), and re-applies before step 11.

**Verified end to end against running Apex — `PR-READY`.** The first time a live single-instance
substrate produced a PR in this project, and the same run returned `VACUOUS-PASS` before this work:

```
 5. baseline   FAIL reproduced — exists:fail "no element matched"
 9. verify     PASS — {"role":"link","name":"Skip to main content"}
                    | skip:pass "focus moved to #main-content, next tab stop outside nav"
10. vacuity    reverted 1 file(s) and the defect reproduced; patch re-applied to 1 file(s)
11. regression G5 clean — 727 of 727 element(s) outside the intended change
12. outcome    PR-READY
```

**Read the design note in `DEFECTS.md` before changing this.** The first cut added a
`VACUITY-UNCHECKABLE` kind for "one substrate, no reverter", and the repo's own tests killed it:
*"the fixer wrote into the baseline"* and *"this app has one instance"* are the **same observation** —
one URL whose bytes have already changed — so a missing-capability error would have softened a real
oracle defect into "inject a dependency". The kind stays `VACUOUS-PASS`; **the reverter is what turns
the guess into a measurement.**

Adversarially verified: five misbehaving reverters (lying, throwing, stale, re-apply failing), and
**no unearned PR-READY is reachable.** That pass found two real defects — a throwing dependency
rejected the whole run instead of escalating, and the hot-reload race blamed the spec.

### D11 — CLOSED, both halves ✅
The error half (0 unscoreable) closed in round 12. **Round 12's "deliberately not fixed" verdict on the
other half was wrong**, and the way it was wrong is the lesson: `correctly FAILed` moved between 91 and
92, and that was attributed to the gate's timing semantics — a law of the world — when it was a
discarded observation. The tab walk settles 60 ms when focus appears to leave; on finding focus pulled
**back inside** it confirmed with a boolean and `continue`d, recording nothing. Each iteration spent a
press, stamped no node, and 200 of them returned INCONCLUSIVE on a genuine trap.

The refocus **is** the trap's signature. Six runs now, 92 every time, reports byte-identical, and 60×
faster on that shape (130 s → 2.2 s). **Calibration is fully reproducible for the first time.**

### Round 12's stated cause for the `<meta refresh>` contamination was wrong ⚠️
The fix is sound; the explanation was not, and it was the third consecutive round to get it wrong by
reading markup instead of watching a browser. Measured with `packages/a11y-verify/scripts/probe-meta-refresh.mjs`
over all 27 meta-refresh fixtures: only **6 navigate at all, every one off-origin — the corpus contains
zero same-origin refreshes.** The two that outlive their own case are `0c9b0abdee64` and `bcf969320f87`,
both `content="30; URL='https://w3.org'"`, firing at 30 s ≈ 6 cases later. Run 7's named culprits
(`+5;`, `-00.12 foo`, `72000;`) navigate never, never, and in 20 hours.

### D15 — the live harness measured the login page and called it a reproduced defect ✅ CLOSED
Found while verifying D9. A stale `storageState` redirects to the OAuth login page, **which returns
200**, so the opener's only check passed and the run measured the login form for all twelve steps —
producing a complete, plausible trace ending in `FIX-DID-NOT-VERIFY` against a transform that was never
given a chance. Now the opener compares landed origin to requested origin and the runner escalates
`SUBSTRATE-UNAVAILABLE` at step 4. **The same hole exists for any caller supplying its own
`openSession`;** a shared authenticated-opener helper would close the class rather than the instance.

### D10 ✅ CLOSED
`node packages/mcp-server/scripts/print-host-config.mjs` emits the global MCP entry with the absolute
path derived from the checkout's own location. Merged into `~/.cursor/mcp.json` with the owner's
approval (backup: `~/.cursor/mcp.json.bak-2026-08-13`); `~/.claude.json` deliberately untouched.

---

## Running the live-Apex loop

```bash
# 1. A fresh session — the state file expires and a stale one is D15.
#    Someone must sign in by hand; nothing here should ever type a credential.
OUT=/path/to/apex-state.json node eval/phase5/capture-session.mjs   # headed browser, waits for the redirect

# 2. Reproduce the defect on a SCRATCH branch, never on someone's feature branch.
cd /Users/Shared/sv-kubernetes/applications/apex
git checkout -b wcag-verify-$(date +%s)          # tree must be clean first
#   …remove the skip link from containers/react/src/components/App/AppContent.tsx…
#   webpack recompiles in ~500-800ms; check `kubectl logs apex-react-<pod> --tail=3`

# 3. Run it.
APEX_STATE=/path/to/apex-state.json node eval/phase5/live-ticket.mjs

# 4. Restore. The run ends with the tree PATCHED by design — step 11 needs it.
git checkout -- containers/react/src/components/App/AppContent.tsx
git checkout <original-branch> && git branch -D <scratch>
```

---

## Rules this codebase paid for

- **Treat "optional with a safe-looking default" as a defect smell.** Six fields have now defaulted to
  the wrong side: `expectedAssertionIds: []`, `EMPTY_REGRESSION`, `.catch(() => -1)`, `mutatesPage?`,
  `applyPatch?`, `ApplyOutcome.written?`.
- **A number that moves is a defect in the instrument until proven otherwise, never a law of the
  world.** Both halves of D11 were first written down as unfixable properties of the fixtures. Both were
  ordinary discarded observations.
- **Markup declares; only the browser acts.** For anything timing-shaped, observe it before writing
  down a cause. Three rounds in a row failed this on one fixture class.
- **When one observation has two causes, measure — do not pick the friendlier one.** Step 10's guard
  seeing a passing "unpatched" page means *either* the fixer clobbered the baseline *or* the substrate
  has one instance. Naming the safer reading would have softened a real oracle defect.
- **A writer that reports success must say what it wrote** — and so must the writer that puts things
  back (`RevertOutcome.restored`). And a write that landed is still not a page the app is serving:
  poll the substrate until it agrees rather than reading it once.
- **A race has two sides; the one that gets written down is the one that fails safely.** Step 10's
  revert-side race was named in three documents as an open hardening because it produces a loud
  `VACUOUS-PASS`. The identical race on the re-apply side failed *open* — G5 clean on a page the patch
  never reached — and appeared in none of them. When you go to harden the noisy half, look for the quiet
  one first.
- **Worktrees share one `git stash` stack.** Three parallel agents collided on it. For before/after use
  `git checkout <base-sha> -- <path>` then `git checkout HEAD -- <path>`. **Never `git stash`** — and
  **commit before the red-before demo**, or the restore takes your uncommitted fix with it (done once
  this session).
- ~~`eval/phase5/results.json` and `derived/calibration-full.json` churn on every run — keep both out of
  commits.~~ **FIXED 2026-08-13, and the stated cause was wrong.** Measured instead of assumed: phase-5
  `specId`s are **stable** (10 of 10 identical across consecutive runs — `specId` is a content hash over
  the spec, and the harness URL is not in it), and calibration ids never hashed a port. The real causes
  were a wall-clock `durationMs` written into the phase-5 artifact, and calibration results pushed in
  **completion order by six concurrent workers** plus seven error strings quoting the ephemeral harness
  port. Both files are now reproducible — verified byte-identical across two consecutive runs each —
  so **a diff in either is a finding**, which is strictly better than a rule saying don't commit them.
  The rule it violated is this file's own: *a number that moves is a defect in the instrument.*
- **Calibration cannot see G4** — `calibrate-full.mjs` never instantiates it. Green calibration after a
  G4 change means "not measured", not "no regression".

---

## Housekeeping

- **No credential is on disk.** Both the previous session's `apex-state.json` and the one captured for
  this round's live verification have been deleted. `capture-session.mjs` makes a fresh one cheap, and a
  stale one is D15 — never reuse.
- ~~**7 git worktrees** still registered under `.claude/worktrees/`~~ **DONE 2026-08-13.** Six were
  registered (the seventh was the main checkout). Each was verified clean and fully merged into `main`
  before removal — `git status --porcelain` empty and `git log main..<branch>` empty for all six — then
  the worktrees, their branches, and **708 MB** were removed. `.claude/` is now **gitignored**, which
  was the one-line fix that closed the `git add -A` hazard.
- `probe/` is gitignored scratch; `probe/d9-adversarial.mjs` (the five-reverter attack) is worth keeping
  locally. Two probes were promoted to tracked scripts because the docs cite them:
  `eval/phase5/capture-session.mjs` and
  `packages/a11y-verify/scripts/probe-meta-refresh.mjs` because three documents cite its evidence.
- The Apex tree at `/Users/Shared/sv-kubernetes/applications/apex` is **clean**, on
  `DMSMVR-3695-Fulfill-Brochures-in-Bulk-Using-Grid-Actions` at `304819fb6`, byte-identical to where
  this session found it — verified after two live runs, both of which leave the tree patched by design.
