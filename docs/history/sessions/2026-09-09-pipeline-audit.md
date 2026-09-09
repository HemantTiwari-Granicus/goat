# Session — full pipeline audit, seven agents, 2026-09-09

Read-only audit of the whole bot on 2026-09-09, plus an internet scan and a git audit. No code
changed in the audit itself. The build was green on entry: `pnpm build` FULL TURBO, `pnpm test`
47/47 tasks, both doc gates green. The plan built from this is
[docs/plans/2026-09-09-confident-solving.md](../../plans/2026-09-09-confident-solving.md); this
report holds the evidence the plan points at.

Every finding marked below was reproduced by running the built package, except those labelled
**unconfirmed**, which were read end to end but not executed.

## The headline

**Corrected after the Fable 5.1 review of the plan.** The honest count on the `wcag drive` path is
**four false-PASS vectors reproduced by running the code** — G7 contrast subset sampling, G8 blank
`aria-label`, the ax-node absent-vs-empty conflation, and G6 deciding on `.first()` — plus **one
measured read-only-gate mutation** (G1's `mouse.move`, measured as a DOM change, not yet as a PASS
on a live defect) and **one whole-path gap the first draft missed: the drive path runs no
regression check at all**. Two more are false claims a human reads, not false passes ("G8 clean"
on every run; a timeout discarding a passing fix).

The first draft said "six measured false-PASS vectors". Two of those six do not qualify on the
product path: the G5 truncation defect is off the drive path and its false-PASS half is
unconfirmed, and the Firefox/WebKit tab-walk half is on a lane the repo restricts to Chromium.
Both are kept in the ranked tables below, labelled, because they are real on the `wcag run` path or
as future-engine risks.

**★ The largest gap, added after the review.** `eval/mosaic/lib.mjs:663` verifies each arm with
`run: 'unpatched'` and `createStandardGates`, which excludes G5, and `decideOutcome` compares only
verdict strings. So on every `wcag drive` run the regression check never runs and the fix arm is
declared as if no patch preceded it. A fix that resolves the target and breaks accessibility
elsewhere passes the oracle. This is P0a-1 in the plan, and it makes `feat/functionality-plane`
the only regression-shaped check that exists for the drive path.

Under CLAUDE.md rule 4 each false pass is a stop-the-line risk. They are Phase 0 of the plan and
outrank all coverage and throughput work.

---

## Read-only gates — ranked

| # | gate | file:line | shape | severity | tier | one-line fix |
|---|---|---|---|---|---|---|
| 1 | G7 | `gates/contrast.ts:166-176` | second traversal restates the locator; no count guard | false-PASS (measured: 2 matched, 1 sampled, PASS) | sonnet | replace `deepAll` with `locator(sel).evaluateAll`, as G8 does |
| 2 | G1 | `gates/rules.ts:53` | read-only gate mutates and runs first | false-PASS (measured DOM change) | opus/human | move the pointer reset into the substrate/`reset()`, before the partition |
| 3 | G8 | `gates/dom.ts:176-181` | blank value satisfies "present" | false-PASS (measured on `aria-label=""` and `"   "`) | sonnet/human | report a blank value as a distinct failure unless the spec asked for `''` |
| 4 | G2a/G2b | `ax/node.ts:264-267,197` | `String(got ?? '')` conflates absent with `''` | false-PASS (measured) | haiku | reject empty-string `state`/`value` in the schema |
| 5 | shared | `types.ts:96-101` vs `gates/regression.ts:514` | check that cannot fail; docblock claims a guarantee | false-PASS (contrast incompletes ship green) | sonnet | populate `unresolvedIncomplete` from `scanWithAxe`'s `incomplete` |
| 6 | G4 | `gates/aria-at.ts:65-82` | spec error → FAIL; `isValidBaseline` says reproduced | wrong-diagnosis / false-FAIL (measured) | human decides, haiku implements | cross-check `pattern`/`assertionId` in `AssertionSpecSchema.superRefine` |
| 7 | shared | `feedback.ts:108-118` | `inapplicable` scores as fixed; defeats the progress guard | wrong-diagnosis (measured) | haiku | count `inapplicable` alongside `inconclusive` |
| 8 | G2a | `ax/node.ts:43-51` | hand-kept model of Playwright, unpinned | latent false-FAIL | sonnet | fixture test pinning the rendered state keys against the constant |
| 9 | G2b | `gates/cdp-ax-tree.ts:339-341` | ignored node read as ordinary | unconfirmed false-PASS; confirmed unhandled flag | sonnet | treat `ignored:true` as not-in-tree |
| 10 | G2b | `gates/cdp-ax-tree.ts:332`, `ax/read.ts:263` | `find(!ignored)` can retarget | latent (1 node in 4/4 probes) | haiku | refuse when `nodes.length !== 1` |
| 11 | G4 | `gates/aria-at.ts:98-105` + `verdict.ts:294-308` | key reaches FAIL, never PASS (B17) | false-FAIL; pinned as intended | human | decide whether Gate 0 refuses mixed-priority specs |
| 12 | shared | `feedback.ts:25` | headline contradicts the reasons below it | wrong-diagnosis | haiku | qualify the headline when a surviving failure is present |
| 13 | G2a | `ax/node.ts:192-195` | expected and actual print identically on a FAIL | wrong-diagnosis (measured) | haiku | render `undefined` as `(absent)` |
| 14 | G8 | `gates/dom.ts:161-169` | early return drops the other category | cosmetic | haiku | collect both, return once |
| 15-16 | G2b, substrate | `cdp-ax-tree.ts:39`, `substrate/playwright.ts:11` | stale `56 of 395`; the number is 78 | cosmetic | haiku | update to 78 (19.7%) |
| 17 | G7 | `gates/contrast.ts:199-202` | `if` with an empty body | cosmetic | haiku | delete the branch, keep the comment |
| 18 | G7 | design | undeterminable classes never PASS (B20/B17) | false-FAIL by construction | human | refuse at compile time |
| 19 | all | design | single read of a settling page (B21) | wrong-diagnosis | human | a "wait for content" verb |
| 20 | all | `rules.ts:189` et al. | gate `status:'pass'` when nothing decided | cosmetic | haiku | derive `'pass'` only from a real pass |

### B14 — what to hash so an in-place gate change moves the version

`dist/` is a flat 1:1 `tsc` emit; `import.meta.url` in `dist/standard-gates.js` resolves to it at
runtime. Hash the emitted module bytes discovered by **walking** the directory (never an explicit
list — a forgotten file is the "safe-looking default" one level up), folded with the composition.
Measured on a copy of real `dist/`: baseline `oracle-4527baaa4320`; after one in-place logic edit
in `gates/contrast.js`, `oracle-c6747747a1db`; restored, identical to baseline. Trade-offs:
comment edits move the version unless `removeComments:true` is set; `src` and `dist` hash
differently, so the test asserts the *property* (edit a gate, version moved), never a literal;
fail closed on an empty walk; fold in `AT_VOCAB_VERSION`.

---

## Mutating gates — ranked

| # | gate | file:line | shape | severity | tier | one-line fix |
|---|---|---|---|---|---|---|
| 1 | G6 | `behavior.ts:81-89` | early exit drops collected evidence | wrong-diagnosis + evidence loss | sonnet | try/catch per assertion; push `undecided` |
| 2 | G6 | `behavior.ts:1901-1907,1861,1886,353` | multi-match decided from `.first()` | false-PASS | opus/human + sonnet | count first; collapse per node or refuse `>1` |
| 3 | G6 | `behavior.ts:82+242+283+313` | can FAIL, never PASS (B17) | key cannot certify a fix | human | per-assertion `setup`; see below |
| 4 | G5 | `regression.ts:218` | truncated evidence read as an answer | false-FAIL | sonnet | if `html` ends `...>`, refuse to infer `inTargetScope:false` |
| 5 | G5 | `regression.ts:203-209` + `identity.ts:32` | 20-char attr truncation collapses identities | false-PASS (unconfirmed) | sonnet | same guard degrades to rule-level |
| 6 | G6 | `behavior.ts:899-907` vs `1214-1217` | engine stall ends the walk "complete" | false-PASS, cross-engine | sonnet | install the tab probe in `collectTabStops` |
| 7 | G6 | `behavior.ts:145-151` | check that cannot fail on one stop | false-PASS | haiku | `if (walk.stops.length < 2) return undecided` |
| 8 | G6 | `behavior.ts:392-402` | reassuring default: no `aria-controls` → PASS | false-PASS | human + haiku | add a `region` param; abstain otherwise |
| 9 | G3 | `simulator.ts:314-448` | a setup throw discards prior outcomes | wrong-diagnosis + evidence loss | sonnet | catch per assertion; keep `ensureLoaded`'s throw |
| 10 | G6 | `behavior.ts:1357-1365` | non-piercing probe, root excluded | false-INCONCLUSIVE | haiku | use `PIERCE_HELPERS` + `[root, ...collect(root)]` |
| 11 | G6 | `behavior.ts:1621-1629,1588-1618` | non-piercing helpers + selector heuristic | wrong-diagnosis; false-FAIL (unconfirmed) | sonnet | pierce both; establish focusability by attempting focus |
| 12 | G6 | `behavior.ts:1868` | `.catch(() => true)` means "dismissed" | false-PASS (narrow) | haiku | `.catch(() => undefined)`; keep polling |
| 13 | verify | `index.ts:301` | unisolated call in an isolated loop | wrong-diagnosis / no result | haiku | move `appliesTo` inside the try |
| 14 | verdict | `verdict.ts:172-191` | carries 2 of 5 kinds of evidence | wrong-diagnosis | haiku | share one reason-builder |
| 15 | G6 | `behavior.ts:1771-1784` | non-piercing blur corrupts the walk | false-PASS (unconfirmed) | sonnet | use `__deepActive()` |
| 16 | setup | `schema.ts:45-52` | no "wait for content" verb (B21) | false-INCONCLUSIVE | sonnet | add `waitForContent` |
| 17 | Gate 0 | `index.ts:87` + `patterns.ts:231` | readiness waits on an absent element (B20) | false-INCONCLUSIVE, blamed on the page | human (key) | `targetParam:'invoker'` + per-assertion setup |
| 18-22 | G6/verdict/eval | various | wrong-diagnosis and cosmetic (see plan) | — | haiku | see the plan's Phase 0/2 rows |

### B21 — the `waitForContent` setup verb

Add a `{do:'waitForContent', selector, contains?}` step to `SetupStepSchema`, no `.default()`
(a zod default rewrites the object while `specId` is a hash taken before it). Semantics: wait for
visibility, then poll at frame granularity until `childElementCount > 0` (or `contains` matches)
on two consecutive samples. On timeout it must distinguish "never visible", "visible but empty"
(name the observed count) and "populated but `contains` never matched", and throw a typed
`SetupStepError` so a gate can catch it per-assertion rather than losing every other outcome.
`withReadinessSetup` swaps its `waitFor` for `waitForContent`.

### B17/B18 — why the dialog key cannot PASS on a MUI modal, and the fix

`pattern:dialog-focus-management` builds three assertions that need mutually exclusive states off
one shared setup: `trap` and `esc` need the dialog open, `restore` needs it closed and clicks the
invoker to open it — but on a MUI modal the backdrop intercepts the invoker click
(`subtree intercepts pointer events`), so `restore` times out. Either setup state leaves one
assertion undecided, and any undecided assertion blocks PASS. FAIL is reachable; PASS is not.
Fix is a schema change (optional per-assertion `setup` on the `behavior` variant, mirroring the
`announcement` variant's `steps`), a five-line gate change (`applySetup` after each reset, in the
try/catch item 1 needs anyway), and a key change (`targetParam:'invoker'`, each open-state
assertion opens the dialog itself). Moving the target off the post-click element also closes B20
for this key. The key half is Shri's; the schema and gate halves are ordinary engineering.

---

## Gate 0, catalogue, classifier — ranked

Catalogue map, counted by executing `dist/catalogue.js`: 34 entries (23 `act:`, 8 `pattern:`,
3 `abstain:`). By shape: absence 11, behaviour 9, structure 6, excess/prohibition 4, contrast 1.
**Exactly one key is announcement-shaped.** The session report's SC counts are confirmed. Zero
keys for SC 3.3.x and 4.1.3.

| # | area | file:line | shape | sev | tier | one-line fix |
|---|---|---|---|---|---|---|
| 1 | classify→compile | `inference/src/validate.ts:337-393` | accepted prediction stores `count` as a string; Gate 0 refuses it — **B3 not closed** | high | sonnet | validate filled slots through Gate 0's `checkParamValue`, coerce digit strings |
| 2 | classify evidence | `fix-agent/src/classify.ts:226` | records the binary name, not the model id | high | haiku | record the resolved model id from `modelUsage` keys |
| 3 | Gate 0 | `gate0/src/patterns.ts:170-174` | B20, and the MOS-1939 key is one of them | high | sonnet | add non-optional `targetPresence`; refuse `after-setup` with no setup |
| 4 | MCP compile | `mcp-server/src/operations.ts:317-380` | second compiler, no `withReadinessSetup` | high | haiku | apply it there too, or fold into `compileFromKey` |
| 5 | prompt | `inference/src/prompt.ts:237-239` | the ticket fence is escapable by a line reading `TICKET` | med | sonnet | refuse a ticket carrying the closing marker |
| 6 | mosaic CLI | `eval/mosaic/compile-spec.mjs:41` | `count` uncompilable through the harness | med | haiku | coerce digit `--param` values |
| 7 | tests | `inference/test/catalogue.test.ts:275-280` | parity asserted against a copy of itself | med | haiku | import and iterate `KNOWN_ENGINE_GAPS` |
| 8 | count semantics | `patterns.ts:84`, `gates/dom.ts:132-138`, `resolve.ts:408` vs `:453` | four positions on `count:0`, three disagree | med | human + sonnet | make them agree |
| 9 | Gate 0 refusals | `gate0/src/index.ts:288-299` | names one missing param, not all | med-low | haiku | collect and refuse once |
| 10 | validator | `validate.ts:348,362` | two refusal arms drop the slots the third keeps | low | haiku | return `{key, params}` in all three |
| 11-15 | tests, baseline, templates, types | various | tautology tests, dead capability, second source of truth | low | haiku | see the plan |

### B4 — option (b), designed

Add a non-defaultable `coverage` union to `Prediction`: `{kind:'whole-ticket'}` or
`{kind:'partial', uncovered: UncoveredProperty[]}` where `uncovered` is `.min(1)`. A discriminated
union, never `uncovered?: string[]` — an omitted and an empty array are the same bytes and mean
opposite things. `validate.ts` gains a fourth refusal, `missing-coverage`, retryable, refused when
a non-abstain answer carries no `coverage`; it maps to `refused`, not to an abstention. Ships with
a test that refuses the verbatim MOS-1939 answer and accepts it once `coverage` is present. The
ledger field is `.strict()`, no default; old rows fail to parse, which is the honest one-time
migration. The PR renderer prints `partial` above the verification section.

### B15 — best-of-N, designed

`claude -p` exposes no temperature or seed (confirmed: `grep` of `packages/*/src`, `eval`,
`scripts`, `docs` finds no such flag passed; the platform declined the feature). N=3, each an
independent `ClassificationSession` (pooling would let one sample's malformed envelope eat
another's retry). Decision rule, one-way by construction: accept only when all N return the same
non-abstain key and the same set of filled slot names; all N the same abstain key → that
abstention; anything else → a new `unstable` status, not an abstain key. The invariant that keeps
it from being a retry budget: no rule may accept a key a single-sample run would have abstained
on. Evidence: `sample-1..N.json` + `agreement.json` per ticket. Cost at the measured mean $0.1282
(range $0.0823–$0.2781): N=3 ≈ $0.38/ticket, about 12% of one fix-seat call.

---

## Fix seat, drive, driver — ranked

| # | area | file:line | shape | sev | tier |
|---|---|---|---|---|---|
| 1 | driver | `driver/src/driver.ts:426-428` | "G8 clean" printed when the review stage never ran | blocker | haiku |
| 2 | seat timeout | `cli/src/drive.ts:1538-1539,:756-758` | timeout drops the streams and every write; the tree is left unrunnable | blocker | sonnet (design opus) |
| 3 | write boundary | `assertion-spec/src/schema.ts:362` + no drive call site | declared boundary nothing checks; guaranteed refusal at publish (B13) | blocker | human |
| 4 | REPORT parse | `abstention.ts:68,111` + `drive.ts:814-820` | `siblings:NONE` and silence collapse; the gap sentence lies | major | sonnet |
| 5 | compile seam | `cli/src/commands.ts:484,497` | B12 specId regression re-opened from the other side | major | haiku |
| 6 | functionality plane | `.worktrees/functionality-plane/.../functionality.ts:451 vs 576` | two arms, different dep trees, blaming verdict | major | opus |
| 7 | round resume | `cli/src/drive.ts:748,1117-1121` | a resumed run reuses a spent oracle counter | major | sonnet |
| 8 | brief guard | `driver/src/driver.ts:631-639` | boilerplate guard cannot fire on the drive path | major | sonnet |
| 9-12 | functionality plane | `functionality.ts` | cached failed baseline (D7), no group kill (D10), proven regression filed as abstention (D12) | major | haiku/sonnet/opus |
| 13 | seat packet | `cli/src/drive.ts:860` | `--add-dir` gives the seat the whole bot repo (B19) | major | opus |
| 14 | hygiene | `scripts/check-diff-hygiene.mjs` | a seat edit to a test file no plane runs is invisible (B11) | major | sonnet |
| 15-20 | evidence, exit codes, comments | various | recorded artifact disagrees with graded; prose decides an exit code; stale claims | minor | haiku |

### Fix-seat timeout design (the plan's P0-12)

A timeout is not a fixer failure. Persist `reply.txt`/`envelope.json`/`seat-stderr.txt` before the
not-ok branch, plus a `seat-timeout.json` recording the bound and the three constants it was
derived from. Render both streams in `case 'timeout'` from the same helper `nonzero-exit` uses.
Commit the surviving tree and gate it. Re-run the oracle on that tree once, driver-owned, outside
the seat's oracle cap. Report a typed outcome that is never a PASS and never a silent failure:
oracle green → an admitted-gap escalation naming that the seat never reported, with the passing
tree committed. Separately, stop deriving `SEAT_WORKING_ALLOWANCE_MS` from a constant — scale it
with the candidate surface or take it per run.

---

## Runner, telemetry, codemod, adapters — ranked (top rows)

| # | package | file:line | shape | sev | tier |
|---|---|---|---|---|---|
| 1 | codemod | `parse-guard.ts:71-74,106-107` | guard cannot fail — `diags ?? []` on broken TSX | high | haiku |
| 2 | runner | `run.ts:1169,1533,1574` | `!== 'FAIL'` folds INCONCLUSIVE into a positive claim | high | opus |
| 3 | a11y-verify | `gates/regression.ts:515` | `unitTests:'skipped'` hardcoded, read by nobody | high | haiku |
| 4 | jira-adapter | `http-transport.ts:68` | a rejected query reads as an empty queue | high | sonnet |
| 5 | jira-adapter | `http-transport.ts:63-70` | no pagination; silent truncation at 50 | high | sonnet |
| 6 | project-profile | `story-index.ts:22-41` | silent `catch` → "no stories"; drive then abstains | high | sonnet |
| 7 | project-profile | `csf.ts:173-178` | `readStoryArgs` returns `{}`; 52 of 88 real stories | high | sonnet |
| 8 | codemod | `whitespace-guard.ts:159-179` | rewrites every EOL, invisible to `linesChanged` | high | sonnet |
| 9 | runner | `run.ts:706` | classify spend unaccounted on the only production path | high | human+sonnet |
| 10 | codemod | `patch.ts:138,140` | `?? []` makes a model patch look native; scan returns `[]` | high | opus |
| 11 | ledger | `stats.ts:57-68` | a missing store reports a confident `total:0` | high | sonnet |
| 12 | job-report | `verdict.ts:108-111` | 1 real gate + N skipped → `needsJudgment:false` | high | opus |
| 13 | job-report | `schema.ts` RefuteReport | no "refutation not run", no `intra-family` field | high | human |
| 14 | ledger | `record.ts:71-74` | "failing node" fingerprint built from passing assertions | high | sonnet |
| 15 | ledger | `fingerprint.ts:89-98` | 2 of 4 components constant; all 4 collapse on string actuals | high | opus |
| 16 | watcher | whole dir | `dist/`-only fossil, 0 files in git, reads as shipped | high | human |
| 17 | turbo | `turbo.json` + `standard-gates.test.ts:15` | cross-package guard replays stale green | high | sonnet |

The full lists (48 runner/adapter rows, 22 mutating-gate rows, 20 read-only rows, 20 fix-seat
rows, 15 Gate 0 rows) and every reproduction are held per-agent; the tables above carry the ranked
top of each. The `aggregateMetrics` roadmap row is **refuted as written** — the named defect was
fixed with B3 on 2026-09-01 and its test exists at `telemetry.test.ts:550-616`; two live
descendants remain (`provider.ts:225` and `runner/telemetry.ts:352`).

## Git audit — the unmerged backlog

No pair of the four fix branches conflicts (`git merge-tree`, all six pairs exit 0). The
uncommitted `main` work must be committed first: it conflicts with `feat/functionality-plane` in
`drive.ts`'s report block, and three branches touch files in it. `origin/main` is 8 commits behind
local `main`. Merge order and per-branch rework in the plan's Phase 4. The other worktrees
(`B5`, `B5-rebuild`, `FP-abstain`, `L1-recall`, `L2-replay`, `S1-skills`) are untouched; `S1-skills`
carries an uncommitted `SESSION-REPORT.md`.

## Research — what the state of the art supports

- **Classifier determinism cannot be flagged away.** `claude -p` has no temperature/seed; the
  Opus family rejects those parameters. Voting across runs is the published mitigation; no source
  gives a vote count that buys 90%.
- **axe cannot see a bare `<th>`** — its scope rule selects only headers that already have the
  attribute. IBM Equal Access covers it and is actively maintained; its `getDiffResults` baseline
  API is current.
- **VoiceOver word order is now closable** — ARIA-AT publishes full utterance strings and guidepup
  0.33 added `capture()`; budget for a manual macOS Sequoia enablement.
- **Class-wide fix verification is an open research problem**, not one the project is behind on;
  the one system that clusters cross-instance repairs still ships side-effect regressions its
  checker cannot see.
- **The test-file-edit gate should be an LLM judge over the diff, not a diff-detector** — the
  detector catches almost nothing and test edits are usually benign.
- **`page.accessibility` is deleted as of Playwright 1.57**; raw CDP is the only route to
  description, `aria-current`, `setsize`, `posinset`.
