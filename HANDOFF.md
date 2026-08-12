# Handoff — 2026-08-13

The current entry point. `ROADMAP.md` is stale below its first section; `NEXT.md` was superseded long ago.

---

## Where things are

**Branch `integrate-defects`** (15 commits ahead of `phase3-5-spine`, which is 2 ahead of `main`).
Nothing is merged to `main` yet — that is a decision waiting for you.

```bash
pnpm install && pnpm build && pnpm test          # 863 tests, ~3 min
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

## The verification round (round 12) landed — `92c20bb`, `fa4b866`, `972367a`

Adversarial pass over the merged tree. **Verified by execution, then fixed seven things**, three of which
nobody had listed:

- **D11's real cause, named.** The `<meta refresh>` contamination has **one** source: case `cbf6409b0d`
  (`bc659a`) is `content="0; URL="` — delay zero, empty URL, which per HTML targets *the document's own
  address*. An infinite self-refresh that re-arms on every load, so the `about:blank` disarm was
  **defeated, not absent**, and six workers sharing one page let the loop hit *later* cases — 4 of the 9
  casualties were `b4f0c3` viewport fixtures containing no refresh at all. Fixed with a browser context
  per case plus a route refusing unrequested main-frame navigation. **0 errors over five consecutive
  runs**, all 319 verdicts byte-identical to the pristine pre-fix run.
- **D11's arithmetic.** An `ERROR` left the numerator but stayed in the denominator, so a harness fault
  read as an oracle miss (`88/106`; the truth was `89/103`) and the false-PASS denominator stayed open
  over cases nobody measured. Unscoreable cases are now excluded from every bucket **and named**.
- **`evaluateExpectation` discarded definite failures in 2 of its 3 early returns** — a wrong role plus an
  unobservable state reported INCONCLUSIVE while holding real evidence. One branch had the guard, two did
  not.
- **The substrate ran one browser and mislabelled every later session.** `#browser ??= launch(engine)`
  while `engine`/`supportsCdp` followed the *requested* engine — so open-chromium-then-firefox returns a
  session claiming `firefox`/`supportsCdp:false` while running on Chromium. **Every cross-engine
  conclusion in `CLAUDE.md` is measured through that field.**
- **`ApplyOutcome.written` was optional and read by nothing** — D6 with a success flag on it. Now required
  and checked non-empty.
- **G3 now reads every matching container** (D4's deferred decision, taken: conjunctive like every sibling).
- **Seam 1 closed** — the duplicate piercing resolver in `cdp-ax-tree.ts` is deleted.

**Checked and explicitly clean**, each by an executed check: D5's honesty claim (46 CDP-required
assertions, **0** the snapshot could ever pass) · the G2b/`mergeOutcomes` collision (not constructible —
`AssertionSpecSchema` rejects two assertions sharing an id) · gate order under a hostile input order ·
D3's premise (read-only gates leave `outerHTML`, `activeElement` and scroll byte-identical) · the `kind`
divergence · D8's slot rename · and `ignoreHTTPSErrors` now has a real end-to-end test.

---

## What is open, in priority order

Full detail and evidence for each is in **`DEFECTS.md`**. Short form:

### 1. D11's reproducibility half — the ONE thing still open in the oracle
The error half is closed (0 unscoreable, 5 consecutive runs). What remains: **`correctly FAILed` is 91
*or* 92**, because case `80af7b`/`de433a9bc0…` is
`<button onblur="setTimeout(() => this.focus(), 10)">` — its trap is a 10 ms self-refocus racing the
tab-press loop, so the walk either observes a cycle (FAIL) or exhausts its budget (INCONCLUSIVE).

**It flips on the pre-fix script too** (old runs: 92, 92, 92, 91), so it is neither new nor the
`<meta refresh>` class. Making it deterministic means changing the gate's timing semantics — i.e.
relaxing the oracle — so it was deliberately not done. The report now prints the *members* of the
abstained bucket so two runs are diffable and the moving case is named rather than inferred.

**Action: restate `CALIBRATION.md`'s `92/106` as `91–92/106, 0 unscoreable`, naming that case.** The
safety gate never moved: **0/106 false-PASS across all 12 runs**.

### 2. D9 — the vacuity guard cannot run on a live single substrate
**Proven, not theoretical.** The bot fixed DMSMVR-4196 on live Apex, step 9 verified PASS with real
evidence, and step 10 returned `VACUOUS-PASS` — because the source is hostPath-mounted and hot-reloads, so
patching the app destroys the baseline the guard re-checks. **There is only one Apex.** Without a vacuity
guard a PASS is not evidence, so **a live single-instance substrate can never produce a PR.** Needs a
decision: a second deployment, revert-and-recheck, or a staged copy. This blocks unattended Phase 5.

### 3. D10 — host configs use relative paths
`.mcp.json` / `.cursor/mcp.json` resolve only when the editor's workspace root is this repo. Using the bot
*on* Apex needs a global entry with an absolute path. JSON is in `DEMO.md`.

### 4. Reach, not correctness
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

## Docs that still need updating (round 12's findings are not in them yet)

`CLAUDE.md` and `DEFECTS.md` were deliberately not edited by the agents. The entries to add are in the
round-12 report; the load-bearing ones:

- The `<meta refresh>` source is `cbf6409b0d`, and one browser context per case is the fix — *a refresh
  timer belongs to a document, and a document to a page*.
- **A case that errors must leave the denominator, not the numerator.**
- **An early `return` that abstains must carry the mismatches already collected** — three such returns in
  `evaluateExpectation`, one guarded.
- **A cached browser is not a cached engine.**
- **A writer that reports success must say what it wrote.**
- `CALIBRATION.md`: `92/106` → `91–92/106, 0 unscoreable`, naming `de433a9bc0…`.
