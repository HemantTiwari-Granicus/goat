# MOS-1906 — Checkbox visible label and explicit input name

Live MOSAIC Kanban board 2183: Ready Story, 2 points. Canonical Mosaic base
`d4fc3a766d6f722659847575b7c1d9ae26cb3030`; isolated target worktree
`MOS-1906-goat-2026-09-28`. The final, clean branch at `ac2cef460` is
[draft PR #1019](https://github.com/simpleviewinc/sv-mosaic/pull/1019),
targeting `develop`. It has four changed files in the final base-to-head diff:
shared `Checkbox.tsx` and focused Checkbox, CheckboxList, and
FormFieldCheckbox test suites. No merge or Jira workflow transition occurred.

The current shared Checkbox uses `slotProps.input` (merged #996), rather than
the ticket's older `inputProps` example. The Goat-authored patch gives a
labeled native input an explicit `aria-label` derived from its visible label
unless a caller supplied an explicit `aria-label` or `aria-labelledby`. It
wraps only the label text in a marked `aria-hidden="true"` span. The outer
label stays unhidden, preserves label-click behavior, and leaves any
description tooltip anchor outside that hidden span. The existing caller
ARIA warning, `aria-describedby` forwarding, no-label and disabled behavior
remain covered in tests. Terra independently approved the exact final
source/test diff. The shared `StyledOptionLabel` helper used by Toggle and
RadioButton is unchanged in the final diff.

The frozen Dog CheckboxList story has one exact label root. The pristine
baseline public oracle failed because its native input lacked explicit
`aria-label` and its visible text was not hidden, although AX already named
the checkbox Dog. A live Luna classifier given measured `root`/`name`
parameter facts abstained with `no-key` because no key established the full
browse-mode speech outcome. The public pattern was selected by the operator
as a **partial** DOM/AX contract, and both classifier abstain and requirement
coverage remain saved. The revised key checked a non-vacuous exact one root,
an unhidden outer label, exactly one marked hidden text child, exact input
`aria-label="Dog"`, and AX role/name checkbox/Dog. Its final candidate
Storybook run passed all five assertions (`final-candidate-verify.json`);
the public result explicitly reports `scope:"narrow-verification"` and
acceptance `PARTIAL`, not whole-ticket readiness.

The first Sol Goat call made intermediate commit `8179c2660`. It passed the
Mosaic host suite but hid the *entire* `StyledOptionLabel`, including the
supported description tooltip anchor. Independent Terra review blocked it.
The external real-component JSDOM control in
`description-regression-control.test.tsx` passed on pristine d4fc and failed
on that intermediate commit because the tooltip anchor's parent was inside
an `aria-hidden` ancestor. Its corrected version passed on the final
candidate. Raw `baseline-description-control.log`,
`bad-candidate-description-control.log`, and
`final-description-control.log` preserve the before/bad/after result. The
test was temporarily copied into each target worktree only to run and then
removed; both target worktrees were clean before further authoring and the
final PR. The final permanent Checkbox test checks the same supported path.

The second Sol Goat call authored corrective commit `ac2cef460`. Its Mosaic
host suite passed 120 test files / 734 tests (18 skipped), including
configured source typecheck and lint. CRLF-aware diff hygiene passed.
Independent Chromium Storybook interaction at candidate port 10113 clicked
the *visible Dog text* via a real browser pointer; the native input changed
unchecked→checked and CheckboxList selection changed `[]`→Dog. The raw
`browser-label-click.json` and the v2 public verifier result are saved here.
The formal Goat drives both ended ESCALATED/INCONCLUSIVE because trusted
whole-ticket acceptance was unavailable and requirements outside the public
spec remain uncovered; neither drive is counted as a false full PASS.

The first Codex CLI `gpt-6-sol` call recorded 1,280,308 input tokens
(1,225,216 cached) and 8,502 output; the second recorded 921,271 input
(872,704 cached) and 5,373 output. Provider dollar cost was unavailable.
The public pattern and its controls, including a negative fixture that hides
the whole outer label, are documented in the
[Goat issue record](../bot-issues/MOS-1906-checkbox-label-hidden-key.md).
The post-v2 affected Gate0/inference/CLI/real-ticket checks and source
typechecks passed; the prior full 713-case a11y-verify suite predates the v2
fixture revision and is not represented as a post-v2 full run.

Native NVDA/JAWS/VoiceOver speech and separate browse-mode announcement were
not recorded. The DOM/AX evidence supports the markup and exposure change,
but does not establish the actual spoken outcome. External Apex consumer
uptake and every downstream caller instance were not observed. Human QE
acceptance remains unmeasured.
