# Repo reorganization — Phase 1: sweep the root into a `docs/` tree

Implements `docs/plans/2026-08-15-repo-reorg.md` §5 (Phase 1 only). Phase 0 (charter commit, tag
`pre-reorg-2026-08-15`) was already done. Phases 2-5 are out of scope here and untouched.

## Root markdown file count: before / after

- **Before:** 58 root `*.md` files (the plan's own §1 says 57; measured count at the start of this
  session was 58 — see "Discrepancy from the plan's count" below).
- **After:** 2 root `*.md` files — `CLAUDE.md` (unedited, stays per Phase 2 ownership) and the new
  `README.md`.
- **Net:** 57 files moved via `git mv` (byte-identical content except the deliberate reference
  updates listed below), 1 file (`CLAUDE.md`) untouched and left at root, 2 new root files created
  (`README.md`) — `docs/INDEX.md` and the two checker scripts are new but live under `docs/` and
  `scripts/`, not at root.

### Discrepancy from the plan's count

The plan's §1 says "57 markdown files... 26 session reports". Measured at the start of this
session: **58** root `.md` files, of which **27** are session reports. The extra file is
`SESSION-REPORT-overnight-2026-08-15.md`, added after the plan was written (2026-08-15, same day),
plus `edgecases.md`, which the plan's prose doesn't mention by name but which was present at root
and needed a disposition. Per the ticket's own instruction ("where they disagree with your
judgment, follow them and note the disagreement"), I followed the §4 table's category rules
(inferred for the two files not explicitly named) rather than the stale headline count, and note
the disagreement here.

## Disposition of every file

### Session reports (27) → `docs/history/sessions/YYYY-MM-DD-<slug>.md`

Date prefix is the real add-date: `git log --diff-filter=A --format=%as -1 -- <file>` (one file
needed `git log --follow` across a merge commit — see the whitespace note below).

| Old path | Add date | New path |
|---|---|---|
| `SESSION-REPORT-A0-engine-tab.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-a0-engine-tab.md` |
| `SESSION-REPORT-B2-dead-lane.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-b2-dead-lane.md` |
| `SESSION-REPORT-classify-hardening.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-classify-hardening.md` |
| `SESSION-REPORT-E2E-walk.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-e2e-walk.md` |
| `SESSION-REPORT-focus-return.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-focus-return.md` |
| `SESSION-REPORT-framework-parsers.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-framework-parsers.md` |
| `SESSION-REPORT-gate-parity.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-gate-parity.md` |
| `SESSION-REPORT-html-parser.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-html-parser.md` |
| `SESSION-REPORT-I2-resolve.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-i2-resolve.md` |
| `SESSION-REPORT-jsx-reparse.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-jsx-reparse.md` |
| `SESSION-REPORT-M1-funnel-remeasure.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-m1-funnel-remeasure.md` |
| `SESSION-REPORT-portability-audit.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-portability-audit.md` |
| `SESSION-REPORT-S1-whitespace.md` | 2026-08-14 (added via merge commit `699349b`; plain `git log`, not `--diff-filter=A`, was needed to find it — see note below) | `docs/history/sessions/2026-08-14-s1-whitespace.md` |
| `SESSION-REPORT-S5-provider.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-s5-provider.md` |
| `SESSION-REPORT-tooltip-key.md` | 2026-08-14 | `docs/history/sessions/2026-08-14-tooltip-key.md` |
| `SESSION-REPORT-A-jira-live.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-a-jira-live.md` |
| `SESSION-REPORT-B-generators.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-b-generators.md` |
| `SESSION-REPORT-C-review-ledger.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-c-review-ledger.md` |
| `SESSION-REPORT-cost-critique.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-cost-critique.md` |
| `SESSION-REPORT-D1-provenance.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-d1-provenance.md` |
| `SESSION-REPORT-D2-refusal-split.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-d2-refusal-split.md` |
| `SESSION-REPORT-D3-baseline-pin.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-d3-baseline-pin.md` |
| `SESSION-REPORT-mosaic-acceptance.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-mosaic-acceptance.md` |
| `SESSION-REPORT-overnight-2026-08-15.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-overnight-2026-08-15.md` |
| `SESSION-REPORT-phase5-specid-path.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-phase5-specid-path.md` |
| `SESSION-REPORT-refusal-cause-field.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-refusal-cause-field.md` |
| `SESSION-REPORT-stable5-run.md` | 2026-08-15 | `docs/history/sessions/2026-08-15-stable5-run.md` |

`docs/history/sessions/` already contained files from a concurrent job at the start of this
session (none — the directory did not yet exist when this phase started; no pre-existing files
were found there, so nothing needed to be left alone in this run).

### Handoffs (3) → `docs/history/handoffs/`

| Old path | New path |
|---|---|
| `HANDOFF.md` | `docs/history/handoffs/2026-08-13-handoff.md` |
| `HANDOFF-2026-08-15.md` | `docs/history/handoffs/2026-08-15-handoff.md` |
| `HANDOFF-2026-08-15-bugs.md` | `docs/history/handoffs/2026-08-15-handoff-bugs.md` |

### Generation docs (5) → `docs/history/generations/`

| Old path | New path |
|---|---|
| `GENERATION-2.md` | `docs/history/generations/GENERATION-2.md` |
| `GENERATION-3.md` | `docs/history/generations/GENERATION-3.md` |
| `GENERATION-4.md` | `docs/history/generations/GENERATION-4.md` |
| `REPORT-INTEGRATE.md` | `docs/history/generations/REPORT-INTEGRATE.md` |
| `MOS-TICKET-DRAFT.md` | `docs/history/generations/MOS-TICKET-DRAFT.md` |

### Next-queue files (4) — moved, **not merged**, per this ticket's explicit override

The plan's own §4/§5 calls for merging these four into one file; this ticket explicitly overrides
that and says "Phase 2 judgment work — do not merge them. Move them... and leave their contents
untouched." Followed the ticket, noting the conflict with the plan document here as instructed.

| Old path | New path |
|---|---|
| `ROADMAP.md` | `docs/roadmap.md` |
| `ROADMAP-NEXT.md` | `docs/roadmap-next.md` |
| `NEXT.md` | `docs/next.md` |
| `NEXT-SESSION.md` | `docs/next-session.md` |

### Plans (5) → `docs/plan.md` or `docs/plans/`

| Old path | New path |
|---|---|
| `PLAN.md` | `docs/plan.md` |
| `UX-PLAN.md` | `docs/plans/ux-plan.md` |
| `CAPABILITIES-PLAN.md` | `docs/plans/capabilities-plan.md` |
| `PHASE3.md` | `docs/plans/phase3.md` |
| `PHASE5.md` | `docs/plans/phase5.md` |

### Everything else (13) → `docs/<lowercase-name>.md`

| Old path | New path |
|---|---|
| `ARCHITECTURE.md` | `docs/architecture.md` |
| `NORTH-STAR.md` | `docs/north-star.md` |
| `TICKET-CALIBRATION.md` | `docs/ticket-calibration.md` |
| `CALIBRATION.md` | `docs/calibration.md` |
| `COMPLETENESS.md` | `docs/completeness.md` |
| `LEARNING.md` | `docs/learning.md` |
| `DEFECTS.md` | `docs/defects.md` |
| `BUILD.md` | `docs/build.md` |
| `CURSOR-PLAYBOOK.md` | `docs/cursor-playbook.md` |
| `BACKLOG-TRIAGE.md` | `docs/backlog-triage.md` |
| `UNIQUE-CASES.md` | `docs/unique-cases.md` |
| `DEMO.md` | `docs/demo.md` |
| `edgecases.md` | `docs/edgecases.md` |

### Stays at root (1)

| Path | Note |
|---|---|
| `CLAUDE.md` | Not edited. 11 of its markdown links and its 1 code-path citation now point at moved/absent paths — see "Known-failing links left for Phase 2" below. |

### Non-root-markdown moves

| Old path | New path |
|---|---|
| `decisions/0001-node-typescript.md` | `docs/decisions/0001-node-typescript.md` |
| `decisions/0002-fingerprint-identity-blocks-g5.md` | `docs/decisions/0002-fingerprint-identity-blocks-g5.md` |
| `decisions/0003-fix-path-and-at-decisions.md` | `docs/decisions/0003-fix-path-and-at-decisions.md` |
| `decisions/0004-platform-support.md` | `docs/decisions/0004-platform-support.md` |
| `research-scrapes/axe-rules.md` | `docs/research/axe-rules.md` |
| `docs/oracle-architecture.svg` | `docs/assets/oracle-architecture.svg` |

`research-scrapes/` had exactly one path reference outside itself (a markdown link in
`docs/architecture.md`, now updated); the move was safe and completed. No reference was found
that could not be safely updated, so nothing was left behind.

### New files (4)

| Path | Purpose |
|---|---|
| `README.md` | Root README: what the project is, how to run it, where things live. |
| `docs/INDEX.md` | One line per `docs/**/*.md` file, grouped by directory. |
| `scripts/check-doc-links.mjs` | Fails on dead relative links in any `*.md`. |
| `scripts/check-repo-shape.mjs` | Fails if a stray root `.md` exists or a `docs/` doc is unindexed. |

**Total accounted for: 58 old root `.md` files (57 moved + 1 stays) + 4 decisions + 1
research-scrapes + 1 svg = 64 moves/no-ops, plus 4 new files = every file named.**

## Reference sweep: files updated outside `*.md`

Every hit was found by grepping the whole repo (excluding `node_modules`, `.git`, `.worktrees`)
for each of the 63 old paths and inspecting every match — not by trusting the ticket's seed list.
Two of the ticket's four named files (`eval/resolve-live/run.mjs`, `eval/phase5/live-apex.mjs`)
were checked and found to contain only generic English words ("SESSION-REPORT", "ROADMAP" used as
common nouns, e.g. *"the gap ROADMAP calls..."*), not literal path citations — left unchanged.
`packages/aria-at-data/scripts/build-data.ts`'s `PLAN.md §7` comment (the one the ticket named
explicitly) was updated. All edits below are comments or string literals; none change logic —
verified by diff inspection and by the fact that every affected package's test count is unchanged
(see the `pnpm -r test` results below).

- `eval/phase3/score.mjs` — 7 comment/string citations of `PHASE3.md` → `docs/plans/phase3.md`
- `eval/phase3/strip.mjs` — citations of `PHASE3.md` → `docs/plans/phase3.md`
- `eval/phase5/run.mjs` — 1 comment citation
- `packages/a11y-verify/scripts/analyse-calibration.mjs` — comment citation
- `packages/a11y-verify/scripts/calibrate-act.mjs` — comment citation
- `packages/a11y-verify/src/substrate/landed.ts` — comment citation
- `packages/a11y-verify/test/composites.test.ts` — comment citation
- `packages/a11y-verify/test/contrast-simulator.test.ts` — comment citation
- `packages/a11y-verify/test/defect-d4-g3.test.ts` — comment citation
- `packages/a11y-verify/test/defects-d1-d5.test.ts` — comment citation
- `packages/a11y-verify/test/fixtures/d4-simulator.html` — HTML comment citation
- `packages/a11y-verify/test/fixtures/defects-d1-d5.html` — HTML comment citation
- `packages/a11y-verify/test/landed-origin.test.ts` — comment citation
- `packages/aria-at-data/scripts/build-data.ts` — the `PLAN.md §7` comment named in the ticket → `docs/plan.md §7`
- `packages/aria-at-data/src/index.ts` — comment citation(s)
- `packages/aria-at-data/src/types.ts` — comment citation(s)
- `packages/aria-at-data/test/corpus.test.ts` — comment citation
- `packages/assertion-spec/src/schema.ts` — 3 comment citations (`ARCHITECTURE.md`, `COMPLETENESS.md`)
- `packages/assertion-spec/test/defect-d4.test.ts` — comment citation
- `packages/codemod/src/parse-guard.ts` — 2 comment citations of `SESSION-REPORT-html-parser.md`
- `packages/codemod/test/html-parser.test.ts` — comment citation
- `packages/codemod/test/jsx-reparse.test.ts` — comment citation
- `packages/gate0/src/index.ts` — comment citation (`COMPLETENESS.md`)
- `packages/gate0/src/patterns.ts` — comment citation
- `packages/mcp-server/scripts/print-host-config.mjs` — comment citation
- `.cursor/` — grepped; no hits on any of the 63 old paths, nothing to update

Also updated (markdown, string/link only, not part of the 57-file move itself):
`docs/INSTALL.md`, `eval/phase2/RESULTS.md`, `packages/act-corpus/README.md`,
`packages/jira-adapter/README.md` — each cited a moved file by its old path in prose or a
markdown link.

## Known-failing links left for Phase 2

`CLAUDE.md` is explicitly out of scope to edit this phase. Its 11 markdown links to files this
phase moved (`ROADMAP.md`, `NEXT.md`, `PLAN.md`, `ARCHITECTURE.md`, `BUILD.md`, `decisions/`,
`decisions/0001-node-typescript.md`, `BACKLOG-TRIAGE.md`, `CALIBRATION.md`,
`decisions/0002-fingerprint-identity-blocks-g5.md`, `COMPLETENESS.md`) now point at paths that no
longer exist at root. `scripts/check-doc-links.mjs` finds and reports all 11, plus the
pre-existing `probe/meta-refresh.mjs` code-path citation (the `probe/` directory does not exist in
this repo at all — this predates the sweep and is not something this phase introduced). Each is a
single, explicitly-listed, commented allowlist entry (`ALLOWLIST` in
`scripts/check-doc-links.mjs`) naming the exact link text, the file, and that Phase 2 owns the
fix. Two more allowlist entries cover pre-existing, unrelated content: a literal placeholder link
text `file` in `docs/history/sessions/2026-08-14-e2e-walk.md` (present before this phase touched
the file — session reports are never rewritten), and `eval/mosaic/README.md`'s reference to a
`REPORT.md` that has not existed in the working tree since before the `pre-reorg-2026-08-15` tag.
The allowlist is a fixed array of exact `{file, text}` pairs — no pattern matching, no
directory-wide exemption, so it cannot silently grow to cover future breakage.

## Proof the link checker can fail

```
$ echo '[dead link](./this-file-does-not-exist-xyz.md)' > docs/scratch-dead-link-test.md
$ node scripts/check-doc-links.mjs
... (14 allowlisted, as above) ...
1 dead relative link(s):
  docs/scratch-dead-link-test.md:1  [markdown-link] `./this-file-does-not-exist-xyz.md`
$ echo $?
1
$ rm docs/scratch-dead-link-test.md
$ node scripts/check-doc-links.mjs > /dev/null; echo $?
0
```

The scratch file was created, checked, and deleted; it is not part of this commit.

## `git log --follow` spot checks (post-commit, on 6 files)

```
docs/architecture.md                                 — 6 commits, oldest 2026-08-12 (pre-move history intact)
docs/history/handoffs/2026-08-13-handoff.md          — 25 commits, oldest predates the move by 2 days
docs/decisions/0001-node-typescript.md               — 2 commits: 2026-08-12 add, 2026-08-15 move
docs/plan.md                                          — 2 commits: 2026-08-12 add, 2026-08-15 move
docs/build.md                                         — 2 commits: 2026-08-12 add, 2026-08-15 move
docs/history/sessions/2026-08-14-s1-whitespace.md    — see note below
```

**One pre-existing `--follow` quirk, not introduced by this phase:**
`docs/history/sessions/2026-08-14-s1-whitespace.md` (old path
`SESSION-REPORT-S1-whitespace.md`) was originally added by a **merge commit** (`699349b`), and
`git log --follow` already failed to traverse past that merge *before this phase touched the
file* — verified directly against the `pre-reorg-2026-08-15` tag:
`git log --follow -- SESSION-REPORT-S1-whitespace.md` at that tag returns nothing, while plain
`git log -- SESSION-REPORT-S1-whitespace.md` at the same tag correctly shows the `699349b` add.
This is a property of `--follow`'s rename-heuristic not handling a file whose only ancestor edge
is a merge, not a property of the `git mv` this phase performed. Plain `git log --follow` on the
new path *plus* a plain (non-`--follow`) `git log` confirm the file's full 2-commit lineage (add
+ move) is intact and reachable; `git mv` did not delete-and-recreate it.

## Number-neutrality gates — verbatim output, before vs. after

All four commands were run once on the pre-change tree (`baseline-*.txt`) and once on the
post-change, pre-commit tree (`after-*.txt`), then diffed. Also re-verified after commit: both
checker scripts and `pnpm -r test` were re-run against the committed tree with identical results.

### `node eval/phase2/run.mjs`

`diff baseline-phase2.txt after-phase2.txt` → **empty (byte-identical)**.

```
7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
```

(exact figure confirmed present in both runs' output, matching `eval/phase2/RESULTS.md`)

### `node eval/phase4/verify-transforms.mjs`

`diff baseline-phase4.txt after-phase4.txt` → **empty (byte-identical)**.

```
38/38 decidable ACT failures handled correctly (of 48 total)
  34 fixed and confirmed by the oracle · 4 correctly refused (a human must write the text)
  wrongly refused 0 · wrongly fixed 0 · not fixed 0 · NEW unreproduced 0
  10 case(s) the oracle already could not decide before this work — declared, not counted either way
```

### `node eval/phase5/run.mjs`

`diff baseline-phase5.txt after-phase5.txt` → differs **only in per-ticket elapsed-ms timing
values** (e.g. `659ms` vs `655ms`); every ticket id, key, verdict column, and disposition is
identical line-for-line.

```
7 PR-READY / 3 escalated / 0 false PASSes — expected 7 / 3 / 0 per eval/phase2/RESULTS.md
```

### `cd packages/a11y-verify && node scripts/calibrate-full.mjs`

`diff baseline-calibrate.txt after-calibrate.txt` → differs **only in the ephemeral local-server
port number** printed in the "serving corpus at http://127.0.0.1:PORT" startup line (a fresh
random port each run); every count, percentage, and the full "abstained on a `failed` case" list
(the bucket the project's own rules call out as the one that must not silently move) is
byte-identical between runs.

```
failed 106 · passed 123 · inapplicable 90 · unscoreable 0

--- GATE: false-PASS on cases known to FAIL ---
  0/106 = 0.00%   (must be < 1%)
  -> PASS

--- other classes ---
  correctly FAILed        : 92/106 = 86.79%
  abstained on a failure  : 14/106 = 13.21%  (safe, costs an escalation)
  false-FAIL on `passed`  : 11/123 = 8.94%
  correctly PASSed        : 96/123 = 78.05%
```

**None of the four measured numbers moved.** The only differences across all four gates are
per-run timing (ms) and one ephemeral port number — neither is a measured number this project's
gates assert on.

## `pnpm build` / `pnpm typecheck` / `pnpm test`

All three pass on the post-move, post-commit tree.

- `pnpm build` — exit 0, identical to baseline.
- `pnpm typecheck` — exit 0, identical to baseline.
- `pnpm -r test` — exit 0. Per-package test counts identical to the pre-change baseline run:
  `aria-at-data` 17, `assertion-spec` 64, `gate0` 84, `inference` 126, `a11y-verify` 461,
  `mcp-server` 64, `runner` 120, `jira-adapter` 166, `codemod` 253, `scm-adapter` 147,
  `fix-agent` 171, `cli` 32, plus `eval/phase3` 35 checks, `eval/review-ledger` 45,
  `eval/mosaic` 60, `eval/e2e` 12, `eval/fix-agent` 21.
- `node scripts/check-doc-links.mjs` — exit 0 (14 allowlisted known-failures, 0 unexpected dead
  links, 81 markdown files checked).
- `node scripts/check-repo-shape.mjs` — exit 0 (root has exactly `CLAUDE.md` and `README.md`; all
  64 `docs/**/*.md` files are indexed in `docs/INDEX.md`).
- Root `pnpm test` runs `pnpm -r test && node scripts/check-doc-links.mjs && node
  scripts/check-repo-shape.mjs` — all three stages pass in sequence.

## `git diff --check`

Clean — `git diff --cached --check` before commit reported no trailing whitespace or CRLF
issues.

## What I could not verify

- **`docs/history/sessions/` "may already contain files from concurrent jobs"**: at the moment
  this phase ran, that directory did not exist yet (it was created by this phase), so there was
  nothing pre-existing there to leave alone. If a concurrent job lands files there before this
  branch merges, that is a merge-time concern outside this phase's control.
- **`scripts/` concurrent-job files** (`scripts/brief/`, `scripts/check-brief.mjs`): not present
  in this working tree at the time this phase ran. Only `scripts/check-doc-links.mjs` and
  `scripts/check-repo-shape.mjs` were added; nothing else under `scripts/` was touched or wired
  into `package.json`.
- **Whether `--follow`'s merge-commit gap on `SESSION-REPORT-S1-whitespace.md`'s history is
  itself a defect worth fixing**: confirmed pre-existing and out of scope for this phase (no
  content was lost; `git log` without `--follow` shows the full 2-commit lineage), but I did not
  attempt to repair the underlying git history, since rewriting history is explicitly out of
  scope and would violate "no rebasing."
- **Windows CRLF behavior of the two new checker scripts**: written using only Node's `node:fs`
  and `node:path` with `sep`-aware path normalization (`toPosix`), and tested only on macOS in
  this session. Not executed on a Windows box.
- **Whether every `.cursor/` file was inspected exhaustively**: a repo-wide grep for all 63 old
  paths against `.cursor/` (via the same script used for the rest of the sweep) found zero hits;
  I did not additionally hand-read every file under `.cursor/` beyond what the grep covered.

## Commit

Committed on `work/reorg-p1` (no push): `docs: sweep root markdown into docs/ tree (Phase 1)`
(commit `d0ef531`), plus this report in a follow-up commit on the same branch.
