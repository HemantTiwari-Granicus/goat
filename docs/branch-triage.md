# Branch triage

Written 2026-08-15 during repo-reorg Phase 3.2. The plan's rule is explicit: GC deletes
**only** `git branch --merged main`; unmerged branches are deliverables, not clutter, and each
gets a verdict before anything happens to it.

**Done in that pass:** 29 merged branches deleted, 14 spent worktrees removed. Nothing unmerged
was touched.

**Updated later the same day.** Of the sixteen branches this table was written about: the seven
listed as "repair in progress" all merged, `work/jira-tiers` merged once it became the blocker on
§7's current step, two were archived under their standing verdicts (see
[Archived branches](#archived-branches)), and **six remain open**. Archiving is not GC and does not
violate the rule above — an unmerged branch still gets a verdict first, and the archive preserves
it rather than deleting it.

**Updated 2026-08-16.** The branch-verification pass (session report
[2026-08-16-branch-verification.md](./history/sessions/2026-08-16-branch-verification.md)) resolved two
of the six — `work/I1-variance` and `docs/expert-plans` merged under their standing verdicts — and
extracted the one L1-independent commit from `learn/FP-abstain`. **Four remain open:** `learn/FP-abstain`
(rebuild brief pending), `learn/L1-recall` (blocked), `learn/L2-replay` (frozen, and now measured to
contain L1 entirely), `learn/S1-skills` (frozen; its worktree holds uncommitted material — a modified
`SESSION-REPORT.md` and untracked `research-scrapes/axe-rules.md` — protected by the standing rule below).

**One near-miss worth recording.** `work/I1-variance` was *merged*, so it was a GC candidate —
but its worktree held `eval/variance/` (a variance measurement harness: `provider.mjs`,
`report.mjs`, `run.mjs`, per-ticket run records, a results table) as **untracked files present
on no branch and not on main**. Removing the worktree would have destroyed it permanently. It is
now committed, which correctly makes the branch unmerged again. *The lesson generalises: a
merged branch is only safe to GC once its worktree is clean, and "clean" means checked, not
assumed.*

## Verdicts

| Branch | State | Verdict |
|---|---|---|
| `learn/L0-ledger`, `learn/S0-skills`, `work/cost-telemetry`, `work/cost-brief-template`, `work/cost-structured-outputs`, `work/cost-driver`, `work/cost-sweep-script` | **ALL MERGED 2026-08-15**, branches deleted | Each carried a "merge once X is fixed" condition when this table was written; every one was met and merged the same day. The conditions live in the merge commits now, so this table can stay a list of what is still open. |
| `work/I1-variance` | **MERGED 2026-08-16**, branch deleted | ~~Keep.~~ **Done.** `eval/variance/` graduated into `eval/` proper (reviewed: Wilson math checked against the classic 9/10 interval; errored draws count as named non-successes; partial records excluded by filename; enters through the real `classifyLive`/`runTicket` seam). The worktree's untracked cursor brief was preserved to `docs/history/2026-08-14-i1-variance-brief.md` before removal — the near-miss above, closed the same way it was found. One post-merge catch by the S0 guard: the fix arm now pins `skills: 'off'` (see the turbo cache-scope finding in the 2026-08-16 session report). |
| `learn/L1-recall` | 14 commits, 67 files; report says "A/B pending" | **Keep, blocked.** L1 is class-tier recall — and the L0 refutation proved the node fingerprint is degenerate in production, so the class tier cannot be built until that is fixed. Do not merge until then. |
| `learn/L2-replay` | 19 commits, 77 files; report claims zero-model and fall-through tests | **Keep.** Replay tier is the ≈0.1–0.3M/ticket floor in the cost ladder. Needs a refute pass before merge; nothing has adversarially reviewed it. **Measured 2026-08-16: its history contains all of `learn/L1-recall`** (`git merge-base --is-ancestor` confirms), so merging L2 merges L1 — the fingerprint blocker applies transitively until L1 unblocks or L2 is rebuilt off it. |
| `learn/FP-abstain` | stacked: S0 → L1 → five tooling-fp commits | ~~Keep, needs review.~~ **Keep; partially extracted 2026-08-16.** Its history contains all of blocked `learn/L1-recall`, so the branch itself must never merge as-is. The one L1-independent commit — the G1 pointer reset (`93a6590`) — cherry-picked clean and landed on `main` (verified run-vs-run on the same tree: calibration byte-identical, phase2/phase4 byte-identical, phase5 verdict-identical). The remaining payload, the five-key `tooling-fp:` abstain family + FN guards, needs a **cursor rebuild against `main`'s 34-key namespace**, not a rebase: a trial cherry-pick measured conflicts in five `inference` files (the tooltip-key collision) and the coalesce commit edits `packages/ledger/src/exemplars.ts`, an L1-only file absent from `main`. Its root `SESSION-REPORT*.md` files also need relocating per the pre-reorg rule below. |
| `learn/S1-skills` | 10 commits, 43 files | **Keep.** Sits on top of S0 — re-evaluate after S0's repair lands, since S0's schema and render changes may invalidate its assumptions. |
| `work/D1-refusal-falsifier` | **ARCHIVED 2026-08-15** → tag `archive/D1-refusal-falsifier` | ~~Archive-tag, do not merge.~~ **Done.** Tagged, worktree removed, branch deleted. Evidence (`dry-run-results.json`, `dry-run.mjs`) is in the tagged tree. |
| `work/jira-tiers` | **MERGED 2026-08-15**, branch deleted | ~~Keep.~~ **Done.** Merged once it became the blocker: §7's "current step" dry-run reuses the staged RunnerTicket JSON, and `main` had no `tickets/`. Relocated on merge — see the note below. |
| `work/live-apex-rungb` | **ARCHIVED 2026-08-15** → tag `archive/live-apex-rungb` | ~~Keep as evidence.~~ **Done.** Archived rather than merged, which keeps the record reachable without putting gen-2-superseded numbers on `main`. `eval/rung-b/` is in the tagged tree. |
| `docs/expert-plans` | **MERGED 2026-08-16**, branch deleted | ~~Keep or fold into `docs/plans/`.~~ **Done.** Folded into `docs/plans/expert-2026-08-14/` with `docs/INDEX.md` entries, exactly as the relocation note below prescribed. Three honesty edits during the fold: the README's "not on `main`" line updated, a history banner on `PM-ROADMAP.md` (docs/roadmap.md governs), and a FALSIFIED banner on `EM-DIFFICULTY-MECHANISM.md` (it still said "ready to implement" above a mechanism D1 disproved). Worktree verified clean and removed. |

## Archived branches

Archiving is the third disposition, beside merge and keep: an annotated `archive/*` tag holds the
branch tip, then the worktree is removed and the branch deleted. The commits stay fully reachable
— `git show archive/<name>:<path>` reads any file, `git log archive/<name>` reads the history —
so this is the reversible form of "drop it", not a deletion. The tag message carries the verdict
and what the branch proved, so the archive explains itself without this table.

| Tag | Was | Why archived rather than merged |
|---|---|---|
| `archive/D1-refusal-falsifier` | `work/D1-refusal-falsifier` @ 285d428 | The result is negative: `RefusalKind` cannot score difficulty. Merging would add a dead mechanism to `main`; the finding is the deliverable. |
| `archive/live-apex-rungb` | `work/live-apex-rungb` @ 21d7e00 | The 0/5 PR-READY number is real but measured under gen-2 gates. On `main` it would read as current; in a tag it reads as history. |

One thing the archive does **not** keep: files ignored by `.gitignore` are not in the tag, because
they were never in a commit. `work/D1-refusal-falsifier`'s worktree held 192K of `.work/` staging —
copies of Apex source, gitignored deliberately so that source never lands in this repo — which was
checked, confirmed regenerable by re-running `dry-run.mjs`, and let go with the worktree. Check for
this before archiving anything, for the same reason the near-miss above exists.

## Pre-reorg branches need relocating, not just merging

`work/jira-tiers` merged with **zero git conflicts** and would still have failed `pnpm test`. It
was cut before the 2026-08-15 reorg, so it carried `SESSION-REPORT.md` and `CURSOR-TASK.md` at the
repo root and a root-level `tickets/` — and `scripts/check-repo-shape.mjs` now fails on any root
`*.md` beyond `README.md`/`CLAUDE.md`. A clean merge is not a passing build.

So every remaining branch older than the reorg gets the same check before merging: what does it add
at the root, and is every `docs/**` file it adds listed in `docs/INDEX.md`? Both are mechanical —
`git diff --name-only main...<branch> | grep -v /` answers the first.

`docs/expert-plans` is the live example: it lands eight files under a **root-level `plans/`**, which
slips past *both* gates (they inspect root `*.md` and `docs/**`, and `plans/` is neither) while
quietly undoing the reorg. Fold it into `docs/plans/` with `docs/INDEX.md` entries, or leave it.

## Standing rule

A worktree is removed when its branch merges **or when its branch is archived**. Nothing else
removes one, and nothing is removed without checking `git status --untracked-files=all` in it
first — and checking the ignored-but-present files too, which is what `--ignored` is for. Both
archived worktrees above were verified at 0 uncommitted and 0 untracked before removal.
