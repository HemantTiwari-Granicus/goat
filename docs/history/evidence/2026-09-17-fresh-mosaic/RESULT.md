# MOS-1940 execution result

## Status

Shri deferred further VoiceOver and Firefox work after this run. Preserve the native
attempt as unmeasured; no additional native session or Firefox repair is pending
execution in this task.
Shri then confirmed VoiceOver is enabled and speaking. This resolves the on/off
uncertainty but does not establish AppleScript speech/cursor capture or resume the
deferred work.

**PARTIAL.** The final candidate fixes the measured desktop depth-two Escape behavior, but this is not a whole-ticket green result. The automated driver retained a required-scope `color-contrast` identity ambiguity; no formal `acceptanceManifest` was supplied to that driver; depth-three browser coverage is unavailable in the supplied fixture; and the native VoiceOver action is unmeasured. The historical frozen plan manifest is a separate stale artifact and was deliberately not overwritten. No Jira, GitHub, PR, or push mutation occurred.

## Ticket and intake

MOS-1940, [MainMenu: Escape should navigate back one sub-nav level when Back is available](https://jira.granicus.com/browse/MOS-1940). The live issue was unresolved, unassigned, and had no comments or implementation history at intake; its live issue and complete changelog captures are [issue view](./MOS-1940/jira-issue-view.raw.txt) and [changelog](./MOS-1940/jira-changelog.raw.txt). The intake excluded previously attempted tickets and recorded this selection in [intake summary](./intake/MOS-1940-intake-summary.txt).

The pristine reproduction base was Mosaic `bf402e0e7c023d0a5e1a820635d3337e3c7c5f96`. Final work is on isolated worktree `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1940-fix-v2`, branch `MOS-1940-escape-parent-v2`, at `b805309d590b3acffeef70b9b8d7d443411771ac`.

## Implementation and review

Terra authored all target changes through the public GOAT Codex drive. Astra planned only; Luna performed intra-family independent source review. The final candidate uses instance-scoped, stable focus targeting and includes model-authored MainMenu regressions. The final independent source review is [candidate-review-b805309d5.txt](./preflight/candidate-review-b805309d5.txt).

Earlier candidates are retained, not presented as final: `9bc07408` is the first interrupted 120-second candidate with its preserved [machine commit patch](./MOS-1940/round-01-machine-commit.patch); `69185daa` is the v5 candidate superseded after Luna found document-wide duplicate-name/multi-instance focus risk in [candidate-review-v5.txt](./preflight/candidate-review-v5.txt).

## Model-call accounting

Three Terra (`gpt-5.6-terra`, `codex-cli`) calls started, the hard cumulative cap.

1. V2/round 1, configured timeout 120 seconds: interrupted before a complete model report; the driver preserved a committed candidate. Its checkpoint patch is truncated/corrupt, while the committed patch is valid; see [restore check](./MOS-1940/restore-round-01-check.raw.txt).
2. V5/round 1, configured timeout 600 seconds: candidate `69185daa`, superseded by independent review.
3. V6/round 1, configured timeout 600 seconds: final candidate `b805309d5`.

V3 and V4 started no additional model calls: V3 correctly refused the source-invalid v2 candidate before a fixer call; V4 was inconclusive because an operator-started Storybook occupied the driver-owned port. The raw run receipts are [v5](./MOS-1940/drive-run-v5.raw.txt) and [v6](./MOS-1940/drive-run-v6.raw.txt). Codex returned no dollar measurement, so accounting is **INCOMPLETE** and no spend is claimed.

## Automated evidence

The frozen desktop gate’s baseline reproduced the ticket: Escape removed the flyout. Both later candidate narrow arms passed, including exact destination focus; V6 still ended `verify-inconclusive` because a required-scope `color-contrast` result at `div` could not be paired reliably. This leaves a persistent uncertainty; it does not prove absence of a contrast regression and is not waived.

Final candidate source tests passed: 732 tests passed, 18 skipped. Production build and TypeScript checks passed. The separate test-source types failure observed on the preserved environment is pre-existing and is not reported as a Mosaic product regression. The non-Firefox verifier suite passed 640 tests with 20 excluded; the separately retained Phase 2, 4, 5, and ACT benchmark/calibration outcomes matched their preserved baseline evidence. Firefox remains an environment/host launcher blocker with retained diagnostics under [preflight](./preflight/). The driver’s formal acceptance remained PARTIAL because its formal `acceptanceManifest` input was null/malformed and its classifier coverage left depth one, mobile, pointer, and test requirements uncovered. This differs from the final supplemental factual coverage record, which maps observed evidence without changing classifier flags: [b805 supplemental coverage](./MOS-1940/b805-supplemental-execution-coverage.json). The retained [v5 supplemental coverage](./MOS-1940/v5-supplemental-execution-coverage.json) describes the superseded candidate only.

Luna approved the final source change and its focused seven-case host test; see [final source review](./preflight/candidate-review-b805309d5.txt). The corrected immutable narrow specification `8993e2a9c248168f7e5a1a789e1f55b8` passed `escape-parent` in Chromium (exit 0, 1354 ms) and WebKit (exit 0, 1458 ms), with no ID warning. See the [Chromium receipt](./preflight/candidate-b805-chromium-correct.txt), [WebKit receipt](./preflight/candidate-b805-webkit-correct.txt), and [corrected spec](./preflight/candidate-b805-webkit-spec-correct.json). The earlier warning-bearing WebKit artifact is historical only.

The final fingerprinted Chromium matrix passed desktop depth one/two, mobile 600×800 Back/Close/Escape, full/icons-only/hidden variants, and backdrop dismissal. A subsequent bounded static-candidate sequence reached the known terminal `Main Navigation` leaf: it cleared the stack and focused Sitemap, then reopened Sitemap successfully. It also confirmed a repeat Escape keydown leaves the parent panel and focused Primary unchanged. These receipts are [leaf/reopen/repeat](./preflight/final-static-leaf-reopen-repeat.json). The Playground fixture cannot open a third flyout level, so depth three remains browser **INCONCLUSIVE**; the final source host test covers a constructed depth-three case.

## Immutable candidate and reader boundary

The final browser/native target is an immutable Storybook static copy, not the mutable worktree: `http://127.0.0.1:10044/iframe.html?id=components-mainmenu--playground&viewMode=story`, candidate `b805309d5`. Its complete static file-list hash is `7f40bb2f90239de59e6599c63c1b354ff8f40cd2c8f438f182df928735a8dbd9`; the file list is [final-candidate-static-b805309d5.sha256](./MOS-1940/final-candidate-static-b805309d5.sha256). The baseline identity is `bf402…` at `http://localhost:10041/iframe.html?id=components-mainmenu--playground&viewMode=story`; `127.0.0.1` is invalid for that Vite server because its host guard returns No Preview.

The final native VoiceOver attempt is **unmeasured**. Its initial System Events AppleEvent timed out before Safari or VoiceOver observation. Later bounded capability probes did confirm VoiceOver is a System Events process and Safari 27.0 has the exact immutable candidate URL; VoiceOver reports version 10. They still timed out obtaining last phrase (`-1712`) and could not obtain cursor text (`-1728`). The final preference-state probe could not find `voiceOverOn` in either the global or current-host universal-access domain, so it cannot establish enabled state. These are compatible observations, not a contradiction. No TCC bypass or settings modification was attempted, and follow-up readback was not run. See the [native receipt](./reader/final-candidate-escape-1.receipt.json), [assessment](./reader/final-candidate-escape-1.assessment.json), and [capability probes](./reader/native-capability-probes.txt). This is a native transport capability block, not evidence about VoiceOver behavior. The concrete information needed to retry is whether VoiceOver is enabled and speaking/responding to AppleScript on this Mac.

The native helper binds each receipt to a persisted raw artifact SHA-256 and fails closed for missing or mismatched raw evidence. Its helper/source review remains limited to transport and receipt integrity; a known-good/broken native control has not qualified real VoiceOver action evidence.

Documentation link, repository-shape, and GOAT diff-hygiene checks passed with two pre-existing allowlisted links; see [final documentation validation](./final-doc-validation.raw.txt).
