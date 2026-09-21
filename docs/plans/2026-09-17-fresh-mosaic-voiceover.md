# Fresh Mosaic ticket and native VoiceOver verification

Status: final Terra candidate `b805309d5` passes the narrow Escape transition in
Chromium and WebKit, 732 host tests (18 skipped), build/types and independent source
review. Supplementary browser checks passed; depth three is component-tested but
unavailable in the Playground browser fixture. Actual native capture is UNMEASURED:
VoiceOver speech times out and cursor text is unavailable. Shri confirmed VoiceOver
is enabled and speaking. After deferring follow-up, Shri reopened the native
investigation by opening VoiceOver's visible text panel, 2026-09-17. Terra will
inspect that actual panel, test caption freshness and retry cursor capture. Keep
visual caption evidence separate from the native cursor and full speech evidence;
preserve the earlier failures. Firefox work remains deferred. Overall acceptance remains
PARTIAL with contrast identity uncertainty and an absent formal acceptance
manifest. All three planned fixer calls were used. Astra planned and coordinated;
cheaper models executed discovery, implementation and checks. See the
[execution result](../history/evidence/2026-09-17-fresh-mosaic/RESULT.md).

## Outcome and authority

Shri requested one untouched Mosaic board ticket, a plan before fixing, cheaper-model
implementation, all required gates, then VoiceOver through AppleScript to harden the
reader checks. This supersedes the earlier native-reader deferral for this task.
Preserve existing GOAT changes and Mosaic branches. Work locally; publication and
Jira changes are outside this request.

The existing [acceptance implementation](../history/evidence/2026-09-17-draft-pr-review/RESULT.md)
is the starting point. Its last full validation was not green: the Firefox engine
identity test also timed out on the clean baseline. A fresh preflight must establish
the current outcome. A reproduced infrastructure failure remains a gate failure.

## Sequence

1. Establish untouched status from live Jira status, assignee, resolution, full
   implementation-related history and comments, linked work, GitHub PRs in all
   states, and local branches/worktrees/evidence. Exclude earlier repair attempts
   and preparation cases. Save the chosen ticket's exact requirements and current
   default-branch identity before creating a new isolated worktree.
2. Reproduce the defect on that base. Inspect affected component callers, measure
   selectors in the built Storybook, and freeze every required scenario, expected
   result and evidence method before authoring. If the defect is absent, choose
   another untouched ticket. A missing catalogue check requires a bounded verifier
   repair and independent review before the target fix; an unrelated passing
   assertion is insufficient.
3. Run the public classification, compilation and drive path with the Codex CLI
   provider and an explicitly selected cheaper supported model. Prefer Terra for
   the target fix; use Luna for bounded preparation and validation. Check installed
   CLI model support. At most three started fix calls, including cancellations;
   preserve transcripts, usage and elapsed time. Unreported dollars stay unknown.
4. Verify failure before and success after on the pinned built candidate, including
   repeated actions, relevant initial states, affected callers, regressions, host
   tests, build/typecheck and diff hygiene. Review the patch with a different model
   and label the review intra-family. Fix measured GOAT defects without weakening
   expected outcomes. Recheck affected gates after a correction.
   Supplementary review/native servers must serve immutable copies of completed
   build output. A worktree server can otherwise pick up an in-progress rebuild
   during a later model call; a port and previously computed hash alone do not
   establish the identity of subsequently served bytes.
5. After automated gates pass, run native Safari/VoiceOver capability controls and
   replay the frozen ticket actions through AppleScript. Record OS, Safari and
   VoiceOver versions/settings, source/build and contract identity, navigation mode,
   actions/timing, raw speech and reader cursor separately from DOM focus and AX.
   Serialize desktop actions and restore any session settings changed by the helper.
6. Harden the capture/evidence boundary using observed failures and good/broken
   controls. Missing/blank/stale capture, incorrect build identity and unobserved
   reader cursor cannot clear a requirement. Run offline regression tests and repeat
   affected native controls after helper changes. Preserve both original and new
   observations. Finish with a reviewed local patch and evidence report.

## Native evidence boundary

The old AppleScript samples `content of last phrase` after each command. Nonempty
text alone cannot prove a new utterance. Inspect the shipped dictionary for capture
and cursor support before implementing a bounded helper. Demonstrate a working
capture channel and a changed control state; distinguish duplicate actual speech
from repeatedly reading the same stored phrase. Test a known good control, a broken
counterpart and an unavailable-capture path. Do not substitute DOM focus for the
VoiceOver cursor or source-derived vocabulary for observed speech.

The current evidence schemas and trusted adapter are reusable, but public native
capture transport and method qualification are not already implemented. Keep native
observations reviewable and separate from automated acceptance unless the integration
validates their required identity and coverage. One ticket cannot qualify general
VoiceOver behavior or replace QE. A permission/capture failure must name the missing
capability and remain unresolved; it is not an empty successful observation.

## Selected ticket: MOS-1940

The third and final Terra call completed normally as `b805309d5`. Luna approved
the scoped structural focus identity and seven focused component tests passed.
The completed static Storybook build was copied before supplementary verification
to `MOS-1940/final-candidate-static-b805309d5` in the evidence directory; the static
file-list SHA-256 is `7f40bb2f90239de59e6599c63c1b354ff8f40cd2c8f438f182df928735a8dbd9`.
It is served at port 10044 on 127.0.0.1. The untouched baseline development server
instead requires localhost at port 10041 because of its Vite host guard. Record
each exact URL rather than assuming these hostnames are interchangeable.

Independent Luna review found that candidate `69185daa1` selects the first matching
item name across the document, although the public item contract does not require
globally unique names. Another menu instance can receive focus. The final permitted
Terra call must use an instance- and destination-specific stable identity and test
duplicate names/multiple instances, together with meaningful depth/repeat and
pointer coverage. Preserve v5 artifacts; its narrow behavior PASS does not override
this defect. Its driver result is INCONCLUSIVE because a persistent required-scope
contrast result has ambiguous identity; acceptance remains PARTIAL without the
formal manifest and full coverage. Candidate host tests passed 728/18 skipped and
the production build passed. Revised native capture must pin the revised candidate.

The second actual fix call completed normally with a REPORT and commit `69185daa1`
on `MOS-1940-escape-parent-v2`, in the fresh `MOS-1940-fix-v2` worktree based on
`bf402e0e7`. It changes MainMenuPrimary, MainMenuItem and MainMenuPrimary tests.
The public driver owns port 10021 throughout its harness lifecycle; do not start
another server there. Preserve v5 artifacts and finish candidate verification,
independent review and native diagnostics before assessing the result. Two of
three cumulative fix calls have started; setup-only refusals do not count as model
calls. A clean working tree can represent a machine commit and is not a rollback.

The first live fixer call reached its configured 120-second timeout before its
REPORT. The driver preserved its four-file patch as local commit `9bc07408` and
synthesized a timeout gap. This was not an explicit model refusal. A clean working
tree meant the patch was committed, not lost. Preserve the raw interrupted stream,
checkpoint diff and valid commit-derived patch; count this as one of three started
calls. The next fresh ledger has at most two calls and a 600-second fixer timeout.

The corrected invocation binds the actual Jira title, URL and complete body through
the existing `WCAG_DRIVE_TICKET_*` environment fields. The earlier defaults had
produced a key-only title, placeholder URL and no description; preserve that failed
preparation record. Keep operator review feedback explicitly separate from Jira
text and the original classifier response. Source review of the interrupted patch
found unstable object-identity keys in its focus map; the follow-up must fix that
and add depth/focus/mobile/pointer tests before acceptance.

The actual public Codex/Terra classification accepted `abstain:no-key` for the
missing nested Escape transition. Classification uses the existing
`WCAG_BOT_PROVIDER=codex-cli` and `WCAG_BOT_CODEX_MODEL=gpt-5.6-terra` environment
route; the CLI's historical Cursor wording does not describe its current dispatch.
The receipt confirms this cheaper model is callable. No target fix call preceded
the new gate. Baseline focus enters the FocusTrap wrapper, so the fix must explicitly
handle the post-Escape real-item destination as well as popping the stack.

[MOS-1940](https://jira.granicus.com/browse/MOS-1940) requests Escape to go back one
MainMenu sub-navigation level when Back is available. Live intake found it in
DEFINITION, unassigned and unresolved, with zero comments and no implementation
history. PRs in all states and earlier local work yielded no matching attempt.
The inspected remote default base is `bf402e0e7c023d0a5e1a820635d3337e3c7c5f96`.
Retain actual live output separately from the intake summary and its interpretation.

Before-authoring prediction: the shared `MainMenuPrimary` Escape listener currently
calls `clearStack()` regardless of depth. `MainMenuFlyout` already distinguishes
desktop Back (`pop` when depth exceeds one) from mobile Back (`clearStack`). Reuse
that intended tiering and account for the FocusTrap when the current panel's
focused item disappears. The likely patch is small, but focus and mobile regression
coverage make Terra the appropriate cheaper fixer. Do not prescribe DOM selectors
until the fresh built baseline has been observed.

| Scenario | Required outcome |
|---|---|
| Desktop, Sitemap then Primary, Escape | Return to Sitemap's child choices; keep the flyout open and place focus on the declared sensible parent-panel item. |
| Desktop, depth one, Escape | Close flyout and return focus to its main-nav trigger. |
| Desktop, repeated Escape across levels | Pop exactly one level per deliberate keypress; no jump to the root from depth two or more, stale state or retained focus on a removed item. |
| Desktop, held/repeated keydown and unrelated keys | Preserve the existing repeated-key guard and avoid unintended stack changes. |
| Desktop variants and representative callers | Cover full/icons-only and determine hidden-variant behavior from its Drawer contract. |
| Mobile, nested panel, Back, Close and Escape | Preserve the existing mobile Back/Close tiering and Drawer interaction; do not apply desktop stack semantics blindly. |
| Pointer Back/Close/backdrop and leaf navigation | Preserve navigation and dismissal callbacks; opening again starts at the correct level. |
| Native reader after automated validation | Measure actual cursor and speech after each declared Escape transition on baseline and candidate; explicit cursor readback remains distinct from natural action speech. |

Unit/integration tests must demonstrate the original depth-two failure and cover
depth-one dismissal, focus and mobile behavior. Browser scenarios must observe
panel identity, retained visibility and the actual focus target; `escape-dismisses`
alone is the opposite of the depth-two requirement. If the current catalogue cannot
express this transition, add the narrow complete behavior contract before authoring
the target. Freeze the initial states, callers and any unsupported native speech
requirements rather than reducing the ticket to a passing dismissal check.

## Evidence and completion

GOAT build and typecheck passed in fresh preflight. Firefox fails during launch
outside GOAT, before context/page creation, after both a forced reinstall and an
isolated browser-cache installation, in headed and headless mode. This remains an
all-suite blocker; no exclusion is a pass. After allowing time for optional scope
clarification, the coordinator stated the operating interpretation: complete all
gate runs first, then perform the explicitly requested native VoiceOver diagnostics
while retaining every unresolved Firefox/test-type result. This is not a user
waiver or a green all-suite claim. Honor any later instruction to hold native work.

### Frozen baseline and browser gate

The fresh baseline worktree is
`/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1940-baseline`,
on the pinned base above. At port 10041, story `components-mainmenu--playground`,
Sitemap → Primary → Escape removes the whole flyout and focuses root Sitemap.
The mobile baseline closes its Drawer on Escape. Neither observation is inferred
from source. Raw capture is retained in the ticket evidence directory.

Add `pattern:escape-navigates-parent` with a driven behavior check using explicit
`invoker`, `childInvoker`, `panel`, `parentMarker`, `childMarker`, and `destination`
selectors, plus required `parentText`, `childText` and `destinationText` identities.
Begin from a closed panel, open the parent then child with actual
activation, establish child marker/focus, press Escape once, and require the same
logical panel to remain visible in the parent state with actual focus on the declared
destination and its expected text. Require unique observable controls;
missing setup is inconclusive, never reproduction. Repeat from a reset state to
catch stale state. A full-dismissal patch, no-op, jump to the wrong level, focus
left on body/wrapper/removed child, or unrelated visible parent must not pass.
Use positive and deliberately broken fixtures across Chromium and WebKit.

The observed flyout selector is `[data-testid="mos:MainMenu:flyout"]`. Its title
`[data-testid="mos:MainMenu:flyoutTitle"]` reuses one node: Sitemap in the parent
state, Primary in the child state. Therefore CSS visibility alone cannot distinguish
the states. The parent and child marker may be the same selector; compare exact
whitespace-normalized text and require different parent/child text identities.
Require controls/markers/destination inside the declared flyout at the applicable
stage, so globally visible unrelated markers cannot pass. Legitimate React remounts
are allowed; unchanged DOM-node identity is not a ticket requirement.

Measured invoker CSS is `nav > div > div > ul > li:nth-child(2) > button` (Sitemap).
Child invoker and destination CSS is `[data-testid="mos:MainMenu:flyout"] > div > ul > li:first-child > button`
(Primary in the parent state, Main Navigation in the child state). Pair those
structural selectors with parent/child panel text and required destinationText
Primary. Preserve raw counts and text evidence and revalidate each arm. Add a
fixture with this exact dynamic-title/first-button reuse to the good and broken
controls before compiling the ticket. Depth-one/mobile dismissal and pointer
regressions require separate evidence and must remain in the frozen contract.

Mosaic baseline build, production types and full CI unit suite pass (725 passed,
18 skipped). Its separate test-source typecheck already fails on unrelated existing
DataView/FormField/Dropdown types and module configuration; retain this result
separately from the required project profile's passing `test` check.

Artifacts belong under `docs/history/evidence/2026-09-17-fresh-mosaic/`, with intake,
preflight and ticket-specific directories. Record the target branch, base/candidate
commits, verifier identity, complete requirement coverage, before/after results,
native controls and ticket observations, review provenance and any remaining gaps.
Every new Markdown document is indexed. Keep earlier work and evidence intact.

Completion requires an untouched-ticket selection with evidence, a reviewed local
fix authored by the cheaper bot provider, passing required automated gates, and
actual native reader observations for the declared contract. Unsupported evidence
or failed gates remain explicit blockers; internal results do not constitute QE
acceptance.
