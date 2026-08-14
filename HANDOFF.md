# Handoff — 2026-08-13

The short entry point for a fresh chat. [ROADMAP.md](./ROADMAP.md) is the long view. `NEXT.md` is
superseded.

**On `main` at `a75eae6`. No remote — nothing is published, and publishing is a decision nobody has
made.**

---

## 1. The goal, and where each step stands

This is the frame for everything else. The product is five steps; **all five are now built on the path
that matters** (interactive MCP demo + headless CLI). The orchestrator/queue is still not built; Phase 6
(direct merge) is unchanged and still gated on merged-PR evidence nobody has yet.

| | Step | State |
|---|---|---|
| 1 | A WCAG ticket enters the sprint and triggers the bot | ✅ **BUILT** — `packages/jira-adapter`: `HttpJiraTransport` + `FileJiraTransport`, `pullActionable` trigger contract, `reportOutcome` refusal write-back (transition + rendered comment), `wcag jira-pull` |
| 2 | AI analyses the ticket | ✅ **BUILT** — the host's model classifies, answer validated against 33 keys |
| 3 | **AI fixes the issue** | ✅ **BUILT** — `packages/fix-agent`: `cursor-agent` as a second fix provider behind the existing step-7 seam; **fallback-only**, per [decision 2](./decisions/0003-fix-path-and-at-decisions.md) (fires on a typed codemod refusal; the safe floor stays primary); patch-as-data; `provenance` `'codemod:*' \| 'model:*'`; spawns with `--trust --mode ask` from an empty scratch cwd. Measured: **10/10 PR-READY** (7 codemod, 3 model-authored) |
| 4 | Verify with Playwright / Guidepup, and whatever else is possible | ✅ **BUILT** — 9 gates, ahead of the brief |
| 5 | Raise a PR | ✅ **BUILT** — `packages/scm-adapter`: `preparePullRequest` + `createFixBranch` (routes files through the existing `checkScope`); local PR artifact by default; `publishDraft` only behind an explicit flag, **always draft, never merge**; `wcag prepare-pr`. **Honest caveat: no real PR has ever been opened** — this checkout has no remote, and whether to wire one is a decision nobody has made |

### The three product decisions (recorded — [decisions/0003](./decisions/0003-fix-path-and-at-decisions.md))

1. **AI-authored patches never auto-merge** — always a human PR. Phase 6's own evidence bar (≥50
   merged PRs at ≥98% acceptance, per rule class) hasn't been met by anything, and the deterministic
   `strengthen-text-contrast` codemod carries the same never-auto-merge rule for a narrower reason.
2. **The model fix path is fallback-only** — codemod stays primary; the model fires only on a typed
   codemod refusal.
3. **The AT simulator stays** — no real NVDA/JAWS/VoiceOver in the loop. LEARNING.md §4's new manual
   Safari+VoiceOver review protocol (§5 below) is the evidence channel that could reopen this one, if
   real-AT misses the simulator passed accumulate.

### Platform ([decisions/0004](./decisions/0004-platform-support.md))

macOS and Linux native (both execution-verified); Windows via **WSL2** (recommended — the Linux
container run is the WSL2 proof); native Windows = MCP-in-Cursor best-effort only. See
[docs/INSTALL.md](./docs/INSTALL.md).

### The shape that got there (pipeline unchanged)

At step 7, when no codemod fits, hand the ticket and the collected evidence to the model, take its
patch, and run it through **steps 8–12 exactly as a codemod's patch is run**. Fail any proof, escalate
as today. A second fix *provider* behind the same gate — not a new pipeline.

**Headless Cursor is the right host** for both step 2 and step 3, because it keeps the "no LLM SDK, no
credential in this repo" property — Cursor owns the credential. `wcag classify --live` and `wcag run`
already exist:

```bash
wcag classify --live --ticket-key <id> --ticket ./ticket.txt \
  && wcag run --input ./run-input.json --fixer <module>
```

**One constraint that decides its shape, measured not assumed:** there are two ways to attach a model
and only one works unattended. Over **MCP**, Cursor calls the bot — that is the interactive path and it
works today, but the server cannot pull an answer *out* of Cursor, because PHASE3 §6 records that MCP
*sampling* is **unimplemented in both hosts and deprecated in the current spec**. So the headless
pipeline must invert control and drive Cursor from the **CLI**. The demo uses MCP; the unattended
pipeline cannot.

---

## 2. Run it

```bash
pnpm install && pnpm build && pnpm test          # 1391 tests across 12 packages
node eval/phase2/run.mjs                         # 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
node eval/phase5/run.mjs                         # 7 PR-READY / 3 escalated / 0 false PASSes
node eval/fix-agent/phase5-fallback.mjs          # 10/10 PR-READY (7 codemod, 3 model); 0 false PASSes
node eval/phase4/verify-transforms.mjs           # 38/38 decidable ACT failures; results.json reproducible
cd packages/a11y-verify && node scripts/calibrate-full.mjs   # 0/106 false-PASS, 92/106 correctly FAILed
#   Run calibration TWICE and diff the reports. Two consecutive runs byte-identical (~11s/run here).
#   Comparing one run against a number in a file is what hid D11 for eleven rounds.
node eval/demo/full-loop.mjs                     # pull -> classify -> run -> prepare-pr, real CLI, ~2s
```

| Package | What it is |
|---|---|
| `assertion-spec` · `aria-at-data` · `act-corpus` | the IR, the ARIA-AT corpus, the ACT corpus |
| `a11y-verify` | the oracle — G1, G2a, G2b, G3, G4, G5, G6, G7, G8 |
| `gate0` | `compileFromKey` — 23 `act:` + 7 `pattern:` templates |
| `inference` | prose → key. 33-key namespace incl. 3 `abstain:` keys. No LLM SDK, no credential |
| `codemod` | 17 transforms (16 markup, 1 CSS); a patch is data, only the runner writes — and un-writes |
| `fix-agent` | model fallback at step 7 (`cursor-agent`); `createFallbackFixer`; provenance stamp |
| `runner` | `runTicket` — PHASE5 §0's twelve steps, one escalation variant per cause |
| `jira-adapter` | step 1 — pull actionable tickets; refusal write-back |
| `scm-adapter` | step 5 — branch + commit + local PR artifact; draft publish opt-in |
| `mcp-server` · `cli` | shipping form: 5 MCP tools; `wcag` incl. `jira-pull` / `prepare-pr` |

**Read in this order:** `CLAUDE.md` (fully — every line was paid for by a measured defect) ·
`ROADMAP.md` · `DEFECTS.md` (all closed, with evidence) · `CALIBRATION.md` · `ARCHITECTURE.md` (the
built/not-built table) · `PHASE3.md` · `PHASE5.md` · `DEMO.md` · `LEARNING.md` (plan only, not built).

---

## 3. What this session did

Five workstreams, each on its own worktree, merged in sequence, then a fifteenth adversarial round over
the whole session diff:

- **`ws/jira-adapter`** (`packages/jira-adapter`) — step 1: `HttpJiraTransport` + `FileJiraTransport`,
  `pullActionable`'s trigger contract (label + a dedicated status, never ordinary `In Progress`),
  `reportOutcome` (transition + rendered comment on refusal), `wcag jira-pull`.
- **`ws/scm-adapter`** (`packages/scm-adapter`) — step 5: `preparePullRequest` + `createFixBranch`,
  files routed through the existing `checkScope` rather than reimplementing the write boundary, a local
  PR markdown artifact by default, `publishDraft` opt-in and unconditionally `--draft`, `wcag
  prepare-pr`.
- **`ws/ai-fix-provider`** (`packages/fix-agent`) — step 3: `cursor-agent` as a second provider behind
  step 7, fallback-only, `--trust --mode ask` from an empty `mkdtemp` scratch cwd, provenance stamped in
  `createRunnerFixer` itself rather than only when composed.
- **`ws/portability`** — cross-platform fixes: CRLF safety, WSL2 support, `docs/INSTALL.md`, and the
  file-URL construction bug on checkout paths containing a space (this checkout, `Wcag bot`, is that
  test case, not a hypothetical).
- **`ws/demo-script`** (`eval/demo/full-loop.mjs`) — chains pull → classify → run → prepare-pr through
  the real CLI, in both the default deterministic mode and a live `--classify` mode.

**Eval numbers on `main` at `a75eae6`:** **1391** tests green across 12 packages (aria-at-data 17,
assertion-spec 29, gate0 71, inference 118, a11y-verify 378, mcp-server 64, runner 88, jira-adapter 159,
codemod 194, cli 24, scm-adapter 145, fix-agent 104) — identical count reproduced in a clean Debian
arm64 Linux container. `eval/phase2`: 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED. `eval/phase4`: 38/38,
`results.json` reproducible. `eval/phase5`: 7 PR-READY / 3 escalated / 0 false PASSes.
`eval/fix-agent/phase5-fallback.mjs`: **10/10 PR-READY (7 codemod, 3 model-authored)** — verified live
twice post-integration; model fix latencies observed 38–107s across runs. Calibration: 0/106
false-PASS, 92/106 correctly FAILed, two consecutive runs byte-identical (~11s/run this machine).

**Linux execution proof, and the install trap it found:** the container run needed both engines through
the workspace package that owns Playwright:
```bash
pnpm --filter @wcag-bot/a11y-verify exec playwright install --with-deps chromium firefox
```
— bare `npx playwright install` fails outright (`playwright: not found`, exit 127; `npx` does not
resolve the nested workspace binary), and chromium-only fails one real adversarial Firefox test. Full
reasoning in [decisions/0004](./decisions/0004-platform-support.md).

### Round 15 — found and fixed, same day

Adversarial review round **fifteen** ran against the whole session diff: **8 execution-reproduced
findings, all eight fixed and merged same-day** (`ws/r15-fixagent`, `ws/r15-adapters`):

1. **CRITICAL** — a mixed-EOL model patch defeated `maxLinesChanged`'s scope ceiling (a real,
   large diff reported as a couple of lines changed). Fixed with honest EOL-aware line counting.
2. Cursor spawn settled on `'close'`, never `'exit'`, when a descendant held stdout open — an
   unbounded `wcag run` hang plus a leaked process per ticket. Now exit-settled with a bounded drain
   grace period, and kills the whole process group on timeout; the hang class is now a ~3s typed
   refusal.
3. `createFixBranch` stranded the user on the bot's branch when a post-checkout commit failed (e.g. a
   pre-commit hook), discarding `previousRef`. Now restores `previousRef` and reports both facts.
4. A `{code}` token inside escalation evidence broke out of Jira's code block, letting links/mentions
   render live. Fixed with zero-width-space neutralization of macro/link/mention openers in all
   untrusted content reaching Jira.
5. Raw ticket prose reached `gh pr create --title` with embedded newlines, and `ticket.url` was
   unvalidated. Fixed with `sanitizeSubject` and http(s)-only link validation.
6. A model deleting its own scratch cwd crashed the emptiness check instead of producing a typed
   refusal. Now a typed "model removed its scratch directory" refusal.
7. Model-authored change strings rendered as live markup in Jira comments and PR bodies. Now
   code-spanned / neutralized.
8. `eval/demo`'s README pinned a machine-specific `specId` (it hashes the absolute `harnessUrl`). Now
   documented as varying by checkout path, never pinned.

**Assume a sixteenth review round finds more.** Fifteen rounds have each found real defects in code
with passing tests.

---

## 4. Known limitation — the fully-live `--classify` path cannot reach PR-READY on name-absence tickets

Root cause, from a live run captured this session (`eval/demo/full-loop.mjs --classify`, DMSMVR-4569,
run twice): the ticket's own defect is that a set of buttons have **no accessible name**. The live
model, asked to name the target, answers with the only description available to it — a role plus a
name-bearing phrase (`"the Notes + button"`, then `'the Notes "+" button'` on the re-run) — but
`packages/runner/src/resolve.ts` resolves a classifier's phrase to a selector by **role + accessible-name
substring match only**, deliberately, by design (its own doc comment: a resolution that changes between
runs cannot be evidence). Every button-role candidate on the fixture has accessible name `""`, so the
match structurally fails: `UNRESOLVABLE-SELECTOR` at the resolve step, every time, regardless of
phrasing. A role-only phrase would hit the sibling escalation flavor instead (`ambiguous`, 10
button-role candidates) — there is no live-model phrasing of this ticket that resolves.

This is **not flakiness** — both live attempts this session failed identically, for the same structural
reason, in 21.5s and 28.7s respectively. It is also not a defect in the resolver: matching by accessible
name is exactly what makes resolution reproducible evidence rather than a guess. The eval harnesses
(`eval/phase5/run.mjs`, `eval/fix-agent/phase5-fallback.mjs`) all reach PR-READY on this same ticket
because they supply an explicit selector rather than routing a live phrase through resolution — the
default `--key` path in `full-loop.mjs` does the same. **Name-free target resolution is a designed
next-work item** (§5.2 below), not a bug to patch in `resolve.ts`.

---

## 5. Next moves, in order

### 1. The rollout ladder

Live-Apex validation of the new adapters, staged so a mistake at any rung costs a diff, not a ticket:

- **Rung A — replay, no writes.** Live-Apex replay of already-known tickets (the DMSMVR set this
  session's evals already use), branch-per-fix via `createFixBranch`, **no Jira writes at all**. Proves
  the adapters against the real repo shape before anything touches a ticket's state.
- **Rung B — read, journal, human transitions.** The current backlog, pulled read-only; route
  `reportOutcome` through a `FileJiraTransport`-style journal (the same mechanism
  `04-jira-writeback-demo.mjs` exercised this session) instead of a real Jira write, so what *would* be
  transitioned or commented is recorded and human-reviewable — a human still performs the actual
  transition by hand.
- **Rung C — write-back on.** `reportOutcome` writes for real, gated behind a bot-user or a dedicated
  status (never ordinary `In Progress` — `packages/jira-adapter/README.md`'s own recommended-JQL
  argument). Real publishing stays behind an explicit `--publish` and stays draft-only even then —
  decision 1 of [decisions/0003](./decisions/0003-fix-path-and-at-decisions.md) doesn't loosen because
  the ladder advances.

**Per-class acceptance, tracked separately.** Codemod-authored fixes get reviewed first — the
deterministic majority, and the shorter review. Model-authored fixes get a **stricter** review that
includes a check codemod fixes don't need: `findTestReferences` deliberately declines to scan a
model-authored patch (it is a whole-file replacement with no attribute-level record to scan against),
so its PR body reads `## Test hooks` / **NOT CHECKED** rather than a real scan result — and this
session's own fixture set shows why that matters: **5 of the 10** real historical fixes needed a
lockstep test-selector update alongside the accessibility fix itself.

**Manual Safari+VoiceOver review protocol**, run over accepted fixes as the LEARNING.md §4 evidence
channel (not verification — §0's rule stands: nothing here feeds back into the oracle):

1. **Enable macOS Full Keyboard Access before starting.** Without it, Safari will not Tab to ordinary
   buttons at all — the same engine-level fact CLAUDE.md's G6 cross-engine section already measured for
   Playwright's WebKit (three plain, correctly-focusable buttons walked as `iframe → BODY → iframe →
   BODY`) — so skipping this step produces false "keyboard trap" / "not focusable" alarms that are an
   artifact of the review setup, not the fix under review.
2. **A 30-second check per class**, per accepted fix, not a full AT pass: does VoiceOver announce the
   name; for a dialog, does it contain Tab, does Escape close it and return focus (checking that the
   **VO cursor** isn't left wandering behind the closed dialog, not just that keyboard focus returned);
   a silent sweep for any control that takes focus with no announcement; for a skip link, that it is the
   first stop on Tab.
3. **Cross-check any odd VO result against the gate evidence before rejecting a fix on it.** Safari and
   VoiceOver have their own quirks independent of the fix under review (step 1's Full Keyboard Access
   gotcha is one example); a VO miss with no corresponding gate evidence is worth a second look before
   it becomes a rejection.
4. **Record every verdict with a failure-mode label.** These feed both the future ledger (LEARNING.md
   §2's anti-exemplars) and a skill's `atNotes` (LEARNING.md §4) — and accumulated real-AT misses the
   simulator's PASS did not catch are the measured evidence that would reopen decision 3 of
   [decisions/0003](./decisions/0003-fix-path-and-at-decisions.md).

**First live-Apex run — 2026-08-13 evening.** Rung A executed: three historical tickets replayed
against the running Apex app, sequentially, scratch-branch protocol, the user's branch restored clean
after each run. **3/3 PR-READY, 0 escalations.** Local review branches, never pushed:

- `wcag/DMSMVR-4196-bypass-block-skip-link` — `codemod:insert-skip-link`, 27.1s.
- `wcag/DMSMVR-4569-97a4e1` — `model:cursor-agent`, 110.1s. The codemod refused: Apex renders these
  cards from TypeScript config objects, not the HTML idiom the transform expects. The model fixed all
  four `moduleDef` files, labels byte-identical to the human fix.
- `wcag/DMSMVR-5192-composite-arrow-boundary` — `model:cursor-agent`, 82.9s. Resulting `Home.tsx`
  byte-identical to the human's post-fix file.

Jira write-back exercised via file transport only (journal, 6 entries); session credential deleted
after the run.

**Two round-16 findings, both with evidence in the session scratchpad:**

1. The model systematically corrupted whitespace at three sites (`\n` for `\t`, same sites across two
   independent runs) inside JSON-escaped full-file content — semantically inert in TS, so no gate sees
   it. The `4569` review branch deliberately retains it as the reviewer's first real catch. Designed
   fix: a whitespace-only-hunk guard in `fix-agent`.
2. ~~A substrate that **restarts** on write (`tsnd --respawn`, 6–8s dead) instead of hot-reloading escaped
   `runTicket` as an uncaught `TimeoutError` — not a typed escalation — with no restore.~~ **FIXED
   2026-08-14.** `runTicket`'s top-level `try` had a `finally` and no `catch`, so the one exit that
   returned nothing at all was the path nobody wrote — while the `finally` disposed the browser and left
   the patch in the working tree. Now a typed **`RUNNER-FAULT`** carrying `errorName`, and it reverts its
   own write first: `substrateLeft` is `'clean' | 'patched' | 'unknown'` and is never omitted, so "I could
   not put it back" is said out loud rather than inferred from a missing field. `unknown` is reserved for
   the revert itself throwing — guessing either way would be worse. The readiness timeout was already
   fixed separately (`substrateSettleMs`, default 10s, not the hard-coded 5000ms recorded here).
   `test/runner-fault.test.ts`: 8 of its 9 tests fail on the pre-fix build; the 9th is the control that
   must keep passing.

**One honest limitation:** the contacts summary page renders only 2 of the 4 affected modules — 2 of
the model's 4 label fixes were oracle-verified, 2 verified by inspection only.

**Rung B — live defect hunt on the global search overlay, same evening.**

- **The uncontaminated test:** no replay, no history to copy. The current live search overlay was
  swept — axe, keyboard walks, the APG combobox contract, CDP AX, announcements — and 5 real defects
  found, 5 honest tickets synthesized, live-classified, run. **Result: 0 fixed / 5 refused / 0 wrong
  outcomes.** Apex never dirtied; zero branches left; credential deleted.
- **Classifier: 5/5 agreement with expert triage, one attempt each** — including refusing to compile
  APEXSEARCH-4 (7 tab stops inside an arrow-composite) because a spec built on either arrow key would
  PASS on the defective widget. It declined the trap unprompted.
- **A real Apex bug, root-caused in passing, worth a human ticket:**
  `containers/react/src/components/Link/Link.tsx` spreads `anchorProps` (carrying `aria-describedby`)
  unconditionally but renders `Tooltip` conditionally — every tooltip-less `Link` app-wide advertises a
  description that is never rendered (**13/13** dangling on search results, **16/16** on the landing
  page). Class is ACT `6a7281` = `KNOWN_ENGINE_GAPS`, so the bot correctly abstains; the fix is a
  one-component human change that closes the violation app-wide.
- **THE BLOCKING FINDING (round-16, the big one).** `runTicket` wires only **4** gates
  (`run.ts:378-383`: G2a/G2b/G8/G6) while the MCP server's `gatesFor` wires **8** (`operations.ts:440`:
  +G1, G7, ARIA-AT, simulator). `act:afw4f7` compiled a contrast assertion no wired gate could
  evaluate → step-5 escalation, mislabelled `BASELINE-DID-NOT-REPRODUCE` (the substrate was measured
  healthy). The same spec through the 8-gate set: **FAIL 3.91:1** (`rgb(0,141,168)` on white, needs
  4.5) — the oracle decides it, `strengthen-text-contrast` exists for it, only the wiring is missing.
  **Any G1/G7/ARIA-AT/simulator-dependent key currently dies at step 5.**
- **Negative results that prevented five false filings:** the result-count live region exists and
  updates; Escape closes and restores focus from inside and outside; ArrowDown holds at the boundary;
  "No results." is `aria-hidden` because the live region already announces it; non-modal focus behavior
  is correct. Three of our own pattern keys (`focus-moves-into-region-on-open`,
  `dialog-focus-management`, `composite-arrow-boundary`) would have **FAILED this correct widget** —
  direct input for the planned tooling-FP abstain class (LEARNING.md §4). One genuine axe FP observed
  (`aria-controls` flagged unresolvable while the ID exists).
- **Out-of-scope live defects seen in passing, unfiled:** critical missing labels on the inquiries grid
  bulk-select checkboxes; empty table header.
- **Evidence:** session scratchpad `rung-b/` (escalations, tickets, probe logs, the G7 FAIL proof).

### 2. Name-free target resolution

For rules whose whole premise is a missing name (§4 above), resolution needs a path that doesn't depend
on the model producing the missing string. Not designed yet; candidates worth measuring rather than
assuming: role-only resolution when exactly one candidate of that role exists in the intended scope, or
promoting a caller-supplied selector to a first-class classify-time answer instead of only a run-input
field.

### 3. LEARNING.md phases

Plan only — user takes this up 2026-08-14/15. `L0` (ledger writer) and `S0` (first skill: dialog/modal
focus management) are both sized for one session and don't block on each other — LEARNING.md §7 notes
`S0` needs no ledger and may run first.

### 4. Not on the critical path

The remaining 22 ACT rules need bespoke checks before they can have transforms — Phase 4 already covers
every rule the oracle can currently decide. Several check specs are **already drafted** in the user's
own research files (`edgecases.md`, `UNIQUE-CASES.md`) — a pointer only, here: those files are
intentionally untracked and this session does not touch them.

---

## 6. Rules this codebase paid for

- **Treat "optional with a safe-looking default" as a defect smell.** Six fields have defaulted to the
  wrong side: `expectedAssertionIds: []`, `EMPTY_REGRESSION`, `.catch(() => -1)`, `mutatesPage?`,
  `applyPatch?`, `ApplyOutcome.written?`.
- **A number that moves is a defect in the instrument until proven otherwise, never a law of the
  world.** Both halves of D11, this project's earlier artifact churn, and round 15's mixed-EOL scope
  bypass were all first noticed as an unexplained number before anyone named the mechanism.
- **A green corpus run means "no regression on what the corpus contains", never "verified."**
  Calibration and adversarial review measure disjoint things. Run a transform against the real
  codebase's idiom before trusting it.
- **A safety argument that holds in one direction is not a safety argument.**
- **Never restate the oracle's data — import it.**
- **Markup declares; only the browser acts.** For anything timing-shaped, observe it before writing
  down a cause. Three rounds in a row failed this on one fixture class.
- **When one observation has two causes, measure — do not pick the friendlier one.**
- **A writer that reports success must say what it wrote**, and so must the writer that puts things
  back. A write that landed is still not a page the app is serving: poll until it agrees.
- **A race has two sides; the one written down is the one that fails safely.** Step 10's revert-side
  race was named in three documents because it fails loudly. The identical race on the re-apply side
  failed *open* and appeared in none of them. Harden the quiet half first.
- **Worktrees share one `git stash` stack.** Three parallel agents collided on it. For before/after use
  `git checkout <base-sha> -- <path>` then `git checkout HEAD -- <path>`. **Never `git stash`** — and
  **commit before the red-before demo**, or the restore takes your uncommitted fix with it.
- **Calibration cannot see G4** — `calibrate-full.mjs` never instantiates it. Green calibration after a
  G4 change means "not measured", not "no regression".

---

## 7. Hazards and housekeeping

- **No credential is on disk.** `eval/phase5/capture-session.mjs` makes a fresh one cheap, and a stale
  one is D15 — never reuse. Nothing here should ever type a credential.
- `probe/` and `*.tmp.mjs` are gitignored scratch. `probe/d9-adversarial.mjs` (the five-reverter
  attack) is worth keeping locally.
- **This session's 7 worktrees are cleaned up.** `wt/jira`, `wt/scm`, `wt/aifix`, `wt/port`,
  `wt/r15fix`, `wt/r15adp`, `wt/demo` were each verified merge-base-ancestor-of-main and clean, removed
  with `git worktree remove`, and their branches deleted with `git branch -d`. If you find worktrees or
  `ws/*` branches again, don't assume they're this batch — check merge-base before removing anything.
- **Do not trust a checked-in claim about an external tree's branch or SHA — check it fresh.** This
  section used to name a specific branch/commit the live-Apex tree at
  `/Users/Shared/sv-kubernetes/applications/apex` was left on; by the time of this rewrite that tree was
  already on a different, unrelated ticket branch, from work outside this bot's sessions entirely. Run
  `git status`/`git branch --show-current` there before the live-Apex loop below — the same "a number
  that moves is a defect in the instrument, never a law of the world" rule (§6) applies to a recorded
  branch name exactly as it applies to a test count.
- `packages/act-corpus/data/cases-patched/` is generated by the phase-4 harness on every run and is
  gitignored.

### Running the live-Apex loop

```bash
# 1. A fresh session — the state file expires and a stale one is D15.
OUT=/path/to/apex-state.json node eval/phase5/capture-session.mjs   # headed; waits for the redirect

# 2. Reproduce the defect on a SCRATCH branch, never on someone's feature branch.
cd /Users/Shared/sv-kubernetes/applications/apex
git status                                       # check what's actually there first — see above
git checkout -b wcag-verify-$(date +%s)          # tree must be clean first
#   …remove the skip link from containers/react/src/components/App/AppContent.tsx…
#   webpack recompiles in ~500-800ms; check `kubectl logs apex-react-<pod> --tail=3`

# 3. Run it.
APEX_STATE=/path/to/apex-state.json node eval/phase5/live-ticket.mjs

# 4. Restore. The run ends with the tree PATCHED by design — step 11 needs it.
git checkout -- containers/react/src/components/App/AppContent.tsx
git checkout <original-branch> && git branch -D <scratch>
```

The D9 / D10 / D11 / D15 narratives that used to live here are in **`DEFECTS.md`**, which is their
proper home — all closed, with evidence.
