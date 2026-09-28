# MOS-1910 resumed on current Mosaic base

## Result

The existing bot-authored fix still applies on the current Mosaic base and
reproduces the ticket's focus defect change: the public browser oracle reports
baseline **FAIL** → candidate **PASS** for focus on `#email-input` after the
failed Enter submission. The candidate also passes the committed focus
regression test and the full Mosaic unit suite. This is narrow browser/DOM
focus evidence, not a complete WCAG or assistive-technology acceptance.

The Jira ticket was re-read live on 2026-09-28. MOS-1910 remains Ready,
unassigned, High priority, 2 story points, with the original title and
description. Its 2026-08-31 comment requires a single failed-submit focus
request, preserving scroll, later revalidation not stealing focus, repeat
failed submits working, and safe handling of missing/unmounted inputs.

## Frozen target and patch

- Base: `d4fc3a766d6f722659847575b7c1d9ae26cb3030` (`MOS-1912` / PR #1000).
- Fresh worktree: `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-resume-2026-09-28`.
- Candidate branch/commit: `MOS-1910-resume-2026-09-28` at `f07ac3d7fa63a7c4d71a43324367b9e5e30f4b21`.
- This is an unchanged cherry-pick of bot-authored commit
  `e10c23e44689e1bc4ca47f35518df485ec8df584`; the earlier worktree and commit
  remain preserved. The fresh-base diff has exactly two files and 117 added
  lines: `Form.tsx` and `Form.focusError.test.tsx`.
- Current-base source review confirmed that #1000 changed `Form/Field/Field.tsx`
  but not the `Form.tsx` move-to-error effect; the baseline still scrolls without
  focusing. No target hand-edit was made.

## Tests and browser controls

- `candidate-focused-test.log`: 4/4 committed target tests pass. They cover
  Required-first and Email-second focus, repeated failed submit, later
  validation not stealing focus, valid submit, missing input-ref safety, and
  retained scroll behavior.
- `candidate-full-test.log`: 732 passed, 18 skipped across the Mosaic package;
  all 121 executed test files pass, including its integrated lint and type
  quality test. The fresh dependency install emitted a pre-existing warning
  that `@tsconfig/node20` is unavailable; the suite still completed cleanly.
- Both worktrees were built with `pnpm --filter @simpleview/sv-mosaic build:esm`.
  Storybook used isolated ports 10110 (baseline) and 10111 (candidate).
- `baseline-spec.json` and `candidate-spec.json` were separately compiled from
  the saved accepted compile input via the public `wcag compile --input` path,
  with their respective Storybook URLs. Their spec IDs match their contents;
  both verifications used oracle `oracle-bdcbbc6af2d2`.
- `baseline-verify.json`: FAIL — `#email-input` became invalid after trusted
  activation, but exact focus did not remain on it.
- `candidate-verify.json`: PASS — after trusted Enter activation on Save,
  exact focus remained on the first visible invalid field `#email-input`.
- A first diagnostic verify edited the harness URL after compilation and
  emitted a spec-ID mismatch warning. It is excluded from the before/after
  result; the recorded final runs use fresh public compilation.
- `supplemental-unmount-control.test.tsx` is a temporary, non-product harness
  preserved here. It schedules the target focus callback, unmounts the target
  before the callback runs, then checks that running the callback throws no
  error and does not make the detached input the active element. It passed and
  was removed from the Mosaic worktree before the final full suite. It is not
  part of the bot-authored candidate commit.

## Limits and review

The narrow `wcag verify` run is **PARTIAL** because it has no trusted acceptance
manifest; it does not measure regression scope. Its one target assertion
establishes only focus behavior. It does not prove full Error Identification,
textual error content, native screen-reader speech, or that VoiceOver announces
the field. The historical full drive remains INCONCLUSIVE due to matching
baseline/candidate axe `color-contrast` `bgOverlap` uncertainty at the Email
input; that limitation is not waived by this resumed narrow run. The separate
MOS-1911 ticket and downstream DMSMVR-4203 release dependency remain open.

Independent current-base review: **APPROVED for a draft PR.** The reviewer
confirmed the scoped source/test change, fresh browser FAIL → PASS, full host
suite, CRLF-aware diff check, and supplemental unmount control. A draft PR is
authorized and open as [PR #1017](https://github.com/simpleviewinc/sv-mosaic/pull/1017)
from `MOS-1910-resume-2026-09-28` to `develop`. Its CI check was still running
when this record was written. No Jira status transition or merge is authorized.
