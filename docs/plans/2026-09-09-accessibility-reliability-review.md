# Accessibility reliability review and implementation plan

Reviewed **2026-09-09**, against **`46a021ee970278477d62091505fe0e6244f0cdb8`**, after the
Phase 0 fixes landed. This is a follow-up to the
[earlier plan](./2026-09-09-confident-solving.md), with current-code findings and a stronger
screen reader design. It does not mark an implementation item complete or authorize publication.
[The roadmap](../roadmap.md) remains the execution queue.

**Execution update, 2026-09-09:** after this review, Shri instructed: "use models according to
their capabilities, astra just plans and we juggle between different models to solve." Work on
M0 has started under the assignment policy below. This is authorization for local implementation
and validation; publication remains a separate action.

### Model assignment for this implementation

| Model | Responsibility | Initial assignment |
|---|---|---|
| `gpt-6-astra` | Planning, dependency decisions, acceptance criteria, coordination | Write bounded briefs and resolve scope questions; delegate source edits, testing, and code review |
| `gpt-5.6-sol` | Complex implementation spanning verifier contracts and consumers | R1/R2: whole-surface regression comparison and preservation of incomplete evidence |
| `gpt-5.6-terra` | Focused implementation requiring browser/state reasoning | R3: correct simulator traversal and regression tests |
| `gpt-5.6-luna` | Small changes with a concrete, mechanically checkable contract | R5: adaptive contrast template and compiler-to-browser tests |

These are initial assignments, not measured rankings on this repository. Current official model
descriptions distinguish [Sol's complex-work role](https://developers.openai.com/api/docs/models/gpt-5.6-sol)
and [Terra's intelligence/cost balance](https://developers.openai.com/api/docs/models/gpt-5.6-terra);
the session also exposes Luna as its economical coding worker. Escalate a task when concrete test
failures or review findings reveal a broader semantic problem. Increasing effort on the same model
does not count as independent review.

Use fresh, bounded review packets and a different model from the builder. Prefer Sol for review
of Terra/Luna changes. Have Terra refute Sol's regression work with explicit adversarial cases;
send unresolved semantic findings to a fresh Sol reviewer or back to Astra for a revised plan.
Record the builder and reviewer IDs and label these OpenAI-to-OpenAI reviews **intra-family**.
They are not evidence of independent assistive-technology behavior.

Builders own disjoint source/test files, retain the original review evidence, and run focused
checks. A delegated integration worker runs the combined checks after the patches settle. Astra
reads their results, manages dependencies, and keeps the plan current. Broader M1–M5 implementation
follows the same assignment policy as each concrete brief is prepared.

### Review-driven reassignment

The first different-model reviews refuted the initial R3, R5, and R9 patches even though their
focused tests passed. Preserve those observations in the
[simulator/contrast review](../history/evidence/2026-09-09-m0-implementation/review-simulator-contrast/review.json)
and [disclosure review](../history/evidence/2026-09-09-m0-implementation/review-behavior/r9-luna-terra.json).
These are intermediate review verdicts, not the final status of subsequent corrections.

- **R3, Terra correction → Sol review:** a setup mutation can replace the virtual reader's
  accessibility identity while preserving the DOM node and utterance. Completion must survive
  that case without omitting later content. A repeated phrase is insufficient proof of wraparound.
- **R5, Luna correction → Sol review:** the adaptive template exposed a rounded font-size cutoff.
  Use the normative 14pt conversion, with both an actual `14pt` positive control and a bold
  `18.66px` negative control. The latter is below the threshold. The conversion follows
  [WCAG's large-text definition](https://www.w3.org/TR/WCAG22/#dfn-large-scale) and
  [CSS absolute units](https://www.w3.org/TR/css-values-4/#absolute-lengths).
- **R9, escalate from Luna to Sol → Terra review:** resolve every declared `aria-controls`
  target. An explicit fallback cannot override an existing relationship or silently select one
  of several matches. Wait for asynchronous state/visibility agreement with a bounded policy;
  a single 150ms observation is insufficient. Retain correct collapse and shadow-root controls.

R1/R2 remains with Sol, followed by Terra review. Combined validation runs after these source
changes settle. No patch is accepted merely because its original tests pass; each refutation
requires a regression test, a correction, and a reviewed rerun.

**Local outcome, 2026-09-10:** the first R1/R2, R3, R5, and R9 repair batch is implemented and
has passed different-model review and 72 fresh combined build/typecheck/test tasks. See the
[session and evidence record](../history/sessions/2026-09-10-capability-routed-m0.md).
The four evaluation instruments were rerun against a freshly built starting revision. Phase5
readiness decreased from 7/10 to 6/10 because unresolved identity now blocks one case; its original
expectations were retained. Calibration false failures decreased from 11/123 to 9/123, with
false passes unchanged at 0/106. M1's identity evidence and complete requirement coverage remain
necessary before expanding verification claims. This outcome does not mark all M0–M5 work complete.

**Recommendation: keep the bounded agent fix loop, but make a complete, independently verified
scenario the unit of success.** Today, a green result can mean that a narrow assertion passed,
while another defect in the same component, a ticket requirement, or an interaction went unchecked.
Improving the fixer before closing those gaps would make the bot optimize against an incomplete test.

“Flawless” should mean that the bot accurately states what it established and refuses unsupported
claims. It cannot mean that a finite automated check proves all accessibility for every user.
W3C explicitly requires human evaluation alongside tools; Guidepup describes its virtual reader
as a supplement to real screen reader coverage.
[W3C evaluation guidance](https://www.w3.org/WAI/test-evaluate/),
[Guidepup virtual reader documentation](https://www.guidepup.dev/docs/virtual-screen-reader/getting-started).

## 1. Review scope and evidence

Reviewed the compiler and assertion model, classifier contract, browser substrate, verifier
composition and verdict handling, accessibility tree readers, simulator, ARIA-AT translation,
keyboard and contrast gates, regression comparison, runner/CLI integration, fix-seat boundaries,
project profiles, reporting, Jira intake, and test/calibration configuration. This was a targeted
correctness review, not a line-by-line audit of every file.

The current production route is approximately:

```text
ticket + selected story → classify/compile → wcag drive
  → fix seat edits and commits a round
  → Mosaic acceptance harness builds baseline and candidate
  → standard gates + cross-arm regression comparison
  → local evidence → human review stop
```

The reusable runner and MCP routes also exist. They are not interchangeable with the drive route;
several safeguards and readiness steps are wired differently.

Reproduction artifacts:

- [Browser probe source](../history/evidence/2026-09-09-accessibility-review/reproduce.mjs).
- [Recorded browser results](../history/evidence/2026-09-09-accessibility-review/results.json).
- [Verification record](../history/evidence/2026-09-09-accessibility-review/verification.json).

Replay from the repository root after building:

```sh
pnpm build
node docs/history/evidence/2026-09-09-accessibility-review/reproduce.mjs
```

The probe prints observations, including known bad verdicts. **Exit 0 means the instrument ran;
it does not mean the verifier is correct.** It uses synthetic Chromium pages, the shipped compiler,
gates, and acceptance decision helpers. It does not run a live ticket through a model or record
a real screen reader. Its regression example uses the real compiled `act:97a4e1` spec and the
standard gate set. G3 examples use the public announcement assertion API because the compiler
does not emit that assertion kind.

Already fixed at this revision, and therefore not proposed again: G7's compound shadow-selector
sampling, G8 empty naming attributes, absent-versus-empty AX state comparison, G6 ambiguous
single-target selectors, G1's direct pointer mutation, the absent cross-arm regression check,
composition-only verifier hashing, and misleading completed-review status. The remaining
regression and versioning findings below concern limitations of the new implementations.

## 2. Findings, in priority order

P0 blocks treating an affected result as verified. A dormant gate's P0 blocks enabling it for new
ticket classes. P1 closes a major correctness or coverage gap. P2 improves operation and evidence.
“Reproduced” means the local instrument observed the behavior; “source-confirmed” means the
path was inspected without a complete live-ticket reproduction.

### R1 — P0: a fix can introduce a new violation on its own target and pass

**Reproduced on the compiled verification path.** An unnamed button fails its baseline. Adding
its accessible name while giving its visible text poor contrast makes the target verification
PASS. Axe reports a new `color-contrast` violation on the button, but the comparator returns
`measured: true, regressed: false`.

Cause: [the acceptance comparator](../../eval/mosaic/lib.mjs), lines 551–552, excludes every
finding inside the target subtree. The target assertion checks naming; it does not check every
other property of that subtree. A target boundary is not permission to introduce arbitrary defects.
The lower-level G5 has the same exemption model.

**Change:** compare findings across the whole evaluated state. Track the intended defect as a
specific requirement/rule/element tuple. Existing defects may remain explicitly recorded; newly
introduced violations anywhere must block verified status. A removal of the original violation
needs no subtree exemption. Any intentional exception must be narrow, reviewed, and visible.

**Acceptance:** the recorded name-fix-plus-contrast-regression fails; the name-only fix passes;
the recorded new unnamed button outside the target continues to fail. Include a second element
inside the target and a regression of the same rule on another instance.

### R2 — P0: the regression scan discards uncertainty

**Reproduced.** Axe reports `color-contrast` as incomplete on gradient-backed text.
`scanForRegression` drops that result. A candidate introducing this text outside the target
still gets a measured-clean comparison. This is an unsupported clean claim, not a measured
proof of a contrast violation.

Cause: [regression.ts](../../packages/a11y-verify/src/gates/regression.ts), lines 184–221,
collects only `results.violations`; `RegressionScan` has no incomplete-result channel.
`toRegression` also sets `unresolvedIncomplete: []`. G1's incomplete handling only runs for
rule assertions and cannot substitute for whole-page regression coverage.

**Change:** retain scan errors, incomplete findings, untested frames, and other coverage gaps
with identities and scopes. New uncertainty in the changed/required surface prevents verification.
Existing uncertainty remains an explicit baseline limitation; it cannot silently become a clean
result. Resolve it with another suitable instrument or an explicit exception.

**Acceptance:** gradient and inaccessible-frame mutations produce `INCONCLUSIVE` or a supported
defect result, never measured-clean. A real empty scan remains distinguishable from a failed scan.

### R3 — P0 before G3 expansion: the simulator accepts reversed order after wrapping

**Reproduced.** Two links in DOM order Alpha, Beta yield the log
`["link, Alpha", "link, Beta", "link, Alpha"]`. Both `["Alpha", "Beta"]` and
`["Beta", "Alpha"]` pass.

Cause: [simulator.ts](../../packages/a11y-verify/src/gates/simulator.ts), lines 335–379,
logs the initial announcement without seeding it into the visited set. Its first repeat can
therefore enter the log before termination. This defeats the documented single-pass order check.
Existing order tests use a different container shape and do not expose this case.

**Change:** give each navigation event an explicit node identity and boundary phase, seed the
entry event, and stop before logging wraparound. A repeated node alone is insufficient because
opening and closing a structural boundary can legitimately visit the same node.

**Acceptance:** reversed order fails in plain containers and named landmarks; correct order
passes; nested opening/closing boundaries remain complete; budget exhaustion stays inconclusive.

### R4 — P1: flat phrase assertions cannot establish who announced what, or why

**Reproduced unsafe expressiveness.** An unchecked Lettuce checkbox followed by a checked Tomato
checkbox passes `["Lettuce", "checked"]`. Two separate “Saved” messages satisfy `["Saved"]`.
A click that inserts “Saved” into a plain div with no live-region semantics also passes, because
the virtual cursor subsequently walks to the text.

Cause: [simulator.ts](../../packages/a11y-verify/src/gates/simulator.ts), lines 323–326 and
409–423, drives actions, walks content, and searches for a positive subsequence in a flat log.
The current schema makes no same-element, event-cause, absence, or exact-count promise. The
duplicates and live-region examples demonstrate missing capabilities, not violations of an
explicit current `exactlyOnce` or `liveEvent` contract—those contracts do not exist.

**Change:** replace load-bearing phrase lists with typed semantic expectations bound to a subject
and an action. Separate reading output, focus output, and live updates. Add forbidden output,
cardinality, and bounded observation windows. Preserve raw logs as evidence. See section 4.

**Acceptance:** a checked neighbor cannot satisfy another checkbox's state; a second notification
fails an explicitly once-only requirement; reading ordinary text cannot satisfy a required
asynchronous status notification. A normal paragraph remains valid ordinary reading content.
SC 4.1.3 concerns status messages being exposed without taking focus.
[W3C status-message guidance](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).

### R5 — P1: the compiler rejects WCAG-conforming large text

**Reproduced through `compileFromKey('act:afw4f7')` and standard gates.** 24px text at 3.54:1
gets FAIL with `expected: contrast ratio >= 4.5`. The same fixture passes axe's contrast rule.

Cause: [templates.ts](../../packages/gate0/src/templates.ts), line 179, always emits 4.5;
[contrast.ts](../../packages/a11y-verify/src/gates/contrast.ts), lines 95–105, takes the maximum
of that value and the measured WCAG floor. The compiler unintentionally requests a stricter
policy than the criterion it claims to implement. WCAG AA allows 3:1 for large text.
[W3C contrast requirements](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum).

**Change:** distinguish the standard's adaptive threshold from an explicitly requested stricter
project threshold. Evaluate applicability and exemptions before the ratio. Keep stricter product
policy separately labeled; do not report it as a WCAG defect.

**Acceptance:** large text at 3.54:1 passes the standard criterion; ordinary text at the same
ratio fails; 4.5 remains enforceable when explicitly requested. Include size/weight boundaries,
disabled controls, mixed descendants, and unsupported painted backgrounds.

### R6 — P1: the strongest advertised reader planes are absent from compiled tickets

**Measured by enumerating every template builder.** The current compiler has 23 ACT templates
and 8 pattern templates. They emit AX, rule, contrast, behavior, and DOM assertions—zero
`announcement` and zero `aria-at`. Consequently G3 and G4 are skipped for these compiled specs.
For example, the dialog template emits three keyboard behaviors without asserting its reader
name, dialog role, background exposure, or reading-cursor containment.

The corpus has 395 priority-1 assertions. The current G4 translator can derive static
expectations for **296**, excluding VSR and UNSAT buckets. This is a translation count, not a
measured real-reader pass rate. The frequently quoted 393/395 describes a theoretical bucket
classification, not implemented end-to-end support.

Sources: [patterns.ts](../../packages/gate0/src/patterns.ts), lines 213–243;
[aria-at.ts](../../packages/a11y-verify/src/gates/aria-at.ts), especially `toExpectation`;
[coverage metadata](../history/evidence/2026-09-09-accessibility-review/results.json).

**Change:** generate a capability manifest from actual compiler output and executable scenarios.
Add reader requirements per supported ticket class after R3/R4. Adapt ARIA-AT scenarios to the
application's subjects and setup instead of copying fixture names such as “Lettuce” into tickets.
Use separate counts for classified, compilable, executable, simulated, and empirically calibrated.

### R7 — P1: one accepted key does not establish complete ticket coverage

**Source-confirmed and already documented by live-ticket evidence.**
[Prediction](../../packages/inference/src/validate.ts), lines 61–74, carries one key and no
required list of uncovered requirements. MOS-1907's two requested properties were reduced to
one verification contract; see [B4](../bottlenecks.md#b4--a-multi-property-ticket-can-compile-on-half-of-itself-silently--shri).
This review did not rerun that ticket.

**Change:** create a requirement ledger before authoring: every requested outcome gets a source
quote, subject, scenario, verification method, and status. Partial fixes may be useful drafts,
but the whole ticket cannot become verified while any required outcome is unsupported or untested.
An empty uncovered list is accepted only after an explicit completeness assessment.

### R8 — P1: functionality, project configuration, and verifier independence need enforcement

**Source-confirmed, not a new live exploit.**
[drive.ts](../../packages/cli/src/drive.ts), lines 699–718, delegates to the Mosaic eval harness.
Its [build](../../eval/mosaic/lib.mjs), lines 831–835, and Storybook launch, lines 635–651,
hardcode Mosaic package names instead of executing the loaded profile's commands.
The fix-job report records the bot-run hygiene gate at `drive.ts:864–879`; the acceptance path
builds and verifies accessibility but does not independently run `profile.commands.test`.
The review GateRunner remains a stub. Agent-reported test success is not independently observed
functionality evidence. The current human stop limits publication exposure but does not close
these verification gaps.

The write seat also receives `addDirs: [c.goatRepo]` at `drive.ts:994–999`. This grants a directory
capability, not a read-only verifier boundary. Exact effective permissions depend on the chosen
seat mode. The drive path does not enforce the spec's complete allow/deny/size scope policy.

**Change:** extract a reusable acceptance service from the eval harness, consume the profile
throughout, independently run required host checks on the final candidate, enforce write scope,
and run the verifier from an immutable installation outside the fixer's writable tree. Keep
user-approved target test changes possible; prohibit changing acceptance expectations or fixtures
merely to make the evidence green.

**Acceptance:** a profile-only second project works; a failing required host test blocks verified
status; an unexplained skipped required test stays unknown; writes outside scope or attempts to
alter the verifier/spec/baseline invalidate the round; evidence identifies the tested commit.

### R9 — P1 before emitting this scenario: an attribute flip passes without expansion

**Reproduced through the direct behavior API.** A button that changes `aria-expanded` from
false to true and opens nothing passes `expanded-state-flips`. The result admits that expansion
was not checked. [behavior.ts](../../packages/a11y-verify/src/gates/behavior.ts), lines 431–441,
returns `passed` when `aria-controls` is absent. No current template emits this scenario.

**Change:** let the scenario bind an explicit controlled region when the relationship is not
encoded in markup. Verify both the state transition and the actual region behavior. If no region
can be identified, only a narrowly named attribute-transition check can pass; expansion remains
unknown. Do not force `aria-controls` onto every valid disclosure.

### R10 — P2: operation and reproducibility gaps remain

These are source-confirmed follow-ups, not new measured false passes:

| Gap | Location and change |
|---|---|
| Rejected or truncated Jira search can resemble a smaller/empty queue | [http-transport.ts](../../packages/jira-adapter/src/http-transport.ts), lines 63–69: validate the response shape and implement pagination/coverage reporting. Never map malformed data to an empty successful search. |
| CLI/MCP/compiler readiness differs | [operations.ts](../../packages/mcp-server/src/operations.ts), `compileSpec`, does not apply the CLI's readiness wrapper. Centralize readiness and verify identical content/spec identity at entry points. Visibility alone is not proof that the target state rendered. |
| Verifier identity misses external behavior inputs | [standard-gates.ts](../../packages/a11y-verify/src/standard-gates.ts), `deriveVerifierVersion`, hashes this package and the vocabulary version, but not the full dependency/browser/corpus environment. Record these inputs in a reproducible run manifest. |
| Cross-package guard tests can use stale cache entries | [turbo.json](../../turbo.json) has package-default inputs, while [eval-skills-pin.test.ts](../../packages/fix-agent/test/eval-skills-pin.test.ts) reads `eval/` and optional `probe/`. Declare those inputs or make environment-sensitive guards uncached. |
| The normal parallel test invocation timed out | This review's unrestricted `pnpm test` timed out in an acceptance test at 5 seconds. The reduced-concurrency run passed. Establish a stable concurrency budget; do not classify a one-off timeout as a proven product defect. |

## 3. Change the unit of verification

Introduce a versioned **verification contract** shared by CLI, MCP, runner, and eval. Its contents
are frozen before the fixer edits code. A contract amendment requires a fresh baseline and leaves
an audit trail; changing the question mid-round cannot preserve an old pass.

```text
VerificationContract
  requirements[]   source, subject, applicability, required/advisory
  scenarios[]      initial state, actions, expected states/events, exit state
  coverage[]       requirement → scenario → instrument → evidence
  environment      source/build hashes, dependencies, browser/AT versions, settings
  regression       baseline findings, known unknowns, narrow approved exceptions
  integrity        allowed writes, protected artifacts, final tested commit
```

Reuse the existing assertion primitives and deterministic template lookup. Allow multiple
requirements and multiple scenarios per ticket. The authoring model may propose a contract,
but a bounded validator and independent completeness review must establish what it covers.
The model must not invent executable verifier code or grade its own repair.

Use separate evidence states: `PASS`, `FAIL`, `UNKNOWN`, and `NOT_APPLICABLE`, with reasons.
Product-level `VERIFIED` requires every applicable required outcome to pass, required host tests
to pass, regression coverage to be established, and the final artifact identity to match.
`NOT_APPLICABLE` needs evidence of non-applicability; skipping a required gate cannot discharge it.
A partial repair can be reported as partial without becoming a verified ticket.

This also makes “identify issues” concrete. Add an explicit scan mode for user-supplied routes,
stories, and states. It inventories findings and uncertainty using the same verifier; selected
findings enter the same repair loop as tickets. Keep targets and navigation budgets bounded.
Do not equate a landing-page scan with complete site coverage, and do not automatically file or
publish work outside the user-authorized targets.

## 4. Make screen reader checks substantially harder to fool

### A. Validate states and transitions, not just markup

Every supported widget gets a scenario matrix: initial render, keyboard entry, activation,
changed state, dismissal, and return/re-entry. Add empty, loading, error, disabled, and repeated
instance variants where relevant. Check all expected instances and preserve their identities
across transitions. A stable element count alone does not establish stable identity.

For a dialog, independently check its accessible name and role, initial focus, forward and
reverse tab containment, keyboard dismissal, background exposure while open, and appropriate
focus return after close. Exercise nested dialogs, native `<dialog>`, portal rendering, transition
delays, a removed invoker, and an empty focusable set. Keyboard containment and reading-cursor
containment are separate requirements.
[W3C modal-dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

### B. Use structured observations

An event should retain at least:

```text
scenarioId, actionId, subjectId, eventKind, timestamp/sequence,
role, name, description, states, value, relationships,
sourceInstrument, rawEvidence, completeness
```

Bind role/name/state to the same subject. Preserve event boundaries instead of splitting
comma-containing names into anonymous tokens. Assert semantic facts across readers; literal
phrasing or word order requires evidence for the particular reader/version/locale/settings.
An unordered VoiceOver vocabulary projection cannot establish speech order.

### C. Add negative and temporal requirements

Support explicitly required silence, absence from the exposed tree, forbidden background content,
duplicate limits, and once-per-action notifications. For live regions, observe updates separately
from cursor navigation and keep the pre-existing region, effective politeness, atomicity, relevant
mutation type, and busy-state transitions as evidence.

Use bounded waits with explicit completion/settling conditions. Timeout or a partial event stream
is unknown. A short quiet interval is not proof that delayed speech can never occur; repeated
delayed-update controls must test the chosen observation policy. Assert notification counts only
where the requirement warrants them, not for arbitrary repeated prose.

### D. Test equivalent accessible implementations and deliberate broken variants

For each required scenario, maintain both a correct control and narrowly broken variants:

| Variant | Required detection |
|---|---|
| Remove a label or break its ID reference | Missing name/description on the correct subject |
| Put the expected state on a neighboring control | Subject binding fails |
| Reverse the content order | An explicitly required reading order fails without wraparound |
| Add a second status notification | An explicit once-only expectation fails |
| Remove live semantics but leave visible text | Reading text cannot satisfy a live-update requirement |
| Keep the dialog visible but expose background controls | Reading/interaction containment fails |
| Trap forward Tab but let Shift+Tab escape | Reverse traversal fails |
| Change only ARIA attributes while functionality stays broken | State/behavior agreement fails |
| Break another property inside the repaired component | Regression fails |
| Remove the target, hide everything, or render the wrong story | Coverage/identity fails; deletion is not success |
| Use shadow DOM, slots, frames, portals, or virtualized rows | Coverage is measured for the actual supported surface or explicitly unknown |

Include accessible native alternatives and exceptions as controls. More stringent gating must
not convert APG examples into the only accepted implementation or impose labels on roles where
they are prohibited. W3C distinguishes ARIA authoring guidance from browser/AT support testing.
[APG implementation guidance](https://www.w3.org/WAI/ARIA/apg/practices/read-me-first/).

### E. Calibrate against real reader behavior without slowing every edit

Keep virtual checks in the fast repair loop, as the current mission requires. Build the already
planned offline falsifier around actual **Safari + VoiceOver**, the stated QE target. Compare the
same known-good and known-bad scenarios with virtual results. Record application commit, OS,
browser, reader, locale, verbosity, navigation mode, commands, and observed output.

Playwright WebKit is a useful additional browser test; it is not a substitute for observed Safari
and VoiceOver behavior. A source-derived reader model is a prediction, not an independent vote.
NVDA and JAWS calibration become necessary if the product claims support for those combinations;
add them as separate declared support targets with suitable infrastructure. Do not claim them from
Chromium AX output alone. ARIA-AT's reports distinguish browser/AT combinations.
[ARIA-AT project](https://aria-at.w3.org/about).

Require empirical evidence for a new interaction class and after relevant runtime changes before
raising its assurance level. Keep QE on every submitted fix under the current mission contract.
Per-candidate real-AT release gating would be a separate product-policy amendment; this plan does
not silently put real readers into the repair loop or remove human gates.

## 5. Implementation sequence and completion conditions

| Milestone | Concrete work | Depends on | Completion condition |
|---|---|---|---|
| **M0 — stop known misleading verdicts** | Fix R1/R2 regression accounting, R3 wrap termination, and R5 adaptive contrast; constrain R4/R9 claims before enabling more scenarios. Add the recorded cases to normal regression tests. | None; builds on landed Phase 0 | New controls enforce both directions; no known bad candidate in this review obtains verified status; accessible large text remains accepted. |
| **M1 — complete contracts and one acceptance service** | Add mandatory requirement coverage, unify setup/reset and entry points, extract acceptance from Mosaic eval, consume profile commands, enforce host checks and final-commit/write integrity. | M0 for verified outcomes | A two-property ticket cannot close with one property unchecked; the second profile runs unchanged core code; test failure and verifier tampering block verification. |
| **M2 — screen reader scenario engine** | Add subject/action-bound events, negative/count/timing expectations, dynamic AX relationships, and compiler emission for the first approved classes. | M0/R3 and M1 contract | Positive controls pass and adversarial variants fail through the real compiler → acceptance entry point; missing instrumentation produces unknown. |
| **M3 — empirical calibration and evidence reporting** | Automate the offline Safari/VoiceOver replay; freeze a held-out corpus; report per-class false passes, false failures, abstentions, coverage, and runtime identity. | M2; observation harness can be prepared alongside M1 | Agreement is measured on unseen cases and known-bad controls; any discrepancy is explained or removes the class's higher assurance claim. |
| **M4 — broader identification and repair coverage** | Add bounded scan mode and states/routes inventory; expand requirements for forms/errors, status messages, tables, navigation/current state, then further WCAG criteria as instruments become available. | M1; reader classes require M2/M3 | User-selected findings enter the same repair loop; uncovered states and criteria are reported; no empty scan is described as whole-product accessibility. |
| **M5 — operational completion** | Fix Jira pagination/shape validation, persist review/QE outcomes, connect authorized rework events, make checkpoints replay-safe, repair guard-cache inputs, and stabilize test execution. | M1; queue fixes can start earlier | A queued ticket reaches a traceable verified/partial/abstained outcome; a simulated QE failure reopens work and demotes assurance; duplicate events do not duplicate work. |

Start M2 with **dialogs, checkboxes/toggles, and disclosures**, then forms/errors and status
notifications. These exercise identity, state, focus, reading containment, and asynchronous output
without pretending to cover every widget immediately. Tables, comboboxes, grids, and virtualized
content need their own scenario bundles and calibration.

Keep WCAG conformance checks, optional APG advice, and stricter project policy distinct. Maintain
a criteria/support matrix, including unimplemented WCAG 2.2 requirements. Visual geometry,
reflow, media alternatives, content meaning, and authentication flows cannot be certified merely
because ARIA and keyboard gates are green. Add an instrument and controls or retain an explicit
human requirement for each class.
[WCAG 2.2](https://www.w3.org/TR/WCAG22/).

### Unattended operation — planning clarification, 2026-09-10

Shri asked what would remove a human from the loop. The achievable first boundary is
unattended repair of explicitly supported ticket classes. This question does not change
the current local-branch-only instruction or authorize PRs, tracker writes, publication,
or removal of the existing QE release policy.

Implement M1 first: each requirement must map to an executed, applicable check and its
evidence. The acceptance service must reject partial coverage, a baseline that fails for
the wrong reason, stale source/runtime evidence, and a candidate that fails project tests.
Model agreement cannot supply a missing measurement. The MOS-1910 focus proof alongside
unresolved contrast is a concrete example of why outcomes need both property-level
evidence and the aggregate hold.

Replace this campaign's operator-assembled parameter facts and Mosaic-specific invocation
with profile-driven discovery and the shared acceptance entry point. Browser-derived facts
must retain their source and state; ticket prose or model inference cannot substitute for
an observation. A required route, state, selector or setup step that cannot be established
must make the contract incomplete before an authoring call consumes budget.

Use equivalent isolated baseline and candidate substrates with frozen dependencies and
immutable source identities for unattended admission. The September 10 calibration found
that the reused candidate worktree timed out its type test twice, while the same commit
passed in a fresh frozen-install checkout. That does not identify the original cause, but
it demonstrates why asymmetric checkout state cannot be left implicit. Pin a candidate
commit or content-addressed snapshot, preserve every failed preflight, and record the
project-test and browser-verification substrate identities. The existing acceptance API's
explicit `fixRef` path supports a fresh candidate arm; omitting it reuses the working tree.

Bring M5's queue and recovery work forward after that contract. The unattended state
machine must finish with a verified local candidate or a durable parked outcome. A bounded
alternative measurement may resolve uncertainty; exhausted attempts, missing capabilities,
identity ambiguity, or unresolved evidence must park the ticket and let the queue continue.
Restarts must preserve started-call budgets and avoid duplicate ticket work. Availability
of a human is not a prerequisite for stopping safely.

For requirements about actual reader behavior, M2/M3 must add controlled Windows
NVDA/JAWS workers and, after the deferred permission setup, a Mac VoiceOver worker. Record
the browser/reader configuration, actions, observed output and negative controls for each
supported scenario. Existing source analysis and browser simulations remain advisory
until calibrated against that observation channel.

Graduation to a future unattended release policy requires a frozen eligibility matrix,
independent held-out cases, per-class false-pass/false-failure/abstention measurements,
and automatic suspension of any class with a confirmed false pass. Unsupported content
judgments and unavailable instrumentation remain parked. Broad WCAG conformance and
native-reader coverage cannot be inferred from a successful subset of automated repairs.

## 6. How to decide that reliability improved

- **Primary product measure:** first-time QE acceptance among all submitted fixes, with pending
  outcomes shown separately. Partial fixes, withdrawals, and rework must not disappear from the
  denominator. Preserve the existing goal of more than 90%.
- **Verifier measures:** false-pass and false-failure rates against independently labeled cases,
  plus abstention and requirement/state coverage. Report these per class and browser/AT profile;
  do not pool easy name checks with complex dialogs into one reassuring score.
- **Regression measure:** detection of new defects both inside and outside the target, including
  new unknown regions. Test identity ambiguity and same-count defect replacements explicitly.
- **Operational measures:** successful final-candidate host checks, stale-evidence rejection,
  repeatability, per-ticket time/cost, and stop/rework behavior.
- **Graduation:** select the evaluation corpus before running the new verifier; keep a held-out
  set and report sample sizes and uncertainty. Mutation success proves sensitivity to those
  mutations, not exhaustive correctness. A pilot of a few clean fixes is learning evidence,
  not a reliability guarantee. Any confirmed false pass suspends the affected class until fixed
  and independently checked.

Existing green tests are valuable regression protection, but the fresh failures above demonstrate
why they are insufficient as the product's safety number. The next implementation should begin
with M0, then establish M1's complete contract before expanding screen reader claims.
