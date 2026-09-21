# Draft PR review implementation record

Date: 2026-09-17

This record describes the implementation currently in the checkout for the
[draft PR review plan](../../../plans/2026-09-17-draft-pr-accessibility-review.md).
The GOAT safeguards are implemented; live Mosaic/reader qualification remains an
unperformed measurement. Combined repository validation is recorded below.

## What is implemented

The M1 acceptance contract is now a frozen, runtime-validated manifest in
[`packages/assertion-spec/src/coverage.ts`](../../../../packages/assertion-spec/src/coverage.ts).
It records ticket requirements, their source, assertion and scenario ids,
affected production callers, scenario setup/actions/expected result, the
verification method, evidence identity, declared coverage gaps, and required
project checks. IDs are unique and references must resolve. A scenario that
names a caller absent from `affectedCallers`, or a caller without a scenario,
is rejected.

The accepted classifier input requires a non-empty
`requirements` array of `{quote, covered}` records. `covered: true` is only
coverage metadata; it cannot certify a run. If a manifest is supplied, the
CLI binds every required scenario to one compiled spec and checks the frozen
manifest ticket, `evidenceIdentity`, spec hash, assertion ids, and one-to-one
scenario coverage. A missing manifest is rendered by the fix brief as partial
gate evidence that cannot certify the task.

The component compiler normalizes readiness with
[`withReadinessSetup`](../../../../packages/assertion-spec/src/index.ts): a
component spec without setup receives a bounded `waitFor` step for its target,
and its `specId` is recomputed. A manifest recipe must therefore use the
normalized compiled spec and its resulting identity. The currently supported profile
check is `requiredProjectChecks: ["test"]`; other
check names remain unsupported until an adapter is supplied. Project test evidence
is checked by the shared acceptance calculation alongside scenario and
non-regression evidence.

Candidate receipts bind the actual committed source revision and verifier version.
Complete harness runs use detached checkouts and check those identities before build,
before verification, and after project tests. The driver pins the browser verifier,
acceptance scripts, shared coverage policy, and resolved project profile before the
fixer. Those pins and the manifest persist across resume. Changing the profile's test
command, acceptance logic, verifier, or contract requires a fresh run. Control files
and checkpoints must stay outside the writable target, including through symlinks.

The shared acceptance result is `READY`, `PARTIAL`, or `BLOCKED`. A narrow
browser oracle PASS remains evidence about the one story and assertion it ran.
It does not certify other callers, initial states, collapse transitions,
keyboard progression, or reader behavior. Missing scenarios, unsupported or
missing evidence, missing project checks, and unresolved coverage gaps keep the
task out of `READY`.

## Scenario recipe

The new Gate 0 pattern keys and their required params are:

| Pattern key | Required params | Contract |
|---|---|---|
| `pattern:section-navigation-collapsed` | `navControl`, `section`, `panel`, `destination`, `firstField`, `collapse` | Navigate to a collapsed form section, open it, land on the declared destination, and reach the first field. |
| `pattern:section-navigation-expanded` | `navControl`, `section`, `panel`, `destination`, `firstField`, `collapse` | Cover the initially expanded state with the same destination and field progression. |
| `pattern:section-navigation-static` | `navControl`, `section`, `panel`, `destination`, `firstField` | Cover a non-collapsible section and its independent heading/field progression. |
| `pattern:dialog-cancellation-preserves-state` | `invoker`, `dialog`, `data`, `navigation` | Escape cancels, preserves values and navigation, restores focus, and permits a clean reopen. |

Cancellation recipes use the persistent invoker as their readiness/regression scope;
the scenario opens the dialog itself. This supports dialogs that mount only when opened
and prevents readiness from waiting for a dialog that should initially be absent.

The existing `dialog-focus-management` requires `within`, `dialog`, and `invoker` and
compiles the trap, Escape, and focus-return assertions together. The behavior
param table in
[`packages/assertion-spec/src/behavior-params.ts`](../../../../packages/assertion-spec/src/behavior-params.ts)
is the authoritative list of names consumed by each behavior scenario.

A minimal manifest recipe has this shape (the actual `spec` is a validated
`AssertionSpec`, not a placeholder):

```json
{
  "version": 1,
  "ticketKey": "MOS-1913",
  "requirements": [
    {
      "id": "section-focus",
      "source": "ticket",
      "quote": "Focus reaches the section destination and its first field.",
      "assertionIds": ["navigate-collapsed"],
      "scenarioIds": ["form-collapsed"]
    }
  ],
  "scenarios": [
    {
      "id": "form-collapsed",
      "caller": "Form.tsx",
      "initialState": "target section collapsed",
      "setup": [],
      "actions": ["activate navigation with Enter", "press Tab"],
      "expectedResult": "panel opens; declared destination and first field are reachable",
      "verificationMethod": "browser",
      "evidenceIdentity": "the compiled specId",
      "assertionIds": ["navigate-collapsed"]
    }
  ],
  "affectedCallers": ["Form.tsx"],
  "coverageGaps": [],
  "requiredProjectChecks": ["test"]
}
```

The corresponding accepted input supplies
`acceptanceScenarios: [{"scenarioId":"form-collapsed","spec":<compiled spec>}]`.
The compiler must apply readiness normalization before this binding. The CLI
rejects a missing scenario, a stale or mismatched `specId`, an invalid
assertion binding, a ticket mismatch, duplicate scenario ids, and any manifest
scenario that lacks a compiled spec.

## Evidence boundaries

[`packages/job-report/src/schema.ts`](../../../../packages/job-report/src/schema.ts)
defines separate observation lanes for DOM focus, computed AX role/name/state,
predicted speech, captured VoiceOver phrase, and captured VoiceOver cursor.
Each records action, timestamp, method, method version, and artifact
references; speech records reader version and reader mode. VoiceOver phrase
and cursor are separate so DOM restoration cannot prove reader-cursor
restoration. Their measured method must identify a native VoiceOver capture;
browser snapshots and modelled vocabulary output cannot satisfy that lane.

Missing capture is explicit `unmeasured` or `blocked` with a reason. An empty
or omitted reader observation is never treated as a passing silence. The
`EvidenceReportSchema` is exposed through `parseEvidenceReport`, and validated
`readerEvidence` is preserved through the job-report adjudication packet. The
driver preserves trusted adapter observations in checkpoint slots and writes
`reader-evidence.json`. Missing observations produce an explicit unmeasured record.
Fixer text reports cannot supply native-reader measurements. A public external-reader
submission transport remains future work.

The modelled reader plane remains authoring/verification evidence with its own
method and version. It is not VoiceOver output. Current campaign reviews use
capability-routed models; where the review is within the same model family it
is labelled `intra-family`, as required by
[`CLAUDE.md`](../../../../CLAUDE.md). No model prediction upgrades a real-reader
claim.

## Model assignments and review

| Model | Work | Review |
|---|---|---|
| GPT-5.6 Sol | Acceptance contract, driver, CLI/MCP and identity guards | Reviewed Terra's browser checks and the coordinator's harness |
| GPT-5.6 Terra | Section/dialog behavior, compiler patterns, Chromium/WebKit fixtures | Reviewed Sol's acceptance contract |
| GPT-5.6 Luna | Evidence schemas, fix brief, reporting and documentation | Checked evidence preservation through existing parsers |

The coordinator implemented scenario execution and profile-driven host tests, integrated
the changes, and reviewed browser and acceptance boundaries. These reviews are
**intra-family**. Findings fixed during review included conditional dialog mounting,
destructive second cancellation, intermediate header controls, stale evidence, and
changed verification scripts/profile commands across resume.

## Validation and limits

The fresh baseline artifacts under [`baseline/`](./baseline/) report:

- Phase 2: 7/10 solved, 2/10 refused, and 1/10 other.
- Phase 5: 6/10 PR-ready, 4/10 escalated, and 0 false passes.
- Phase 4: 38/38 decidable ACT failures handled correctly; 34 fixed and
  confirmed, 4 correctly refused, and 0 wrongly fixed or refused.
- Full ACT calibration: 319/319 compiled cases scored and 0/106 false passes.

The [candidate instruments](./candidate/) reproduce every baseline case outcome:
10 phase-2, 10 phase-5, 48 phase-4, and 319 ACT cases. The
[machine-readable comparison](./instrument-comparison.json) contains zero changes.
ACT false failures remain 9/123 and false passes remain 0/106. These instruments
retain their existing narrow measurement scope; their legacy `PR-READY` label is not
the new whole-ticket acceptance decision.

The [focused browser run](./behavior-browser.log) passed **56 tests across Chromium and
WebKit**. The caller-harness tests cover all four declared callers, individual caller
failures, omitted evidence, stale identities, host failures, and source mutation during
build/tests.

The [uncached combined build/typecheck/test run](./combined-final.log) completed **71 of
72 tasks** successfully. The remaining verifier task timed out in the existing Firefox
engine-identity test and was stopped after it stalled. Isolated reruns on both the
[candidate](./firefox-retry.log) and the [clean baseline](./firefox-baseline.log) produced
the same result: 10 tests passed and that Firefox test timed out after 180 seconds.
This is a reproduced baseline failure; the full suite is **not green**. No test was
changed to conceal it. A [separate verifier run](./verifier-nonfirefox.log), using
`vitest run --maxWorkers=4 -t '^(?!.*firefox).*$'`, passed **623 tests in 43 files**;
20 Firefox-named cases were explicitly excluded. This scoped result does not upgrade
Firefox coverage or make the combined suite green.
The [final CLI/profile-identity check](./cli-final.log) passed all 19 build/typecheck/test
tasks, including 116 CLI tests. Documentation links, index coverage, repository shape, and whitespace
checks passed (two existing dead links remain allowlisted).

The fixtures and acceptance cases mirror the supplied review
shape; they do not represent a newly rerun Mosaic PR #1000–#1002 review. No
real VoiceOver session was rerun for this record. A native worker, automatic
production-caller graph, and end-to-end external reader submission path are
not implemented here. Required callers must be declared from source inspection; a
manifest validates and enforces the declared inventory but does not prove its completeness
against arbitrary source code. Existing checkpoints lacking the frozen contract must be
restarted with a complete contract.
