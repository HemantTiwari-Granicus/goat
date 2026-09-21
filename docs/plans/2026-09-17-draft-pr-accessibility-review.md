# GOAT fixes from the Mosaic draft PR review

Status: GOAT safeguards implemented; see the [dated implementation record](../history/evidence/2026-09-17-draft-pr-review/RESULT.md) for validation and remaining live Mosaic/reader qualification. An existing Firefox timeout also reproduces on the clean baseline; the full repository suite is not green.
The goal is for GOAT to detect incomplete accessibility repairs before reporting readiness.

The supplied review is the evidence for the Mosaic findings below. GOAT source was inspected
while preparing this plan; the PR heads, browser checks and VoiceOver sessions were not rerun.
Implement this as concrete acceptance cases for the existing
[M1 contract work](./2026-09-10-m1-acceptance-contract.md), with reader evidence connected to the
[local verification handoff](./2026-09-16-grokbot-local-verification.md). Keep
[the roadmap](../roadmap.md) as the single execution queue.

## Findings and their implications

| Review evidence | What GOAT must change |
|---|---|
| [#1000 / MOS-1912](https://github.com/simpleviewinc/sv-mosaic/pull/1000): list-row `aria-selected` correctly follows checkbox state; VoiceOver on the checkbox says “ticked tickbox.” No code defect reported. | Preserve this as a valid control. Row AX selection and checkbox speech are different observations. Do not require redundant row-selection speech or expand this repair to grid display. |
| [#1001 / MOS-1913](https://github.com/simpleviewinc/sv-mosaic/pull/1001#pullrequestreview-5231783298): DOM focus reaches an `h3` inside a collapse button, while VoiceOver announces the button. | Verify the intended accessible focus target and rendered structure, then the next keyboard action. Focus inside a section is insufficient. |
| [#1001 follow-up](https://github.com/simpleviewinc/sv-mosaic/pull/1001#pullrequestreview-5231795525): navigation leaves collapsed sections closed; collapse buttons lack `aria-expanded`. | Exercise expanded and collapsed states, require panel visibility and state agreement, and prove fields become reachable. |
| [#1002 / MOS-1929](https://github.com/simpleviewinc/sv-mosaic/pull/1002#pullrequestreview-5231784957): Dialog and Playground forward `onClose`, but three production callers omit it. | Track affected callers and run their actual open/cancel flows. A passing Playground cannot certify those callers. |
| #1002: passing Form's boolean handler directly as MUI `onClose` could take the affirmative path because the event is truthy. | Cancellation must preserve data and navigation state as well as close the dialog and restore focus. |
| WebKit restores DOM focus after dialog close while the VoiceOver cursor stays on web content. | Store DOM focus, AX observations and real-reader cursor/speech separately. One cannot stand in for another. |

The supplied review reports 8, 6 and 4 targeted tests passing respectively, plus passing Mosaic
types and PR CI. These are historical observations, not checks run for this plan. Production
Escape flows in #1002 were source-reviewed but not exercised live. The review does not supply
exact PR SHAs, environment versions or raw reader captures; obtain those during reproduction.

## Current GOAT implementation

- [The focus behavior gate](../../packages/a11y-verify/src/gates/behavior.ts) implements
  `focus-moves-into-region-on-open` with a click, region visibility and focus containment.
  It does not require a specific destination role, valid heading/button composition, keyboard
  activation, expansion, or subsequent field reachability. The archived
  [MOS-1913 evidence](../history/evidence/2026-08-21-stable5/MOS-1913/EVIDENCE.md) used this pattern
  against Form Playground. This explains how the narrower assertion can pass an incomplete fix.
- The same gate already has `expanded-state-flips`, checking the attribute and controlled
  region visibility, and dialog Escape/focus-return checks. Reuse these capabilities; the gap
  includes scenario selection and coverage, not simply missing gate implementations.
- [Gate 0](../../packages/gate0/src/patterns.ts) compiles `dialog-focus-management` into trap,
  Escape and focus-return assertions for one supplied dialog/invoker. The archived
  [MOS-1929 evidence](../history/evidence/2026-08-21-stable5/MOS-1929/EVIDENCE.md) tests Playground;
  that result does not establish behavior at other callers.
- [Classifier validation](../../packages/inference/src/validate.ts) and
  [the accepted fix brief](../../packages/fix-agent/src/fix-brief.ts) currently lack a requirement
  coverage contract. [The driver](../../packages/driver/src/driver.ts) advances on oracle PASS.
  The M1 requirement/acceptance proposal remains work to implement in this checkout.
- [The story index](../../packages/project-profile/src/story-index.ts) provides component/story
  associations, not proof that all affected production paths were exercised.
- [The browser substrate](../../packages/a11y-verify/src/substrate/playwright.ts) already supports
  Chromium, Firefox and WebKit. CDP-only evidence remains unavailable on non-Chromium engines;
  adding WebKit runs must not turn unavailable checks into PASS.

Treat this as an acceptance-coverage incident. Preserve historical results and their original
specifications; append the new limitations. Reproduce at pinned revisions before attributing
every September observation to an August candidate or claiming a gate violated its own contract.

## Implementation sequence

### 1. Freeze the review as reproducible regression cases

Create fixtures under `packages/a11y-verify/test/fixtures/` and integration cases under
`eval/mosaic/test/`. Store reproduction artifacts under
`docs/history/evidence/2026-09-17-draft-pr-review/`, registering any new documents in the index.
Record review URL, ticket, base/head SHA, original spec, story/setup, served build identity,
browser/OS/reader versions, commands, actual observations and evidence origin.

Use three revision states where available: original baseline, reviewed incomplete candidate,
and corrected candidate. Keep the oracle contract immutable across all three. A case may already
pass at baseline; only the defect-reproducing assertions require FAIL before repair. Missing
setup or capabilities must be INCONCLUSIVE with a reason.

Done when the reviewed section and caller omissions are repeatable failing acceptance cases,
and the valid row-selection case remains passing. Historical summaries alone do not count as
new executable evidence.

### 2. Complete M1 requirement coverage and shared acceptance first

Primary files: `packages/inference/src/{validate,prompt}.ts`,
`packages/assertion-spec/src/schema.ts`, `packages/fix-agent/src/{classify,fix-brief}.ts`,
`packages/driver/src/{config,ports,driver,states}.ts`, `packages/cli/src/drive.ts`,
`packages/mcp-server/src/operations.ts`, and `eval/mosaic/{lib,acceptance}.mjs`.

Extend the M1 design so every required outcome maps to assertion IDs and concrete scenarios,
not only a classifier's `covered: true`. Each scenario names the caller, initial state, setup,
actions, expected result, verification method and evidence identity. Distinguish ticket outcomes,
review findings and regression obligations by source; do not present added findings as ticket quotes.
Freeze this manifest before the fixer runs. The fixer cannot remove callers or weaken assertions
to make acceptance green.

One shared acceptance calculation must combine required scenario results, project checks and
non-regression evidence for CLI and MCP. Missing, skipped or unsupported required observations
block readiness. Baseline failures outside the repaired requirement remain visible under the
existing regression policy. A valid narrow gate PASS may be reported as partial evidence.

Done when an all-green Playground run with one required production caller untested cannot
advance through `verify-all-green`; neither a missing coverage array nor a `covered: true`
without matching evidence can bypass the result. CLI and MCP must return the same disposition.

### 3. Add a complete section-navigation scenario

Primary files: `packages/assertion-spec/src/{schema,behavior-params}.ts`,
`packages/gate0/src/patterns.ts`, `packages/a11y-verify/src/gates/{behavior,dom}.ts`,
and their existing pattern/behavior/DOM tests. Add a dedicated composed scenario rather than
making generic region-opening behavior assume every region is a collapsible form section.
Wire any new pattern through the classifier catalogue and public compile path.

Require explicit nav control, section, panel, focus destination and first eligible field.
Declare destination semantics so either a collapse button or a separate heading can be valid.
Reject the reviewed focusable heading inside a button through a deterministic rendered-DOM
structural check; read role/name/state through the existing AX gates.

Run click and keyboard activation from a reset state. Use Enter for the nav control and Space
where its role requires it. Cover initially expanded and collapsed sections, non-collapsible
sections, and two Form instances. For a collapsed target, assert that navigation opens the panel,
updates the collapse button's `aria-expanded`, and moves focus to the declared destination after
rendering. Its `aria-controls` must resolve uniquely to the corresponding panel.

Drive Tab to the first eligible field in the target section with a bounded traversal; fail if
focus skips to the next section or stays in hidden content. If the destination is a collapse
button, test its Enter/Space behavior and both expanded-state transitions. If it is a separate
heading, assert heading semantics and field progression without demanding button activation.
Test rapid repeated navigation and dynamic sections so focus does not land on a stale ref.

Done when focus-containment-only, invalid nesting, collapsed-target, missing-state and duplicate-ID
variants all fail for the right reason, while both valid destination designs pass. Avoid fixed
sleep-based assertions; wait for bounded observable state changes.

### 4. Cover production dialog callers and cancellation effects

Primary files: `packages/project-profile/src/{story-index,types}.ts`,
`packages/fix-agent/src/fix-brief.ts`, `packages/a11y-verify/src/gates/behavior.ts`,
`eval/mosaic/{lib,acceptance}.mjs`, and the M1 scenario contract from step 2.

Add an affected-caller inventory to authoring and review evidence. Start from the changed export,
inspect imports/wrappers/callback wiring, and record each relevant caller's verification path.
Story discovery supplies candidates; source inspection establishes the required inventory.
Unresolved aliases or dynamic callers remain explicit coverage gaps. Do not infer completeness
from a text match or automatically require unrelated consumers.

For this review, freeze these three production scenarios alongside Playground:

| Mosaic caller | Required Escape outcome | Correct adaptation identified by the review |
|---|---|---|
| `Form.tsx` unsaved-changes dialog | Cancel departure, retain edits, close and restore focus | `onClose={() => handleDialogClose(false)}` |
| `FormFieldAddress.tsx` remove dialog | Keep the address, close and restore focus | `onClose={() => setRemoveDialog(undefined)}` |
| `FormFieldMapCoordinates.tsx` remove dialog | Keep the coordinates, close and restore focus | `onClose={() => setRemoveDialog(false)}` |

Open each through its real invoker after deterministic form setup. Reuse trap, Escape and focus
return checks, adding observable data/navigation postconditions and host integration tests.
Reopen to prove state was reset; check explicit affirmative and cancel buttons still work.
Define backdrop behavior separately according to the host contract.

If existing stories cannot open these paths, create a trusted GOAT harness that imports the real
components and performs setup. It must not inject the missing callback, replace the caller with
a mock or implement the desired behavior itself. Keep harness source outside the fixer's writable
scope and pin its identity. A Storybook change would need reconciliation with the Mosaic profile's
current `packages/mosaic/src` source scope; it is not a shortcut to obtaining PASS.

Done when fixing Playground alone fails aggregate acceptance, omitting any one caller's callback
fails that scenario, and the direct boolean-handler pass-through is caught even if the dialog
closes. All three cancellation flows must preserve their underlying values and navigation.

### 5. Separate reader observations and feed the authoring loop

Primary files: `packages/job-report/src/schema.ts`, `packages/driver/src/ports.ts`,
`packages/cli/src/drive.ts`, `packages/at-vocab/src/{types,advisory}.ts`, and
`packages/fix-agent/src/fix-brief.ts`. Reuse the proposed local verification task/observation
contract instead of introducing another reader evidence format.

Record DOM focus, computed AX role/name/state, predicted speech, observed VoiceOver phrase,
and VoiceOver cursor as separate fields with method/version identity. Attach the action and
reader mode to speech evidence. An old “last phrase” without a correlated action is insufficient
to establish a new announcement. Never label a WebKit snapshot or vocabulary prediction as a
Safari/VoiceOver test.

Use the supplied successful AppleScript session as evidence that native capture worked for that
review. It does not establish a reusable GOAT worker or permission/configuration state in every
session. Capability-probe the current local setup when implementing the handoff. Recheck the
section target's semantics and dialog close sequence; record cursor lag independently of DOM
restoration. Do not add focus hacks solely to force an exact phrase or cursor position.

The fix brief should require inspection of focus target ancestors, collapsed-state behavior,
affected callback consumers and cancel semantics. These authoring instructions cannot replace
deterministic acceptance checks or become verifier-learned exceptions.

Done when #1000 can pass its requested state mapping while reporting checkbox-only speech;
the section case exposes its incorrect focus semantics; and dialog DOM restoration cannot be
reported as proof that VoiceOver's cursor also returned.

### 6. Validate through GOAT's public entry points

Run targeted GOAT schema, compiler, behavior, driver, reporting and acceptance tests first, using
Turbo's build dependencies. Replay the three cases through classification, compilation and
drive/acceptance, not only direct gate calls. Provider fixtures must be offline for routine tests.
Use pinned original and candidate host revisions, fresh isolated builds and identical setup.

Run Chromium and WebKit interaction checks, plus Safari/VoiceOver observations where the contract
requires actual reader evidence. Preserve unsupported-engine outcomes. Run the affected Mosaic
tests and `pnpm types`; compare reported `types:tests` and Storybook failures with the same
baseline/environment before calling them pre-existing. A required check that cannot complete
remains unresolved.

After implementation composes, run GOAT build/typecheck/tests, doc-link and repo-shape checks,
and its four uncached calibration instruments. Compare their measured results with a fresh
baseline; investigate changes instead of rewriting expectations to match. Keep reviewed and
held-out fixture variants so memorizing these three PRs cannot satisfy the acceptance suite.

## Completion criteria

- #1000 remains a valid control without a fabricated row-announcement requirement.
- #1001 cannot be accepted with invalid focus nesting, a hidden target panel, missing expanded
  state, wrong Form IDs, or unreachable fields.
- #1002 cannot be accepted from Playground alone or with cancellation taking an affirmative path.
- Missing required scenario evidence prevents readiness consistently through CLI and MCP.
- Reports distinguish source review, host tests, browser behavior, model predictions and real AT.
- Historical evidence remains intact, with the narrower coverage explained in a dated addendum.

Execution order: fixtures and M1 coverage first; section and dialog checks next; reader reporting
and end-to-end qualification last. Existing generic gate results stay useful, but readiness for
these scenarios requires the complete contract. Actual Mosaic rework should then use the focus
and callback adaptations above as acceptance targets in isolated host branches.
