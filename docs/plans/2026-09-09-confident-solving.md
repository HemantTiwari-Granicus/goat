# Plan — make the bot solve WCAG tickets confidently

**Written 2026-09-09. Revised the same day after an adversarial Fable 5.1 review** — the review's
verdict was "do not ship until revised", and its fourteen required changes are folded in below.
The two load-bearing corrections it forced are marked ★ where they land.

[roadmap.md](../roadmap.md) stays the only queue and [bottlenecks.md](../bottlenecks.md) stays the
live blocker list. This is a build plan, not a third queue: every item maps to a bottleneck row or
a defect id, and when an item lands it is ticked there, not here.

**Where it comes from.** A seven-agent read of the whole pipeline on 2026-09-09, plus an internet
scan and a git audit, then an adversarial Fable review of this plan. The analysis ran on expensive
models. Execution is tiered: the cheapest model that can close an item safely, with the tier on
every row. Evidence and full ranked tables are in
[docs/history/sessions/2026-09-09-pipeline-audit.md](../history/sessions/2026-09-09-pipeline-audit.md).

**The test every item passes** ([north-star.md](../north-star.md)): does it raise the share of
*submitted* fixes that pass QE first time, or the share of tickets that reach a submit-or-abstain
decision at all? The first is the verifier. The second is stage 1.

---

## Step 0 — commit the uncommitted work first (a global prerequisite, not part of any phase) ★

Nothing else in this plan can start until this is done, for three measured reasons:

1. **The worktree agents cannot read the plan.** This plan, the audit session report and
   `bottlenecks.md` are untracked. An agent in a fresh worktree cut from a committed ref does not
   see them.
2. **Phase 0 depends on uncommitted code.** `packages/cli/src/drive.ts` is 1624 lines in the
   working tree and 1489 at HEAD `2ca10bd`. P0-12's design ("render both streams in
   `case 'timeout'` from the same helper `nonzero-exit` uses") depends on the streams fix that
   exists only in the uncommitted tree. Every line number this plan cites is a working-tree
   number.
3. **Phase 1 depends on uncommitted code.** P1-7 and P1-8 build on `withReadinessSetup`, which
   lives in the uncommitted `commands.ts` and `assertion-spec/src/index.ts`; at HEAD they are not
   there.

The uncommitted set is the 2026-09-08 review fixes plus this session's new docs. The git audit
read it and it is coherent. **This is Shri's commit to authorize** — it bundles work this session
did not author (the checkpoint deletion and `run-drive.sh` edit under the MOS-1914 evidence
directory), so it is named here rather than done silently.

Also at step 0: merge `fix/stale-no-remote-claims` (docs-only, no code interaction), because it
leaves nine false "no remote" claims live in files that agents read — the B8 shape, where a cheap
agent trusts a stale sentence.

---

## The one thing to take away

**The verifier is the product, and it is leaking on the path the bot actually runs.** Two shapes,
counted honestly after the Fable review:

**Four false-PASS vectors reproduced by running the code, all on the `wcag drive` path.** A false
pass is when the oracle says the fix is good and the defect is still alive.

1. **Contrast (G7)** checks only some matching elements on a shadow-DOM component, then reports
   PASS. Measured: two elements matched, one at 15.9:1, the other unchecked at 1.14:1, PASS.
2. **DOM (G8)** accepts an empty `aria-label=""` as a present label. An empty label gives no name.
3. **The name/state reader** treats "the state is absent" and "the test asked for an empty state"
   as the same thing, so a vacuous assertion passes.
4. **Keyboard (G6)** decides on the first matching element only, in thirteen of its fourteen
   checks. On three stacked drawers it can report "Escape closed it" with two still open.

**One measured read-only-gate mutation, and one whole-path gap.**

5. **Rules (G1)** moves the mouse to the page corner. It declares itself read-only, so it runs
   first, and its change is visible to every gate after it. Measured as a DOM change, not yet as a
   PASS on a live defect. The same reset was once proved number-neutral, so treat it as a
   contamination risk to remove carefully, not a confirmed false pass.
6. **★ The drive path runs no regression check at all.** `eval/mosaic/lib.mjs:663` verifies each
   arm with `run: 'unpatched'` and a gate set that excludes G5, and `decideOutcome` compares only
   verdict strings. So a fix that resolves the target defect and breaks accessibility elsewhere on
   the page passes the oracle. The repo's own number is that ~30% of LLM patches introduce a new
   violation. This is the single largest verifier gap on the product path, and the plan missed it
   until the review.

**Not counted as false passes** (the Fable correction to the first draft): the G5 truncation
defect is off the drive path and its false-PASS half is unconfirmed; the Firefox/WebKit tab-walk
half is on a lane the repo already restricts to Chromium.

**Two false claims a human reads, not false passes:**

- **`wcag drive` prints "G8 clean — waiting for a human to authorize the PR" on every run**, and
  the review stage that "G8" names never runs on that path. The one live run already recorded it.
- **A seat timeout throws away a finished passing fix** and leaves the worktree unrunnable.

---

## How execution is tiered

- **haiku** — one file, one predicate or one string, and a test whose expected value flips.
- **sonnet** — one package, a new fixture or a bounded semantics change; needs a browser run or a
  small design read but not a policy call.
- **opus** — the change alters what the bot may *claim*, or spans the state machine.
- **human (Shri)** — it changes what the bot may claim about a ticket class ([north-star.md](../north-star.md)
  rule 3), which is not delegated.

**The cheap-model rule, paid for by B8.** A cheap agent writes correct code and imprecise claims
about it. Every haiku item ships failing-test-first, and every claim it writes — a number, a
comment — is re-derived from a command by a verification pass that is not itself cheap. The tier is
the code change, never the check.

**Isolation and merge.** Each item is its own git worktree so parallel agents never share a stack
(CLAUDE.md: never `git stash`). Nothing merges on green gates alone: each branch is adversarially
refuted by a different Claude model, labelled `intra-family`, before it goes to Shri. Nothing is
pushed or PR'd without Shri.

**★ One ordering rule inside Phase 0.** P0b-1 (`VERIFIER_VERSION`) lands **first**, before any
other gate change, because it moves the version on every later gate edit and the whole point is to
keep run-vs-run comparison valid across the phase. And the four items that touch `behavior.ts`
(P0a-4, P0a-5, and the two G6 hygiene rows) run **serially on one branch**, not four worktrees —
CLAUDE.md records two "purely additive" merges of one file that did not compile.

---

## Phase 0a — false passes on the drive path (nothing ships until these close)

Each row is baseline-FAIL-first: write a fixture the current gate wrongly passes, prove it passes,
fix, prove it fails. That is the confirm direction the loop depends on.

| id | gate | file:line | shape | tier | the test that closes it |
|---|---|---|---|---|---|
| P0a-1 ★ | drive oracle | `eval/mosaic/lib.mjs:663` + `cli/src/drive.ts` | no regression check; fix arm declared `unpatched` | opus | declare the fix arm `patched` and run a before/after page scan, or record an explicit waiver with a reason in evidence; a fix that resolves the target and adds a violation elsewhere must not reach PASS |
| P0a-2 | G7 contrast | `a11y-verify/src/gates/contrast.ts:166-176` | subset sampled on a compound shadow selector → PASS | sonnet | a `#scope .thing` fixture, one node at 15.9:1 and one shadow node at 1.14:1; gate must FAIL. Replace `deepAll` with `locator(sel).evaluateAll`, as G8 does |
| P0a-3 | G8 DOM | `a11y-verify/src/gates/dom.ts:176-181` | `aria-label=""` satisfies "present" | sonnet | a `<button aria-label="">` fixture must FAIL unless the spec asked for `''`; keep `alt=""` legal |
| P0a-4 | ax-node | `a11y-verify/src/ax/node.ts:264-267,197` | absent state == empty-string expectation | haiku | reject empty-string `state`/`value` in `AxExpectationSchema`; `state:{checked:''}` on a stateless checkbox must not PASS |
| P0a-5 | G6 keyboard | `a11y-verify/src/gates/behavior.ts:1901-1907` etc. | 13 scenarios decide on `.first()` | **human (policy) + sonnet** | Shri decides collapse-vs-refuse; then count the selector and apply it. Three-stacked-drawer fixture must not PASS on `escape-closes` |
| P0a-6 | G1 rules | `a11y-verify/src/gates/rules.ts:53` | a read-only gate mutates and runs first | opus | move the pointer reset into the substrate `open()`/`reset()`, before the partition; a top-left-`mouseover` fixture must be byte-identical after G1 **and** the four eval instruments must stay run-vs-run neutral (this reset was accepted once only on that proof) |

Serial-on-`behavior.ts` after P0a-5, same branch:

| id | gate | file:line | shape | tier | fix |
|---|---|---|---|---|---|
| P0a-7 | G6 | `behavior.ts:899-907` vs `1214-1217` | engine stall ends the walk "complete" → prefix pass | sonnet | install the `no-keyboard-trap` stall probe into `collectTabStops`; a stalled walk is truncated. **Note:** this lane is Chromium-only today, so the win is future-engine safety, not a live Chromium false pass |
| P0a-8 | G6 | `behavior.ts:145-151` | `tab-order-matches-dom` cannot fail on one stop | haiku | `if (walk.stops.length < 2) return undecided(...)` |
| P0a-9 | G6 | `behavior.ts:392-402` | `expanded-state-flips` PASSes with no `aria-controls` | human + haiku | add an optional `region` param; abstain when neither is present |

---

## Phase 0b — the instruments and the honest-claim defects

These do not each close a live false pass, but they are what keeps Phase 0a measurable and honest.
**P0b-1 lands first.**

| id | area | file:line | shape | tier | fix |
|---|---|---|---|---|---|
| P0b-1 ★ | verifier version | `a11y-verify/src/standard-gates.ts:53-72` | `VERIFIER_VERSION` hashes composition, not behaviour (B14) | sonnet | hash the built gate module bytes, discovered by walking `dist/` from `import.meta.url`, folded with the composition; fail closed on an empty walk; `removeComments:true` for this package; fold in `AT_VOCAB_VERSION`; test asserts the property, never a literal. **Lands before every other gate change** |
| P0b-2 | driver | `driver/src/driver.ts:411-428` + `drive.ts:1061` | "G8 clean" printed, and `status: awaiting-pr-authorization` set, when the review stage never ran | **sonnet** | add a distinct status (e.g. `stopped-after-evidence`) and say `G8 was NOT run` unless `#completed.has('review')`; failing-test-first. Not haiku — it is a typed status, the one `bottlenecks.md` quoted for MOS-1907 |
| P0b-3 | seat timeout | `cli/src/drive.ts:1538-1539`, `:756-758` | a timeout drops the seat's streams and every round write; the tree is left unrunnable | opus | persist the round files before the not-ok branch; render both streams in `case 'timeout'`; commit and gate the surviving tree; re-run the oracle on it once and escalate as an admitted gap. Full design in the session report §fix-seat timeout |
| P0b-4 | verdict | `a11y-verify/src/verdict.ts:172-191` | step 1 carries 2 of 5 kinds of evidence forward | haiku | one shared reason-builder for step 1 and step 2b |
| P0b-5 | verify() | `a11y-verify/src/index.ts:301` | `appliesTo()` is outside the isolation try | haiku | move it inside |
| P0b-6 | feedback | `a11y-verify/src/feedback.ts:108-118` | `inapplicable` scores as fixed, defeating the progress guard | haiku | count `inapplicable` alongside `inconclusive` |
| P0b-7 | G5 | `a11y-verify/src/gates/regression.ts:514` + `types.ts:96-101` | `unresolvedIncomplete` is always `[]`; a docblock claims it is a gate | sonnet | populate it in `toRegression`. **G5-only, off the drive path** — the rules gate already returns inconclusive for the asserted rule's incomplete (`rules.ts:153-166`), so this does not change a drive verdict until G5 is on the path (P0a-1) |
| P0b-8 | refute schema | `job-report/src/schema.ts:239-270` | `RefuteReport` has no family field and no "not run" state, so the `intra-family` label CLAUDE.md requires has nowhere to live | human | add a required family field and a `not-run` state, or state in writing that the label is prose-only until it exists |

**Deliberately not in the false-PASS list** (Fable corrections): G5 truncation (`regression.ts:218,203-209`)
is off the drive path — its confirmed half is a false-FAIL and its false-PASS half is unconfirmed;
it moves to Phase 2. G4 spec-error → FAIL (`aria-at.ts:65-82`) is a false-FAIL, human-gated,
in Phase 3.

---

## Phase 1 — stage-1 throughput

On the live supply, thirteen tickets were classified and two were driven; the rest abstained, most
because the catalogue cannot state the defect. Stage 1, not the fixer, is what stops tickets today.

### 1a. Make the classify fix actually work (B3 is not closed)

The fix on `fix/classify-required-params` narrowed B3 but did not close it: an accepted prediction
stores every param as a string, and Gate 0 refuses a string `count`. Verified on the branch —
`validate ok, compile REFUSED — count must be a number, got string`.

| id | area | file:line | tier | fix |
|---|---|---|---|---|
| P1-1 | classify→compile | `inference/src/validate.ts:337-393` | sonnet | validate each filled slot through Gate 0's `checkParamValue`, coercing a digits-only string to a number as `commands.ts:897` does; add the test that feeds an accepted `Prediction`'s params to `compileFromKey`. **Record `count` as a classifier *claim*, not a measured value** — B5 says counts are measured from the substrate, never inferred from prose, so this must be sequenced after P1-6 (the count-semantics decision) and the substrate-measured count of §1e |
| P1-2 | mosaic CLI | `eval/mosaic/compile-spec.mjs:41` | haiku | coerce digit `--param` values to numbers |
| P1-3 | Gate 0 refusal | `gate0/src/index.ts:288-299` | haiku | name every missing param at once, as the classify side already does |

### 1b. Classifier determinism — the harness only; the choice is Shri's (moved to Phase 3) ★

`claude -p` exposes no temperature or seed (confirmed: not passed anywhere in the code; the
platform declined the feature). B15 states plainly that picking the mitigation is Shri's, so the
plan builds the measurement, not the policy.

| id | area | tier | fix |
|---|---|---|---|
| P1-4 | classify provenance | `fix-agent/src/classify.ts:226` | haiku | record the resolved model id, not the binary name `claude`; every "same model, N runs" claim is unsupported until this lands |
| P1-5 | determinism measurement | `cli` + `fix-agent` | sonnet | run one ticket N times and write `sample-1..N.json` + `agreement.json`; **report the variance, do not act on it**. The design of a best-of-N *decision rule* (and whether to adopt it) is Phase 3, decision 8 |

**The cost number, re-derived (the plan's first draft gave three different figures).** From the 11
clean classify runs under `docs/history/evidence/2026-09-09-{determinism,batch}/`: mean **$0.1476**
per classify (min $0.0897, max $0.2781). So a hypothetical N=3 is **≈$0.44 total, ≈$0.30 marginal**
per ticket — about 14% of one fix-seat call ($2.12 measured on MOS-1907). The formula and file set
are stated so the number is checkable, not trusted.

### 1c. Compile refuses the undecidable at compile time, not at drive time (B20)

`pattern:dialog-focus-management` and `pattern:focus-moves-into-region-on-open` both target an
element absent until a click; the second is the key MOS-1939 was accepted on.

| id | area | file:line | tier | fix |
|---|---|---|---|---|
| P1-6 | Gate 0 | `gate0/src/patterns.ts` + `index.ts` | sonnet | add a non-optional `targetPresence: 'at-load' \| 'after-setup'`; refuse an `after-setup` key with neither an at-load target nor a setup that reaches the state; pin the eight `specId`s |
| P1-7 | one compiler | `mcp-server/src/operations.ts:317-380` | haiku | apply `withReadinessSetup` in `compileSpec` too, or fold it into `compileFromKey` so `wcag compile`, the MCP tool and the runner give one answer |
| P1-8 | readiness verb | `assertion-spec/src/schema.ts` | sonnet | add a `waitForContent` step (wait for children, not just visibility) and use it in `withReadinessSetup`; closes B21 for targets present at mount |

### 1d. The multi-property ticket must record what it does not cover (B4)

A ticket with seven acceptance criteria compiled to a key covering one, with `reason: null`. The
policy choice — abstain-if-any-uncovered, accept-with-a-declared-uncovered-list, or split-upstream
— is Shri's (Phase 3, decision 4). P1-9 builds whichever wins.

| id | area | tier | fix |
|---|---|---|---|
| P1-9 | prediction shape | `inference` + `ledger` + `scm-adapter` | opus | the chosen option, with a non-defaultable field; `validate.ts` refuses an accepted prediction that omits it; the PR renderer prints the uncovered list above the verification section |

### 1e. Stage-1 and stage-3 correctness the first draft dropped ★

The Fable review flagged that high-severity audit rows on the exact stages Phase 1 claims to fix
were missing. They are decidable, mechanical, and each fails closed today only by luck.

| id | package | file:line | shape | tier | fix |
|---|---|---|---|---|---|
| P1-10 | jira-adapter | `http-transport.ts:68` | a rejected query (200 with `errorMessages`) reads as an empty queue | sonnet | throw naming what came back; keep a real empty result valid |
| P1-11 | jira-adapter | `http-transport.ts:63-70` | no pagination; silent truncation at 50 — "the labeled queue is the boundary" becomes "the first fifty" | sonnet | set `maxResults`, read `total`, loop or refuse |
| P1-12 | project-profile | `story-index.ts:22-41` | a silent `catch` returns "no stories"; drive then abstains as if the ticket were unfixable | sonnet | `statSync` the root up front and throw; a mistyped root must not read as a story-less project |
| P1-13 | project-profile | `csf.ts:173-178` | `readStoryArgs` returns `{}` on 52 of 88 real stories, so no blanking probe is planned | sonnet | brace-depth scan instead of the lazy terminator |
| P1-14 | Gate 0 | `patterns.ts:84`, `gates/dom.ts:132-138`, `resolve.ts:408` vs `:453` | four positions on `count: 0` disagree; a zero count passes on an empty page | human + sonnet | make them agree; P1-1 depends on this |

---

## Phase 2 — honest reporting, accounting, and the codemod fast path

These do not change a verdict. They stop a run telling a human something the evidence does not
support, or a fast-path transform shipping a broken edit.

| id | area | file:line | shape | tier |
|---|---|---|---|---|
| P2-1 | codemod | `parse-guard.ts:71-74,106-107` | `diags ?? []` — a guard-that-cannot-fail returns ok on broken TSX | haiku |
| P2-2 | runner | `run.ts:1169,1533,1574` | `!== 'FAIL'` folds INCONCLUSIVE into "stale ticket" / "oracle defect" | opus |
| P2-3 | job-report | `verdict.ts:108-111` | one real gate plus N skipped → `needsJudgment: false` | opus |
| P2-4 | ledger | `stats.ts:57-68` | a missing store reports a confident `total: 0` | sonnet |
| P2-5 | codemod | `whitespace-guard.ts:159-179` | rewrites every EOL, invisible to `linesChanged` | sonnet |
| P2-6 | telemetry | `fix-agent/src/provider.ts:225,243` + `runner/src/telemetry.ts:352-365` | counter-keyed status launders an unavailable sample to `measured` | sonnet |
| P2-7 | PR renderer | `scm-adapter/src/render.ts:310-316`, `:81-103` | "proves the PASS was caused by this fix"; no `regression.measured` invariant | sonnet |
| P2-8 | siblings | `fix-agent/src/abstention.ts:68,111` + `drive.ts:814-820` | `siblings: NONE` and silence collapse; the gap sentence lies | sonnet |
| P2-9 | scope guard | `assertion-spec/src/schema.ts:362` + no drive call site | the write boundary matches every fixable sv-mosaic file and nothing enforces it on the drive path (B13) | human + sonnet |
| P2-10 | test-surface | `scripts/check-diff-hygiene.mjs` | a seat edit to a test/e2e file no plane runs is invisible (B11) | sonnet |
| P2-11 | seat packet | `cli/src/drive.ts:860` | `--add-dir` gives the seat the whole bot repo (B19) | opus |
| P2-12 | G5 truncation | `a11y-verify/src/gates/regression.ts:218,203-209` | axe truncation drops the scope marker and caps identity at 20 chars | sonnet |
| P2-13 | stale number | `cdp-ax-tree.ts:39`, `substrate/playwright.ts:11`, `docs/architecture.md:208`, `docs/plans/capabilities-plan.md` | `56 of 395`; the number is 78 (two source files, two docs) | haiku |

---

## Phase 3 — the decisions only Shri makes

Each changes what the bot may claim about a ticket class. Each carries what the research found.

1. **The announcement-shaped catalogue gap (B1).** Neither axe 4.13.0 nor IBM Equal Access 4.0.34
   has a rule for a computed name spoken twice; it is a reader-plane assertion, not a rules-plane
   one. Decide the class as one design question, not four tickets.
2. **The name-presence family is an enumeration (B1b).** Three tickets spent finding the same
   landmark hole. The mechanism to make the ninth key cost one line is in the session report;
   whether landmark naming enters the catalogue is the decision.
3. **A second rules engine for `<th>` without `scope`.** axe literally cannot see a bare `<th>`;
   IBM covers it (`table_headers_exists`, `table_scope_valid`), is actively maintained, and its
   `getDiffResults` baseline API is current. Closes the `act-d0f69e` gap. SC 4.1.3 has no engine
   coverage anywhere and stays an admitted gap under rule 5.
4. **The multi-property coverage policy (B4).** (a) abstain-if-any-uncovered, (b) accept with a
   non-defaultable uncovered list, (c) split upstream. The audit recommends (b); P1-9 builds the
   winner.
5. **`too-vague` versus `no-key` are different owners (B2).** Never summed into one number; whether
   the bot may write the reporter request back to Jira is a credential decision.
6. **VoiceOver utterance order (the `ordering` gate) is now closable.** ARIA-AT publishes verbatim
   VoiceOver strings; guidepup 0.33 added `capture()`. Needs a Mac with AppleScript control enabled
   by hand (a Sequoia regression blocks the programmatic path). Cheapest item in the calibration
   queue.
7. **The single-disk risk reads as retired but is not (B7).** `origin` last received a push
   2026-08-25 and local `main` is ahead; 37 internal Jira files are on a private `origin`. Whether
   to push, and who may read that repo, are Shri's.
8. **Classifier determinism mitigation (B15).** Measure it (P1-5), then choose: publish the
   variance as an error bar, adopt best-of-N voting, or leave single-sample. If best-of-N, the rule
   is unanimity — never accept when any sample abstained or disagreed — and the `unstable` status
   needs an owner. Cost re-derived above: ≈$0.30 marginal per ticket at N=3.
9. **The dialog key shape (B17/B18) and the mixed-priority spec (G4).** The per-assertion-setup
   design that lets `pattern:dialog-focus-management` reach PASS on a MUI modal is in the session
   report; its key half changes what the verifier asserts, so it is Shri's.

---

## Phase 4 — the unmerged backlog

No pair of the four fix branches conflicts (`git merge-tree`, all six pairs exit 0). Step 0 above
commits the uncommitted `main` work and merges the docs branch. The rest, in order:

1. `fix/classify-required-params` — only after P1-1, because as it stands it does not close B3. It
   inverts three recorded tests (B9); merging ratifies that reading, which is Shri's to confirm.
2. `fix/specid-and-rundir` (B12) — **rework before merge.** `d0dfbc1` is a no-op on its base, the
   second `specId` call site is unfixed, and the `runDir` fallback is dead code with the arguments
   backwards. Fix the constructor, delete the dead arm, add two tests that fail on the unfixed
   code, then merge.
3. `feat/functionality-plane` (B10) — **★ brought forward, not left last.** Given P0a-1, this is
   the only regression-shaped check that exists for the drive path, and rule 1 says that is the
   product. Fix D7 (cached failed baseline, haiku) and D10 (no group kill, sonnet) first; D11 (two
   arms, different dep trees) and D12 (a proven regression filed as an abstention) change what the
   plane may claim and are Shri's.

**Two fossils to clear:** `packages/watcher` is a `dist/`-only directory with zero files in git
that reads as a shipped package — delete it and add a `packages/*` shape rule. The stale
`56 of 395` is handled by P2-13.

---

## Sequencing, stated plainly

1. **Step 0 first** — commit the uncommitted work and merge the docs branch, or nothing else can
   read the plan or build on the code it cites.
2. **Phase 0b-1 (`VERIFIER_VERSION`) next**, before any other gate change, so run-vs-run stays
   valid across the phase.
3. **Then the rest of Phase 0** — the verifier is the product and it is leaking on the drive path.
   P0a-1 (the missing regression check) and P0a-2..5 (the four false passes) are the priority;
   `behavior.ts` items run serially on one branch.
4. **Phase 1a and 1e together** — the real B3 fix and the stage-1 correctness rows — because until
   they land, "1 in 6" is not a measurement and the queue boundary is "the first fifty".
5. **Phase 2 rides alongside**, independent files, mostly haiku and sonnet.
6. **Phase 3 is Shri's, in parallel**, and none of it blocks Phase 0.
7. **Phase 4 last**, except the functionality plane, which comes forward because it is the drive
   path's only regression check.

**What this does not promise.** Closing Phase 0 stops the oracle passing a live defect; it does not
raise coverage, which is Phase 3 and gated on Shri. The ledger denominator stays zero until a fix
is pushed and QE'd, which this plan does not decide.
