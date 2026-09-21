# Mosaic fixes under $2 per ticket

Status: three fixes published as draft PRs; all three tickets are In Progress with dedicated DEV-QA notes. Browser and sampled native VoiceOver verification completed, with the limitations below. Whole-ticket GOAT acceptance remains PARTIAL.

Selected: MOS-1911 (navigation name), MOS-1904 (declared decorative checkbox icon),
MOS-1905 (Escape dismissal). All were Ready and unassigned at intake, with Apex blocks links. Fresh develop is `bf402e0e7c023d0a5e1a820635d3337e3c7c5f96`.
Earlier local attempts exist; these are renewed fixes, not untouched tickets.

Cost scope: estimated token costs of the three new GOAT Codex fix calls (API list-price equivalent, not a subscription invoice). This operator session has no dollar telemetry and
is not silently counted as free. Classification and correction calls count.
Claude was rejected with organization access disabled (HTTP 403, zero API duration, no model usage); raw rejection is retained. The user then explicitly authorized Codex with estimated token costs. Use GPT-5.6 Luna, at most one initial call per ticket, and inspect token estimates before a retry. Published standard rates and conservative long-context rates are frozen in pricing.json. The driver dollar value is a reservation, not reported Codex spend. The CLI
checks its cap after a model response and may overshoot, so a configured cap alone
does not prove the target. Never label an estimate as measured provider cost. The pre-existing operator session and historical ticket attempts are outside the new-run estimate.

GOAT gaps being addressed: absent exact navigation-name and explicitly declared
decorative-icon contracts. The latter does not infer decorative intent from pixels
and separately checks the checkbox remains exposed. Native reader observations
must remain distinct from DOM/AX assertions and automation results.


## Preparation findings

- New declared semantics patterns passed 9 good/broken browser controls; compiler
  and inference namespace checks were updated for 43 keys (23 ACT, 17 pattern,
  3 abstentions). No native-speech verdict is implied.
- The first driver preflight rejected percent-encoded Storybook args versus its
  exact canonical URL. Corrected the operator input and retained url-preflight
  artifacts; no fixer ran.
- The second preflight reproduced the unnamed nav but crashed before a fixer:
  AX node capabilities were a Set crossing the driver's JSON-only slots. Added
  explicit JSON evidence serialization at all three AX evidence emitters,
  preserving capability members and absent-node handling.
- Drawer shared setup opened a modal, then the focus-return scenario tried to
  click the blocked opener. It now dismisses an initially open modal before the
  reopen/return sequence. Good, stranded, and stuck-modal controls cover this.
- GOAT validation: 18 focused browser/evidence tests, 160 compiler tests,
  140 inference tests, 32 MCP operation tests, 36 driver-round tests, and three
  cost-estimator tests passed; build passed. An accidentally broad browser suite
  was terminated after unrelated long-running cases; it is not reported green.


## Published results

| Ticket | Draft PR | Final commit | Standard estimate | Conservative long-context estimate |
| --- | --- | --- | --- | --- |
| MOS-1911 | [1005](https://github.com/simpleviewinc/sv-mosaic/pull/1005) | e6c2b0ddf8f21537212fe12155f26bbf31d71066 | $0.030072 | $0.0571392 |
| MOS-1904 | [1006](https://github.com/simpleviewinc/sv-mosaic/pull/1006) | 8f346169803f921d812239bf0e0b46b2c4543201 | $0.01752616 | $0.03343172 |
| MOS-1905 | [1007](https://github.com/simpleviewinc/sv-mosaic/pull/1007) | 0093a1d8bd28d7f20d4ca9fbc2ba6e8cb421d466 | $0.04168628 | $0.08037136 |

One completed Codex call per ticket. Estimates use the frozen [official pricing](https://developers.openai.com/api/docs/pricing); per-ticket cost-estimate.json contains usage counters. These estimates exclude this operator session and historical attempts. GOAT's provider-dollar accounting remains INCOMPLETE rather than being relabeled as measured spend.

- MOS-1911: optional SideNav label, Form default “Form sections,” and a custom-name regression. Full suite: 726 passed, 18 skipped; ESM build and hygiene passed. Chromium/WebKit target checks pass. Browser activation, single-section absence and omitted standalone label checks passed.
- MOS-1904: aria-hidden on the decorative wrapper only. Full suite: 725 passed, 18 skipped; ESM build and hygiene passed. Chromium/WebKit target checks pass. Unchecked, checked, indeterminate, disabled, pointer toggle and Space toggle checked; input stays exposed.
- MOS-1905: optional topmost Escape callback and both story callers wired. Model full suite: 726 passed, 18 skipped; build/hygiene passed. Two supplemental operator regressions cover optional callback and backdrop behavior. Expanded suite had 727 passes and one new test-style lint failure; after its correction all nine focused drawer/lint/type tests passed. Chromium nested close, opener restoration, keyboard reopening and Matrix close checks passed. Test-only follow-up commit did not change the built component. Git merge simulation with MOS-1908 was conflict-free; combined runtime was not tested.

## Native observations and limits

Safari 27.0, VoiceOver 10, macOS 27.0 (26A428). The user confirmed speech was audible. Initial VoiceOver Quickstart welcome screen was speaking while the VoiceOver process was absent. Selecting Use VoiceOver enabled the actual bridge. Preferences for AppleScript control and captions were already enabled.

Native checks exposed two GOAT helper bugs: shell-command concatenation accidentally appended the OS build to sw_vers, and perform command was addressed to the application instead of its commander. Both were corrected. Four native receipt unit tests pass; three cost-estimator node tests pass. Earlier unmeasured captures remain evidence, not passes. Safari canonicalizes the colon in Storybook args; native requests now use that exact encoded URL.

- MOS-1911 baseline VoiceOver phrase/cursor: “navigation”; candidate: “Form sections navigation.” Section buttons remain available.
- MOS-1904 baseline and candidate both report checked and unchecked Example checkbox states. The reported redundant decorative-icon speech did not reproduce on this setup. Native operability is observed; a before/after speech fix is not established.
- MOS-1905 baseline remains in “New Form web dialogue” after Escape; candidate returns its VoiceOver cursor to “Add Form button.” WebKit's automated pointer-open focus-return check ends on body even though Escape/trapping pass. Native activation and cursor return are a different observation and do not erase that failure.

Raw bounded tours and native/manifest.json bind local observations to artifact hashes and source commits. verify-observations.py checks the reported browser states and native phrases. The bounded receipt assessor only allows sampled-review-required, never whole-ticket readiness. No recording of synthesized audio or broad QE sign-off is claimed. One unrelated system-notification phrase in an exploratory trace was redacted.

## Remaining GOAT acceptance issues

All narrow candidate target assertions pass in the Chromium driver, but no ticket is reported READY:

- MOS-1911: seven persistent color-contrast findings have ambiguous identity.
- MOS-1904: axe reports one baseline region finding at the unlandmarked Storybook root, then reports the existing input and label separately after hiding the icon. GOAT flags two new findings. Repeated scans reproduce this. This appears to be changed reporting of the same unlandmarked content, but the regression decision has not been overridden or weakened. Investigate ancestry-aware region evidence with adversarial controls separately.
- MOS-1905: four persistent required-scope uncertainties plus three ambiguous results remain. WebKit pointer-focus restoration also needs contextual review.
- Accepted contracts were host-reviewed, not successfully live-classified; the Claude classifier was rejected. Required whole-ticket acceptance manifests are absent. The driver labels the escalations verify-inconclusive even for the checkbox regression; retain the underlying oracle transcript when reporting it.

Jira updates used atl-axi, draft publication used gh-axi. DEV-QA notes use customfield_26666 with Setup, Steps, Regression, Tests and Highest risk, following MOS-1914; no Jira comments were added. GOAT's existing dirty worktree was preserved and was not committed wholesale.

Final publication verification: all three PRs are draft and all three Jira issues are In Progress with DEV-QA populated. PRs 1005 and 1006 have all five validation checks passing (two publish jobs skipped). PR 1007 has its image build passing and four checks pending after the supplemental test commit. Owned Chrome and Storybook sessions were stopped; candidate worktrees and evidence are retained. VoiceOver remains enabled. Documentation checks passed: 253 markdown files, zero new dead links, 228 indexed docs.
