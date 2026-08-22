# B4 — `ClassifierResult` carries accounting; classify's spend stops vanishing

Branch: `work/B4-classifier-accounting`. Committed, not pushed.

## What changed, in one paragraph

`ClassifierResult` now has a **required** `accounting` field on **both** arms. Its type,
`ClassifierAccounting`, is a two-arm union: `{kind: 'no-model-call'}` — a claim only a producer
that knows can make — or `{kind: 'model-calls', model, invocations, telemetry}`, where `telemetry`
is the existing `ModelInvocationTelemetry` (`rawTokens` + `costUsd`, each measured-or-unavailable).
The third fact, *"a model answered and nobody accounted for it"*, is the second arm carrying an
`unavailable` telemetry value. `runTicket` no longer pushes an unconditional unmeasured segment at
step 1: it reads what the classifier published and feeds it into the same totals every other step
uses. The pre-call segment stays, narrowed to the one case the field cannot cover — a classifier
that **throws** and so never gets to answer.

---

## Dependency direction between `runner` and `fix-agent`, and how I resolved it

**The dependency runs `fix-agent` → `runner`. Runner may not import fix-agent.** Evidence, from the
manifests rather than from `pnpm why` (workspace links make `pnpm why` print nothing for these):

| Fact | File | Value |
|---|---|---|
| fix-agent depends on runner | `packages/fix-agent/package.json` | `devDependencies: { "@wcag-bot/runner": "workspace:*" }` |
| fix-agent's tsc project reference | `packages/fix-agent/tsconfig.json` | `references: [… { "path": "../runner" } …]` |
| runner does **not** depend on fix-agent | `packages/runner/package.json` | deps are `a11y-verify`, `assertion-spec`, `gate0`, `playwright` |
| runner's tsc project references | `packages/runner/tsconfig.json` | `assertion-spec`, `gate0`, `a11y-verify` — no fix-agent |

The repo already says so in prose, at `packages/fix-agent/src/types.ts`'s note on `ModelRefusalCause`:
*"runner may not import this package (fix-agent depends on runner for types, and the tsc project
reference makes that a real cycle)"*.

**Resolution: runner is the package both already depend on, so the shared type moved into runner
and fix-agent re-exports it.** Exactly the remedy `ModelRefusalCause` and `BEHAVIOR_SCENARIO_PARAMS`
already use. Concretely:

- `ModelInvocationTelemetry` moved from `packages/fix-agent/src/types.ts` to
  `packages/runner/src/types.ts`.
- `measuredInvocationTelemetry` and `unavailableInvocationTelemetry` moved from
  `packages/fix-agent/src/types.ts` to `packages/runner/src/telemetry.ts`, where they are now built
  out of runner's own `unavailableRawTokens` / `unavailable` helpers, so the two packages cannot
  drift on what "unavailable" is shaped like.
- `packages/fix-agent/src/types.ts` re-exports all three, so fix-agent's public surface is
  unchanged and every use site in that package still reads as fix-agent vocabulary.
- fix-agent's `ZERO_RAW_TOKENS`, `unavailableRawTokens(reason)` and `unavailableCostUsd(reason)`
  stayed put. They are one-argument conveniences used by `claude.ts` and `cursor.ts`; runner already
  has a three-argument `unavailableRawTokens` with a different signature, so moving them would have
  been a name collision for no gain. **No shape was duplicated** — both produce runner's
  `RawTokenUsageValue` / `TelemetryValue`.

Nothing new was duplicated and no cycle was created. `pnpm build` (which is `tsc -b`-style project
references) is the proof: it passes.

---

## The files that changed

| File | What |
|---|---|
| `packages/runner/src/types.ts` | `ModelInvocationTelemetry` (moved in); new `ClassifierAccounting`; `ClassifierResult` gains required `accounting` on both arms |
| `packages/runner/src/telemetry.ts` | `measuredInvocationTelemetry`, `unavailableInvocationTelemetry` (moved in); new `sumInvocationTelemetry`, `telemetryInputFromClassifier`, `CLASSIFIER_DID_NOT_RETURN` |
| `packages/runner/src/run.ts` | step 1 reads `answer.accounting` into the run totals; the pre-call segment now covers only a throw |
| `packages/fix-agent/src/types.ts` | re-exports the three moved things instead of declaring them |
| `packages/fix-agent/src/scratch.ts` | every `ScratchInvokeResult` arm carries `telemetry: ModelInvocationTelemetry \| null`; the discard comment is gone |
| `packages/fix-agent/src/classify.ts` | all three `LiveClassify*` arms carry `accounting`, summed across the probe and every retry |
| `packages/runner/test/escalations.test.ts` | fixtures updated; the two anti-vacuity tests; a throw test |
| `packages/runner/test/telemetry.test.ts` | `sumInvocationTelemetry` and `telemetryInputFromClassifier` unit tests |
| `packages/fix-agent/test/classify-live.test.ts` | four `classifyLive` accounting tests |

`packages/driver/**`, `packages/a11y-verify/**`, `packages/fix-agent/src/claude.ts` and `docs/**`
were not touched.

---

## The two anti-vacuity tests

The named worry was: **the field lands, every row reads `measured`, and it is measuring nothing.**
Both directions are written, because either alone cannot fail.

### Direction 1 — unmeasured still reaches INCOMPLETE

`packages/runner/test/escalations.test.ts` →
`run telemetry … > still reports INCOMPLETE when the classifier says its model call went unaccounted`

Runs `runTicket` through the real `deps.classify` seam with
`accounting: {kind:'model-calls', model:'model:cursor-agent', invocations:1, telemetry: unavailableInvocationTelemetry('the invoker published no telemetry for this call')}`.

Asserts: `costUsd.status === 'unavailable'`, `tokens.status === 'unavailable'`,
`unmeasuredSegments === 1` (exact, not `> 0`), and that the invoker's own reason string reaches
`unmeasuredReasons`.

### Direction 2 — measured drops the flag, with exact numbers

Same file →
`run telemetry … > totals a classifier that DID publish, and the run stops being INCOMPLETE`

Same seam, `measuredInvocationTelemetry({inputTokens: 1200, outputTokens: 40, cacheReadTokens: 300, cacheWriteTokens: 8}, 0.0125)`.

Asserts exactly: `costUsd === {status:'measured', value: 0.0125}`,
`tokensIn === measured 1200`, `tokensOut === measured 40`, `tokens === measured 1548`
(1200 + 40 + 300 + 8, the frozen `effectiveTokens` sum), `unmeasuredSegments === 0`,
`unmeasuredReasons === []`, one iteration row whose phase reads `classify (1 call(s)…`.

### The summing worry — unmeasured must not be added in as zero

`packages/runner/test/telemetry.test.ts` →
`summing two invocations … > refuses to present attempt 1 + attempt 2 as a total when attempt 1 went unaccounted`

`sumInvocationTelemetry(unavailable('attempt 1: the envelope omitted usage'), measured(900/30/0/0, $0.40))`.
Asserts `costUsd.status === 'unavailable'`, `value === 'unmeasured'`, `measuredValue === 0.4`,
`unmeasuredSegments === 1`, `reasons === ['attempt 1: the envelope omitted usage']`; and the same on
`rawTokens`, whose `measuredValue` is the 900/30/0/0 subtotal and whose `value` is the four-way
sentinel tuple.

And at the real producer, `packages/fix-agent/test/classify-live.test.ts` →
`classifyLive — what it spent > sums the retry, and an unaccounted first attempt makes the TOTAL unaccounted`:
attempt 1 returns an unreadable envelope with **no** `telemetry`, attempt 2 returns a valid answer
with measured telemetry. Asserts `invocations === 2`, `costUsd` unavailable with
`measuredValue === 0.4`, and `reasons === [INVOKER_PUBLISHED_NO_TELEMETRY]`.

### Mutation evidence — these checks can fail

I did not take "green" as proof the tests bite. Three mutations, each reverted immediately after:

| Mutation | Result |
|---|---|
| `telemetryInputFromClassifier` always returns a zero-call declaration (ignore `accounting`) | 3 failed — both direction tests, plus the contradictory-classifier unit test |
| `sumInvocationTelemetry` returns `b` (drops attempt 1) | 3 failed — all three summing tests |
| `scratch.ts` turns invoker silence into `measuredInvocationTelemetry(all-zero, 0)` — **the exact named failure mode** | 1 failed — the classifyLive retry-sum test |

The third is the one that matters: the confident `$0.00` this ticket is most afraid of is caught.

---

## Gate output — pasted, from this tree

### `pnpm build`

```
@wcag-bot/cli:build: $ tsc -p tsconfig.json

 Tasks:    19 successful, 19 total
Cached:    0 cached, 19 total
  Time:    4.51s
```

### `pnpm typecheck`

```
@wcag-bot/eval-fix-agent:typecheck: $ tsc -p tsconfig.json --noEmit

 Tasks:    36 successful, 36 total
Cached:    13 cached, 36 total
  Time:    2.174s
```

### `pnpm test`

```
 Tasks:    44 successful, 44 total
Cached:    19 cached, 44 total
  Time:    4m1.545s

2 known-failing link(s), allowlisted (Phase 2 owns these):
  docs/history/sessions/2026-08-14-e2e-walk.md:37  `file`
  eval/mosaic/README.md:81  `../../REPORT.md`

checked 134 markdown files — 0 dead relative links (excluding 2 allowlisted)
repo shape OK — root has exactly 2 markdown file(s) (CLAUDE.md, README.md), and all 110 docs/**/*.md files are indexed in docs/INDEX.md
```

Per-package, for the two packages this touched:

```
packages/runner    test:  Test Files  10 passed (10)
packages/runner    test:       Tests  159 passed (159)
packages/fix-agent test:  Test Files  14 passed (14)
packages/fix-agent test:       Tests  222 passed (222)
```

### `node eval/phase2/run.mjs`

```
DMSMVR-4569    act:97a4e1                                FAIL      PASS    SOLVED                    Notes "+" button has no label
DMSMVR-4913    act:97a4e1                                FAIL      PASS    SOLVED                    Summary toolbar actions lack labels
DMSMVR-4209    pattern:generic-wrapper-has-no-aria-label FAIL      PASS    SOLVED                    aria-label used as a test hook on wrappers
DMSMVR-4196    pattern:bypass-block-skip-link            FAIL      PASS    SOLVED                    No skip to main content link
DMSMVR-4195    pattern:focus-moves-into-region-on-open   FAIL      PASS    SOLVED                    Focus does not move into the search overlay
DMSMVR-5055    pattern:composite-arrow-traversal         FAIL      PASS    SOLVED                    Arrow keys do not navigate search results
DMSMVR-5110    pattern:composite-arrow-traversal         FAIL      PASS    SOLVED                    Arrow keys do not navigate main nav
DMSMVR-5192    pattern:composite-arrow-boundary          FAIL      -       FIX-REFUSED               ArrowDown on last nav item escapes the nav
DMSMVR-5071    pattern:pointer-activation-reaches-target FAIL      -       REFUSED                   Mouse click on result closes overlay first
DMSMVR-4584    pattern:dialog-focus-management           FAIL      -       REFUSED                   Native browser dialog cannot be focus-managed

SOLVED   7/10  — baseline FAIL → fix → PASS, vacuity-guarded
REFUSED  2/10  — no PR, escalated with evidence
OTHER    1/10
```

**7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** — as expected. Judged by the printed headline; this
harness has no `process.exit` and always exits 0.

### `node eval/phase5/run.mjs`

```
DMSMVR-4569   act:97a4e1                                FAIL      PASS    pass    PR-READY                  620ms     Notes "+" button has no label
DMSMVR-4913   act:97a4e1                                FAIL      PASS    pass    PR-READY                  584ms     Summary toolbar actions lack labels
DMSMVR-4209   pattern:generic-wrapper-has-no-aria-label FAIL      PASS    pass    PR-READY                  542ms     aria-label used as a test hook on wrappers
DMSMVR-4196   pattern:bypass-block-skip-link            FAIL      PASS    pass    PR-READY                  907ms     No skip to main content link
DMSMVR-4195   pattern:focus-moves-into-region-on-open   FAIL      PASS    pass    PR-READY                  1096ms    Focus does not move into the search overlay
DMSMVR-5055   pattern:composite-arrow-traversal         FAIL      PASS    pass    PR-READY                  1205ms    Arrow keys do not navigate search results
DMSMVR-5110   pattern:composite-arrow-traversal         FAIL      PASS    pass    PR-READY                  1183ms    Arrow keys do not navigate main nav

PR-READY   7/10  — baseline FAIL → patch → PASS, vacuity-guarded, G5 clean
ESCALATED  3/10  — no PR, handed back with evidence

7 PR-READY / 3 escalated / 0 false PASSes — expected 7 / 3 / 0 per eval/phase2/RESULTS.md
```

On specIds: I ran phase5 three times on this tree and the ten rows were byte-identical each time.
`eval/phase5/results.json` is unmodified in `git status`, and
`eval/fix-agent/test/phase5-fallback-baseline.test.ts` (the drift check, 21 tests) passes inside
`pnpm test`. No path changed, so no specId moved.

### `git diff --check`

```
diff --check exit: 0
```

---

## Decisions worth arguing with

**Why a two-arm union rather than `ModelInvocationTelemetry | null`.** The `null` spelling is the
host's existing practice — `ProviderProbeResult.invocation` uses it, with the same "required, not
optional, so every return site has to answer" doc — and I kept it inside `ScratchInvokeResult`,
where the layer has no model name to attach. At the `ClassifierResult` boundary the union earns its
keep twice: it carries the `model` label the accounting row needs (`rowFromCall` requires one, and
labelling every classifier `'classifier'` would be a lie on a live run), and a named discriminant
reads better than `null` in a public contract.

**Why `no-model-call` is allowed to produce a measured `$0.00`.** A canned classifier in a test, or
a caller who already had the key, genuinely spent nothing, and calling that unknown would make the
aggregate permanently unreadable — the exact failure the existing test *"still totals a DECLARED
zero as measured zero — the repair is not 'everything is unknown'"* pins. It is the same claim
`noModelCallsTelemetry('codemod')` already makes for a deterministic fixer. The safety is that it
must be **stated**: there is no default and no absent value that lands there.

**A producer can still lie.** `{kind:'no-model-call'}` from something that did call a model would
report a confident zero. The type cannot stop that; it can only make it a deliberate false
statement rather than an omission. `telemetryInputFromClassifier` closes the adjacent version of it
— `{kind:'model-calls', invocations: 0}` is treated as a self-contradiction and counted as
unmeasured, mirroring `isCredibleZeroDeclaration` at step 7 — and there is a unit test for that.

**The pre-call segment kept its ordering.** It is pushed before `await deps.classify(input)` and
spliced back out on return, so a classifier that throws still leaves an unmeasured segment behind.
Test: `keeps the segment when the classifier THROWS before it can account for anything`, asserting
`RUNNER-FAULT` and `costUsd.status === 'unavailable'`.

**One existing test was rewritten, and it was not to make anything go green.**
`counts an injected classifier as an unmeasured segment — it publishes no usage` asserted the
behaviour this ticket removes: that step 1 is unconditionally unmeasured. Its premise is now false
by contract. I replaced it with the two direction tests above, which assert strictly more (exact
counts and exact dollar/token values rather than `toBeGreaterThan(0)`). The other two fixtures
(`escalations.test.ts` lines 196 and 208) only gained `accounting: NO_MODEL_CALL`; their assertions
are untouched.

---

## What I could not verify

1. **The report file breaks a gate, and this is the one live conflict.** The brief says
   `SESSION-REPORT-B4.md` at the worktree root. `scripts/check-repo-shape.mjs` fails the build on
   any root markdown file other than `README.md` and `CLAUDE.md`, and it runs inside `pnpm test`.
   The `pnpm test` output pasted above was captured **before** this file existed. With this file
   present, `node scripts/check-repo-shape.mjs` exits 1 and says, verbatim:

   ```
   1 stray root markdown file(s) (only README.md and CLAUDE.md belong at root):
     SESSION-REPORT-B4.md
   ```

   so `pnpm test` fails on that gate and only that gate. `check-doc-links.mjs` still exits 0
   (135 files checked, 0 dead links). Every other gate is unaffected — the failure is the report's
   location, not the code. I followed the brief and am stating the cost rather than quietly relocating the
   report; if the intent was the repo's own convention, this file belongs at
   `docs/history/sessions/2026-08-21-b4-classifier-accounting.md` with a line in `docs/INDEX.md`,
   and moving it is a two-minute change.
2. **No end-to-end run with a real model.** Every test injects a `ModelInvoker`. That
   `observeClaudeStdout` and the cursor envelope reader populate `telemetry` correctly is measured
   by their own existing tests, which I did not change and which still pass — but I have not
   watched a real `cursor-agent` or `claude` invocation flow a dollar all the way from the CLI
   envelope into `RunResult.telemetry.costUsd`. **The first end-to-end citable dollar is still
   unmeasured.**
3. **`classifyLive` is not wired to `deps.classify` anywhere.** No production caller injects a
   classifier today — `runTicket`'s classifier seam is exercised only by tests, and
   `mcp-server/src/operations.ts` passes a `classification` instead. So `LiveClassifyResult.accounting`
   is produced and tested but nothing consumes it yet. Wiring it is a separate change and I did not
   invent it. The field types line up so that the adapter is a copy, not a translation.
4. **The runner→fix-agent packaging oddity is pre-existing and I did not fix it.**
   `@wcag-bot/runner` is a **devDependency** of `@wcag-bot/fix-agent`, yet fix-agent imports runtime
   values from it (`UNMEASURED`, `UNMEASURED_RAW_TOKENS` already did; my change adds
   `unavailableInvocationTelemetry` and `sumInvocationTelemetry`). Nothing here publishes to a
   registry, so it is inert today, but it would be wrong the moment anything installed
   `@wcag-bot/fix-agent` from a tarball. Out of scope for a minimal diff; flagging it.
5. **Cross-platform: reasoned, not measured.** No new path handling, no shell invocation, no file
   reads and no line-ending-sensitive code were added. Everything new is arithmetic over plain
   objects. I ran on macOS only; I have not run this on Windows or Linux.
6. **Comparison is run-vs-run on this tree only.** I did not build a pristine baseline worktree at
   `HEAD~` to diff eval output against, because that meant creating another worktree. The eval
   numbers were reproduced three times on this tree and match what the brief expects; the drift
   check inside `pnpm test` covers the phase5 baseline.

---

## Follow-up, 2026-08-22 — the refutation's critical finding, closed

Appended by the adjudicating session after `gpt-5.3-codex-xhigh` refuted this branch. The transcript
lives at `docs/history/evidence/2026-08-21-b4-refutation/refutation.txt` — written on a later
commit than this branch's base, so it is named here as a path rather than linked.

**What was wrong.** `packages/runner/src/run.ts` removed the `CLASSIFIER_DID_NOT_RETURN`
placeholder from `unmeasuredSegments` and *then* called `telemetryInputFromClassifier(...)`. That
call throws on an answer whose `accounting` is missing or malformed. TypeScript forbids that shape;
TypeScript is not the whole caller set, because `Classifier` is an exported contract and this repo's
own eval harnesses are plain JavaScript (`eval/phase5/run.mjs`, `eval/variance/run.mjs`,
`eval/phase5/live-ticket.mjs` all call `runTicket`). A throw between the removal and the read left
the run declaring **measured zero** classify spend with nothing behind it.

**What changed.**

1. The read now precedes the removal: `telemetryInputFromClassifier(answer.accounting)` runs into a
   local, the placeholder comes out only after it returns, and `classifyTelemetry` is assigned last.
2. The `classifyTelemetry` doc comment enumerated **two** cases for `null` and there were three. It
   now names all three and says which of them is a claim of zero spend (only the first). The
   `unmeasuredSegments` comment likewise says "the two cases that field cannot cover".
3. Four new cases in `packages/runner/test/escalations.test.ts` — a classifier that omits
   `accounting`, one that returns `null`, one that returns `{}`, and one whose `model-calls` arm
   carries no `telemetry`. Each asserts `costUsd.status === 'unavailable'`, `tokens.status ===
   'unavailable'`, `unmeasuredSegments > 0` and a reason containing "did not return".

**Anti-vacuity, measured not asserted.** Restoring the old ordering (splice before the read) fails
exactly those four and nothing else: `4 failed | 53 passed (57)`, every failure reading
`expected 'measured' to be 'unavailable'` — the confident zero, reproduced on demand.

**Deliberately left out of this branch.** The refutation's second finding — `aggregateMetrics`
keying on the `unmeasuredSegments` counter rather than the `status` field, so an `unavailable` value
carrying `unmeasuredSegments: 0` from an untyped boundary reads as measured zero — is **pre-existing**
and is now its own roadmap item. Smuggling it in here would have made a one-line ordering fix
unreviewable.

---

## Round 3, 2026-08-22 — the intra-family refutation, and the hole one level deeper

**Refuter: `claude-sonnet-5` (headless `claude -p`), builder: `claude-opus-5`.
Verdict class: `intra-family` — a weaker bar than cross-family, and the record says so.** Cursor was
suspended the same day (ADR 0006 §5, written on `main` after this branch's base), and cursor was the
only non-Claude path this project has, so a cross-family round on this commit is not available.
Transcript: `docs/history/evidence/2026-08-22-batch-two-build/refutation-B4-r2-intra-family.txt`.
It was fed **only the packet** — the commit under review plus the accounting rule — never the repo.

**It found a real defect it could not itself execute, and the defect reproduces.** The round-2
validator asked whether `telemetry.rawTokens` and `telemetry.costUsd` each carried a `status` that
was *a string*. It never asked whether a `'measured'` status carried a number. Measured directly:

```
costUsd: {status:'measured'}   (no value, rawTokens well-formed)
  => NO THROW; costUsd = {"status":"measured","value":null}; unmeasuredSegments = 0
```

**A measurement label on nothing at all, and `null` sums as `0` downstream** — the same
confident-zero shape as rounds 1 and 2, one level deeper. The `rawTokens` twin happened to throw
inside the read and so was caught by the ordering; the `costUsd` twin did not. That asymmetry is
precisely why a second layer is not a substitute for a first.

**What changed.** `telemetryValueViolation` now requires the payload a status word promises:
`'measured'` must carry a well-formed `value`, `'unavailable'` must carry the `measuredValue` it is
claiming to be partial about, and any third status word is a producer speaking a vocabulary this
runner does not have. Four new cases cover it.

**A finding about the tests, and it was the refuter's second one.** Tightening layer one **broke the
only test layer two had**: the old ordering fixture (`{status:'unavailable'}` with no
`measuredValue`) is now caught by the validator and never reaches the read. Rather than delete the
test, the fixture was replaced with a genuine *residual* hole — a well-formed `'unavailable'` that
omits `reasons`, which throws on `reasons.length`. The lesson is written into the test: **tightening
layer one moves the hole, it does not close it**, and if a future tightening catches this shape too,
find the next residual instead of deleting the test.

**Its third finding is not a defect, and executing it is what settled that.** A `model-calls` arm
with `invocations: 0` was already handled: `telemetryInputFromClassifier` reports it as *unavailable*
with the reason *"the classifier reported model calls … while claiming invocations: 0; the
contradiction is counted as unmeasured rather than resolved in either direction"*. No change made.

**Both layers have a failing test, measured:**

| Mutation | Result |
|---|---|
| splice before read (remove layer 2) | **1 failed | 67 passed** |
| accept `measured` with no value (weaken layer 1) | **2 failed | 66 passed** |
| disable the validator entirely (round 2's measurement) | **9 failed | 54 passed** |

**Gates and instruments, run on a quiet machine with the turbo cache forced cold:**

```
pnpm turbo run build --force      19 successful, 19 total, 0 cached
pnpm turbo run typecheck --force  36 successful, 36 total, 0 cached
pnpm turbo run test --force       44 successful, 44 total, 0 cached
node eval/phase2/run.mjs          SOLVED 7/10 · REFUSED 2/10 · 1 FIX-REFUSED
node eval/phase5/run.mjs          7 PR-READY / 3 escalated / 0 false PASSes
node eval/phase4/verify-transforms.mjs        38/38 decidable ACT failures handled correctly
packages/a11y-verify calibrate-full.mjs       0/106 = 0.00% false-PASS
```

**What is still not verified.** The refuter had the packet only: it executed nothing, and said so.
Everything it flagged was checked by hand here, but a refuter that can run the suite would have had
a better chance at what neither of us looked for. And this is an `intra-family` verdict — it must
never be reported as a cross-family one.

---

## Round 4, 2026-08-22 — validate a snapshot, and use the snapshot

**Refuter `claude-sonnet-5`, builder `claude-opus-5`, packet-only. Verdict class: `intra-family`.**
Transcript: `docs/history/evidence/2026-08-22-batch-two-build/refutation-B4-r3-intra-family.txt`.

Three findings, and the third is the one that changed the design.

1. **Negative numbers passed.** `Number.isFinite(-999999)` is `true`, so a negative cost or token
   counter cleared the check. A negative counter does not merely report a wrong total — it
   **subtracts from one**, so a single bad row can hide another row's real spend. Rejected now.
2. **The `'unavailable'` arm was half-checked.** `measuredValue` was validated; `unmeasuredSegments`
   and `reasons` were not. An absence that does not say how many segments it missed, or why, is not
   an absence anyone can act on. Both are checked now, including an empty or blank-entry `reasons`.
3. **Time-of-check versus time-of-use, and it defeated both layers.** The refuter's own words: a
   validator that inspects the caller's object and then lets someone else re-read *that same object*
   is checking a different read from the one that counts. `Classifier` is exported and this repo's
   eval harnesses are plain JavaScript, so a caller can hang a getter on any field, pass validation
   with a good number, and serve a different one a microsecond later. **Neither the validator nor
   the read-before-remove ordering can catch that**, because both are reads of a value the producer
   still controls.

   The fix is structural rather than another guard: `checkClassifierAnswer` now **reads every field
   exactly once into a plain object and returns it**, and the run accounts from that snapshot.
   `answer.accounting` is never touched again.

**What that did to layer 2, said plainly.** Tightening layer 1 caught the layer-2 fixture *again* —
the second time in two rounds. Rather than invent a third hole, the honest statement: **after the
snapshot, the read-before-remove ordering has no known reachable failure.**
`telemetryInputFromClassifier` now only ever sees a shape the validator built. The ordering stays as
insurance and is documented as insurance, with no test, because writing one would mean inventing a
hole rather than finding one — and a check that cannot fail is worse than no check.

Its place is taken by a test of the property that now matters: a `costUsd.value` getter that returns
`5` on its first read and `999_999` afterwards must produce a total of **5**, with exactly **one**
read. Point the runner back at `answer.accounting` and it becomes 999,999.

**Every guard was mutation-tested, and three of them were written *because* the mutation showed
nothing held them.** Measured before the tests existed: `v >= 0`, the `reasons` check and the
`unmeasuredSegments` check each survived their mutation with **68 passed**. After:

| Mutation | Result |
|---|---|
| account from `answer.accounting` instead of the snapshot | **1 failed | 73 passed** |
| drop `v >= 0` (allow negatives) | **2 failed | 72 passed** |
| drop the `reasons`-is-an-array check | **1 failed | 73 passed** |
| drop the `unmeasuredSegments >= 1` check | **1 failed | 73 passed** |
| drop the empty-`reasons` check | **1 failed | 73 passed** |

**Gates and all four instruments, quiet machine, turbo cache forced cold:**

```
pnpm turbo run build --force      19 successful, 19 total, 0 cached
pnpm turbo run typecheck --force  36 successful, 36 total, 0 cached
pnpm turbo run test --force       44 successful, 44 total, 0 cached
node eval/phase2/run.mjs                      SOLVED 7/10 · REFUSED 2/10 · 1 FIX-REFUSED
node eval/phase5/run.mjs                      7 PR-READY / 3 escalated / 0 false PASSes
node eval/phase4/verify-transforms.mjs        38/38 decidable ACT failures handled correctly
packages/a11y-verify calibrate-full.mjs       0/106 = 0.00% false-PASS
```

**The admitted gaps, which are the stopping point rather than an oversight.**

- **Plausibility is not checked and cannot be.** The validator rejects the *impossible* — absent,
  non-finite, negative — and believes the rest. A producer reporting 500 tokens when it spent 5,000
  is not detectable from here, and a validator pretending otherwise would be the fake check this
  repo refuses.
- **`{kind: 'no-model-call'}` is believed.** It is a claim only the producer can make and only the
  producer can break; this runner has no independent view of what a classifier spent.
- **The refuter executed nothing.** Both rounds were packet-only, by design of the intra-family
  protocol. Every finding was reproduced by hand here before being acted on — including the one that
  turned out **not** to be a defect (`invocations: 0`, already reported unavailable with the
  contradiction named).
- **Both rounds are `intra-family`.** Weaker than the cross-family bar. Never report otherwise.

---

## Round 5, 2026-08-22 — the snapshot was half a snapshot

**Refuter `claude-sonnet-5`, builder `claude-opus-5`, packet-only. Verdict class: `intra-family`.**
Transcript: `docs/history/evidence/2026-08-22-batch-two-build/refutation-B4-r4-intra-family.txt`.

It reported **no findings** — every fixture breaks on the line the commit names, none vacuous — and
then listed three things it could not verify from a diff. **Two were checkable, and one of them was
real.**

**Real: `classification` was still being re-read from the caller's object.** Round 4 snapshotted the
accounting and then, one branch later, did `classification = answer.classification`. So the exact
hole round 4 closed for money was still open for **the key** — a getter passing validation with a
real key and handing the rest of the run a different one to compile from. That is worse than a
wrong dollar: **a wrong key produces a confident fix to the wrong problem**, which is the worst
output this system makes.

Fixed by finishing the job rather than patching the line. `checkClassifierAnswer` now returns
everything the run needs — `answered`, `accounting`, `classification`, `reason`, `code` — and **the
run never touches `answer` again after the check.** `key` is a primitive and is genuinely captured;
`params` is spread, which reads each own property once. A deep clone is deliberately not attempted
and the comment says so: `params` is an open record consumed by resolution, and cloning it would
change what it means. One level is what is claimed.

Mutation: re-read `answer.classification` → **1 failed | 74 passed**. The test is a `key` getter
returning the real key first and `pattern:dialog-focus-management` after; `compileKey` must be the
first, after exactly one read.

**Not changed, and recorded instead: `UNMEASURED_RAW_TOKENS` is a shared object literal**
(`packages/runner/src/types.ts:127`), `readonly` in the type but not frozen at runtime, referenced
across the package. Nothing reachable from a classifier can mutate it, and it is **pre-existing and
repo-wide** — freezing it belongs in its own change, like the `aggregateMetrics` question. It is on
the roadmap.

**Its third item — whether the reported counts were real — is exactly what a packet-only refuter
cannot check, and it said so.** Every number in this document was produced by a run on this tree.

**Final state, cold cache, quiet machine:**

```
pnpm turbo run build --force      19 successful, 19 total, 0 cached
pnpm turbo run typecheck --force  36 successful, 36 total, 0 cached
pnpm turbo run test --force       44 successful, 44 total, 0 cached
node eval/phase2/run.mjs          SOLVED 7/10 · REFUSED 2/10 · 1 FIX-REFUSED
node eval/phase5/run.mjs          7 PR-READY / 3 escalated / 0 false PASSes
```

**Five rounds, and the last one found something in the round before it.** That is the argument for
the loop, and also the honest reason to stop: rounds 3, 4 and 5 each found a real defect in the
previous round's fix, each smaller than the last, and round 5's refuter reported no finding of its
own. The remaining named gaps — numeric plausibility, a believed `no-model-call`, a `params` clone
one level deep, and the ordering that now has no known reachable failure — are **admitted, written
down, and none of them is a silent path.**
