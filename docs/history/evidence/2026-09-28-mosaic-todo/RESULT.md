# Mosaic story-pointed To Do campaign — 2026-09-28

The live MOSAIC Kanban board 2183 placed four story-pointed Stories in its
To Do/Ready column: MOS-1909 (2), MOS-1910 (2), MOS-1907 (3), and MOS-1906
(2). Intake excluded tickets in progress, review, release-ready, or closed.
The saved [board response](./intake/board-story-pointed-ready.json) records the
filter at execution time; it is not a claim about later Jira state.

| Ticket | Target result | Draft PR | Acceptance boundary |
| --- | --- | --- | --- |
| [MOS-1909](./MOS-1909/RESULT.md) | Reviewed Goat-authored names and `scope="col"`; four public baseline FAIL → candidate PASS browser checks and host tests. | [#1016](https://github.com/simpleviewinc/sv-mosaic/pull/1016) | Partial: native speech, external caller uptake, and full driver completion unobserved. |
| [MOS-1910](./MOS-1910/RESULT.md) | Existing Goat-authored focus patch transplanted unchanged to current develop; public focus baseline FAIL → candidate PASS and host tests. | [#1017](https://github.com/simpleviewinc/sv-mosaic/pull/1017) | Partial: contrast uncertainty, textual error and native speech remain unresolved. |
| [MOS-1907](./MOS-1907/RESULT.md) | Prior Goat patch corrected by Sol through Goat; narrow cell/header checks and focused browser E2E pass, with host tests. | [#1018](https://github.com/simpleviewinc/sv-mosaic/pull/1018) | Formal G5 remains INCONCLUSIVE on lost axe node identity; native duplicate speech unobserved. |
| [MOS-1906](./MOS-1906/RESULT.md) | Sol Goat corrected shared Checkbox name/hidden text while preserving description; public DOM/AX, host, real label-click and described-control checks pass. | [#1019](https://github.com/simpleviewinc/sv-mosaic/pull/1019) | Formal acceptance remains PARTIAL/INCONCLUSIVE: native browse-mode speech, Apex uptake and every downstream caller unobserved. |

The actual new Mosaic authoring calls used the Codex CLI provider pinned to
`gpt-6-sol` for the shared DataView and Checkbox semantics. `gpt-6-luna` handled bounded
intake and public-key preparation; a separate `gpt-5.6-terra` agent independently
reviewed the target and Goat changes. Astra planned and coordinated only.
The MOS-1910 target commit was already authored by Goat in the earlier
calibration and was reused unchanged; the linked ticket records its current
base verification. Codex supplied token counts, but not dollar cost; do not
infer a dollar total from this ledger. Each ticket record gives its exact
commit, tests, baseline, candidate, model evidence, and limitations.

Goat defects found during this campaign are recorded in the existing live
queue, with focused regression controls and independent source review:

- [MOS-1909 public scope coverage](./bot-issues/MOS-1909-public-scope-coverage.md): the name key omitted the header-scope obligation; a bounded public DOM key now checks exact `scope="col"` and positive header count.
- [MOS-1909 round-local report contract](./bot-issues/MOS-1909-round-local-report-contract.md): the second authoring round reported cumulative files against a strict round-local write guard; the prompt now states the per-round contract and tests retain strict rejection of unreported writes.
- [MOS-1907 regression identity loss](./bot-issues/MOS-1907-regression-identity-loss.md): an `aria-label` removal rekeyed same-rule axe findings; typed identity basis now turns the unpairable cases into blocking uncertainty while retaining definite regression failures.
- [MOS-1906 public visible-label coverage](./bot-issues/MOS-1906-checkbox-label-hidden-key.md): the first pattern could pass a whole-label hide that suppressed a supported description; v2 checks an unhidden outer surface and one marked hidden text child, while a separate real-component test proves the description-anchor regression and correction.

The first combined Goat dependency closure passed Gate0 189/189, inference
140/140, MCP server 84/84, CLI 132/132, and a11y-verify 713/713 after the
scope key and comparator changes. Following the Checkbox key-v2 fixture
revision, the affected Gate0 170/170, inference 28/28, CLI public compile
7/7, and a11y-verify real-ticket 9/9 checks and focused source typechecks
passed; the full 713-case verifier suite was not rerun after v2. Fix-agent
and driver focused checks for the round-local report repair passed
independently. Each ticket's actual drive used a pinned built runtime and
recorded its partial or inconclusive outcome without upgrading it to ready.
The Goat repairs and evidence remain in this local Goat worktree; the user
requested draft PRs for Mosaic tickets, not separate publication of Goat.

These are reviewed **drafts**. They were pushed to the fork with target
`develop` and their PR bodies read back; no merge, Jira transition, native
reader acceptance, external QE verdict, or overall release qualification is
claimed. The human QE denominator remains zero. The historical native-reader
and contrast limitations remain explicit in the linked ticket records.

Read-only `gh-axi pr checks` on 2026-09-28 found #1016, #1017, and #1018
each with five passing checks (workspace image, unit tests, consumer tests,
Storybook typecheck, and E2E), zero failures, and the two draft publication
checks skipped. Draft #1019 had one pending workspace-image check immediately
after publication, with zero failures reported at that snapshot. CI results
support the draft diffs where complete; they do not close ticket-specific
acceptance limits above.
