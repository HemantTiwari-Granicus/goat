# Post-CR003 validation report

Run: `post-cr003-2026-09-10` (source frozen after CR003). All commands exited 0.

## Combined suite

- Command: `pnpm exec turbo run build typecheck test --concurrency=2 --force`
- Result: 72/72 tasks successful, 0 cached; 3,317 tests in 171 files (summed from every raw footer). Turbo reported 86.336s; shell elapsed 86.61s.
- Raw: `combined.raw.log`; prior failed first run remains under `../post-freeze-2026-09-10/`.

## Instrument replays

Phase 2: 7 SOLVED, 2 REFUSED, 1 FIX-REFUSED. The list below records each ticket's within-run baseline-to-fix outcome:
- `DMSMVR-4569`: FAIL -> PASS (SOLVED); compile `act:97a4e1`
- `DMSMVR-4913`: FAIL -> PASS (SOLVED); compile `act:97a4e1`
- `DMSMVR-4209`: FAIL -> PASS (SOLVED); compile `pattern:generic-wrapper-has-no-aria-label`
- `DMSMVR-4196`: FAIL -> PASS (SOLVED); compile `pattern:bypass-block-skip-link`
- `DMSMVR-4195`: FAIL -> PASS (SOLVED); compile `pattern:focus-moves-into-region-on-open`
- `DMSMVR-5055`: FAIL -> PASS (SOLVED); compile `pattern:composite-arrow-traversal`
- `DMSMVR-5110`: FAIL -> PASS (SOLVED); compile `pattern:composite-arrow-traversal`
- `DMSMVR-5192`: FAIL -> None (FIX-REFUSED); compile `pattern:composite-arrow-boundary`
- `DMSMVR-5071`: FAIL -> None (REFUSED); compile `pattern:pointer-activation-reaches-target`
- `DMSMVR-4584`: FAIL -> None (REFUSED); compile `pattern:dialog-focus-management`

Phase 5: 6 PR-READY, 3 FIX-REFUSED, 1 REGRESSION-NOT-MEASURED; DMSMVR-4569 hold preserved. These are within-run outcomes for each ticket:

- `DMSMVR-4569`: `REGRESSION-NOT-MEASURED` at step 11
- `DMSMVR-4913`: `PR-READY` at step 12
- `DMSMVR-4209`: `PR-READY` at step 12
- `DMSMVR-4196`: `PR-READY` at step 12
- `DMSMVR-4195`: `PR-READY` at step 12
- `DMSMVR-5055`: `PR-READY` at step 12
- `DMSMVR-5110`: `PR-READY` at step 12
- `DMSMVR-5192`: `FIX-REFUSED` at step 7
- `DMSMVR-5071`: `FIX-REFUSED` at step 7
- `DMSMVR-4584`: `FIX-REFUSED` at step 7

Phase 4: 38/38 decidable failures handled; 34 FIXED, 4 CORRECTLY-REFUSED, 10 oracle-inconclusive excluded. The list below records each case's within-run baseline-to-fix movement:

- `31f334557a025bf43ca166fc34a28fdcfcae5aab` (allow-viewport-zoom): FAIL -> PASS (FIXED)
- `c5f798530233fd0eebd7cf6b5261b84dba732204` (allow-viewport-zoom): FAIL -> PASS (FIXED)
- `52463746d10d2bf67ea6f0e579a2f76bde9346ca` (allow-viewport-zoom): FAIL -> PASS (FIXED)
- `94bfda6abb6966e3681e234b88daf04c095ff3be` (allow-viewport-zoom): FAIL -> PASS (FIXED)
- `2f3f2c774ba3e0ac44c37bdb43a34c85bf73e484` (set-html-lang): FAIL -> PASS (FIXED)
- `71b6d84f72e6a65150e8bf82a6b3f8ad090dea39` (set-html-lang): FAIL -> PASS (FIXED)
- `1b7bd1aaf28209779a14e227ed6b04602f3988b4` (set-html-lang): FAIL -> PASS (FIXED)
- `474d1225bab283228455fbee4f7df67f1ec21ace` (set-html-lang): FAIL -> PASS (FIXED)
- `8028b91449bd3f9f607dcc91be3b559035bf719c` (hide-focusable-from-aria-hidden): FAIL -> PASS (FIXED)
- `8e728d4484e9a796f142c6edb4545a3b8c15f88b` (hide-focusable-from-aria-hidden): FAIL -> PASS (FIXED)
- `2749b82af024c1f878272013d7bb8a961e662d7a` (hide-focusable-from-aria-hidden): FAIL -> PASS (FIXED)
- `c7b59d766471afb67d9d5e5dc6492b1a0f3421c1` (hide-focusable-from-aria-hidden): FAIL -> PASS (FIXED)
- `1d19581eebfa0f92c17dd772ca67623cb3ad3bdb` (hide-focusable-from-aria-hidden): FAIL -> PASS (FIXED)
- `237081473ffc97a08ded45307d2b2c99660c1380` (hide-focusable-from-aria-hidden): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `e13183529116f26df6f6b3904d4b38db148752f3` (strip-invalid-role): FAIL -> INCONCLUSIVE (FIXED-RULE-INAPPLICABLE)
- `158817a3dd84625f5c228b4b818b3a2ef10837db` (strip-invalid-role): FAIL -> INCONCLUSIVE (FIXED-RULE-INAPPLICABLE)
- `5552a82ba7fd830b212b4e858205521f1b52d5ee` (strip-undefined-aria-attrs): FAIL -> INCONCLUSIVE (FIXED-RULE-INAPPLICABLE)
- `8a920a0a51a6eecba025b59d037e46f6a1d775ea` (strip-undefined-aria-attrs): FAIL -> PASS (FIXED)
- `95f01f2edc22df2794ea7f606f7fb855f1e2dc67` (remove-meta-refresh): FAIL -> INCONCLUSIVE (FIXED-RULE-INAPPLICABLE)
- `bcf969320f87281ac6e996b1725e5633f1255863` (remove-meta-refresh): FAIL -> INCONCLUSIVE (FIXED-RULE-INAPPLICABLE)
- `f2a48cafddd30c8b9a918fe0fe664c44db253b0d` (remove-meta-refresh): FAIL -> PASS (FIXED)
- `af2a6e7b7e607d0cfeff0f70a1f9ab6330ba50a4` (remove-meta-refresh): FAIL -> INCONCLUSIVE (FIXED-RULE-INAPPLICABLE)
- `de7be114aef0050e7e9b0eb5cc114c2dead9a2ed` (drop-broken-headers-attr): FAIL -> PASS (FIXED)
- `5299339c3196acea1ca2091e1ecefc8678ab8e50` (drop-broken-headers-attr): FAIL -> PASS (FIXED)
- `a376cd9a2dab75096ea41cf3178cfce91e803cea` (drop-broken-headers-attr): FAIL -> PASS (FIXED)
- `48a474d8339827ca31a341e784a6ebbc2b52ab10` (drop-broken-headers-attr): FAIL -> PASS (FIXED)
- `a0e1c0cf69971fb9faf31a5a1180cf9124aa8db9` (set-html-lang): FAIL -> PASS (FIXED)
- `e806126ba40cc2ee3da9d01afb217bded3b816bc` (set-html-lang): FAIL -> PASS (FIXED)
- `6b30e5fdcfd916ef0f745359c8130cc53c46006c` (set-html-lang): FAIL -> PASS (FIXED)
- `ead0da7af1ba13e4006e7fc024555a6f08d77592` (set-html-lang): FAIL -> PASS (FIXED)
- `9fe60b403371e0e5d057f4f6c871dfed42f7ac4c` (strip-aria-not-permitted): FAIL -> INCONCLUSIVE (FIXED-RULE-INAPPLICABLE)
- `46a07f5e7ad1db02e255f3d6c7d7b0e1ecf3b1fd` (strip-aria-not-permitted): FAIL -> INCONCLUSIVE (FIXED-RULE-INAPPLICABLE)
- `a4cd21db636880a4f6f074307bf8307a07edf51e` (restore-focus-indicator): FAIL -> PASS (FIXED)
- `2531f5fa4a4c2f8f357de91cc8a54e244fd1e3d1` (wire-existing-label): None -> None (CORRECTLY-REFUSED)
- `41595c4b33d1b0f57d8acddf80fcdb3f45e50259` (wire-existing-label): None -> None (CORRECTLY-REFUSED)
- `84e492b81cec73eb4b9996290cc34fb01a911d0c` (wire-existing-label): None -> None (CORRECTLY-REFUSED)
- `ac208d5116efc2a0fb06d2a414cd8a600a5b3723` (wire-existing-label): None -> None (CORRECTLY-REFUSED)
- `1547b7ef694cffb1d6c097c593fedcc5c4a9a18a` (wire-existing-label): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `5891d23a51ac07d7b85d2b469f970637d45a6382` (wire-existing-label): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `a9ff16fec8b977eb20b51b2150574b06bb81a177` (wire-existing-label): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `25998b8737470e28b6a3de8bb775f1d7acc81008` (strengthen-text-contrast): FAIL -> PASS (FIXED)
- `76cfbf9680b3ecc83029d8eefc6e037bd5075fab` (strengthen-text-contrast): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `11ec274fc1fdac1792436368e7ad1b25bfa50370` (strengthen-text-contrast): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `732a994857350f2e945ddd88e8767819a29e720f` (strengthen-text-contrast): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `71886cad36622fb466cf3177a341ade74322f0fe` (strengthen-text-contrast): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `6f8fa71c663ca8e52324a3dddbd4a2d60140dba1` (strengthen-text-contrast): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `e1094dcd0697b11e6228556c7c4da9703786e3d2` (strengthen-text-contrast): INCONCLUSIVE -> None (ORACLE-ABSTAINS)
- `8edb54199f19f6b983aafe6dfd04a4710f23c3ea` (strengthen-text-contrast): FAIL -> PASS (FIXED)

No cross-run semantic moves between the preserved pre-CR003 and post-CR003 candidate comparisons were claimed; these lists describe only each instrument's own baseline/fix or verdict transition.

ACT full calibration:

- Corpus 1,134; Gate 0 compiled/scored 319; failed 106, passed 123, inapplicable 90, unscoreable 0.
- False-PASS 0/106; false-FAIL 9/123.
- Raw: `act-calibrate-full.raw.log`.

## Provenance and restoration

- axe-core 4.13.0; injected source SHA `21f1c9ce363ff394c7064446c787b99d21a7bb5332422cb6a5fda6bbfaff5be5`; wrapper @axe-core/playwright 4.12.1.
- Imported verifier: `oracle-46092af7fabe` from `packages/a11y-verify/dist/index.js`.
- Generated outputs were restored byte-for-byte; see `generated-restored.tsv` (all four `restored=true`).
- Process audits: `post-combined-process-audit.raw.log`, `post-instruments-process-audit.raw.log`; no new model/provider work was invoked. Existing unrelated Cursor/Codex processes remain visible in the audits and were not touched.
- Source/branch manifest: `final-source-verifier-branch-manifest-post-cr003.json`.

## Guards

- `node scripts/check-doc-links.mjs`: pass; 228 markdown files, 0 dead relative links, 2 existing allowlisted links.
- `node scripts/check-repo-shape.mjs`: pending root INDEX update; it reports only this new report as missing: `docs/history/evidence/2026-09-10-contrast-resolution/validation-runs/post-cr003-2026-09-10/validation-report-post-cr003.md`.
- `git diff --check`: pass.
- Target Mosaic worktree clean at `e10c23e44689e1bc4ca47f35518df485ec8df584`; bot branch remains dirty by design and all prior work preserved.
