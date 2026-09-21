# Grokbot local verification handoff

Status: proposed implementation plan, 2026-09-16. No application changes or native-reader
setup were performed while preparing this plan.

## Intended outcome

GOAT fixes an accessibility ticket and runs its automated checks. When a required observation
needs browser interaction, visual judgment, or a real screen reader, it saves a verification
task. Grokbot performs the task on the local computer and submits observations with evidence.
GOAT validates that evidence and resumes from its saved state. Unsupported checks stay pending
with a specific reason.

The supported environment for this plan is the user's local Mac, one browser, and VoiceOver,
subject to a capability demonstration. Browser-only verification can ship if native-reader
capture is unavailable. Remote computers are out of scope, per Shri's 2026-09-16 decision:
no hosted Mac or Windows workers, remote task-delivery service, or remote-desktop setup.
NVDA and JAWS support is outside this plan.

This extends the [M1 acceptance plan](./2026-09-10-m1-acceptance-contract.md) and the M2/M3
reader work in the [reliability plan](./2026-09-09-accessibility-reliability-review.md).
The [North Star](../north-star.md) governs qualification and QE accounting. Grokbot observations
must remain distinguishable from human QE outcomes. Publication authorization remains separate
from verification readiness.

## What is known and what must be demonstrated

Grok Bot documents local command execution under Settings → General → Agent → Execution on
Local Computer. Its cloud computer is a separate environment. Local command access is a useful
integration path, but does not by itself prove desktop interaction or VoiceOver capture works.
Sources checked on 2026-09-16:
[settings](https://docs.x.ai/grok-bot/settings-and-notifications),
[computer access](https://docs.x.ai/grok-bot/computer-and-apps).

In the inspected GOAT checkout:

- [The driver](../../packages/driver/src/driver.ts) sends a nonempty `couldNotVerify` report
  through `admitted-gap` to terminal `ESCALATED`. Oracle `INCONCLUSIVE` also escalates.
- [The state table](../../packages/driver/src/states.ts) has no resumable external-verification
  state. [Checkpoints](../../packages/driver/src/checkpoint.ts) use schema version 4.
- [Driver report types](../../packages/driver/src/ports.ts) and the
  [job-report schema](../../packages/job-report/src/schema.ts) represent gaps as strings.
- [The judgment interface](../../packages/driver/src/judgment.ts) adjudicates refuter findings;
  it is not a browser or reader observation interface.
- [CLI drive wiring](../../packages/cli/src/drive.ts) supplies the actual acceptance adapter.
  The [MCP operations](../../packages/mcp-server/src/operations.ts) also expose verification,
  so acceptance policy must not be implemented separately in each front end.

M1 requirement coverage and shared acceptance are dependencies, not assumed completed features.
Reconcile their implementation status when this work starts; reuse completed work rather than
creating a second coverage contract or acceptance calculation.

## Proposed flow

```mermaid
flowchart TD
    A[Freeze ticket requirements and verification methods] --> B[Reproduce baseline]
    B --> C[GOAT fixes and runs automated checks]
    C --> D{Required external observations outstanding?}
    D -->|Yes| E[Save tasks and await external verification]
    E --> F[Grokbot drives local browser or real reader]
    F --> G[Submit observations and evidence]
    G --> H[Validate identity, coverage, and evidence]
    H -->|Complete and accepted| I[Existing review and publication gate]
    H -->|Defect observed| J[Bounded rework]
    H -->|Blocked or incomplete| E
    J --> C
    D -->|No, acceptance passes| I
```

Failed automated gates retain their existing failure/rework handling. An external observation
does not erase an automated failure. Infrastructure errors remain operational blockers until
the affected checks can run. Baseline handoff is a later extension described below.

## Contracts and acceptance rules

Use versioned runtime-validated JSON. All identifiers and required arrays are explicit; an
omitted field must not become a successful or empty result.

| Record | Required content |
|---|---|
| Requirement | Stable id, ticket quotation, expected behavior, applicable states, verification method, and whether it blocks readiness |
| Verification task | Task/run/requirement ids; baseline or candidate phase; contract hash; source and served-build identity; URL and fixture; setup/reset steps; actions; expected observations; required evidence; timeout and attempt limit |
| Capability record | Local/cloud execution location; OS/browser/reader versions; reader mode and settings; available controls and capture methods; results of capability probes |
| Observation | Submission/task ids; task revision; tested identity; observer identity and kind; timestamps; actual actions and observations; `pass`, `fail`, or `blocked`; reason; artifact references and hashes |
| Acceptance result | Original automated results; validated external observations; coverage per requirement; unresolved blockers; readiness; evidence-method and qualification labels |

Detailed rules:

1. Enumerate ticket requirements before fixing. Split focus movement, visible focus, and error
   announcement into separate checks. A passing supported assertion cannot hide an omitted
   requirement. Freeze the reviewed requirement contract for the run; revisions invalidate
   affected observations. Structural validation cannot prove the model enumerated everything,
   so completeness needs independent review and multi-requirement fixtures.
2. The selected method must be capable of answering the requirement. A screenshot can support
   a visual assessment; it cannot prove speech. AX trees and predicted utterances are recorded
   as those evidence types, never as native-reader output. Subjective assessments retain their
   agent/human identity and rationale. A visual guess cannot clear a numerical contrast hold.
3. Keep `couldNotVerify` as original report history. Add structured reasons separating missing
   observation, infrastructure failure, failed project tests, integrity failure, unsupported
   requirement, and authoring abstention. Only eligible observation gaps enter the handoff.
   Unknown legacy strings remain unresolved until explicitly classified.
4. Bind evidence to both source and the page actually served. Record candidate commit, dirty
   state, build fingerprint, spec/requirement hash, verifier identity, URL, and environment.
   Require a clean pinned candidate for the first version. A matching commit with stale served
   assets is insufficient. Rebuild according to the project profile and verify a build marker
   or equivalent fixture identity before interaction.
5. The task defines expected behavior before grokbot acts. Record raw output, actual actions,
   and interpretation separately. Reader assertions use scenario-specific semantics and timing;
   do not impose a universal phrase order. Empty or unavailable capture is `blocked` unless a
   qualified scenario explicitly tests silence with a working capture channel.
6. Validate task membership, phase, hashes, environment, artifact existence, and evidence type
   at import. Artifact paths stay within the run evidence directory, including symlink checks.
   These checks establish consistency, not the truth of an agent's claim. Native capture and
   independent qualification supply the observation evidence.
7. Route all imports through one acceptance function shared by CLI and MCP. Required automated
   checks must pass, required external checks must have admissible passing evidence, and no
   unresolved requirement or conflicting observation may remain. Original oracle results stay
   intact. Unqualified external methods produce review-required outcomes rather than automatic
   readiness. A reviewed method policy can permit a specific external method to resolve a
   specific uncertainty; there is no generic override for `INCONCLUSIVE`.
8. Candidate changes invalidate candidate observations and completed acceptance/review for that
   candidate. Preserve old evidence. Baseline evidence is reusable only while its own complete
   identity remains valid. A reported defect contradicting an earlier PASS follows existing
   adjudication and stop-the-line policy.

## Implementation sequence

| Milestone | Work and likely files | Completion condition |
|---|---|---|
| P0 — prove local observation | Grokbot capability procedure and a small local reader helper if needed; evidence under a dated directory | Grokbot identifies the execution machine, drives a known control, captures actual output, and distinguishes a known broken control from a good one |
| P1 — requirements and shared acceptance | Compose with M1; inference/accepted-input contract, `packages/job-report`, driver ports, shared acceptance boundary | A two-requirement ticket with only one checked cannot become ready through any public entry point |
| P2 — durable handoff | Driver states, driver, slots, config, checkpoint schema, evidence writer | Pending tasks survive process termination; results resume the same candidate without rerunning completed authoring or resetting budgets |
| P3 — CLI transport | CLI commands and drive wiring using the shared contract/service | Grokbot can list tasks, claim one, submit evidence, and request resume using documented JSON outputs |
| P4 — browser and VoiceOver execution | Capability profile and bounded local helper; task instructions for grokbot | Actions and raw observations are captured on the pinned build; wrong environment or capture failure remains blocked |
| P5 — qualify and pilot | Offline/adversarial fixtures, held-out controls, one eligible ticket through the public CLI | Supported scenario reaches an honest readiness/review outcome; broken, stale, incomplete, and unavailable cases cannot pass |
| P6 — additional entry points and baseline handoff | MCP tools backed by the same service; optional pre-fix handoff on the local Mac | CLI/MCP produce the same acceptance; external baseline evidence can support only explicitly admitted scenarios |

P0 can proceed independently of contract implementation once execution is requested and the
machine has the needed permissions. The earlier native VoiceOver setup deferral has not been
changed by this planning request. P0 records the precise missing permission or capability if
blocked; it does not change system settings as part of writing this plan.

### P0 capability demonstration

Use a known local fixture with a named control and a deliberately broken counterpart. Record
the host identity, browser, VoiceOver version/settings, fixture/build identity, navigation
commands, and captured output. Demonstrate that the capture is fresh by changing the control
state and recording the corresponding output. Try a capture-unavailable case and preserve its
blocked outcome. This is a capability demonstration, not qualification to replace QE.

If local shell access is available but direct reader control is not, evaluate a small helper
using supported local automation (for example, Guidepup or AppleScript after checking their
current interfaces). Grokbot invokes the helper. If neither works, ship the browser lane and
leave native-reader tasks pending. Do not assume cloud filesystem paths exist on the local Mac;
the handoff must explicitly identify the execution host and artifact location.

### P2 state and recovery design

Introduce `AWAITING_EXTERNAL_VERIFICATION` with durable task status and a typed return phase.
Distinguish `pending`, `claimed`, `observed`, `blocked`, and `invalidated` tasks from the driver's
overall state. A process waiting for observations returns a machine-readable pending outcome
and exits; it does not keep an LLM conversation or browser open indefinitely.

Add explicit triggers for requesting observations, accepting complete evidence, observed
failure, and cancellation. Validated completion returns to shared acceptance; it cannot jump
straight to publication. Candidate failure enters the existing bounded rework path, with
progress/counter handling explicitly defined for externally checked requirements. Do not
treat the automated failing-assertion count of zero as external progress. If existing budgets
cannot admit another attempt, escalate with the observed failure.

Persist claim leases, submission ids, task revisions, attempts started, evidence references,
and the original return phase. Serialize desktop actions per machine/session. Expired claims
may be reclaimed without losing attempts. An identical repeated submission is idempotent;
conflicting submissions are retained and block acceptance pending reconciliation. Publish
artifacts atomically before acknowledging a submission. Test crashes on both sides of that
boundary. Partial results remain usable only for unchanged identities.

Bump the checkpoint version from the then-current version. Provide an explicit migration or
typed refusal for old checkpoints; never default missing tasks to an empty completed list.
Do not silently reopen historical `ESCALATED` runs. An explicit new linked run can preserve
their history while creating the new contract. Preserve fixer-call, iteration, and monetary
counters across every wait/resume. Track external attempts and durations; label unreported
grokbot spend as unavailable rather than zero. Do not consume retries merely for polling.

### P3 proposed CLI interface

These commands do not exist yet:

```bash
wcag verification capabilities --json
wcag verification pending --run <run-id> --json
wcag verification claim --run <run-id> --task <task-id> --observer grokbot --json
wcag verification submit --run <run-id> --file observations.json --json
wcag verification resume --run <run-id> --json
```

Use shared files and local CLI execution first. A dedicated Grok API integration, service
daemon, and web UI are not prerequisites. Grokbot can be instructed to run GOAT, consume the
pending outcome, execute eligible tasks, submit results, then resume. Document exit-code
semantics alongside existing CLI outcomes: pending must remain distinguishable from PASS,
product failure, and invalid command usage. Add MCP equivalents in P6 using the same service.

### P4 grokbot task procedure

For each claimed task: verify capabilities and served identity; reset the fixture; perform the
specified actions; save actual observations and required artifacts; submit the result; release
the desktop session. A task permits observation only. Any code edit goes back through GOAT's
fix/rebuild/verify path and creates a new candidate identity.

For reader tasks, use fresh bounded capture, record navigation mode and focus state, and
capture speech plus relevant timing/events. Save reader/browser settings needed to reproduce
the result. Capture helpers must distinguish reader silence from capture failure. Restore
session settings changed by the helper when practical, and report cleanup failures.

## Validation and rollout

The first implementation must demonstrate:

- Full requirement coverage: one automated PASS and one unobserved speech requirement stays pending.
- Identity: wrong candidate, wrong task revision, wrong reader/browser profile, and stale served
  assets cannot satisfy a task.
- Evidence: empty speech capture, missing files, wrong evidence type, unknown requirement ids,
  duplicate/conflicting results, and paths outside the run directory are rejected or held.
- Policy: failed tests, changed verifier bytes, unresolved numerical contrast, and an automated
  product failure cannot be cleared by grokbot's general approval.
- Recovery: restart after claim, during capture, after artifact write, and after submission
  preserves tasks, counters, and consistent acceptance. Concurrent claims cannot drive one desktop.
- Invalidation: a new fix invalidates old candidate observations and re-enters verification.
- Actual behavior: independently prepared good/broken controls exercise focus movement,
  visible focus, and error announcement separately. Include a missing reader and a blocked
  capture environment. Measure false passes, false failures, blocked results, and coverage.
- Public integration: the pilot enters through classification, compilation, and drive, then
  the new CLI handoff. Tests do not call an internal acceptance shortcut in place of this path.

Routine tests use fixtures/fake workers and no live provider calls. Run affected package tests,
build/typecheck, and documentation gates; run the established uncached instruments when core
verification or acceptance behavior changes and investigate moved numbers. A separate reviewer
should challenge readiness bypasses before enabling the lane. Record model review provenance
according to the applicable campaign rules.

Begin with observations attached for review. Before automatic readiness is enabled, freeze a
qualification protocol with explicit scenario coverage and error bounds, validate it against
independent held-out controls, and version the resulting method policy. A single successful
VoiceOver demonstration or ticket does not qualify the method. Reader/browser/configuration
drift disables qualification until rechecked. Keep human QE results separate in reporting.

The MVP is P0–P5 for one local browser/VoiceOver profile and post-fix observations. Native
qualification may remain blocked while the browser lane progresses. P6 baseline support must
prove the original defect before authoring, distinguish “not reproduced” from “cannot observe,”
and retain required automated checks; it must not turn an uncompiled or unsupported spec into
an ordinary automated fix run. Broader subjective checks require per-method qualification
rather than a blanket “grokbot approved” outcome.
