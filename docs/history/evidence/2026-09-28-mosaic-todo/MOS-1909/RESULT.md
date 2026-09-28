# MOS-1909 — DataView selection names and header scope

Ready Story, 2 points on live MOSAIC Kanban board 2183. Canonical target base
`d4fc3a766`; reviewed Goat-authored candidate `833cf1022` (implementation
`e118d85fb`, tests `833cf1022`). Draft PR:
<https://github.com/simpleviewinc/sv-mosaic/pull/1016>.

The fix names list/grid select-all and per-row checkbox inputs through the
current Checkbox API and sets exact `scope="col"` on data and conditional list
headers. It adds tests for input names, checked/indeterminate/disabled states,
callbacks and grid row indexes, normal/bulk header branches, and sort behavior.
Terra independently approved the final diff. The clean branch was pushed to
the fork and PR body read back; no Jira workflow transition or merge occurred.

The pristine baseline had 26 unnamed list selection inputs and eight unscoped
normal list headers; grid inputs were unnamed. The public primary name key
classified the name obligation but explicitly left scope uncovered. The
bounded `pattern:table-column-header-scope` Goat repair compiled separate
normal/bulk specs. On the final candidate, four public browser assertions
passed: list names, grid names, eight normal headers with exact scope, and
three selected/bulk headers with exact scope. The pristine baseline failed
all four. Manual browser inspection also confirmed the clicked row selection,
bulk state, and grid switch kept their controls functional. These are DOM/AX
observations, not native speech evidence.

`CI=true pnpm --filter @simpleview/sv-mosaic test` passed 121 files / 744
tests (18 skipped) with configured source typecheck/lint. Separate
`types:tests` exited 2 on both pristine base and final candidate with the
same 83 TypeScript diagnostics (zero set delta). CRLF-aware diff hygiene
passed. The second driver stopped after host tests because its model report
listed seven cumulative branch files while the strict round-local write guard
observed two test files. The guard was correct; its ambiguous prompt was
repaired and independently reviewed. Public browser checks were rerun
independently against the final commit, so no false driver PASS is claimed.

The first Sol Codex call recorded 632,343 input tokens (598,784 cached) and
4,083 output tokens; the second recorded 1,840,031 input (1,772,288 cached)
and 9,224 output. Dollar cost was unavailable. Overall acceptance remains
PARTIAL: native NVDA/JAWS/VoiceOver speech and Apex consumer uptake were not
observed, the driver did not complete the second formal acceptance, and the
public narrow checks do not certify full ticket readiness. The reviewed
Goat coverage and report-contract issues are linked from the campaign record.
