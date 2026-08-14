# SESSION-REPORT — Ticket C: `eval/review-ledger/`, the instrument that gives precision-at-merge a denominator

Branch `work/C-review-ledger`, on top of `main` @ `feb690c`.

## What this is

Before this session, the acceptance-rate targets in the roadmap (≥50 PRs at ≥98%) were planned
against a statistic with a zero denominator — nothing recorded a human review verdict. This ticket
builds the recorder and nothing else: it does not review, score, judge, or predict. It **records what
a human decided**, append-only, and computes a rate over what has actually been recorded.

`packages/ledger` (the run-outcome ledger, referenced by the ticket) does not exist on this checkout —
it lives only on the unmerged `learn/L0-ledger` branch. I read it there (`git show
learn/L0-ledger:packages/ledger/src/*.ts`) for the file-handling idiom (zod-validated records,
append-only JSONL writer with `mkdir({recursive:true})` + `appendFile`, a `readAll` that tolerates a
missing file as `[]`) and built a sibling from scratch inside `eval/review-ledger/`, importing nothing
from it, per the ticket's instruction not to extend or reuse it.

## What I built

`eval/review-ledger/` — a new pnpm workspace package (`@wcag-bot/eval-review-ledger`), matching the
`build` / `typecheck` / `test` script convention every other package in this repo uses, so the root
`pnpm build` / `pnpm typecheck` / `pnpm test` pick it up automatically (`pnpm-workspace.yaml` already
globs `eval/*`).

| File | Purpose |
|---|---|
| `src/types.ts` | The verdict schema, verbatim from the ticket: `zod` `.strict()` objects for `ticket`/`run`/`pr`, the `VERDICTS` and `FAILURE_MODES` enums (exactly the three / seven values — no additions), an ISO-8601-UTC timestamp check, a `superRefine` enforcing the `failureMode` ↔ `verdict` pairing in both directions, and a "reviewer is an identifier" guard (no line breaks, no stray whitespace). `parseReviewVerdict` throws a typed `InvalidReviewVerdictError` carrying every issue path + message — never coerces, never silently drops a field. |
| `src/writer.ts` | `createReviewLedger(path)` — exactly two operations, `append` and `readAll`. `append` calls `parseReviewVerdict` **before** touching the filesystem, so a refused candidate never partially writes. `readAll` returns `[]` on `ENOENT` (an empty ledger is a legitimate state, not an error) and splits on `/\r?\n/` so a CRLF-written file reads identically to an LF one. |
| `src/record.ts` | `buildReviewVerdictCandidate` / `recordVerdict` — fills `schemaVersion`, `recordedAt` (default `now()`), and a derived `verdictId` (`sha256(ticket.key\|run.specId\|recordedAt)`, deterministic) so a caller only ever supplies the parts a human actually decided. `fillReviewVerdictDefaults` does the same for a hand-written JSON file read by the CLI. Neither ever fills `verdict`, `failureMode`, or `reviewer` — a human supplies those or the write is refused. |
| `src/stats.ts` | `collectReviewLedgerStats` — total, counts per `verdict`, counts per `failureMode`, `precisionAtMerge` (`accepted / total`), and a `failureModeRate` (share of each mode among verdicts that carry one). Both rates return a **typed refusal** (`{status:'no-observations', reason}`) instead of a number when their denominator is zero. |
| `src/commands.ts` / `src/cli.ts` | `review-ledger record --input <file\|-> --ledger <path>` and `review-ledger stats --ledger <path>`. Two operations, full stop — no `--edit`, `--amend`, or `--fix` flag exists anywhere in the usage text or the dispatcher (`run('edit'\|'amend'\|'fix'\|'delete')` all return exit 2, usage). `--ledger` has no default on either command, matching `packages/ledger`'s convention that a store location must be stated, never guessed. |
| `src/index.ts` | Barrel export of the above, for tests and any future caller. |
| `test/review-ledger.test.ts` | 37 tests (below). |

## The empty-ledger refusal, exactly

```
$ review-ledger stats --ledger /tmp/demo-review-ledger/verdicts.jsonl
review-ledger stats: 0 verdict(s)
  by verdict:
    accepted: 0
    accepted-with-changes: 0
    rejected: 0
  by failureMode:
    wrong-fix: 0
    ...
  precision-at-merge:
    NO OBSERVATIONS — ledger has 0 recorded verdicts; precision-at-merge is undefined, not 0
  failure-mode rate (share of rejected + accepted-with-changes):
    NO OBSERVATIONS — ledger has 0 rejected/accepted-with-changes verdicts; failure-mode rate is undefined, not 0
$ echo $?
3
```

Three things by design, not accident:

- `precisionAtMerge` and `failureModeRate` are each a **discriminated union**
  (`{status:'ok', rate, numerator, denominator}` or `{status:'no-observations', reason}`), so a caller
  cannot read `.rate` off a refusal without TypeScript narrowing first — the type system, not just the
  string, refuses to let "no observations" collapse into a number.
- The **counts** (`byVerdict`, `byFailureMode`) still print as `0` when the ledger is empty — that is a
  real, correct count (zero verdicts recorded), not a rate over a zero denominator. Only the two
  **rates** refuse.
- The CLI exits `3` for an empty-but-successfully-read ledger, distinct from `0` (has data) and `1`
  (refused write) — a script cannot mistake "ran, saw nothing" for "ran, computed a rate."

Once real verdicts exist, the same command reports a real percentage — verified live (see below): a
ledger with one `accepted` and one `rejected` (`wrong-fix`) prints `precision-at-merge: 50.0% (1/2)` and
`failure-mode rate ... wrong-fix: 100.0%`.

## Negative-control cases actually written (schema violations, each independently refused)

All in `test/review-ledger.test.ts`, describe block `"schema: negative control"` plus a few more spread
through the file:

1. `failureMode: null` on a `rejected` verdict — refused.
2. `failureMode` set (non-null) on an `accepted` verdict — refused.
3. `failureMode: 'not-a-real-mode'` (outside the seven-value enum) — refused.
4. Missing `pr.url` — refused.
5. Missing `run.specId` — refused.
6. `verdict: 'pending'` (unknown value, the "no pending state" rule) — refused.
7. Missing `ticket.key` — refused.
8. Missing `reviewer` entirely — refused.
9. `reviewer` containing a newline (prose, not an identifier) — refused.
10. `recordedAt` with a non-UTC offset (`+05:30`) or a non-date string — refused.
11. A `recordVerdict` call for `rejected` with no `failureMode` supplied — refused, with the message
    naming the missing field.

And the **structural** guarantee the ticket calls out by name — a refusal must be a refusal, not a
partial write:

- `append()` on each of the above rejects the promise, and a subsequent `readAll()` on that same ledger
  returns `[]` — the file was never created.
- A **good** record written first survives a **later** refused one in the same session (append-only
  is per-record, not all-or-nothing per process).
- `cmdRecord` (the CLI path) on a malformed input file exits `1`, prints the reason, and leaves the
  ledger file unwritten — checked by reading it back with a fresh `readAll()`.

## Positive controls (the vacuous-reader guard)

Per the ticket's warning about a reader that returns `{}` and would pass forever: `test/review-ledger.test.ts`'s first describe block writes one well-formed verdict of **each** of the
three `verdict` values to a real temp-file ledger, calls `readAll()`, and asserts:

- exactly 3 records come back;
- their `verdict` values, sorted, are exactly `['accepted', 'accepted-with-changes', 'rejected']` (not
  3× the same value, not an empty array that `toHaveLength(3)` alone wouldn't catch);
- the `rejected` record's `failureMode` is `'wrong-fix'` and the `accepted` record's is `null` —
  proving the reader distinguishes records, not just counts them;
- `collectReviewLedgerStats` on that same read-back counts each bucket correctly and computes
  `precisionAtMerge = {status:'ok', rate: 1/3, numerator:1, denominator:3}`.

A separate CRLF test writes a ledger file with `\r\n` line endings by hand and confirms `readAll()`
still parses both records — the cross-platform requirement.

## Gate output

```
$ pnpm build
... (19 packages incl. eval/review-ledger)
eval/review-ledger build: Done
... all Done, exit 0

$ pnpm typecheck
... (19 packages incl. eval/review-ledger)
eval/review-ledger typecheck: Done
... all Done, exit 0

$ pnpm test
...
eval/review-ledger test:  ✓ test/review-ledger.test.ts (37 tests) 16ms
eval/review-ledger test:  Test Files  1 passed (1)
eval/review-ledger test:       Tests  37 passed (37)
...
packages/aria-at-data     17 passed
packages/assertion-spec   29 passed
packages/gate0            84 passed
packages/inference       126 passed
packages/a11y-verify     458 passed
packages/mcp-server       64 passed
packages/runner          107 passed
packages/jira-adapter    159 passed
packages/codemod         253 passed
packages/scm-adapter     145 passed
packages/fix-agent       161 passed
packages/cli              32 passed
exit 0, 0 failures anywhere
```

I ran the full three-gate sequence twice: once as a baseline **before** touching anything (to confirm
the starting state was clean — it was, 1635 tests green) and once after (1672 tests green — the +37
from `eval/review-ledger`, zero regressions elsewhere, zero moved numbers in any other package).

## Scope discipline

`git status --short` at the end of the session:

```
 M pnpm-lock.yaml
?? eval/review-ledger/
```

The `pnpm-lock.yaml` change is the unavoidable `eval/review-ledger` → `zod` dependency entry from
`pnpm install` linking the new workspace package; it adds one importer block and nothing else (`git
diff pnpm-lock.yaml` is a 6-line addition). No file under `packages/`, `eval/e2e/`, or
`eval/phase*` was touched. `packages/ledger` does not exist on this branch to touch.

## What I could not verify

- **No live PR has ever been reviewed against this instrument** — by construction, since that is
  exactly the fact this ticket exists to fix. Everything above is verified against synthetic verdicts
  (the demo commands and the test fixtures), not a real reviewer's input. The instrument is ready to
  receive the first real row; it has not yet received one.
- I did not wire `review-ledger` into `packages/cli`'s `wcag` binary or into `packages/scm-adapter`'s
  PR flow — the ticket scopes this to a standalone instrument inside `eval/review-ledger/` and
  explicitly says not to modify other packages. A future session connecting "PR opened" →
  "human reviews it" → "`review-ledger record`" would need to decide where that invocation lives; I
  left no seam for it beyond the CLI being callable from anywhere (`node eval/review-ledger/dist/cli.js
  record ...` or `pnpm --filter @wcag-bot/eval-review-ledger exec review-ledger record ...`).
- `reviewer` validation is intentionally light (no newline, no leading/trailing whitespace) rather than
  a stronger "looks like a handle" heuristic — over-constraining an identifier format risks refusing a
  real reviewer's actual handle for a reason unrelated to the ticket's concern (prose vs. identifier). If
  a specific reviewer-id format (email, Jira username, GitHub handle) is later decided, tightening this
  is a one-line schema change, not a redesign.
- I did not add a "corrections" convenience (e.g., a helper that reads the ledger, finds a prior
  `verdictId` for the same PR, and appends a new row referencing it) — the ticket says a correction is
  "a new record," and I took that literally rather than building linkage that wasn't asked for.

---

## Fix round — four adversarial-review defects (2026-08-14)

An adversarial review of the uncommitted `eval/review-ledger/` work found four confirmed defects.
Fixed exactly those; nothing else touched.

### Defect 1 (High) — append onto a file with no trailing newline

**Problem:** if the ledger's last line lacked `\n`, `append` concatenated the new JSON onto it
(`{"old"}{"new"}`), and the next `readAll()` threw — the whole ledger became unreadable after a
successful, valid append.

**Fix:** `append` now checks whether the file is non-empty and lacks a trailing newline; if so, it
writes `\n` before the new record. Test: start from a file with no trailing newline, append, read
back both records.

### Defect 2 (High) — one partial line made the entire ledger unreadable

**Problem:** a crash mid-write left a truncated final line; `readAll()` threw, so `cmdStats` failed
hard and every valid record before it was inaccessible.

**Fix:** `readAll()` now returns `{ records, malformed: [{ lineNumber, reason }] }`. Malformed lines
are reported, not thrown over. `collectReviewLedgerStats` takes the malformed list and exposes
`malformedCount`; `formatReviewLedgerStats` prints `malformed line(s): N (ledger is not clean)` when
N > 0. The reader never mutates the file. Tests: trailing partial line, malformed line in the middle,
and `stats` surfacing the malformed count.

### Defect 3 (Medium) — `verdictId` collided across different human judgements

**Problem:** `deriveVerdictId` used only `ticket.key + run.specId + recordedAt`, so two genuinely
different verdicts at the same instant shared one id.

**Fix:** `verdict`, `failureMode`, and `reviewer` are now included in the hash. Test updated to
assert ids differ when any of those differ.

### Defect 4 (Medium) — pairing rule under-tested

**Problem:** tests covered `rejected → failureMode required` and `accepted → failureMode null`, but
not `accepted-with-changes` with `failureMode: null`.

**Fix:** added the missing negative control plus positive controls for all three verdict values in
both directions (`failureMode` required vs null).

### Explicitly rejected finding — no locking

Concurrent appends reordering records: not fixed. Comment in `writer.ts` notes that chronology is
recoverable from `recordedAt`, not file order, and a lock file would introduce a worse failure mode.

### Gate output (this fix round)

```
$ pnpm build
Scope: 19 of 20 workspace projects
eval/review-ledger build: Done
... all Done, exit 0

$ pnpm typecheck
Scope: 19 of 20 workspace projects
eval/review-ledger typecheck: Done
... all Done, exit 0

$ pnpm test
eval/review-ledger test:  ✓ test/review-ledger.test.ts (45 tests) 85ms
eval/review-ledger test:  Test Files  1 passed (1)
eval/review-ledger test:       Tests  45 passed (45)
packages/aria-at-data     17 passed
packages/assertion-spec   29 passed
packages/gate0            84 passed
packages/inference       126 passed
packages/a11y-verify     458 passed
packages/mcp-server       64 passed
packages/runner          107 passed
packages/jira-adapter    159 passed
packages/codemod         253 passed
packages/scm-adapter     145 passed
packages/fix-agent       161 passed
packages/cli              32 passed
exit 0, 0 failures anywhere
```

+8 tests in `eval/review-ledger` (37 → 45); monorepo total 1680 (was 1672). Zero regressions
elsewhere.

### What I could not verify (fix round)

- Did not reproduce a real crash mid-write on a production ledger — malformed-line behaviour is
  verified by hand-written truncated/partial fixtures in tests, not by killing a process mid-append.
- Did not verify concurrent append reordering — explicitly out of scope per the brief; only
  documented the limitation.
- No live PR review has been recorded against the fixed instrument; same gap as the initial session.
