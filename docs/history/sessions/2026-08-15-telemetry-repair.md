# Telemetry repair — finishing `work/cost-telemetry`

**Date:** 2026-08-15 · **Branch:** `work/cost-telemetry` · **Predecessor:**
[`2026-08-15-telemetry.md`](./2026-08-15-telemetry.md)

An adversarial refuter found eight defects in the first telemetry pass, all with
executed evidence. A repair agent fixed most of them and was killed mid-task at
`13709ce WIP — INCOMPLETE, DO NOT MERGE`. This is the completion.

The stake is stated in `TICKET-CALIBRATION.md` §9, which opens with **"Measure
before promising"**: an instrument that fabricates measurements is worse than no
instrument, because it launders an estimate into a fact.

## What the WIP commit had already fixed

- **BLOCKER 1** — `aggregateMetrics([])` returns `unavailable`, and
  `zeroCallDeclarations` was introduced so a *declared* zero stays `measured(0)`.
- **BLOCKER 2** — the preflight probe's model call enters the accumulator
  (`provider.ts`), and `ProviderProbeResult.invocation` is a required field so
  every return site in `provider-probe.ts` has to answer.
- **SERIOUS 3** — `ModelCallTelemetry` added; `iteration.n` numbers **model
  calls**, and a producer publishing totals without a breakdown gets one
  `attempt-total` row saying so rather than an invented division.
- **SERIOUS 6** — `cursor.ts` selects by `type: "result"`, rejects arrays, tries
  the whole-buffer parse before the line scan, and fails closed with a new
  `harness-output-unwrappable` refusal cause naming the harness.
- **ADVISORY 8** — the `unavailable` variant carries `value: 'unmeasured'`, a
  **string**, so a persisted record read with `?? 0` yields `'unmeasured'`
  rather than a number.

It had **not** finished: two suites were left red (the runner's telemetry test
was stale against its own new API, and a duplicate `REFUSAL_CAUSES.length`
assertion in `fix-agent` was not moved with its sibling), SERIOUS 4 and 5 were
untouched, and ADVISORY 7 existed as an unwired, untested module.

## What this session added

### The blocker-1 class, hunted past the line it was found on

Four more sites, three of them live defects:

1. **`telemetryInputFromFixOutcome`, the branch next door.** When a chain's
   attempts were all silent and the *outer* outcome carried a record, the silent
   attempts were dropped and the total typed `measured` with
   `unmeasuredSegments: 0` — blocker 1 exactly, one branch away. Both facts are
   now kept: the measured subtotal **and** one segment per silent provider.
2. **A contradictory zero declaration.** `invocations: 0` with `calls: []` emits
   no row, so an attempt claiming zero calls while carrying non-zero or
   unavailable totals had its numbers vanish into a confident zero.
   `isCredibleZeroDeclaration` now requires the claim to be self-consistent;
   a contradiction is counted as unmeasured rather than resolved either way.
3. **`{...input, unmeasured: [...]}`.** Two call sites spread an input and then
   *assigned* `unmeasured`, silently discarding the segments the input already
   carried — "an absence overwrites a fact", in an object literal.
   `withExtraUnmeasured` appends.
4. **The presentation layer.** `renderTelemetrySummary` printed
   `model calls: 0` for an `iterations` field nobody had written. A confident
   count derived from an absence; now `NOT RECORDED`.

### The `invoke(` enumeration (BLOCKER 2 class)

Three call sites in `packages/fix-agent/src`, each accounted for:

| site | path | accounting |
| --- | --- | --- |
| `provider.ts:543` (via `invokeInScratch`) | fix + retry | in the accumulator, one row per call |
| `provider-probe.ts:226` | capability probe | in the accumulator since the WIP commit; **now tested** |
| `scratch.ts:74` (via `classify.ts:217`) | live classification | **outside any accumulator** |

The third is the one the brief was asking about. `createCursorInvoker` measures
it; `invokeInEmptyScratch` drops it, because nothing downstream can carry it —
the runner's `Classifier` contract returns `{ok, classification}` with no
accounting field, and that contract is frozen for this round. **The loss is
stated rather than silent**: `runTicket` records step 1 as an explicit unmeasured
segment whenever a classifier is injected, so a run that classified with a model
reports INCOMPLETE with that call named, never a zero. Closing it for real means
widening `ClassifierResult`, which is a contract change and is deliberately not
made here. The drop point carries a comment saying so.

### SERIOUS 4 — the vacuously passing tests

Both new provider tests opened with `if (!outcome.ok || !outcome.telemetry) return;`
— an exemption, not a guard: a mutant that never attached telemetry ran zero
assertions and reported pass. Replaced with a `telemetryOf` helper whose first
line is `expect(outcome.telemetry).toBeDefined()`; the narrowing `throw` after it
can never be what decides the verdict. Mutation-confirmed: deleting the
`telemetry` field from `finishPatch` now fails 4 tests.

### SERIOUS 5 — the loosened assertion

`cursor-spawn.test.ts` had `toEqual` → `toMatchObject`. Restored to exact shape
and extended to pin the telemetry record on the **plain-text path** (the one
covering "cursor did not emit JSON"), where usage must come back `unavailable`
with its reason — a loosened assertion stops pinning what is *not* there.

### ADVISORY 7 — the read path, wired and tested

`packages/cli/src/telemetry.ts` existed and nothing called it. Now:

- **`wcag run`** prints the accounting on every human-readable run, not behind a
  flag.
- **`wcag telemetry --input <run.json>`** reads it back off a stored artifact.
  Exit `0` = every segment measured, `1` = incomplete, `3` = no telemetry block
  at all (never rendered as zero).
- 19 CLI tests, including a structural one asserting that no rendering shows a
  figure without the completeness verdict above it.

### ADR 0005

Added the measured disjointness of `inputTokens` and `cacheReadTokens` —
constant-sum across three runs of the same prompt, which is what makes raw
summation correct and the metric cache-*neutral*. It was assumed and never
written down. `effectiveTokens` itself is unchanged.

## Mutation results

Every guard was deleted and the suite re-run. **19 of 19 mutants go red.**
Three were green on the first pass and are now covered:

- `withExtraUnmeasured` replacing instead of appending — no test had two
  different absences in one chain.
- `isRecord` admitting arrays — invisible at the envelope (an array has no
  `type` key either way), visible at `usage`: an array read as a record reports
  "missing one or more token fields" instead of "omitted usage".
- The fixer-throw segment — the first mutant chosen for it was **semantically
  inert** (it added a redundant zero-declaration beside a segment that already
  forced `unavailable`). Replaced with a real one: deleting the segment.

## Gates

| gate | result |
| --- | --- |
| `pnpm build` / `pnpm typecheck` | clean |
| `pnpm test` | **1900 passed, 0 failed** (branch was 1852 with 6 red) |
| `node eval/phase2/run.mjs` | 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED, exit 0 |
| `node eval/phase4/verify-transforms.mjs` | 38/38, exit 0 |
| `git diff --check` | clean |

1852 → 1900 reconciles exactly as +48: runner +19 (telemetry +14, escalations
+5), fix-agent +10, cli +19.

## One expected number changed, deliberately

`packages/fix-agent/test/provider-select.test.ts` asserted
`REFUSAL_CAUSES.length === 15`. `harness-output-unwrappable` (SERIOUS 6) makes it
16, and the WIP commit had already moved the **sibling** assertion in
`@wcag-bot/assertion-spec`'s own suite without moving this one — which is why the
suite was red. One union, two counts; they must not drift.

## Not done here

- **`docs/INDEX.md` has no line for this report**, because neither
  `docs/INDEX.md` nor `scripts/check-repo-shape.mjs` exists on this branch: it
  predates the repo reorg, and its ADR still lives at `decisions/`, not
  `docs/decisions/`. Whoever merges to `main` must add two lines to the real
  index — this report and the predecessor's — and move the ADR edit to
  `docs/decisions/0005-effective-tokens.md`.
- **The classify path's spend is still unmeasured**, by the contract argument
  above.
