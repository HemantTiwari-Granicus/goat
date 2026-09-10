# Validation report — 2026-09-10 (FINAL, post-DR-010)

The pre-DR-010 nonhermetic result remains preserved as
`validation-report-pre-DR010-nonhermetic.md`. DR-010 added an explicit offline
entrypoint mode and refusal controls for the phase5 fallback test; Terra
reviewed its 24/24 focused tests independently.

## Combined repository validation

Command:

    pnpm exec turbo run build typecheck test --concurrency=2 --force

The initial raw run is `../combined-validation-2026-09-10.raw.log` (exit 1)
and is preserved. It exposed the stale 34-edge assertion for the intentional
DR-003 `FIXING --fix-call-cap-hit--> ESCALATED` transition. The second raw run
(`../combined-validation-2026-09-10-post-DR008.raw.log`) exposed stale
catalogue count guards and is also preserved. After the reviewed DR-008 and
DR-009 test-only corrections, the pre-DR-010 run
(`../combined-validation-2026-09-10-post-DR009.raw.log`) passed: 72/72 Turbo
tasks and 3,292 tests across 170 test files. The suite included 161/161
driver tests, 98/98 Gate 0 tests, 137/137 inference tests, and 68/68 MCP
tests, but was nonhermetic because its phase5 fallback test spawned ambient
Cursor workers. The final post-DR-010 run
(`../combined-validation-2026-09-10-post-DR010.raw.log`) passed 72/72 Turbo
tasks and 3,295 tests across 170 test files, including 24/24 hermetic offline
phase5 fallback tests and no new test-owned provider workers.

## Instrument replays

All four commands exited 0. Raw output, exit files, candidate JSON, and the
count summary are in this directory; tracked generated outputs were restored
to the pre-run hashes listed in `restored-generated-hashes.tsv`.

- Phase 2: `7 SOLVED / 2 REFUSED / 1 FIX-REFUSED` across 10 rows. Candidate
  hash equals the pre-run hash.
- Phase 4: `38/38` decidable ACT failures handled correctly: 34 fixed, 4
  correctly refused, 0 wrongly refused, 0 wrongly fixed, 0 not fixed, and 10
  oracle-inconclusive cases excluded. Candidate hash equals the pre-run hash.
- Phase 5: `6 PR-READY / 4 escalated / 0 false PASSes`. The runner reports
  expected `7 / 3 / 0`; DMSMVR-4569 remains
  `REGRESSION-NOT-MEASURED` because six findings are identity-ambiguous. The
  expectation was preserved and no result was adjusted.
- ACT full calibration: Gate 0 compiled 319/1134; 106 failed, 123 passed,
  90 inapplicable, 0 unscoreable; false-PASS `0/106`, false-FAIL `9/123`.

These instruments do not establish native assistive-technology/speech
coverage or total campaign cost.

## Guards

The terminal repository-shape guard passed with all 192 documentation files
indexed (`../repo-shape-terminal-final-final.log`, exit 0). The document-link
guard passed with its two pre-existing allowlisted links
(`../doc-links-terminal-final-final.log`, exit 0), and `git diff --check`
passed (`../final-git-diff-check-terminal-final-final.log`, exit 0). The
source/verifier/branch manifest is `../final-source-verifier-branch-manifest.json`;
generated-output restoration is independently recorded in
`generated-output-audit-final.tsv`. The earlier
ambient Cursor child audit remains at
`../ambient-cursor-child-audit.raw.log`; it records three orphaned workers from
the pre-DR-010 run and no provider JSONL or trusted usage/cost envelope. The
post-DR-010 process check is `../post-DR010-process-audit.raw.log` and found no
new matching workers. The post-DR-010 generated-output audit is
`../generated-output-audit-post-DR010.tsv`. Existing dirty files and generated
artifacts were preserved. The Mosaic target checkout is clean at
`/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10`
on `MOS-1910-codex-calibration-2026-09-10` at `e10c23e44689e1bc4ca47f35518df485ec8df584`.
