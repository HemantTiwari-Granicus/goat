# C4 — the headless per-ticket driver skeleton

**Date:** 2026-08-15 · **Branch:** `work/cost-driver` · **Package:** `packages/driver` (`@wcag-bot/driver`)

Implements cost lever 1 of TICKET-CALIBRATION §9 — the re-reading tax, ~35% of the STABLE-5 spend — as
the thing SESSION-REPORT-cost-critique §5 says it actually is: ARCHITECTURE §6's checkpointed state
machine, finally executed instead of narrated.

This is a **skeleton with real semantics**. Every collaborator is an injected port. Nothing in this
package spawns a process, opens a socket, calls a model, runs `cursor-agent`, pushes a branch, or
writes to a tracker.

---

## 1. Gate output (verbatim)

```
$ pnpm build
packages/driver build$ tsc -p tsconfig.json
packages/driver build: Done
…
packages/cli build: Done
BUILD EXIT=0

$ pnpm typecheck
packages/driver typecheck$ tsc -p tsconfig.json --noEmit
packages/driver typecheck: Done
…
eval/fix-agent typecheck: Done
TYPECHECK EXIT=0

$ pnpm --filter @wcag-bot/driver test
 RUN  v3.2.7 /Users/shrinivas.shah/goat/.worktrees/cost-driver/packages/driver

 ✓ test/states.test.ts            (12 tests)
 ✓ test/stop-the-line.test.ts     (10 tests)
 ✓ test/budget.test.ts            (12 tests)
 ✓ test/judgment.test.ts          (14 tests)
 ✓ test/context-contract.test.ts  (11 tests)
 ✓ test/checkpoint.test.ts        (18 tests)
 ✓ test/driver.test.ts            (44 tests)

 Test Files  7 passed (7)
      Tests  121 passed (121)
DRIVER TEST EXIT=0

$ pnpm test
packages/aria-at-data     17     eval/review-ledger    45     packages/gate0       84
packages/assertion-spec   64     packages/driver      121     packages/inference  126
packages/a11y-verify     461     eval/mosaic           60     packages/mcp-server  64
packages/runner          120     packages/jira-adapter 166    packages/codemod    253
packages/scm-adapter     147     eval/e2e              12     packages/fix-agent  171
packages/cli              32     eval/fix-agent        21
PNPM TEST EXIT=0                                       ← 1964 passing, 0 failing
```

**The pinned number holds, and reconciles three ways.** Every pre-existing package reports the
identical count after this change; no existing test was edited, relaxed, or re-numbered.

| | |
|---|---|
| pre-existing on this branch | **1843** — the pin at 57e93b4, unchanged |
| `packages/driver` | **121** (117 from session 1, +4 regression tests for the §3.4 holes) |
| **this branch's total** | **1964** |
| `main` today | **1921** = 1843 + 78, the `packages/dossier` count from the cost lever 2 merge |
| expected after both merge | **2042** = 1843 + 78 + 121 |

This branch was cut before cost lever 2 (`packages/dossier`) landed on `main`, which is the whole of
the difference between 1964 and 1921 — the two branches share the same 1843 and each add their own
package. Nothing is missing and nothing is double-counted.

---

## 2. The port interfaces — everything the integration ticket needs

None of the concurrent jobs (telemetry in `packages/runner`, the report schema in
`packages/job-report`, dossiers in `packages/dossier`, the brief template in `scripts/brief/`) exist
on this branch, so every one of them is a narrow interface here plus an in-memory fake. All types are
exported from `@wcag-bot/driver`; fakes live in `src/testing.ts` and are exported too, so the
integration ticket can run real-vs-fake side by side.

### Telemetry — `packages/runner`

```ts
interface TelemetrySink {
  recordStageStart(e: StageEvent): Promise<void>
  recordStageEnd(e: StageEvent & { outcome: string }): Promise<void>
  recordModelCall(e: ModelCallEvent): Promise<CostReading>
}
type CostReading =
  | { available: true;  tokens: number }
  | { available: false; reason: string }

interface StageEvent     { ticketKey: string; stage: string; state: string; at: string }
interface ModelCallEvent { ticketKey: string; kind: CallKind; reservationId: number
                           estimateTokens: number; at: string }
```

`recordModelCall` **must** return `{available:false, reason}` when the engine reported no usage.
Returning `{available:true, tokens:0}` for an unmeasured call is the one implementation that breaks
the budget, because it is indistinguishable from a genuinely free call — and the ledger treats a
genuine `tokens: 0` as exact.

### Reports — `packages/job-report`

```ts
interface JobReport {
  gates: GateExitCode[]; claims: string[]
  couldNotVerify: string[]          // non-empty ⇒ the driver escalates; it never grades a gap
  filesTouched: string[]; prose: string
}
interface JobReportReader    { read(ticketKey: string, jobId: string): Promise<JobReport> }
interface RefuteReportReader { read(ticketKey: string, jobId: string): Promise<RefuteReport> }

interface RefuteReport   { findings: RefuterFinding[]; raw: string }
interface RefuterFinding {
  id: string; file: string; line: number
  severity: 'blocker' | 'major' | 'minor'
  scenario: string                  // the concrete failing scenario CURSOR-PLAYBOOK §3 demands
  claimsDefectAlive: boolean        // a CLAIM. Routes to adjudication; only an upheld one halts.
}
```

Both readers must reject (throw) on an absent or malformed report rather than returning an empty one.
An empty `findings` array means "the refuter found nothing", which is a very different claim from
"the refuter did not run".

### Brief — `scripts/brief/`

```ts
interface BriefRenderer { render(input: BriefInput): Promise<RenderedBrief> }
interface BriefInput    { ticket: JsonValue; spec: JsonValue; failingAssertions: JsonValue
                          dossier?: JsonValue }
interface RenderedBrief { markdown: string; failureModeIFear: string; whatNotToTouch: string }
```

The two bespoke fields are separate from `markdown` because the driver lint-rejects them when they
are blank or byte-equal to the configured template boilerplate (TICKET-CALIBRATION §9 lever 4). A
headless loop cannot write bespoke prose, and it must not pretend it did.

### Execution

```ts
interface GateRunner   { run(gate: string): Promise<{ gate: string; exitCode: number }> }
interface OracleRunner { baseline(spec: JsonValue): Promise<OracleResult>
                         check(spec: JsonValue):    Promise<OracleResult> }
interface OracleResult { verdict: 'PASS'|'FAIL'|'INCONCLUSIVE'; failing: JsonValue[] }

interface TriagePort   { classify(view: StageView<'triage'>): Promise<TriageOutcome> }
interface SpecCompiler { compile(t: TriageOutcome): Promise<{ok:true; spec:JsonValue}|{ok:false; reason:string}> }
interface ClusterIndex { assign(componentPath: string | null): Promise<string> }
interface FixerPort    { apply(view: StageView<'fixer'>): Promise<FixJobResult> }   // {jobId,diff,diffStat}
interface RefuterPort  { refute(view: StageView<'refuter'>): Promise<{ jobId: string }> }
interface DiffPort     { diffStat(): Promise<string> }                              // `git diff --stat`, verbatim
```

`OracleResult.failing` carries ARCHITECTURE §5's feedback contract — the failing assertions
themselves, never a count. The driver refuses a `FAIL` with an empty `failing` array
(`StageContractViolationError`), because such a verdict cannot feed the loop.

### Judgment — the seat that is never mechanized

```ts
interface AdjudicationPacket {                  // refutation + diff-stat + exit codes. Nothing else.
  refutation: RefuteReport; diffStat: string; gateExitCodes: GateExitCode[]
}
interface JudgmentDecision {
  findingId: string
  decision: 'uphold' | 'overrule'
  rationale: string          // ≥24 chars, distinct per finding
  citedEvidence: string      // ≥12 chars, an EXACT substring of the packet
}
type JudgmentVerdict =
  | { abstained: false; decisions: JudgmentDecision[] }   // full coverage of the findings, or…
  | { abstained: true;  reason: string }                  // …an abstention that says why (≥24 chars)

interface JudgmentCaller { adjudicate(packet: AdjudicationPacket): Promise<JudgmentVerdict> }
```

### Governance — deliberately unimplemented

```ts
interface PublicationPort {
  pushBranch(branch: string, auth: HumanAuthorization): Promise<void>
  openPullRequest(branch: string, title: string, auth: HumanAuthorization): Promise<{url: string}>
  commentOnTicket(ticketKey: string, body: string, auth: HumanAuthorization): Promise<void>
}
interface HumanAuthorization { grantedBy: string; grantedAt: string; scope: 'open-pr' }
```

The shipped implementation is `governanceDeniedPublication()` — a `GovernanceRefusalError` at every
method. There is no Jira-write port at all. NORTH-STAR §9.

### Persistence

```ts
interface CheckpointStore { read(ticketKey: string): Promise<unknown | null>
                            write(ticketKey: string, cp: Checkpoint): Promise<void> }
interface HaltStore       { readHalt(): Promise<HaltRecord | null>
                            writeHalt(record: HaltRecord): Promise<void> }
interface Clock           { now(): string }
```

`CheckpointStore.read` returns *raw* parsed JSON. Validation is the driver's, not the store's — that
is what lets an unknown schema version be rejected by the one code path that knows the schema.
`FileCheckpointStore` and `FileHaltStore` are shipped (temp-then-rename writes, `wx` on the halt
sentinel, BOM tolerated, ticket keys constrained to `[A-Za-z0-9][A-Za-z0-9._-]{0,127}` with no `..`).

### Wiring checklist for the integration ticket

1. `TelemetrySink` → `packages/runner` per-stage counters. Confirm the unavailable case is typed.
2. `JobReportReader` / `RefuteReportReader` → `packages/job-report` parsers.
3. `BriefRenderer` → `scripts/brief/`; supply `config.briefBoilerplate` so the bespoke-field lint bites.
4. `OracleRunner` → `a11y-verify baseline` / `check` (one binary, ARCHITECTURE §5).
5. `SpecCompiler` → `packages/gate0` `compileFromRule`.
6. `FixerPort` / `RefuterPort` → `cursor-agent` (build / `--mode plan`, different families).
7. `GateRunner`, `DiffPort` → shell exit codes and `git diff --stat`.
8. `JudgmentCaller` → a **fresh short-context Claude call per packet**. Read §3.3 below first.
9. `PublicationPort` → leave refusing until the user authorizes a real implementation.

---

## 3. The three load-bearing properties, and the bypass each test defeats

The failure mode this ticket was written against is a driver that is architecturally correct and
safety-theatrical. So each property below is enforced by structure, and each has a test that
demonstrates the *failure* case — a caller trying to get past it.

To show the tests are not vacuous, each property was **mutated in the source and the suite re-run**.
Results are recorded per property. All mutations were reverted; the final tree is the unmutated one.

> **Session 2 note (same day).** The session that wrote this package was terminated by a session limit
> immediately after the mutations and before the full gates completed, so its commit was labelled
> WIP. A second session re-ran every mutation independently rather than trusting the recorded counts,
> then attacked the guarantees further. The four mutation results below **reproduced** (one caught
> *more* tests than recorded). The further attack found **two real holes**, which are recorded in §3.4
> and are now fixed and regression-tested.

### 3.1 Stop-the-line — a persisted latch, not a boolean

`src/stopline.ts`. `Campaign` holds a `#private` halt record. `stopTheLine()` persists the halt
through `HaltStore` **before** throwing, and is typed `Promise<never>` so a caller cannot write
`if (await halt(...)) continue`. Every public method of `TicketDriver` calls `assertRunnable()`
first. `Campaign.open()` refuses to return a Campaign at all when the store already holds a halt.

There is no `resume`, `clear`, `reset`, `untrip`, `unhalt`, or `override` — a test asserts those
names are absent from `Campaign`. Clearing a halt requires deleting the sentinel by hand, outside
this code, which is exactly what "a human must come and look" means.

It cannot be configured off because `resolveDriverConfig` rejects unknown keys: `continueOnFalsePass`,
`stopTheLine`, `haltOnFalsePass` all throw `UnknownConfigKeyError` naming the key. Silently ignoring
an unknown key is how a safety property becomes a setting people believe they have.

Bypass tests (`test/stop-the-line.test.ts`, `test/driver.test.ts`):

- *"halts every subsequent operation, so swallowing the abort buys nothing"* — catches the throw,
  then asserts `assertRunnable()` still throws.
- *"cannot be swallowed: every later call on the same driver refuses"* — swallows, then asserts
  `run()`, `humanApproves()`, `openPullRequest()`, `qePasses()` all reject.
- *"cannot be escaped by building a fresh driver on the same campaign store"* — a new `Campaign` on
  the persisted store refuses to open.
- *"stops the whole run: no further ticket work happens after the halt"* — the fixer's call count is
  unchanged across a second `run()`.

**Mutation:** `assertRunnable()` made a no-op and `Campaign.open` made permissive. **5 tests failed.**

### 3.2 Context scoping — the data is absent, not guarded

`src/slots.ts`. Three independent structural mechanisms, because any one alone is a convention:

1. `ContractableSlot = Exclude<SlotName, 'batchHistory'>`, so a stage contract cannot *name* the batch
   history. The type would reject it.
2. `projectStageView` builds a **new** `Object.create(null)` object holding only the contracted slots,
   deep-frozen. Data outside the contract is not hidden behind a guard — it is not there. A Proxy
   trap would have been defeatable by `Reflect.ownKeys`; absence is not.
3. Slot values pass through `cloneJson`, which rejects anything that is not plain JSON — functions,
   class instances, `Map`/`Set`/`Date`, accessor properties, non-finite numbers — with a typed
   `NonSerializableSlotError` naming the path. That closes the only smuggling route: a live reference
   in a slot.

The ticket's own transition history lives on the `Checkpoint`, not in slots, so no projection reaches
it either.

Bypass tests (`test/context-contract.test.ts`):

- reflection sweep on a fixer view — `Object.keys`, `getOwnPropertyNames`, `Reflect.ownKeys`,
  `getOwnPropertySymbols`, `JSON.stringify` — none of which surfaces the seeded sentinel string
  `NOBODY-SEES-THE-BATCH-HISTORY`;
- `Object.getPrototypeOf(view) === null`, `'toString' in view === false`;
- writing to the view throws; `Object.defineProperty` on it throws;
- nested arrays are frozen (`push` throws);
- the view shares no object identity with the store, and a later store write does not change a view
  already handed out;
- `putSlot` with a closure, a `Map`, or a getter all throw, and the slot is left unchanged;
- and in `test/driver.test.ts`, a full run asserts the actual views handed to triage / fixer / refuter
  and that the adjudication packet contains the three slots and not the diff.

**Mutation:** `projectStageView` returns the store itself. **7 tests failed.**

### 3.3 Budget before call — the raw ports are unreachable

`src/budget.ts`, `src/driver.ts`. The model-facing ports (`triage`, `brief`, `fixer`, `refuter`,
`judgment`) are captured in **constructor closures** and assigned to no field. A `#private` field
would still be reachable from every method of the class; a closure variable is reachable only from
the closure. The only paths to those ports are `#callTriage`/`#callBrief`/`#callFixer`/
`#callRefuter`/`#callJudgment`, each of which is `this.#gatedCall(kind, () => port.method(...))`.

`#gatedCall` reserves budget as its **first statement**. `BudgetLedger.reserve` throws
`BudgetExceededError` when `committed + outstanding-reservations + estimate > cap`; outstanding
reservations count, so two calls in flight cannot both slip through on the same headroom. Exceeding
escalates the ticket — it never truncates work or degrades verification.

Spend is persisted immediately after each settle, not at the next transition, so a driver killed
mid-stage and restarted repeatedly cannot spend past the cap while the checkpoint stays innocent.

Bypass tests (`test/budget.test.ts`, `test/driver.test.ts`):

- *"never invokes the port it cannot afford"* — after the escalation, `ports.fixer.calls === 0`.
  **If the check ran after the call this would be 1.** That is the decisive assertion.
- *"holds an open reservation while the call is in flight"* — the fake ports read
  `driver.budgetProbe.openReservations` *at invocation time* and it is `1` for each. A check that
  ran afterwards would leave these at `0`.
- *"escalates before the very first model call"* — with a cap below one call, `telemetry.modelCalls`
  is empty and the only transition is `INTAKE -budget-exhausted-> ESCALATED`.
- *"escalates rather than degrading verification or truncating work"* — no fix, no gates, no refute,
  no PR.

**Mutation:** the `reserve` call moved to after `invoke()`. **4 tests failed.**

---

### 3.4 Second-session re-verification, and the two holes it found

Every mutation below was applied to the source, the driver suite run, and the mutation reverted with
`git checkout`. The tree ends unmutated (`grep MUTATION packages/driver` returns nothing).

| # | Mutation | Tests red | Recorded in session 1 |
|---|---|---|---|
| A | `Campaign.assertRunnable()` made a no-op **and** `Campaign.open` made permissive | **5** | 5 ✓ |
| B | `projectStageView` returns the store itself | **8** | 7 (session 2 also trips the end-to-end check) |
| C | the `reserve` call moved to after `invoke()` | **4** | 4 ✓ |
| D | an unavailable cost reading charged `0` | **6** | 6 ✓ |

So the three load-bearing guarantees are genuinely load-bearing. Then the brief's harder question was
put to them — *can a plausible five-line consumer defeat a guarantee?* — and twice it could.

**Hole 1 — a duplicate finding id defeats "full coverage or abstain".** A finding id was treated as a
label, not an identity. `validateJudgmentVerdict` compared `expected` and `got` through `Set`s, so two
*distinct* findings sharing one id were covered by a **single** decision: `missing` and `extra` both
came back empty. The consumer is five lines and needs no bad intent — a refuter that reuses an id
across findings produces it. The damage is not cosmetic: the finding left unjudged can be the one
carrying `claimsDefectAlive`, and a rationale written about the harmless finding then disposes of it.
Since `#stepReview` halts only on a finding that is `claimsDefectAlive` **and** upheld, an unjudged
blocker is an overruled blocker — **the bypass lands on stop-the-line.** Reproduced with a standalone
consumer before the fix, and the guard now refuses at two points: `toAdjudicationPacket` rejects the
packet before an adjudication call is paid for, and `validateJudgmentVerdict` rejects it again for
callers that assemble a packet themselves.

**Hole 2 — gated ports were handed live references to the driver's slots.** `projectStageView` copies
for the four contracted roles, but `#requireSlot` returned the stored object, and the brief renderer
and the oracle are handed slots directly. A `BriefRenderer` — a *model-facing, budget-gated* port —
could therefore rewrite `spec`, the AssertionSpec ARCHITECTURE §7 freezes and hashes and the oracle
then verifies against, and the mutation was persisted into the checkpoint. Demonstrated end-to-end: a
five-line renderer set `spec.assertions = 'TAMPERED'` and the tampered value came back out of the
checkpoint store. This is the §7 fix-agent tool-surface rule (*"any write to `*.spec.json`" is
denied*) leaking back in one layer down, where a filesystem permission cannot reach it. `#requireSlot`
now returns a frozen deep copy, so slots leave the driver as data by **every** route, not only the
contracted four.

Both fixes were then mutation-checked in turn:

| # | Mutation | Tests red |
|---|---|---|
| E | both finding-id identity checks removed | **3** |
| F | `#requireSlot` returns the live reference again | **1** |

Neither hole was reachable through the four original mutations, which is the point worth keeping: a
mutation proves a test is not vacuous, it does not prove the property is completely enforced. The
seven-item specification was fully implemented; what was missing was the last inch of two of the
guarantees, and only an attack found it.

---

## 4. The unavailable-cost decision, and its defence

**An unavailable reading is charged the reservation's estimate, and the run's accounting is marked
`degraded`. It is never charged zero.** (`BudgetLedger.settle`.)

- **Not zero.** An engine that reports no usage is the exact condition under which unbounded spend is
  possible. Charging zero would make the variance alarm strongest on healthy runs and absent on
  broken ones — silent precisely when it is needed.
- **The estimate, because it is what was pre-authorised.** It is the largest spend someone agreed to
  for that call before it was made, so charging it is conservative and still bounded by a decision a
  human took. The alternative of charging the whole cap would abort a ticket on one unmeasured call.
- **Degraded, so no measurement is claimed.** TICKET-CALIBRATION §9's targets are *measurement*
  targets. A ledger containing any unavailable reading is not a measurement, and `DriverOutcome`
  carries `accounting: 'exact' | 'degraded'` so a before/after cost claim cannot be built on one by
  accident.
- **Not an immediate escalation.** That would convert an accounting fault into a fix-pipeline fault,
  aborting tickets whose work is fine. The escalation still arrives — at the cap, on charged
  estimates — and arrives *sooner* than exact accounting would whenever the estimate exceeds the true
  cost.
- **A telemetry outage is the same case.** If `recordModelCall` throws, the driver synthesises
  `{available:false}` rather than skipping the settle. Tested.
- **A genuine `tokens: 0` is still exact.** "This call was free" and "we do not know what this call
  cost" are different claims and the ledger keeps them different. A `NaN` or negative token count is
  treated as unavailable, because an unusable number is not knowledge.

**Mutation:** unavailable charged as `0`. **6 tests failed.**

---

## 5. Design decisions worth a reviewer's attention

### 5.1 A refuter's "defect still alive" claim does NOT halt the campaign by itself

This is the sharpest tension in the ticket, and the resolution is deliberate.

- **Human, QE, or independent-sweep evidence → immediate halt, no adjudication.**
  `recordHumanFalsePass()`. TICKET-CALIBRATION §3a/§3b: a human seeing the defect alive after a PASS
  is not a claim to be weighed, it is the measurement the verifier got wrong.
- **A refuter's claim → the adjudication seat first.** Upheld ⇒ halt (`detectedBy:
  'refuter-upheld-by-adjudication'`). Overruled ⇒ proceed.

The reason is the MOS-1917 record: the refuter's rest-state finding was **overruled** by judgment
against the APG pattern and the ticket's own prescription. Refuters are briefed to default to
"refuted", which is only safe because a judgment seat sits downstream. A driver that halted the whole
campaign on an unreviewed refuter claim would be the same auto-accept defect wearing a safety badge.
Both branches are tested, including *"does NOT halt when the same finding is overruled"*.

### 5.2 What makes an auto-accepting `JudgmentCaller` structurally impossible to disguise

`validateJudgmentVerdict` rejects, with `VacuousJudgmentError` (which escalates the ticket):

- a decision whose `citedEvidence` is not an exact ≥12-character substring of the packet — **a caller
  that did not read the packet cannot produce one**;
- a rationale under 24 characters;
- the same rationale stamped across several findings — one blanket decision wearing N hats;
- partial coverage — full coverage of the findings, or an abstention that says why. This is the
  "Fixed. / Left open:" tell as a schema field;
- a decision on a finding the refuter never raised.

`AdjudicationLog` additionally refuses a rationale byte-identical to one recorded against a
structurally different packet (FNV-1a over a stable serialisation) — the cross-call signature of a
caller that is not reading packets.

None of this makes a *bad* judgment impossible. It makes an *absent* one impossible to disguise as a
judgment.

### 5.3 Edges beyond the §6 diagram, each with cited provenance

The `TRANSITIONS` table is 33 edges over 11 states; every edge carries a `source` and a `meaning`
string, and a test asserts both are populated so the table can be audited against the documents. The
edges the §6 diagram does not draw are:

| Edge | Source |
|---|---|
| `BASELINING -baseline-inconclusive-> ESCALATED`, `VERIFYING -verify-inconclusive-> ESCALATED` | ARCHITECTURE §5 — INCONCLUSIVE routes to a human, never to a retry |
| `REVIEWING -review-gate-failed-> FIXING`, `REVIEWING -refuter-finding-upheld-> FIXING`, `REVIEWING -review-abstained-> ESCALATED` | CURSOR-PLAYBOOK §3 + cost-critique §3.8 — the diagram compresses G8's outcomes into one arrow |
| `PR_OPEN -pr-comment-rework-> FIXING` | TICKET-CALIBRATION §3a |
| `MERGED -qe-fails-rework-> FIXING`, `MERGED -qe-cap-hit-> ESCALATED` | TICKET-CALIBRATION §3b |
| `FIXING -admitted-gap-> ESCALATED` | cost-critique §2.3 + §3.4 — a `couldNotVerify` entry is an abstention the driver refuses to grade |
| `* -budget-exhausted-> ESCALATED` | ARCHITECTURE §6 enforced-by-the-orchestrator list |
| `REVIEWING -pr-authorized-> PR_OPEN` | NORTH-STAR §9 — the diagram's REVIEWING→PR_OPEN arrow, gated |

There is deliberately **no** "G8 was clean" edge. A clean review parks the ticket in `REVIEWING` with
outcome `awaiting-pr-authorization`; `pr-authorized` is the only edge out and only a human supplies it.

### 5.4 `run()` has no path that publishes

Publication is captured in its own constructor closure reachable only from `openPullRequest(auth)`,
which additionally requires a non-empty `grantedBy` and `scope: 'open-pr'`. A test runs the full happy
path with a *working* publication port and asserts `pushes === 0` and `prs === 0`.

### 5.5 The iteration cap is a constant, not a config

`ITERATION_CAP = 3`, checked on entry to `FIXING`. Monotonic progress is checked at `VERIFYING`:
`|failing|` must strictly decrease against the previous measurement, which is seeded from the
baseline's failing count. Both are the driver's, never the model's. (TICKET-CALIBRATION §3a's *rework*
cap of 2 is explicitly "a config, not a constant" — it is not implemented here; see §6.)

### 5.6 Gates before refutation

`#stepReview` runs the gates first and reworks on a red exit code without ever calling the refuter.
cost-critique §2.5: never pay a model to confirm an exit code. Tested — three red rounds, zero
refuter calls, zero judgment calls, zero `git diff --stat` calls.

---

## 6. What I could not verify

Stated plainly, because an admitted gap beats a fake pass.

1. **No real port is wired, so nothing here is verified against a real engine, oracle, or repo.** That
   is the ticket's design, but it means every claim in §3 is a claim about the driver's own structure,
   not about an end-to-end run. In particular: the default call estimates in
   `DEFAULT_CALL_ESTIMATES` are **placeholders derived from the cost-critique §4 decomposition, not
   measurements.** Since an unavailable reading is charged the estimate, a `degraded` ledger's total
   is only as good as those numbers. They must be re-derived from real telemetry before any batch-two
   cost claim.
2. **The ~3.3M/ticket saving is unmeasured and unmeasurable from this branch.** The telemetry that
   would measure it is a concurrent job. Nothing here should be cited as evidence that the tax fell.
3. **`AdjudicationLog`'s cross-packet rationale check has a known false positive.** A genuinely
   recurring defect class can honestly earn the same sentence twice, and that escalates the ticket.
   I judged escalation the cheap side of the trade and did not build a suppression mechanism; if it
   fires spuriously in practice, that is a finding, not a bug to paper over.
4. ~~**The rework caps of TICKET-CALIBRATION §3a (2 PR rounds) and §3b (2 QE cycles) are not
   enforced.**~~ **Closed 2026-08-15** on `work/cost-driver-rework-caps`. Both caps now count and bind:
   `prReworkRounds` and `qeCycles` are separate counters on the checkpoint, `qe-cap-hit` is emitted
   rather than dead, and a spent PR cap emits the new `pr-cap-hit` edge (`PR_OPEN → ESCALATED`, cited
   to §3a). Neither counter resets on a rework loop — `#clearLoopStages()` invalidates the previous
   pass's output, not the ticket's allowance. Four decisions worth not re-litigating:

   - **The PR cap is a config key; the QE cap is a constant, and the asymmetry is the charter's.**
     §3a step 5 says "at most **2 rework rounds** (a config, not a constant)" in as many words; §3b
     step 5 says only "at most 2 QE cycles per ticket". §3b is also where NORTH-STAR §2's number is
     decided (*QE first-try pass at this gate*), so a knob there is a knob on the metric — raise the
     cycle count and every ticket eventually passes. Note this does **not** contradict the
     "orchestrator-enforced caps are constants" convention: ARCHITECTURE §6's enforced-by-the-
     orchestrator list is iteration cap + monotonic progress, budget, clustering, and the
     failure-mode label. Neither rework cap is on it. A config is still not a suggestion to the
     model, which never sees either number.
   - **`CHECKPOINT_SCHEMA_VERSION` bumped 1 → 2, counters required, no optional fallback.** A v1
     checkpoint was written by the build that let `prCommentRework()` run unbounded, so its ticket
     may already have spent any number of rounds; defaulting the absent field to 0 hands exactly
     those tickets a fresh allowance — the cap failing open on the population it exists to bound, and
     silently, since a defaulted 0 is byte-identical to a measured 0. This is the
     `expectedAssertionIds`-defaulted-to-`[]` shape, refused here. The cost is real and accepted: any
     in-flight v1 checkpoint is now refused, and `UnknownCheckpointVersionError` already names the two
     honest ways out ("migrate the checkpoint or start the ticket from INTAKE"). No real port is
     wired, so no such checkpoint exists yet — the cheapest moment this bump will ever have.
   - **`pr-cap-hit` is a new edge rather than a reuse of `human-rejects`.** That edge is
     ARCHITECTURE §6's and demands a failure-mode label, whose table §6 makes the input to prompt and
     pattern-library work. A spent cap is the bot giving up on its own budget, not a human's verdict;
     filing it as one would poison that table with rows no human wrote. The table's design is that
     the trigger names *why*, so a distinct why earns a distinct edge. `TRANSITIONS` is 34 edges now,
     re-pinned in `states.test.ts`.
   - **The counter advances only after the edge is probed.** `#countReworkRound` does the pure
     table lookup first, so `prCommentRework()` from a state with no such edge throws without
     burning a round. Incrementing first would leave the counter unsaved and disagreeing with the
     checkpoint, and a cap that miscounts in the *strict* direction escalates tickets that were owed
     another round.

   **Mutation-checked, four mutations, each reproduced** (137 driver tests, all green unmutated):
   PR cap disabled → **5 red**; QE cap disabled → **2 red**; counters not persisted across a resume →
   **3 red**; increment moved before the edge probe → **1 red**.

   What this still does **not** verify: no watcher, PR thread, or Jira workflow calls these methods —
   the caps are enforced against fakes, exactly as §6.1 says of everything else in this package. The
   §3a/§3b *ingest* and *classify* steps (comments into the §3.7 lanes) remain unbuilt; only the cap
   and the escalation are.
5. **Clustering is a stub by design and untested against real ticket grouping.** `ClusterIndex.assign`
   is called and its result is discarded; nothing in this driver acts on a cluster id. The ladder is
   deliberately sequential (cost-critique §2.6), so this is correct for now and wrong later.
6. **Cross-platform claims are argued, not executed on Windows.** No `.pathname`-as-path, no shell
   tools, `path.join` throughout, BOM stripped on read, `\n` on write, ticket keys restricted to a
   portable character set with `..` rejected (all tested) — but the suite ran only on macOS
   (darwin 25.5.0). The file stores were exercised against real temp directories, not a mock.
7. **Concurrency is not addressed.** One `TicketDriver` per ticket per process is assumed. Two drivers
   on the same checkpoint file would race; nothing locks.
8. **Two campaign-level behaviours are asserted only in-process.** "A fresh Campaign on the same store
   refuses" is tested with `InMemoryHaltStore` and `FileHaltStore` separately, but no test spawns a
   second OS process — because spawning processes was out of scope for this ticket.
9. **`pnpm-lock.yaml` gained two lines** (`packages/driver: {}`). `pnpm-workspace.yaml`'s `packages/*`
   glob already covers the new package so that file was not touched, but pnpm registered the importer
   in the lockfile during the gate run. It is committed because a `--frozen-lockfile` install would
   otherwise fail; flagging it since concurrent jobs adding packages will touch the same region.
10. **No file was created at the repository root**, and no existing package, script, or root
    `package.json` was modified. `git status` shows exactly `packages/driver/`, this report, and the
    lockfile line.
11. **The two repo-shape gates could not be run on this branch.** `node scripts/check-repo-shape.mjs`
    and `node scripts/check-doc-links.mjs` are specified in the brief but `scripts/` does not exist on
    `work/cost-driver` — the branch predates the docs reorg, so this worktree still carries the 57
    root markdown files and has no `docs/INDEX.md` to add a line to. Both scripts exist on `main`.
    They will run for the first time when this branch is rebased or merged, and the merge should
    expect to move this report to whatever path the reorg gives it and index it there. Nothing here
    creates a root file, so the shape rule itself is satisfied — it simply could not be *executed*.
12. **The two holes in §3.4 were found by attacking the guarantees, not by the mutation suite.** Four
    mutations all reproduced, and neither hole moved any of them. Treat the mutation table as evidence
    that the tests are not vacuous, never as evidence that a property is exhaustively enforced. The
    natural next attack surface, untried here: the ports the driver does **not** gate or project —
    `OracleRunner`, `GateRunner`, `SpecCompiler`, `ClusterIndex`, `JobReportReader`,
    `RefuteReportReader`. They are trusted by design, and that design is an assumption, not a proof.

---

## 7. Governance

Nothing was pushed. No PR was opened. No Jira write exists in this package. The work is committed on
`work/cost-driver` and awaits the user's review (NORTH-STAR §9).
