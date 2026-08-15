# 2026-08-15 — C6: structured JSON outputs for build jobs and refuters

**Ticket:** C6, TICKET-CALIBRATION.md §9's "structured outputs" lever. **Scope:** package + tests
only, no wiring into the runner/CLI, no root-level files.

## What was built

`packages/job-report/` — a new workspace package, zero new repo dependencies (see §"dependency
decision" below).

- `src/schema.ts` — `GateResultSchema` (discriminated union on `status`: `passed` / `failed` /
  `skipped`), `JobReportSchema`, `FindingSchema`, `RefuteReportSchema`, `SeveritySchema`,
  `RefuteDecisionSchema`.
- `src/errors.ts` — `ParseResult<T> = ParseSuccess<T> | ParseFailure`, the typed-failure contract.
- `src/validate.ts` — `parseJobReport(unknown)`, `parseRefuteReport(unknown)`. Accept either an
  already-parsed value or a JSON string (a job's stdout is text); never throw.
- `src/verdict.ts` — `buildAdjudicationPacket(job, refute)`, `SEVERITY_FLOOR`.
- `test/job-report.test.ts`, `test/refute-report.test.ts`, `test/verdict.test.ts` — 59 tests.

## The central design decision: what the schema must NOT reject

The ticket's own failure mode is explicit: STABLE-5's five builders all self-reported green while
carrying real defects (2/6/4 findings each). A schema that makes that shape *unparseable* would
hide it one layer earlier than prose did — the report would simply fail to validate, and nobody
would see the inconsistency that made it interesting. So `GateResultSchema` deliberately does
**not** cross-validate `status` against `exitCode`: `{ status: 'passed', exitCode: 1 }` parses
successfully. Catching that inconsistency is `buildAdjudicationPacket`'s job (it reads `exitCode`
only, ignoring the self-reported `status` word entirely for the "does this need judgment"
question), and `test/verdict.test.ts`'s `THE IMPORTANT ONE` block proves it end to end, including
the multi-gate 2/6/4-shaped case.

Every field the ticket named as "required, non-nullable" (`couldNotVerify`, `leftOpen`) has no
`.optional()` and no `.default()` anywhere in the schema or in this package's own code — zod's
`safeParse` fails a required field whether the key is missing or explicitly `undefined`, so there
is no code path that turns "the author said nothing" into `[]`. `test/job-report.test.ts` proves
the omission case for both fields, plus the `null` case (a wrong-shaped answer, still rejected —
not silently coerced to `[]` either).

A trap rediscovered mid-build, already documented for `assertion-spec` in CLAUDE.md: `z.string().min(1)`
accepts `'   '` because `.min(1)` counts characters, not meaning. Three tests caught it live
(`couldNotVerify: ['   ']`, a blank `scenario`, a blank `ticketKey`) before a `nonBlank()` helper
(`.refine(v => v.trim().length > 0)`) was applied to every string field in the schema. This is
exactly the class of "check that cannot fail" the ticket warns about — a `.min(1)` field reads as
validated while accepting the one input (whitespace) that defeats its own purpose.

## Field-name mapping to ARCHITECTURE.md §8

| This package | ARCHITECTURE §8 | Match |
|---|---|---|
| `GateResult.gate` | `gate_result.gate` | exact |
| `GateResult.status` | `gate_result.status` | exact (`gate_result.status` presumably carries the same three-way `passed/failed/skipped`; not itself specified further in ARCHITECTURE) |
| `GateResult.command` + `GateResult.exitCode` (or `.reason` when skipped) | `gate_result.detail jsonb` | this package keeps them as typed top-level fields rather than an untyped `jsonb` blob — a `detail` column populated with `{command, exitCode}` would reproduce this shape |
| `JobReport.ticketKey` | `run.ticket_key` / `ticket.key` | exact (camelCase vs snake_case) |
| `RefuteReport.reviewer` | `review_outcome.reviewer` | **renamed to match** — was `modelFamily` in an earlier draft; renamed because the ticket asks to reuse overlapping vocabulary, and `review_outcome.reviewer` is exactly "the identity that reviewed this", which for a refuter is its model/family string |
| `RefuteReport.decision` | `review_outcome.decision` | **renamed to match** — was `verdict` in an earlier draft; renamed specifically to avoid colliding with `run.verdict`, which is the oracle's `pass`/`fail`/`inconclusive` vocabulary and is a different axis entirely (two vocabularies writing into one field is a documented CLAUDE.md defect class) |
| `RefuteReport.findings[]` | `review_outcome.failure_mode` + `review_outcome.notes` | **no 1:1 match, documented instead of forced.** `review_outcome` is a single-row summary (one `failure_mode`, one `notes` string); `findings` is the granular, file:line-addressable list CURSOR-PLAYBOOK §3 asks for. A consumer writing an actual `review_outcome` row would derive `failure_mode` from the highest-severity finding's `scenario` and `notes` from a join of all `findings[].scenario` — but forcing that collapse into this package's own type would throw away the file:line addressability the ticket explicitly wants. |
| `JobReport.claims` / `.couldNotVerify` / `.filesTouched` / `.leftOpen` | *(no column today)* | These are new concepts this ticket introduces — TICKET-CALIBRATION §9's lever 3 itself, not a restatement of an existing column. The natural home, if/when wired in (a later ticket, per "what not to do"), is a new `job_report jsonb` column on `iteration` (parallel to the existing `verify_result jsonb`), or a `detail`-shaped extension of `gate_result` for the per-gate half. Not built here — this ticket is schema + tests only. |

## Severity floor

```ts
export const SEVERITY_FLOOR: Severity = 'medium';
```

**Admitted gap, stated in the doc comment on the constant itself:** this is a prior, not a
calibrated number. TICKET-CALIBRATION.md §9 (lever 3b, adopted from the cost critique) says
plainly, about the sibling case of spot-check sweeps: *"'clean track record' does not exist yet by
the system's own definition: track record = QE-gate ledger rows ... and the denominator is
currently zero."* The same is true here — there is no ledger of which finding severities actually
preceded a QE rework request. `'medium'` was chosen because CURSOR-PLAYBOOK.md §3's refute brief
asks four specific questions (vacuous pass, an unfalsifiable check, a weakened test, an unmeasured
number) and none of the four reads as `'low'` on this package's four-point scale — `'low'` is
reserved for wording/style nits that do not touch correctness.

**What would calibrate it**, per the constant's doc comment: once QE-gate ledger rows exist
(TICKET-CALIBRATION §3b), measure whether any `'medium'`-severity finding ever preceded a QE
rework request across a real sample. If none did, raise the floor to `'high'` under NORTH-STAR §7's
promotion/demotion rule. Until then this is a documented guess, not a fact.

One addition beyond the ticket's stated four triggers: `buildAdjudicationPacket` also routes to
judgment when `refute.decision === 'refuted'` even if every attached finding is below the floor.
Rationale in the doc comment: the floor is tuned for *silence* (how loud does an unnoticed defect
have to be before it needs a human), not for *disagreement* — a refuter that explicitly decided
"this is wrong" and only attached low-severity findings is still a refuter saying no, and routing
that through a floor built for the other case would let an explicit refutation get silently
absorbed. `test/verdict.test.ts`'s `a "refuted" decision routes to judgment even with only
below-floor findings attached` proves this is reachable and distinct from the floor check.

## Dependency decision: zod, not hand-rolled

`zod@^4.0.5` is already a direct dependency of `@wcag-bot/assertion-spec` (and transitively used
by every package that imports its schemas), so adding it to `job-report`'s `package.json` adds
**zero new packages to the workspace's dependency graph** — `pnpm install` resolved it from the
existing lockfile entry, and `git diff pnpm-lock.yaml` shows only the new package's own importer
block. The alternative precedent in this repo, `packages/inference/src/validate.ts`, hand-rolls its
validation with no schema library — that idiom fits its problem (validating one flat classifier
answer against a closed catalogue) but does not fit this one: `JobReport`/`RefuteReport` are
richer, nested, and need exactly the primitives `assertion-spec`'s `schema.ts` already leans on —
discriminated unions (`GateResult`'s three-way status), cross-field `superRefine` (the
`decision === 'refuted'` ⇒ `findings.length > 0` check), and a `nonBlank` refine repeated across a
dozen fields. Hand-rolling all three again would restate `assertion-spec`'s already-solved
problem, which is exactly what CLAUDE.md's history warns against ("do not restate the oracle's
data" — the same argument applies to restating a validation idiom).

## Gates — verbatim output

```
$ pnpm build
$ pnpm -r build
Scope: 22 of 23 workspace projects
eval/review-ledger build$ tsc -p tsconfig.json
packages/aria-at-data build$ tsc -p tsconfig.json
packages/assertion-spec build$ tsc -p tsconfig.json
packages/job-report build$ tsc -p tsconfig.json
packages/aria-at-data build: Done
eval/review-ledger build: Done
packages/job-report build: Done
packages/assertion-spec build: Done
packages/gate0 build$ tsc -p tsconfig.json
packages/gate0 build: Done
packages/inference build$ tsc -p tsconfig.json
packages/a11y-verify build$ tsc -p tsconfig.json
packages/inference build: Done
packages/a11y-verify build: Done
packages/runner build$ tsc -p tsconfig.json
packages/mcp-server build$ tsc -p tsconfig.json
packages/mcp-server build: Done
packages/runner build: Done
packages/codemod build$ tsc -p tsconfig.json
packages/jira-adapter build$ tsc -p tsconfig.json
packages/scm-adapter build$ tsc -p tsconfig.json
packages/jira-adapter build: Done
packages/scm-adapter build: Done
packages/codemod build: Done
packages/fix-agent build$ tsc -p tsconfig.json
packages/fix-agent build: Done
packages/cli build$ tsc -p tsconfig.json
packages/cli build: Done
```

```
$ pnpm typecheck
$ pnpm -r typecheck
Scope: 22 of 23 workspace projects
packages/aria-at-data typecheck$ tsc -p tsconfig.json --noEmit
eval/review-ledger typecheck$ tsc -p tsconfig.json --noEmit
packages/job-report typecheck$ tsc -p tsconfig.json --noEmit
packages/assertion-spec typecheck$ tsc -p tsconfig.json --noEmit
packages/aria-at-data typecheck: Done
packages/job-report typecheck: Done
eval/review-ledger typecheck: Done
packages/assertion-spec typecheck: Done
packages/gate0 typecheck$ tsc -p tsconfig.json --noEmit
packages/gate0 typecheck: Done
packages/a11y-verify typecheck$ tsc -p tsconfig.json --noEmit
packages/inference typecheck$ tsc -p tsconfig.json --noEmit
packages/inference typecheck: Done
packages/a11y-verify typecheck: Done
packages/runner typecheck$ tsc -p tsconfig.json --noEmit
packages/mcp-server typecheck$ tsc -p tsconfig.json --noEmit
packages/mcp-server typecheck: Done
packages/runner typecheck: Done
packages/jira-adapter typecheck$ tsc -p tsconfig.json --noEmit
packages/codemod typecheck$ tsc -p tsconfig.json --noEmit
packages/scm-adapter typecheck$ tsc -p tsconfig.json --noEmit
packages/jira-adapter typecheck: Done
packages/scm-adapter typecheck: Done
packages/codemod typecheck: Done
eval/e2e typecheck$ tsc -p tsconfig.json --noEmit
packages/fix-agent typecheck$ tsc -p tsconfig.json --noEmit
packages/fix-agent typecheck: Done
eval/e2e typecheck: Done
eval/fix-agent typecheck$ tsc -p tsconfig.json --noEmit
packages/cli typecheck$ tsc -p tsconfig.json --noEmit
eval/fix-agent typecheck: Done
packages/cli typecheck: Done
```

```
$ pnpm --filter @wcag-bot/job-report test
$ vitest run

 RUN  v3.2.7 .../packages/job-report

 ✓ test/verdict.test.ts (11 tests) 2ms
 ✓ test/refute-report.test.ts (17 tests) 3ms
 ✓ test/job-report.test.ts (31 tests) 5ms

 Test Files  3 passed (3)
      Tests  59 passed (59)
```

```
$ pnpm test        # pnpm -r test, ~224s wall-clock
packages/aria-at-data test:     Test Files  1 passed (1)   Tests  17 passed (17)
eval/review-ledger test:        Test Files  1 passed (1)   Tests  45 passed (45)
packages/assertion-spec test:   Test Files  4 passed (4)   Tests  64 passed (64)
packages/job-report test:       Test Files  3 passed (3)   Tests  59 passed (59)
packages/gate0 test:             Test Files  5 passed (5)   Tests  84 passed (84)
packages/inference test:        Test Files  6 passed (6)   Tests  126 passed (126)
packages/a11y-verify test:      Test Files 33 passed (33)   Tests  461 passed (461)
eval/mosaic test:                Test Files  1 passed (1)   Tests  60 passed (60)
packages/mcp-server test:       Test Files  6 passed (6)   Tests  64 passed (64)
packages/runner test:           Test Files  8 passed (8)   Tests  120 passed (120)
packages/jira-adapter test:     Test Files  9 passed (9)   Tests  166 passed (166)
packages/codemod test:          Test Files 13 passed (13)  Tests  253 passed (253)
packages/scm-adapter test:      Test Files  7 passed (7)   Tests  147 passed (147)
eval/e2e test:                   Test Files  1 passed (1)   Tests   12 passed (12)
packages/fix-agent test:        Test Files 10 passed (10)  Tests  171 passed (171)
packages/cli test:               Test Files  1 passed (1)   Tests   32 passed (32)
eval/fix-agent test:             Test Files  1 passed (1)   Tests   21 passed (21)

Total: ~1,902 tests, 0 failed, across the 17 vitest-based projects shown above
(job-report contributing the 59 new ones).
```

**Correction (added during the structured-outputs repair pass, 2026-08-15):** the
line above originally read "pnpm -r test, all 22 packages" and "across every
package" — both wrong. `pnpm -r test` is in scope for 22 of the workspace's 23
projects (the 23rd being the root package itself, excluded so its own `"test":
"pnpm -r test"` script doesn't recurse into itself), but only 18 of those 22
define a `test` script at all: the 17 vitest-based ones in the transcript above,
plus `eval/phase3`'s `node score.mjs --self-test`, which isn't shaped like a
vitest summary and was left out of this excerpt rather than mislabeled as one.
The other 4 (`eval/phase4`, `eval/phase5`, `eval/resolve-live`, and
`eval/phase2`, which is invoked directly via `node eval/phase2/run.mjs` rather
than a package script) legitimately have no `test` script — `pnpm -r test`
skips them without error, which is correct pnpm behaviour, not a gap. See
`docs/history/sessions/2026-08-15-structured-outputs-repair.md` for the full
repair record this correction is part of.

No existing test's expected number moved. `packages/job-report` is the only new test suite; every
other package's count matches what was already green before this change (this session did not
touch any file outside `packages/job-report/`, `pnpm-lock.yaml`, and this report — confirmed by
`git status --short`, reproduced below).

```
$ git status --short
 M pnpm-lock.yaml
?? packages/job-report/
?? docs/history/sessions/2026-08-15-structured-outputs.md
```

```
$ git diff --check && git diff --cached --check && echo CLEAN
CLEAN
```

## Garbage inputs tested (the ticket's "test the garbage" requirement)

`test/job-report.test.ts` and `test/refute-report.test.ts` each run a parameterised block over,
for `parseJobReport`:

- unparseable JSON text (`'{not json'`), a bare number, a bare non-JSON string, `null`,
  `undefined`, an array where an object was expected, `{}`, a wrong `schemaVersion`, `ticketKey`
  as a number, `ticketKey` as whitespace, `gates` as a non-array, a boolean, a gate entry missing
  its required `gate` field.

And for `parseRefuteReport`:

- truncated JSON (`'{"decision": '`), a bare number, `null`, `undefined`, an invalid `decision`
  word, `findings` as a non-array, `schemaVersion` omitted.

Every case asserts three things, not just "did not throw": `result.ok === false`, at least one
issue is present, and every issue's `message` is a non-empty string — so a validator that silently
swallowed the garbage into an empty issues array (itself a form of "check that cannot fail") would
also fail these tests.

## What I could not verify

- **No real cursor-agent job or refuter has emitted this shape yet.** This package validates a
  contract; it does not prove any real job will populate `couldNotVerify`/`leftOpen` honestly
  rather than reflexively writing `[]` to both. A schema can make omission impossible; it cannot
  make honesty structural. That is a prompting/brief concern for whatever ticket wires this in.
- **The severity floor (`'medium'`) is an explicit guess**, stated as such in its own doc comment
  and in this report — there is no ledger data yet to check it against (see "Severity floor"
  above). I did not invent a false calibration to make this look more finished than it is.
- **I did not run this against a real `cursor-agent` or refuter subprocess** — no such integration
  exists yet per this ticket's own "what NOT to do" (no wiring into the runner/CLI). The tests
  exercise the schema and the routing function directly with hand-built fixtures, not a live job's
  actual stdout.
- **The ARCHITECTURE §8 mapping table is a design proposal, not a built migration.** No `jsonb`
  column or migration was added to any database in this session — ARCHITECTURE §8's tables are
  described in that document as a data model, not (as far as I found) backed by a live schema in
  this repo; I did not locate an actual SQL migration file to reconcile against, so the mapping
  table above is derived only from ARCHITECTURE.md's prose column list.
- **I did not exhaustively fuzz zod's own edge cases** (e.g. cyclic objects passed as `input`,
  `Symbol` values inside arrays, `BigInt` line numbers). The garbage-input tests cover the specific
  shapes this ticket's failure-mode section calls out (booleans/words standing in for numbers, null
  vs. omission, malformed JSON) — they are not a general zod conformance suite.
- **`pnpm test`'s wall-clock (~224s) and the workspace-wide test counts are this run's numbers**,
  not a re-run for stability; I did not run the full suite twice to check for flake, since nothing
  in `packages/job-report` shares state with the browser-driven gates elsewhere in the tree and
  the full-suite run was only to confirm no existing test moved.

## Files touched

- `packages/job-report/package.json`, `tsconfig.json`
- `packages/job-report/src/{schema,errors,validate,verdict,index}.ts`
- `packages/job-report/test/{job-report,refute-report,verdict}.test.ts`
- `pnpm-lock.yaml` (new package's importer block; `pnpm install`)
- `docs/history/sessions/2026-08-15-structured-outputs.md` (this file)

No file under `packages/runner/**`, `packages/fix-agent/**`, `packages/skills/**`,
`packages/ledger/**`, `scripts/**`, `CLAUDE.md`, or any `SESSION-REPORT-*.md` was touched. No root
markdown file was created.
