# Mosaic PR description review — 2026-09-28

This audit compared George Batt's feedback on completed Mosaic work with the final diffs, descriptions, and review threads for 14 open Mosaic PRs: #1001, #1002, and #1004–#1015. It also checked merged #996, #998, and #1000. Documentation changes below were published; no implementation changes or new runtime tests were performed in this audit.

## George's requirements, with sources

- [PR #998](https://github.com/simpleviewinc/sv-mosaic/pull/998): the description must be updated after an implementation revision. George explicitly identified the stale second-iteration description when approving the PR.
- [MOS-1914 review comment](https://jira.granicus.com/browse/MOS-1914?focusedCommentId=3331525): cover the other affected field controls, not only Advanced Selection. The PR review also requested passing the instruction ID when the owning Field instantiates the component, avoiding cloneElement, and using field ID/name plus useId for uniqueness.
- [PR #996](https://github.com/simpleviewinc/sv-mosaic/pull/996): describe ARIA naming precedence accurately and retain the consumer warning with tests. Both naming sources remain allowed; the warning explains the possible mismatch.

These sources require accuracy, complete scope, and regression coverage. They do not prescribe a particular PR template or demand wholesale stylistic rewrites.

## Confirmed findings and disposition

| ID | Evidence / reproduction | Expected vs actual | Action and GOAT lesson |
| --- | --- | --- | --- |
| MPR-01 | Compare merged #998's original body with its final diff and George's approval comment. | Body should describe the merged code. It still claimed four files, Advanced-Selection-only coverage, cloning in FieldWrapper, and unresolved name-only ID uniqueness. Final code changed 34 files, expands control coverage, and creates unique IDs in Form/Field. | Corrected the body, including later Jira QA evidence. Regenerate scope and implementation claims after revisions rather than retaining the initial proposal. |
| MPR-02 | Compare merged #996's body with the warning code/tests added after George's request. | Body should include material consumer behavior. It omitted the restored warning when a visible label is combined with ARIA naming attributes. | Added precedence, warning, and test details. Reconcile accepted review fixes with public behavior documentation. |
| MPR-03 | Compare #1002's focus-return wording with its September 17 Safari/VoiceOver and September 25 NVDA reviews. | DOM focus restoration and spoken cursor behavior need distinct claims. DOM focus returned, but the earlier VoiceOver cursor spoke web content instead of the invoker. | Updated body to retain the successful DOM/NVDA evidence and pending Safari/VoiceOver recheck. Do not collapse DOM focus, accessibility-tree state, and speech into one pass result. |
| MPR-04 | Compare #1004's “pending native screen-reader verification” wording with its September 28 NVDA review. | Validation status should reflect subsequent evidence. The reviewer reported 5/5 keyboard/NVDA checks, while the body still made a blanket pending statement. | Updated PR body and MOS-1908 DEV-QA notes. Preserve platform-specific and whole-ticket limits while incorporating newer evidence. |
| MPR-05 | In DataView Playground, change columns and Apply. [NVDA review](https://github.com/simpleviewinc/sv-mosaic/pull/1009#pullrequestreview-5305075212) and [JAWS review](https://github.com/simpleviewinc/sv-mosaic/pull/1009#discussion_r4094245120) both record status text in the DOM without speech. | The new count should be announced once. Instead, focus returns to Columns and the reader speaks that control. The body incorrectly claimed the count was announced. | Corrected PR #1009 and MOS-1915 DEV-QA notes. Product bug remains unresolved; PR stays draft pending a code fix and native-reader retest. A DOM status assertion is not evidence of spoken delivery. |

For MPR-05, the JAWS reviewer observed speech when the text was rewritten after the drawer closed. Apply/close timing is a plausible cause, not a proven root cause from this audit.

## Remaining checks, not new confirmed bugs

- [#1015](https://github.com/simpleviewinc/sv-mosaic/pull/1015): updated its description with recorded NVDA/JAWS results and the reviewer-requested nonblocking Safari year-to-day focus smoke test. No Safari pass is claimed.
- [#1010](https://github.com/simpleviewinc/sv-mosaic/pull/1010): a formal changes-requested review is followed by the same reviewer's CR OK comment. Reconcile the current GitHub approval gate before readiness; the comment alone should not be treated as a dismissed review.
- [#1004](https://github.com/simpleviewinc/sv-mosaic/pull/1004): dialog naming and nested modal semantics merit a browser accessibility check. The changed Drawer paper adds dialog/modal attributes; absence of a naming attribute in that changed block alone does not establish a user-facing failure. This is an unverified concern.
- #1004 and #1007 still need downstream consumer/Apex and combined focus/Escape validation as documented. A component or Storybook pass does not establish application acceptance.

## Open PR assessment

| PR | Result |
| --- | --- |
| #1001 | Description matches final heading/toggle, expansion, unique-ID, and button behavior; no edit. |
| #1002 | Corrected platform-specific focus validation scope. |
| #1004 | Corrected stale native-reader validation status. |
| #1005 | Material scope matches; existing acceptance caveats retained. |
| #1006 | Material scope matches; original VoiceOver speech defect was not reproduced, as already disclosed. |
| #1007 | Optional callback, wired stories, consumer obligations, and focus caveats accurately disclosed. |
| #1008 | Story initialization description matches diff and recorded reviews. |
| #1009 | Corrected overclaim; actual spoken-announcement failure remains open. |
| #1010 | Reflow description matches diff; approval-state reconciliation noted. |
| #1011 | Clear-control behavior and tests match description. |
| #1012 | Dialog cancellation and focus behavior match description. |
| #1013 | Toggle/owner-level rendering and unique IDs match description. |
| #1014 | Optional bottom actions and layout changes match description. |
| #1015 | Added remaining Safari smoke and current review evidence. |

## Verification and automation follow-up

Read back changed PR descriptions and DEV-QA fields after publishing. No PR draft status, Jira workflow status, code, or test result was changed by this audit. Existing test counts are attributed to recorded developer/reviewer evidence.

GOAT should compare final changed components and API behavior against the description after every implementation revision, ingest review outcomes before publishing readiness claims, distinguish automated DOM checks from native speech observations, and maintain unresolved findings across PR and Jira documentation. The confirmed examples above are regression data for that future automation; this audit did not implement those automation changes.
