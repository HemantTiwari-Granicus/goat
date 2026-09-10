# Claims and limits for the Codex calibration campaign

This record prevents a result from one instrument being reported as a different kind of proof.
It records the completed local run and its remaining limits. Each ticket retains its own full evidence.

| Claim | Required evidence | Current disposition |
|---|---|---|
| The ticket was eligible when selected | Live unresolved/to-do state, historical status review, no prior fix/review/solution in remote and local history | MOS-1910 eligible; intake JSON retained |
| The browser control measures focus after failed submission | Fresh page, observed initial focus, a correct control and a scroll/error-only broken control | Confirmed across Chromium headed/headless, Firefox and WebKit in the recorded versions |
| The real Mosaic defect is present | Current source base and live Storybook failure | Required and Email cases reproduce focus left on Save |
| The Codex provider is actually selected | Explicit CLI provider/model, real child invocation and transcript | Confirmed by public classification attempts 02–04 using Codex 0.153.4 and explicit gpt-5.6-sol; attempt 04 accepted the focus pattern and public compilation passed |
| Codex authored the target fix | New worktree baseline, child transcript and resulting target diff | Confirmed: actual Codex call produced Form.tsx and four focus tests; driver made local commit e10c23e4 |
| The target focus contract is repaired | Same story/setup before and after, exact first invalid control focused, repeated/successful cases and independent review | Host oracle shows baseline FAIL → candidate PASS; Terra source review and Required/Email/repeated/no-steal/valid QuickSubmit browser controls pass |
| Host functionality is preserved | Appropriate target test commands and result, plus interaction checks for changed behavior | Baseline 725 and candidate 729 tests pass, both with 18 existing skips; independent listed interactions pass, broader behavior is not exhaustively established |
| No new accessibility regression | Full required scan scope and typed comparison with identities and uncertainty retained | Overall assurance remains INCONCLUSIVE: both arms have identical required-scope color-contrast uncertainty at Email; no candidate contrast delta was observed, and target PASS does not override the hold |
| A specific reader actually announced the first errored field | Captured reader output with reader/browser version and configuration | Pending; VoiceOver access deferred by user |
| Source-derived reader predictions are accurate for this scenario | Versioned source facts plus applicable condition/mapping evidence | Advisory unless the existing provenance gates permit a narrower conclusion |
| The ticket passed QE or satisfies all accessibility criteria | Human QE verdict and all relevant acceptance observations | Not established by this campaign |
| Codex dollar cost is known | Provider-reported actual cost | Unknown when CLI supplies only tokens; time/round limits are not dollar limits |
| Parameter facts were measured on the selected base | Source identity, reproducible browser probe and retained raw observation | Required/Email selectors observed on d088; accepted public facts input carries provenance but its file hash alone does not authenticate a measurement |

The initial native Tab control started from an unreliable document focus position. CI-001
retains that failure. Explicit-focus submit controls establish a narrower supported behavior;
they do not retroactively validate document-entry tab order or native screen-reader speech.

The error-focus pattern enforces MOS-1910's requested behavior. It cannot establish error-message
wording, all SC 3.3.1 obligations, an exactly-once announcement, or event ordering inside NVDA,
JAWS or VoiceOver. See the distinction in the
[campaign plan](../../../plans/2026-09-10-codex-ticket-calibration.md).

No PR is requested or planned. Results remain on local branches.

DR-010 found that a routine baseline test launched three Cursor workers. Completion, token
use and cost for that activity are unknown and separate from the MOS-1910 Codex accounting.
The test now explicitly selects an independently reviewed offline path, with executable-marker
controls proving no provider invocation; the original run remains nonhermetic evidence.
The post-correction full suite passed 72 uncached tasks and 3,295 tests across 170 files.

The [exact axe-core 4.12.1 interpretation](MOS-1910/axe-4.12.1-bg-overlap-interpretation.md)
explains the remaining `bgOverlap` uncertainty. Its emitted `contrastRatio: 0` is null-to-number
coercion, not a measured contrast ratio. No target exemption or uncertainty bypass was added.
