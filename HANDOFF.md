# Handoff — 2026-08-13

The current entry point. `ROADMAP.md` is stale below its first section; `NEXT.md` was superseded long ago.

---

## Where things are

**Branch `integrate-defects`** (15 commits ahead of `phase3-5-spine`, which is 2 ahead of `main`).
Nothing is merged to `main` yet — that is a decision waiting for you.

```bash
pnpm install && pnpm build && pnpm test          # 840 tests, ~3 min
node eval/phase2/run.mjs                         # 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
node eval/phase5/run.mjs                         # 7 PR-READY / 3 escalated / 0 false PASSes
cd packages/a11y-verify && node scripts/calibrate-full.mjs   # false-PASS 0.00% over 106
```

| Package | What it is |
|---|---|
| `assertion-spec` · `aria-at-data` · `act-corpus` | the IR, the ARIA-AT corpus, the ACT corpus |
| `a11y-verify` | the oracle — G1, G2a, G2b, G3, G4, G5, G6, G7, G8 |
| `gate0` | `compileFromKey` — 23 `act:` + 7 `pattern:` templates |
| `inference` | prose → key. 33-key namespace incl. 3 `abstain:` keys. No LLM SDK, no credential |
| `codemod` | 6 file-based transforms; a patch is data, only the runner writes |
| `runner` | `runTicket` — PHASE5 §0's twelve steps, one escalation variant per cause |
| `mcp-server` · `cli` | the shipping form: 5 MCP tools, host-as-classifier; `wcag` on the CLI |

**Read in this order:** `CLAUDE.md` (fully — every line was paid for by a measured defect) ·
`DEFECTS.md` (what is open, with evidence) · `PHASE3.md` (inference + why 10 tickets can't support a
precision rate) · `PHASE5.md` (the spine + the live-Apex run) · `DEMO.md` (how to run it).

---

## FIRST: recover the verification agent's result

**A verification agent was running when the previous session ended and its report was never read.** It was
an adversarial pass over the merged tree — attacking all six defect fixes independently, the merge seams,
and D11. It commits its own work, so **check for commits or uncommitted changes on `integrate-defects`
before doing anything else**:

```bash
git log --oneline phase3-5-spine..HEAD
git status --short
```

If its work is there, read the diff and re-run the four commands above. If not, re-run it from the brief
in this file's §"What it was attacking".

---

## What is open, in priority order

Full detail and evidence for each is in **`DEFECTS.md`**. Short form:

### 1. D11 — calibration is not reproducible (do this first)
Two consecutive runs on identical code: `errors` 10 then 5, `correctly FAILed` 88 then 91, against a
canonical 92/0. The **gate is stable** (false-PASS 0/106) but `88/106` is the exact figure `CLAUDE.md`
records from the `<meta refresh>` contamination that `about:blank` was supposed to have fixed.

It matters more than a flaky number: CLAUDE.md warns that unscoreable cases **leave the false-PASS
denominator silently**, which is the shape of the defect that corrupted calibration run 4. An errored case
must never silently reduce a scored bucket. If it cannot be made deterministic, the report must name the
errored set instead of hiding it in a count.

### 2. The merge seams — six fixes merged with zero conflicts, interactions unverified
- `gates/cdp-ax-tree.ts` still holds a **private duplicate** of the piercing resolver that D1 extracted
  into `ax/resolve.ts`. Two copies that can drift.
- **G2b returns gate-level `status: 'pass'` when every assertion is `inconclusive`.** Safe only because
  `computeVerdict` step 4 catches it — *unless* another gate reports `pass` for the same assertion id,
  because `mergeOutcomes` prefers a pass over an abstention.
- `ApplyOutcome.written?` is optional — an applier returning `{ok: true}` having written nothing is
  indistinguishable from one that wrote. Same family as D6, one layer down.
- `ignoreHTTPSErrors` has no end-to-end test.
- **G3 still reads only the first matching container.** D4's author left it deliberately, wanting one
  decision across G3 and G4 rather than two divergent ones. Decide it.

### 3. D9 — the vacuity guard cannot run on a live single substrate
**Proven, not theoretical.** The bot fixed DMSMVR-4196 on live Apex, step 9 verified PASS with real
evidence, and step 10 returned `VACUOUS-PASS` — because the source is hostPath-mounted and hot-reloads, so
patching the app destroys the baseline the guard re-checks. **There is only one Apex.** Without a vacuity
guard a PASS is not evidence, so **a live single-instance substrate can never produce a PR.** Needs a
decision: a second deployment, revert-and-recheck, or a staged copy. This blocks unattended Phase 5.

### 4. D10 — host configs use relative paths
`.mcp.json` / `.cursor/mcp.json` resolve only when the editor's workspace root is this repo. Using the bot
*on* Apex needs a global entry with an absolute path. JSON is in `DEMO.md`.

### 5. Reach, not correctness
6 transforms of the 35-rule backlog · no Jira adapter · no PR adapter · the one live defect found belongs
to **sv-mosaic**, which is not checked out · Phase 3 is k=1 with no variance estimate.

---

## Rules this session paid for

- **Every defect fixed this round was a fail-open default** — `.catch(() => -1)`, `mutatesPage?`,
  `applyPatch?`, `min(1)` accepting `' '`, a silent instrument downgrade. That is the fourth, fifth and
  sixth field to default to the wrong side after `expectedAssertionIds: []` and `EMPTY_REGRESSION`.
  **Treat "optional with a safe-looking default" as a defect smell in this codebase.**
- **Worktrees share one `git stash` stack.** Three parallel agents collided on it; one agent's `pop` took
  another's source files and a third's work was orphaned. For before/after use
  `git checkout <base-sha> -- <path>` and `git checkout HEAD -- <path>`. Never `git stash`.
- **`eval/phase5/results.json` and `derived/calibration-full.json` churn on every run** — phase-5
  `specId`s hash the `harnessUrl` (worktree path) and calibration ids hash a random port. ~478 lines of
  hash noise that reads like a moved number. Keep both out of commits.
- **Calibration cannot see G4** — `calibrate-full.mjs` never instantiates it. Green calibration after a G4
  change means "not measured", not "no regression".
- **Run calibration twice before trusting it.** D11 existed for the whole project and was invisible because
  every run was compared to a recorded number rather than to another run.

---

## What the verification agent was attacking

If you need to re-run it: an adversarial pass over `integrate-defects`, with the prime directive **never
report something fixed unless you executed a check that would have failed otherwise**. Three parts —
(1) attack each of D1–D8 with an *independent* case rather than re-running the author's own test;
(2) the five merge seams listed above; (3) diagnose D11. Fix what it can with a fail-before/pass-after
regression test demonstrated by executing both builds, commit, and state "checked, clean" only where a
check actually ran.
