# Codex calibration session — 2026-09-10

MOS-1910 is repaired locally by the actual WCAG bot using Codex CLI / `gpt-5.6-sol`.
Commit `e10c23e4` contains the Form focus correction and four regression tests. The exact
focus assertion changed from pristine baseline FAIL to candidate PASS; target tests passed
725 before and 729 after, with the same 18 existing skips. Independent source and Chromium
interaction review passed. Overall readiness remains INCONCLUSIVE because identical
required-scope axe contrast uncertainty persists on both arms. Native reader speech and QE
acceptance remain unobserved; VoiceOver permissions were deferred by Shri.

Target execution/review and post-DR-010 bot validation passed. The final combined run completed
72 uncached tasks and 3,295 tests across 170 files. This is a local calibration result; the
aggregate ticket hold and deferred native-reader evidence remain as stated above.
The [campaign plan](../../plans/2026-09-10-codex-ticket-calibration.md) preserves the frozen
prediction and bounds. Prior dirty M0 repairs and older Mosaic worktrees are preserved.
No PR, push, merge, Jira mutation or external comment was made.

The [ticket result](../evidence/2026-09-10-codex-calibration/MOS-1910/RESULT.md) contains the
actual command, commit, provenance packet, raw artifact locations and accounting. Bot changes
remain reviewable in the local working branch `work/codex-calibration-2026-09-10`; the target
branch is clean at `e10c23e44689e1bc4ca47f35518df485ec8df584`.

## Execution history

The following progress record preserves failed attempts and intermediate diagnoses. Later
corrections below supersede earlier implementation claims; original raw artifacts remain intact.

Later steering: create local branches and no PR; additional eligible tickets may be solved with
the WCAG bot to gain confidence. Finish and review one ticket before selecting the next, with
separate evidence and no more than three started fix calls per ticket, including cancellations.

Astra plans and coordinates. Sol implements the provider; Terra calibrates browser interaction
and reviews reader evidence; Luna investigates ticket eligibility and prepares the target.
Independent model reviews are `intra-family`.

Intake uses the authenticated global `atl-axi`. Jira status alone proved insufficient: several
Ready tickets have prior dirty fix worktrees or open/reviewed PRs. The exclusion inventory is
under `../evidence/2026-09-10-codex-calibration/intake/`. MOS-1910 is selected after live history
review and baseline reproduction. The frozen prediction is in the campaign plan. The root also
saved a fresh raw Jira API response at 2026-09-09 21:14 UTC (2026-09-10 IST).

Local bot branch: `work/codex-calibration-2026-09-10`, starting at `46a021e` with prior dirty
work preserved. Target branch: `MOS-1910-codex-calibration-2026-09-10`, based on remote-verified
`develop` at `d088069214f0b70e2fdd34b506132b81d180d401`, in
`/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10`.
At branch creation, no target fix had been authored; the later local commit is recorded below.

Codex CLI 0.153.4 is installed and reports a saved ChatGPT login. The bot previously supported
Cursor and Claude providers, so public-path Codex support is being implemented. Saved login is
not a dollar measurement; token accounting and finite runtime bounds are required.

The installed local model catalogue confirms `gpt-5.6-sol`; it is selected explicitly for the
live Codex seat. Provider checks passed 302 fix-agent tests and 89 CLI tests before the live
run. Terra's independent review found provider-probe provenance labelled with a Cursor flag
for Codex; Sol corrected it and Terra rereviewed. Missing provider routing, cancellation, and
the dollar-accounting limitation have individual Markdown records. The new failed-submit
pattern is under different-model review, with initial compiled positive/negative controls green.

Sol then refuted the first focus-gate implementation with two new false-pass controls: an
earlier invalid field omitted by `orderedFields`, and stale invalid state plus an unrelated
Enter handler without submit evidence. Live execution paused for correction and a fresh Terra
review. Terra separately added strict field-fill setup so the Email-invalid scenario can enter
the same public substrate as the empty-submit case; Luna reviews this extension.

The first gate corrections passed Terra's independent rereview: omitted invalid fields failed,
keyboard Enter must activate the exact nominated Save control, and preexisting invalid state
is identified as such. Mosaic uses a `type=button` callback, so requiring native form submit
would have tested the wrong contract. The filled Email control was also corrected and replayed.
Fresh checks: 55 combined gate/setup tests, 77 Gate0 pattern tests, a11y typecheck, and clean
diff whitespace. Luna independently passed fill/reload replay and the provider-probe correction.
Sol is authorized to execute the actual Codex classification and driver now; target authoring
and the full ticket outcome remain pending.

Preflight found two operational gaps: the write seat needed a narrowly scoped round evidence
directory and local-network access for its inner oracle (OR-001), and drive only prompted the
model to run project tests without enforcing them (DR-001). Sol implemented both. Terra's review
required an independently recorded baseline project test as well as candidate tests; the final
wiring refuses an unavailable/failed baseline before a paid fix and blocks readiness on failed
candidate tests. Reviewed checks passed 76 CLI and 21 provider tests plus typecheck.

The first actual public Codex classification attempt was operated by Luna with explicit
`codex-cli` / `gpt-5.6-sol`. It failed before inference because Codex rejected the deliberately
non-Git scratch directory. Raw command/output/accounting are preserved under `MOS-1910/`.
No accepted result or usage measurement was produced. Luna owns the bounded invocation
correction and one reviewed retry; Sol remains the fix/drive operator. Mosaic is still unchanged.

CL-001 was corrected with `--skip-git-repo-check` on read-only scratch invocations only and
independently reviewed by Terra. Attempt 02 reached inference and accepted `abstain:no-key`:
14,999 noncached input tokens, 10,624 cached input tokens, 79 output tokens; dollar cost
unavailable. The abstention was preserved and no fix was attempted.

Sol and Terra then confirmed CL-002: the public CLI's built inference prompt lacked the new
focus pattern even though the source catalogue and source tests contained it. This was stale
dependency output, not a model error. Luna is rebuilding the full CLI dependency closure and
capturing the actual imported prompt's hash/key presence before an independently checked third
classification attempt. The old-catalogue abstention will not be relabelled as coverage.

The full closure build (`pnpm --filter @wcag-bot/cli... build`) restored the 35-key prompt and
its hash/key presence was independently confirmed. Attempt 03 then recognized the exact focus
pattern but accepted `abstain:too-vague` because Jira does not specify `orderedFields`. The
selector is already measured in the frozen Storybook observations. CL-003 records the missing
public input for those authoring facts. Sol is adding a validated, provenance-carrying parameter
facts input separate from ticket prose, with independent Terra review and one changed-context
classification attempt authorized afterward. Neither abstention authorizes a manual override.

Attempts 02 and 03 together measured 30,293 noncached input tokens, 21,248 cached input tokens,
and 250 output tokens across two invocations. No dollar measurement is available. Attempt 01
has no usage observation and is not counted as a measured zero. The parameter-facts review also
requires ticket-key binding and refusal of a valueless flag before provider invocation.

CL-003 passed Terra's independent review after ticket binding, typed exact parameter validation,
input hashing inside the validator, and conflict refusal were implemented. Candidate facts are
separate from ticket prose; the model still chooses the key or abstention. If it selects that
candidate, the host binds the supplied values and records their origin. The final closure build
and imported-dist preflight were independently checked against the exact ticket/facts hashes.
Focused verification passed 39 inference facts/catalogue, 17 live-classify, and 53 CLI tests,
three typechecks and whitespace checks. Attempt 04 was authorized at 2026-09-09 22:08 UTC;
the accepted abstentions from earlier attempts remain unchanged.

Attempt 04 accepted `pattern:failed-submit-focuses-first-error`, with all four parameters bound
from the exact facts file and `parameterOrigin: parameter-facts`. It measured 15,832 noncached
input tokens, 10,624 cached input tokens and 39 output tokens; dollars remain unavailable. The
public compile passed with spec ID `df432e360f7235191690d59115cdafa3` and SHA-256
`fa965e8c6fb33cb3ccc5fea189f6ca3b3400af89c4a1c9c1bbc88c185da7d737`. Compile metadata confirms
the accepted parameters and frozen Required=`ok`, Email=`bad`, focus-Save setup match exactly.
Sol is now operating the actual drive with Codex CLI / `gpt-5.6-sol`, three maximum fix rounds,
three inner-oracle calls per round, 900-second seat timeout, host tests and ledger enabled.

A fresh Jira/changelog read immediately before drive still found Ready, unresolved and unassigned,
with no new implementation/review activity. The first launch had an operator typo in the accepted
input path and exited before tests or model invocation; its logs are preserved separately. The
corrected drive recorded the selected provider/model and passed host baseline tests at
2026-09-09 23:26 UTC: 725 passed and 18 skipped, across 120 passed and one skipped test file.
Those preexisting skips and warnings remain in the raw transcript. Baseline oracle and actual
target authoring are the next live stages.

The live baseline oracle then failed for a contract-coverage reason: it found a visible invalid
descendant outside `orderedFields`, so it had not established that Email was first. The driver
nevertheless started a fix call on that FAIL. Sol cancelled at 23:28 UTC, preserving both baseline
arms and the partial Codex transcript. This is one started fix call under the campaign's
conservative three-call ceiling, even without a completed turn or complete usage. Two calls
remain. The omitted node and gate eligibility logic must be diagnosed before a further repair;
this result is not the frozen expected focus failure and cannot be used as its proof.

The raw diagnostic confirmed four invalid date-picker `role=group` wrappers all appeared after
Email. FG-004 narrows the guard to omitted invalid elements before the target; earlier omissions
still block the result. DR-002 requires an actual failed focus observation for this pattern before
the driver can enter FIXING. A separate audit found the iteration cap counts completed cycles,
so it did not consume the cancelled call. A persisted started-call limit is now required before
restarting with two remaining calls; the original checkpoint will remain immutable.

Before any target edit, Terra also found that `moveToError` stays true after failed submission
and later typing/blur validation updates `errors`. A verbatim focus addition could steal focus
on those later changes. The target-review contract now requires one focus request per failed
submit and a regression control retaining the user's chosen focus during later validation.
Sol will carry this source-backed constraint into the actual Codex brief; native agents have
not authored the target patch.

Terra independently approved the combined FG-004/005 and DR-002/003 correction packet. An
omitted earlier invalid element now yields INCONCLUSIVE; a later wrapper does not block an
earlier target; confirmed wrong focus remains FAIL. The driver additionally requires the named
failed assertion and exact focus observation before authoring for this pattern. Checkpoint v4
persists started fix calls and the configured cap before invocation, refuses unknown legacy
state and cap changes, and prevents invocation if checkpoint saving fails. Targeted builder
checks passed 91 driver, 85 CLI and 15 focus tests plus typechecks. The full dependency rebuild
and actual imported verifier hash are required before the fresh two-call drive.

The final build passed independent artifact review with imported verifier
`oracle-08b6ee6a20cb`. The fresh run uses `drive-run-02`, `drive-ledger-02`, and explicit
`--max-fix-calls 2`; its provider record also carries that cap. Baseline tests again passed
725 with 18 skipped. The corrected baseline then demonstrated the exact intended failure in
both pristine arms: `#email-input was invalid after activation, but exact focus did not remain
on it`. Checkpoint v4 recorded `fixCallsStarted: 1` and `maxFixCalls: 2` before invoking Codex.
The current authoring call is therefore campaign call two of three, with no reset of the
earlier cancelled call's accounting.

Codex authored a six-line shared Form correction and four focus tests. The driver committed
them locally as `e10c23e4` (`MOS-1910 round 1`), with the target worktree clean afterward.
The correction consumes `moveToError` before processing the request and schedules focus through
the existing `inputRef` contract. Candidate host tests passed 729, with the same 18 skips.
Terra independently reviewed the source and exercised Required/Email, repeated submit,
no focus stealing during later Email blur validation, and valid QuickSubmit in Chromium.
The raw browser report and replay script are retained beside the target-review contract.

The worker's inner oracle failed with two sandbox denials: shared Git metadata writes and
Chromium MachPort bootstrap. OR-001 now has concrete live evidence. No browser success was
claimed from that incomplete inner run. The driver-owned host oracle did observe the target
assertion PASS, but the aggregate outcome remained INCONCLUSIVE and the drive exited 3.
An explicit host run retained both arms: exact baseline focus FAIL, exact candidate focus PASS,
and a G5 uncertainty, `axe-incomplete: color-contrast` at `#email-input`, which the then-current
message incorrectly described as new or changed (subsequently corrected as DR-005).
This hold is separate from the inner sandbox failures. It must be diagnosed without exempting
the target or ignoring uncertainty. The Codex route is moving to existing host-owned browser
verification, and candidate aggregate diagnostics must be retained rather than reduced to the
passing target assertion. One campaign fix call remains; none has been spent on this uncertainty.

The standalone Codex sandbox utility could not instantiate the exec policy on this host,
so a disposable Git-worktree probe was inconclusive. It establishes no allowance or denial
for the live inner oracle. The actual run must preserve that command's result and cleanup.

Initial browser calibration exposed an unreliable document-focus starting point for a Tab
control (CI-001). Fresh-page controls with explicit initial focus distinguish good and broken
submit-focus behavior across Chromium, Firefox and WebKit. Original observations are retained.
These are browser observations; real VoiceOver capture is unavailable tonight and pending.

## Final diagnosis and source review

All three explicit host diagnostic oracle calls were retained. The normalized scans in the
last two calls are byte-identical between baseline and candidate: 28 findings and seven
incomplete results, including the same identifiable Email control inside required scope.
The exact installed axe-core version is 4.12.1. Its `bgOverlap` check could not compute a
background; the emitted `contrastRatio: 0` is null-to-number coercion, not a measured ratio.
Identical geometry, styles, loaded fonts, focus, scroll and animation observations support
persistent baseline uncertainty with no observed candidate contrast delta. The
[source interpretation](../evidence/2026-09-10-codex-calibration/MOS-1910/axe-4.12.1-bg-overlap-interpretation.md)
records the limits. No target exemption, ignored incomplete or arbitrary delay was added.

OR-001 now routes Codex browser verification through the existing host driver; the worker
prompt must report that browser verification is host-owned and NOT RUN by the worker. The
actual live run established the sandbox failures and exercised the host verification path.
The final revised prompt was checked by unit/integration tests and independent review, without
another paid model call. DR-004 retains the aggregate oracle reason alongside a passing target
assertion. DR-005 distinguishes new/changed uncertainty from persistent required-scope
uncertainty without relaxing the blocking union.

Terra's final adversarial review found two more concrete scan-comparison gaps. DR-006 rejects
empty/whitespace rule and identity fields as malformed scans. DR-007 keeps anonymous paired
incomplete results blocking even outside target scope; their identity is insufficient to prove
that a candidate preserved the same baseline limitation. Identifiable unchanged outside-scope
incompletes remain visible baseline limitations. The final DR-005/006/007 packet passed Terra's
`intra-family` review, 29 G5 controls, a11y typecheck/build and 80 Mosaic acceptance tests.

Two live fix calls started: the cancelled first call and the completed Codex authoring call.
The old checkpoint and reservation are preserved; the fresh v4 run capped further starts at
two and recorded one. One campaign call remains unused. The three explicit host diagnostics
used their full separate oracle budget; no additional full oracle run or target fix was needed.

Completed measured bot classifier/fixer calls total 145,843 noncached input tokens, 1,523,968 cached input tokens
and 9,053 output tokens. Inclusive input is therefore 1,669,811. The raw fix call's 2,179
reasoning output tokens are detail within output and are not added again. The cancelled
fix call and the first pre-inference classification lack usage events; neither is counted
as a measured zero. Actual dollar cost remains unknown. Terra independently checked these
bases against the Codex adapter and raw final usage event. These are MOS-1910 Codex call
totals, not a complete total for all validation activity; the later DR-010 test-isolation
finding below has separate unmeasured provider activity.

Sol confirmed that owned Storybook/oracle processes and disposable sandbox-probe debris are
cleaned up; ports 10021, 10002 and 10003 are free. The clean target worktree is preserved.
Terra started no remaining process and left external Chromium/MCP processes untouched.

## Final combined validation

The first fresh combined build/typecheck/test run stopped on a stale driver structural test:
the state table had the intended 35th transition for the started-call cap, while the test still
expected 34. DR-008 retains the failure. The correction asserts that explicit safety edge as
well as updating the count and passed Terra's independent review. The next combined run
exposed stale catalogue count pins in Gate0 and inference; the nearby MCP agreement pins were
also updated. DR-009 records the new 32 compilable keys, 35 total keys including abstentions,
and 12 behavior assertions. The checks still exercise every compilable key and require zero
`aria-at`/`announcement` assertions. Terra independently approved the test-only corrections.
Both failed combined runs are retained; the full final rerun remains required for closure.

The next run completed all 72 tasks, uncached, in 2m46s, but inspection of its slow final test
exposed DR-010: the baseline-drift integration test inherited the environment and invoked the
real model-fallback harness, which could start Cursor without explicit live-test authorization.
Three fresh Cursor workers matched that test's timeframe and temporary source directories.
Worker existence does not establish successful inference or measured spend. This run is retained
as evidence and cannot be described as hermetic validation. Further suite runs were paused for
an explicit offline test path, independent review, and a clean rerun. The MOS-1910 target and
its two started Codex fix calls are separate from these test-triggered invocations.

DR-010 was then repaired and independently approved by Terra. The harness refuses live
execution without its explicit integration opt-in; the baseline test always passes `--offline`.
That mode never constructs/selects a model provider, even with live settings in the environment.
Malformed `--offline=true` and `--offline=0` refuse before provider selection. A deliberately
instrumented executable remains uninvoked while the full ten-ticket baseline-drift/no-rewrite
path runs; offline output identifies its deterministic refusal mode. All 24 focused entrypoint
tests, typecheck and whitespace checks passed. The three proven test-owned process groups
were cleaned up after provenance capture; unrelated applications and the old Cursor process
were preserved. The final combined run uses this correction.

All four uncached instrument replays preserve the preceding M0 results:

| Instrument | Fresh result |
|---|---|
| Phase 2 | 7 SOLVED, 2 REFUSED, 1 FIX-REFUSED |
| Phase 4 | 38/38 decidable cases handled correctly; 10 existing unknown cases excluded |
| Phase 5 | 6 PR-READY, 4 escalated, 0 false PASS; DMSMVR-4569 remains identity-ambiguous |
| ACT full | 0/106 false PASS, 9/123 false FAIL |

The older Phase 5 printed expectation remains 7/3/0; it was not weakened to match the result.
Tracked generated outputs were restored to their recorded pre-run hashes after candidate
copies were retained. The [validation report](../evidence/2026-09-10-codex-calibration/instruments-2026-09-10/validation-report.md)
links raw logs, candidate output and restoration evidence. Final combined results and guards
are recorded there after the reviewed corrections.

The post-DR-010 combined command, `pnpm exec turbo run build typecheck test --concurrency=2 --force`,
completed 72/72 tasks with zero cache hits in 1m17.739s. All 3,295 tests in 170 files passed,
including the 24-test offline baseline suite. The earlier failed and nonhermetic runs remain
separate artifacts. The final source/verifier/branch manifest and document, whitespace,
generated-output and process checks are retained with the validation report.
The root's owned six-hour `caffeinate` timer was explicitly stopped at 00:57:50 UTC after
validation completed; unrelated power settings and processes were not changed.

## Remaining limits

The MOS-1910 focus repair is local and reviewed; the ticket is not declared QE-ready. Persistent
required-scope contrast uncertainty needs independent measurement, and native VoiceOver speech
capture awaits the user's permission access. Source-derived NVDA/JAWS vocabulary and browser
focus observations do not prove speech behavior. The broader M1–M5 reliability work remains in
the roadmap. No additional ticket or third MOS-1910 fixer call was started to consume unused
capacity. Bot changes remain uncommitted on the named working branch with prior M0 work
preserved; the Mosaic target has its clean local commit. No publication action was taken.
