# Handoff — 2026-08-13

The current entry point. `ROADMAP.md` is stale below its first section; `NEXT.md` was superseded long ago.

---

## Where things are

**Branch `integrate-defects`** (15 commits ahead of `phase3-5-spine`, which is 2 ahead of `main`).
Nothing is merged to `main` yet — that is a decision waiting for you.

```bash
pnpm install && pnpm build && pnpm test          # 869 tests, ~3 min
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

- **D11's contamination, fixed structurally** — a browser context per case plus a route refusing
  unrequested main-frame navigation. **0 errors over eight consecutive runs**, all 319 verdicts
  byte-identical to the pristine pre-fix run. The `about:blank` disarm was **defeated, not absent**: six
  workers sharing one page let a refresh outlive its own case, and 4 of the 9 casualties were `b4f0c3`
  viewport fixtures containing no refresh at all.
  ⚠️ **The cause this round recorded — `cbf6409b0d` carrying an empty-URL self-refresh — is wrong.**
  See §1b: measured in a browser, it navigates once, off-origin, and the fixtures that actually outlive
  their case are the two 30-second ones. The fix stands; the explanation did not.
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

### 1. D11's reproducibility half — bounded, named, and now documented ✅
The error half is closed (0 unscoreable, now **8** consecutive runs, first two byte-identical). What
remains: **`correctly FAILed` is 91 *or* 92**, because case `80af7b`/`de433a9bc0…` is
`<button onblur="setTimeout(() => this.focus(), 10)">` — its trap is a 10 ms self-refocus racing the
tab-press loop, so the walk either observes a cycle (FAIL) or exhausts its budget (INCONCLUSIVE).

**Measured independently: 91 six times, 92 twice over 8 runs**, and the flip is exactly that case — so
the claim is now a measurement rather than an assertion. It flips on the pre-fix script too (92, 92, 92,
91), so it is neither new nor the `<meta refresh>` class. Making it deterministic means changing the
gate's timing semantics — relaxing the oracle — so it was deliberately not done.

**Done:** `CALIBRATION.md` now states `91–92/106, 0 unscoreable` and names the case. The safety gate
never moved: **0/106 false-PASS on every run.**

### 1b. Round 12's stated CAUSE for D11 was wrong — corrected ⚠️
The fix is sound and the measurement holds; the *explanation* was not. Round 12 recorded that
`cbf6409b0d` carries `content="0; URL="` — an empty URL meaning the document's own address, reloading
forever. **The file reads `content="0; URL='https://github.com'"` and it navigates once, off-origin, at
5 ms. No fixture in the corpus has an empty URL, and none self-refreshes.**

Measured in a browser over all 27 meta-refresh fixtures (`scripts/probe-meta-refresh.mjs`): only **6 navigate at
all, every one off-origin — the corpus contains zero same-origin refreshes.** The two that can outlive
their own case are `0c9b0abdee64` and `bcf969320f87`, both `content="30; URL='https://w3.org'"`, firing
at exactly 30 s ≈ 6 cases later. Run 7's stated culprits (`+5;`, `-00.12 foo`, `72000;`) navigate never,
never, and in 20 hours respectively.

**Three rounds each explained this class by reading markup, and all three were wrong, while all three
fixes were sound.** The rule is now in `CLAUDE.md`: *markup declares; only the browser acts.*
`calibrate-full.mjs`'s own header comment has been corrected to the measured mechanism.

### 2. D9 — the vacuity guard on a live single substrate ✅ CLOSED
**Decision taken 2026-08-13: revert-and-recheck**, over a second deployment and a staged copy.

Step 10 gains an injected `deps.revertPatch`. When the guard does not see the defect *and*
`patchedUrl === baselineUrl`, the runner reverts the patch, re-runs the spec — which must FAIL — and
re-applies before step 11. Same evidence a second deployment would give, for two extra writes.

**Read the design note in `DEFECTS.md` before changing this.** The first cut added a
`VACUITY-UNCHECKABLE` kind for "one substrate, no reverter" and the repo's own tests caught it: *"the
fixer wrote into the baseline"* and *"this app has one instance"* are the **same observation**, so a
missing-capability error would have softened a real oracle defect into "inject a dependency". The kind
stays `VACUOUS-PASS`; the reverter is what turns the guess into a measurement.

6 tests, **all six red on `4615a1d`**. Every branch states where it left the substrate — this writes to a
live tree. **Left open deliberately:** with no reverter the run still refuses. It never guesses.

**Not yet wired:** nothing supplies a `revertPatch` yet — `packages/codemod` owns the applier, so the
reverter belongs beside it, and the live-Apex harness in `eval/phase5` is where it would first be used.

### 3. D10 — host configs use relative paths — repo side done, one step left
`node packages/mcp-server/scripts/print-host-config.mjs` now emits the global entry with the absolute
path **derived from the checkout's own location**, so it cannot go stale the way DEMO.md's hand-typed
path could. It refuses if `dist/server.js` has not been built.

**Left to do, and it is yours to approve:** merging that entry into `~/.cursor/mcp.json` — which already
exists with other servers in it — and/or `~/.claude.json`. That is a change to your global editor
config outside this repo, so it was not made unasked.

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

## Docs — done (2026-08-13)

Round 12's findings are now in the files, with its one wrong claim corrected rather than copied:

- `CLAUDE.md` — five new rules in *Traps*: **markup declares, only the browser acts** · an errored case
  must leave the denominator, not just the numerator · run calibration twice and diff the **runs** ·
  an early `return` that abstains must carry the mismatches already collected · a cached browser is not
  a cached engine · a writer that reports success must say what it wrote. The old *same-origin*
  `<meta refresh>` bullet is corrected — there are no same-origin refreshes in the corpus.
- `DEFECTS.md` — status block up front; D1–D8 annotated CLOSED; the six seams tabulated with outcomes;
  D11 split into its closed arithmetic half and its open residual; **D12–D14** recorded (the three
  defects round 12 found that nobody had listed).
- `CALIBRATION.md` — headline restated as `91–92/106`; run-12 section with the measured navigation
  table; run 7's mechanism paragraph corrected in place; run history extended to 12.
- `DEMO.md` — the hand-typed absolute path replaced by the generator.
- `calibrate-full.mjs` — header comment corrected to the measured mechanism.
