# 2026-08-16 — branch verification: six idle branches, two merges, one extraction

**Task:** verify the six unmerged branches left by the 2026-08-15 triage
([branch-triage.md](../../branch-triage.md)) and merge whatever is needed and aligned with
[north-star.md](../../north-star.md). Adjudicated by Claude; every landed change is cursor-authored
code or documentation relocation, gate-verified, with the four instruments compared run-vs-run.

## Dispositions

| Branch | Disposition | Evidence |
|---|---|---|
| `work/I1-variance` | **Merged**, branch deleted, worktree removed | Harness reviewed (Wilson math against the classic 9/10 interval; errored draws are named non-successes; partials excluded; real `classifyLive`/`runTicket` seam; freeze-artifact guard). Lockfile gained the workspace importer. Gates green. |
| `docs/expert-plans` | **Merged** folded into `docs/plans/expert-2026-08-14/`, branch deleted, worktree removed | Root `plans/` would have bypassed both shape gates (the triage doc's own live example). History banner on `PM-ROADMAP.md`, FALSIFIED banner on `EM-DIFFICULTY-MECHANISM.md`, README fold note, eight INDEX entries. |
| `learn/FP-abstain` | **Stays; one commit extracted** | See below — the branch contains blocked L1 in its history, so it must never merge as-is. |
| `learn/L1-recall` | **Stays, blocked** | Roadmap: the degenerate node fingerprint blocks the class tier entirely. Unchanged. |
| `learn/L2-replay` | **Stays, frozen** | New measurement: **its history contains all of `learn/L1-recall`** (`git merge-base --is-ancestor`), so the L1 blocker applies transitively. Also still unrefuted. |
| `learn/S1-skills` | **Stays, frozen** | Sits on S0; roadmap freeze governs. Its worktree holds uncommitted material (modified `SESSION-REPORT.md`, untracked `research-scrapes/axe-rules.md`) — do not GC without preserving. |

## The FP-abstain adjudication

The branch is a stack: S0 → all of L1-recall → five tooling-fp commits. Merging it would carry the
frozen L1 machinery (ledger-exemplar prompt injection, fingerprint retrieval) onto `main`. A trial
cherry-pick of the three code commits onto `main` measured the extraction:

- `4cae9a5` (five-key `tooling-fp:` abstain family) — **conflicts** in five `inference` files: the
  tooltip-key collision is semantic (33→38 re-derivation vs `main`'s 34-key catalogue).
- `93a6590` (G1 pointer reset) — **clean**.
- `6479e19` (namespace coalesce) — **conflicts** in `cli`/`mcp-server` and edits
  `packages/ledger/src/exemplars.ts`, an L1-only file absent from `main`: inseparable from L1's tree.

The clean commit was cherry-picked to `main` (`-x`, original authorship) and verified:

| Instrument | Before (main) | After (main + pick) |
|---|---|---|
| `calibrate-full` | 92/106 FAILed, 14 abstained, 0 false-PASS, 11/123 false-FAIL | **byte-identical** (only the ephemeral server port differs) |
| `eval/phase2` | 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED | **byte-identical** |
| `eval/phase4` | 38/38 decidable | **byte-identical** |
| `eval/phase5` | 7 PR-READY / 3 escalated / 0 false PASS | **verdict-identical** (millisecond columns jitter) |

Both runs on the same tree at the same path, per the run-vs-run rule (phase5 specIds are
path-dependent; comparing across paths would manufacture findings).

**Refutation notes on the pick** (it changes G1 behaviour without moving `VERIFIER_VERSION` — the
known composition-not-behaviour hole already on the roadmap; the four-instrument comparison above is
the compensating measurement):

- It closes a real order-dependence: substrate `setup` clicks park the pointer over an element whose
  `:hover` state axe then grades — the tooltip shape. The reset applies to both G1 and G5's scans via
  the shared `scanWithAxe`, so regression diffs stay comparable.
- Residual 1: `mouse.move(0,0)` dispatches a real mousemove, so an element occupying the top-left
  pixel with a hover style would now be graded in *its* hover state — narrower and deterministic
  versus the arbitrary-position state it replaces. Noted, not fixed.
- Residual 2: a spec whose `setup` uses the legal `hover` verb to hold a surface open would have that
  state undone before the scan. Worst case is a can't-reproduce-baseline escalation (fail-closed),
  never a false PASS, because the reset is symmetric across baseline and post-fix runs. Measured:
  **zero** `do: 'hover'` emitters exist on the product path today. Recheck if one appears.

What remains of FP-abstain — the abstain family re-derived on the 34-key namespace with its FN guards
(the tests proving each `tooling-fp:` key cannot eat the matching true positive) — is a cursor
rebuild brief. Its root `SESSION-REPORT*.md` files need relocating per the pre-reorg rule.

## Two findings from the pass

1. **The S0 skills-pin guard caught the I1 harness** — `eval/variance/run.mjs` predates the guard and
   called `createCursorFixProvider` without naming `skills:`, which defaults to **on**: future draws
   would silently measure a different process than the recorded k=10. Pinned `'off'` to match the
   recorded conditions.
2. **Turbo cache scope hole (the sharper finding):** that guard greps `eval/**`, which is outside
   `fix-agent`'s turbo test inputs — so at I1-merge time `pnpm test` replayed a stale green over a
   genuinely red tree, and only the unrelated `a11y-verify` rebuild forced the real run. The
   test-depends-on-build reorg killed stale-`dist`; this is the sibling hole for tests whose inputs
   cross package boundaries. Structural fix (declare the inputs) is on the roadmap under Next/safety.

## Also preserved

The I1 worktree's untracked cursor brief — the only copy anywhere, and the file that records why the
"name a number the intervals disqualify" acceptance criterion was deleted as pre-registration — now
lives at [2026-08-14-i1-variance-brief.md](../2026-08-14-i1-variance-brief.md).

## State after this session

Branches: 4 open (`learn/FP-abstain`, `learn/L1-recall`, `learn/L2-replay`, `learn/S1-skills`), all
with worktrees intact and verdicts current in branch-triage.md. Gates at close: build, full test
suite (41 tasks), typecheck (34 tasks) green; doc gates green. Nothing pushed — no remote exists.
