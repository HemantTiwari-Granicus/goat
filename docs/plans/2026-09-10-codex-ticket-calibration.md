# Codex ticket calibration — 2026-09-10

This is the execution plan for Shri's fresh overnight session. The live queue remains
[roadmap.md](../roadmap.md). Prior M0 repairs and existing Mosaic worktrees are preserved.

The first deliverable is one eligible real Mosaic ticket attempted through the bot using Codex CLI,
with reproducible before/after evidence, a reviewed local patch or an explicit unresolved
outcome, and a Markdown record of every bot issue discovered. An internal success does not
mean QE acceptance or flawless screen-reader support.

Execution outcome: actual Codex CLI / `gpt-5.6-sol` authored MOS-1910's local commit
`e10c23e4`. The ticket's focus assertion changed from baseline FAIL to candidate PASS;
host tests increased from 725 to 729 passing with the same 18 skips, and independent source
and Chromium interaction review passed. Overall readiness remains INCONCLUSIVE because both
arms share required-scope axe contrast uncertainty. Two of three allowed fix calls started,
including one cancelled call. No PR or push was created. Final combined bot validation passed
72 uncached tasks and 3,295 tests after DR-010 isolated an unintended live-provider test path.
Issue closure and the separate unknown usage from that test are recorded in the
[session report](../history/sessions/2026-09-10-codex-calibration.md).
The frozen predictions and execution history below are preserved as pre-authoring context.

## Authorization and operating bounds

- Read Jira through the global `atl-axi`; select an unresolved ticket with no prior solution,
  active implementation, or review. Check Jira history, GitHub PRs, local branches/worktrees,
  and earlier bot evidence. Classification-only attempts do not constitute a solution.
- Work locally in a new isolated Mosaic worktree from a freshly checked default branch. Do
  not reset, delete, stash, or reuse prior dirty ticket worktrees.
- Use the actual Codex CLI provider for ticket authoring. Explicitly select a supported
  non-Astra model. Carry the provider choice through classification and fixing; document and
  repair missing routing rather than silently invoking the historical engine.
- Default overnight scope: one eligible ticket at a time, at most three started live fix calls per ticket (including cancelled calls), finite process
  and verifier timeouts, local evidence and ledger enabled. These are operating bounds, not
  a dollar guarantee. Record available token usage and elapsed time; dollars remain unknown
  when the CLI does not report them. Shri subsequently authorized additional eligible tickets
  to gain confidence: start the next only after reviewing the previous result and closing any
  false-pass incident. Default total ceiling is three tickets this night, not an obligation to
  spend unused rounds. Retain separate contracts, branches and evidence for each.
- Shri has deferred VoiceOver permission work because administrator access is unavailable.
  Do not attempt to change permissions. Real VoiceOver observations and QE acceptance remain
  pending; blank capture output is not an observation.
- Shri explicitly requested local branches and no PR. Create a bot-work branch preserving the
  existing dirty changes and a fresh branch per target ticket. No Jira mutation, external
  comment, push, PR, or merge is authorized by this campaign.

## Model assignments

| Work | Assignment | Independent check |
|---|---|---|
| Planning, frozen acceptance contract, scope and evidence adjudication | Astra | Source-backed reports from workers |
| Codex provider, subprocess/accounting semantics, difficult bot defects, live driver operation | Sol | Terra or Luna according to scope |
| Browser calibration, interaction/state gates, target review | Terra | Sol for semantic gate changes |
| Ticket eligibility/history, bounded preparation, focused reviews and validation | Luna | Sol or Terra for implementation claims |

All current reviews are `intra-family`. Native agents may prepare and review the target, but
the actual target fix must be authored by the bot's Codex subprocess. A manual target patch
cannot be passed off as a bot result. The installed CLI's model names must be checked locally;
native agent names are not evidence that the CLI accepts the same identifier.

## Sequence and completion checks

1. **Intake and controls, in parallel.** Preserve full ticket/changelog evidence and an exclusion
   inventory. Record installed browsers and AT availability. Exercise good and broken controls
   for accessible names, disclosure state/visibility, contrast, uncertainty, same-target regression,
   and the chosen ticket's keyboard contract. Preserve failed controls and diagnose their setup.
   Use fresh pages and verify initial focus before interpreting key events.
2. **Provider integration.** Add Codex support through the public CLI and real driver, including
   safe argv/stdin, bounded subprocesses, exit/error/abort handling, worktree scope, provider/model
   provenance, and honest accounting. Test successful edits and refusal/failure paths at the
   subprocess seam. A different model reviews the implementation before a live ticket call.
3. **Freeze the ticket.** Confirm the defect still exists on the current target base. Save the
   ticket, source/base identifiers, story URL, measured selectors, full acceptance obligations,
   coverage limitations, expected baseline failure, likely fix location, and difficulty prediction
   before authoring. Reject already-fixed candidates. MOS-1910 was selected after the
   preparation report confirmed eligibility and reproduction.
4. **Run the real bot.** Retain intake, triage/classification, any parameter resolution, compiled
   contract, baseline oracle, exact command, provider transcript, rounds, token accounting,
   resulting patch, oracle output, and ledger. Do not reuse a hand-built passing fixture as the
   live ticket. If the current catalogue cannot express the ticket, record that gap and build
   the narrow complete public-path functionality needed; an unrelated assertion is not coverage.
5. **Close failures during the run.** Each bot bug gets an issue Markdown file with evidence,
   impact, reproduction, root cause, correction, independent review and validation status.
   Preserve original failure artifacts. Repair bot machinery, rerun affected positive/negative
   calibration, then resume within the round bound. Never change expected results to recover green.
6. **Verify the whole ticket.** Require observed failure before the fix and the relevant passing
   behavior after it. Check repeated interaction, representative sibling controls, and host
   functionality with appropriate target tests. Review source and diff independently. Incomplete
   regression coverage, missing observations, or untested ticket findings cannot become success.
7. **Finish with reviewable evidence.** Record exact local branch/worktree and patch location,
   before/after outcomes, tests, model provenance, usage, resolved/open issues and limits. Index
  every new Markdown document. Run appropriate combined bot checks after integration. Keep
  publication and human/QE decisions pending.

The live campaign exposed an additional validation requirement (DR-010): ordinary tests must
explicitly use offline provider behavior even when live-provider environment settings exist.
Retain a control proving that a model executable cannot be invoked by the baseline-comparison
test. Any live evaluation must be selected separately; a green suite that unexpectedly launched
model processes is retained as nonhermetic evidence and rerun after isolation is repaired.

## Reader gate hardening

Inspect the repository's existing NVDA sources, JAWS extraction references, resource citations,
and any locally referenced source artifacts. Pin the version and evidence route for each claim.
Prioritize contradictions and adversarial controls that can prevent an unsupported pass: negated
states, duplicate/missing naming references, stale dynamic state, focus leaving composites,
ambiguous identity and unobserved events. A string table proves vocabulary only; source code
may establish a conditional prediction, not what a particular running reader announced.

The `at-vocab` plane remains incapable of producing PASS. Preserve unknown ordering and
cross-reader disagreement. Any new accusatory rule needs a checked source condition and
independent review; otherwise record it as a bounded follow-up rather than tightening gates on
an uncalibrated assumption. Native keyboard calibration does not establish reader speech.

## Frozen MOS-1910 prediction — before target authoring

Selected 2026-09-10 from live Jira and local/remote history evidence. Jira is Ready, unassigned,
unresolved; the changelog contains no prior solved/in-progress/review state. GitHub has no
matching PR and the earlier local evidence is classification-only (`abstain:no-key`). No prior
target fix branch or worktree exists. Current `develop` was checked against the remote at
`d088069214f0b70e2fdd34b506132b81d180d401`.

Prediction: a small target fix in `packages/mosaic/src/components/Form/Form.tsx`, but a medium
bot integration change because failed-submit focus has no dedicated catalogue key/gate. The
live `components-form--validators` story reproduces two cases: an empty submit leaves focus
on Save while `#required-input` becomes invalid; after filling Required with `ok` and Email
with `bad`, Enter on Save leaves focus on Save while `#email-input` becomes invalid. Existing
autoFocus on the Quick Submit story supplies a separate positive control.

The acceptance contract is programmatic focus on the first errored field after failed submit,
scheduled with requestAnimationFrame consistently with existing autoFocus, preserving scroll
behavior and applying at the shared Form level. Verify both which field is first and that the
field itself receives focus, with mouse and keyboard submission, repeated failed submission,
successful submission/no errors, missing inputRef safety and representative controls where
practical. A dedicated assertion must establish its initial focus and observe validation before
grading focus; merely revealing errors, scrolling, focusing a wrapper, or focusing a later
invalid field cannot pass. Freeze selectors from observed target elements, never from a patch.

Expected supported planes: driven keyboard/browser focus, exposed invalid state/name, and
host functionality. Ticket comments also require a reader to announce the first errored field.
That final speech observation remains pending under Shri's VoiceOver deferral, even if all
browser checks pass. MOS-1911 and the downstream DMSMVR-4203 release dependency are separate
work; this run cannot declare them unblocked. The complete intake and eligibility JSON live in
the campaign evidence `intake/` directory.

The focused gate is a ticket-pattern check, not a complete SC 3.3.1 conformance test. The
criterion requires textual error identification; W3C techniques are examples and SCR32's
example focuses an error summary. MOS-1910 explicitly chooses first-field focus. Preserve
that distinction in the catalogue and evidence.
[W3C SC 3.3.1 explanation](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html),
[W3C SCR32](https://www.w3.org/WAI/WCAG22/Techniques/client-side-script/SCR32).

## Evidence and known limits

Before target authoring, a deeper d088 source review found that `moveToError` remains true
after a failed submission while typing/blur revalidation can update `errors`. Adding focus to
the existing effect verbatim could therefore steal focus on later edits. The actual Codex
patch must consume each failed-submit focus request or use an equivalent submission token,
preserve repeated failed-submit behavior, and pass a no-focus-steal regression control. This
refines the proposed implementation before authoring; it does not change the original
baseline failure prediction. The [target review contract](../history/evidence/2026-09-10-codex-calibration/MOS-1910/target-review-contract.md)
records the source evidence and required controls.

The first three public classification attempts exposed a non-Git scratch invocation failure,
stale built catalogue output, and missing page-measured parameter input. Their failures and
abstentions remain immutable evidence. A validated `--param-facts` route may supply measured
selectors separately from ticket prose; it must preserve the classifier's independent key or
abstention decision. A file digest identifies the input, not the truth of its provenance. The
live browser verifier must still observe the selected elements and behavior. Classifier
acceptance authorizes compilation, not a passing ticket outcome.

The first live driver attempt also exposed a false baseline failure from invalid wrappers later
than Email and a driver guard that accepted the wrong failure as reproduction. The cancelled
fix call consumed one campaign slot. The next run must preserve that checkpoint and transcript,
use a fresh ledger with at most two further started fix calls, and retain the count across
cancellation/resume. An iteration cap that counts only completed cycles is insufficient.

Evidence lives under `docs/history/evidence/2026-09-10-codex-calibration/`; ticket-specific
artifacts go under its ticket directory, bot issues under `bot-issues/`. The
[session record](../history/sessions/2026-09-10-codex-calibration.md) records final results.

The prior M0 batch already passed 72 fresh combined tasks and four before/after instrument
comparisons. It is preserved, not reset. New validation must distinguish this campaign's
changes from that earlier work. One ticket exercises only its own contract; fixtures cover
additional repaired mechanisms without constituting live-ticket or QE success evidence.
