# Making GOAT reliable: codebase diagnosis and implementation path

Date: 2026-09-21. Inspected revision: `14f770f932842e1f1e288b6092614ae070a12aa0`, branch `work/codex-calibration-2026-09-10`.

This is a dated assessment and proposed implementation sequence. It records current code, fresh checks, and recommendations; the recommendations are not implemented by this report. [The roadmap](../roadmap.md) remains the live queue.

## 1. The answer

**GOAT can become useful and reliable within a defined scope. Its present problem is incomplete verification combined with integration drift. The architecture contributes, but replacing the language, model, or entire system would leave the main problem intact.**

A fix can satisfy the particular assertion GOAT checks while violating another requirement, another caller's callback contract, or another interaction state. More tests of that same narrow assertion do not close those gaps. Separately, changes to GOAT itself cross several orchestration paths, and its current validation does not consistently prevent those paths from drifting.

There are two promises to distinguish:

- **Achievable:** fixes submitted for explicitly supported scenarios have a measured high first-pass QE acceptance rate, with complete evidence for their declared scope and explicit abstention elsewhere.
- **Not a credible promise:** an arbitrary AI-authored change in an arbitrary application will never break any behavior. Finite tests and source analysis cannot establish that universal guarantee. A browser accessibility tree also cannot by itself establish actual screen-reader speech or cursor behavior.

The right path is to retain the bounded agent loop, finish the shared acceptance workflow, make caller and state coverage routine, and turn every escaped defect into a permanent release gate. Reliability must include an affordable route to producing the required evidence; a system that always returns PARTIAL is safe from some false claims but does not complete the mission.

## 2. What was actually checked

I inspected classification, spec compilation, browser gate composition, verdict aggregation, regression comparison, driver state/checkpoint handling, CLI/MCP acceptance, project profiles, native-reader evidence, tests, build configuration, recent history, and recorded Mosaic reviews. There is no `.codegraph/` directory in this checkout, so CodeGraph was not used.

The workspace contains 19 library package manifests and 14 eval package manifests. Selected source-file lengths, including comments, are:

| File | Lines | Responsibility concentrated here |
|---|---:|---|
| [behavior.ts](../../packages/a11y-verify/src/gates/behavior.ts) | 3,393 | Many keyboard/focus scenarios and their browser observations |
| [drive.ts](../../packages/cli/src/drive.ts) | 2,293 | Context, processes, provider calls, Git, testing, evidence and acceptance adapters |
| [run.ts](../../packages/runner/src/run.ts) | 2,187 | Older classify/compile/fix/verify/revert pipeline |
| [driver.ts](../../packages/driver/src/driver.ts) | 1,195 | State transitions, budgets, review and acceptance |

File length alone does not prove bad architecture. Here it identifies code that deserves narrow responsibility boundaries because real ticket work repeatedly changes its behavior. In the last 60 commits, `run.ts` appeared in nine source-change lists and `drive.ts` in eight.

Fresh checks against this revision:

| Check | Result | Meaning |
|---|---|---|
| Forced workspace build and typecheck | **45/45 tasks passed** | The configured build/typecheck targets pass. |
| Six acceptance-related package suites | **694 tests passed, 1 failed** | The current selected integration baseline is not green. |
| Synthetic requirement-omission probe | Listed but unobserved data requirement → PARTIAL; omitted requirement and observation → READY | Acceptance checks the supplied contract; it cannot detect a requirement missing from that contract. |
| Synthetic cross-entry-point identity probe | Shared calculation accepts profile-bound fixture evidence; MCP `acceptTask` returns PARTIAL | Drive and MCP currently use different policy-hash contexts. |
| Documentation links, index/shape and whitespace | Passed; two existing dead links remain explicitly allowlisted | The new report and its references satisfy the repository documentation checks. |

The six suites were assertion-spec (103 passed), job-report (118), driver (175), MCP (77), Mosaic harness (104), and CLI (117 passed, 1 failed). These are distinct test counts, excluding repeat executions. Some existing suites exercised browser fixtures; no live model, new product-ticket run, native-reader session, or QE validation was performed for this audit. The full workspace test suite and four uncached measurement instruments were not run.

Retained evidence: [build/typecheck log](../history/evidence/2026-09-21-reliability-audit/build-typecheck.log), [test log](../history/evidence/2026-09-21-reliability-audit/acceptance-tests.log), [probe source](../history/evidence/2026-09-21-reliability-audit/contract-probe.mjs), and [probe results](../history/evidence/2026-09-21-reliability-audit/contract-probe.json). The probe uses synthetic observations, not actual passing application behavior. Its READY result demonstrates a contract limitation, not a newly reproduced live false pass.

## 3. Why fixing a ticket can break something else

### A. Local success does not establish caller compatibility

The strongest evidence is the [exact historical replay](../history/evidence/2026-09-21-acceptance-hardening/REPLAY.md): Mosaic #1002's reviewed Dialog passed its generic close/focus check while Form, FormFieldAddress, and FormFieldMapCoordinates failed their Escape cancellation checks. The reviewed callback forwarded event arguments; the corrected contract used a no-argument callback. A component closing successfully was insufficient evidence that application data and navigation remained intact.

This is a **semantic integration failure**. An accessibility rule scan, correct focus, and a generic Storybook example can all pass while a production callback has the wrong meaning.

**Change:** every shared-component repair must carry a reviewed inventory of affected callers and execute their observable contracts. For cancellation, check closure, retained data, retained route, callback effects, exact focus return, and a second open/Escape cycle. Include nested overlays where supported. Treat external consumers as an explicit compatibility boundary; in-repository enumeration cannot establish their safety.

**Already repaired:** current [coverage.ts](../../packages/assertion-spec/src/coverage.ts#L149) requires a separately trusted caller inventory and refuses missing callers or unresolved edges. Do not rebuild this guard or describe it as absent. **Still missing:** automatic production of that inventory for the supported project and routine execution of the caller scenarios. [The evidence guide](../acceptance-evidence.md) explicitly says the current implementation does not discover all callers automatically.

### B. A complete-looking manifest can still ask an incomplete question

[validateAnswer](../../packages/inference/src/validate.ts#L214) validates the model's requirement list, but has no ticket-text argument against which to establish completeness. [parseAccepted](../../packages/cli/src/drive.ts#L1890) correctly requires every supplied requirement quote to appear in the manifest. Neither establishes that the supplied list includes every outcome the ticket requested.

[calculateAcceptance](../../packages/assertion-spec/src/coverage.ts#L138) validates manifest consistency, evidence identities, listed assertions, project checks, caller coverage, and non-regression. It cannot infer an omitted data-preservation requirement from an absent authoritative ticket contract. The fresh synthetic probe demonstrates exactly that boundary. Hashing and freezing an incomplete contract preserves its incompleteness.

**Change:** establish a requirement contract before editing. Bind it to the ticket revision/content digest, review findings, requested behaviors, and independently reviewed requirement-to-assertion mappings. The fixer may propose that contract but must not be its sole authority. Require an explicit unsupported outcome for requirements that lack a measurement method. Initially use a human review for new behavior classes; reuse reviewed scenario templates for qualified classes.

Keep requirement completeness and caller completeness separate: the existing caller inventory does not prove that the right behaviors were requested of those callers. A second model can help find omissions, but two models agreeing is not execution evidence.

### C. The latest repairs still rely on supplemental operator verification

The [MOS-1908 record](../history/evidence/2026-09-21-mos-1908/RESULT.md) documents a first candidate that passed heading tests but missed two disabled-control cases in independent production-component browser controls. It also records a public drive result held by a regression scope that disappeared when the drawer returned to its closed state. The later operator checks established additional behavior, while whole-ticket acceptance remained PARTIAL.

These are different problems: the disabled controls were candidate defects; the disappearing scope was a verification recipe problem. Both require permanent fixtures, but only the former should cause another target-code repair.

**Change:** store scenarios as transitions with explicit states and invariants. For drawer focus, cover closed → opening → open, nested opening, deliberate child focus, disabled/hidden candidates, later rerenders, async content, and close/return. Define which state each rule scan observes and how absent elements are represented. Test the stable scene and the opened overlay where both are relevant. Do not silently replace an inconclusive recipe after observing a candidate; version the corrected recipe and replay both baseline and candidate.

### D. There is a shared acceptance calculation, but several execution paths

The current design already centralizes much of the final calculation in `calculateAcceptance`. Execution and extra policy remain distributed:

- `wcag drive` wires the stateful driver to an imported JavaScript harness under [eval/mosaic/lib.mjs](../../eval/mosaic/lib.mjs).
- CLI/MCP `run` wrap the older [runner](../../packages/runner/src/run.ts), which has different substrate assumptions and narrow `PR-READY` outcomes.
- [MCP operations](../../packages/mcp-server/src/operations.ts#L602) add acceptance around that result; the built-in runner does not itself produce the complete `acceptanceEvidence` consumed there.
- Driver verification, MCP operations, and the harness add their own identity/readiness conditions around the common calculation.

The profile-hash probe exposes a concrete interoperability gap. Drive's [candidate identity](../../eval/mosaic/lib.mjs#L796) hashes the resolved profile. MCP [acceptTask](../../packages/mcp-server/src/operations.ts#L388) recomputes the hash without a profile. Profile-bound evidence therefore cannot be adjudicated through that helper unchanged. This is a safe refusal, not an unsafe acceptance, but it obstructs a uniform post-run evidence workflow.

**Change:** put production acceptance execution behind a typed package API, with one trusted context containing the profile, policy identity, manifest, candidate identity, and evidence provenance. Separate evidence loading/validation from the decision function. Make CLI, MCP, and driver thin callers of that service. Keep older narrow verification explicitly scoped during migration. Preserve the existing eval paths as wrappers because some historical spec identities depend on paths.

Do not solve hash mismatch by dropping profile inputs or trusting a caller-provided hash. All front ends must derive the same hash from the same independently configured profile and policy.

### E. The proof-producing workflow is unfinished

[runScenarios](../../eval/mosaic/scenarios.mjs#L40) currently executes browser scenarios only. Other methods remain unexecuted there. [runProjectChecks](../../eval/mosaic/lib.mjs#L804) currently resolves only the `test` check ID. Typed native-reader receipt validation exists, while [the evidence guide](../acceptance-evidence.md) explicitly records the absence of a new automatic capture worker. The existing [native helper](../../eval/mosaic/native-voiceover.mjs) produces samples that require review.

There is also a lifecycle mismatch: caller inventories identify the final candidate, but a normal fix run starts before that candidate exists. The driver [freezes trust into its checkpoint](../../packages/driver/src/driver.ts#L323), rejects changed trust on resume, and sends incomplete coverage to ESCALATED. The guide permits a later host adjudication; the product needs a first-class way to do it.

**Change:** introduce an evidence-waiting state and a dedicated verification/adjudication operation for an immutable candidate. Allow an authorized host to attach newly produced evidence for that exact candidate and unchanged obligations without starting another fixer call or resetting its spent budget. New source, profile, policy, or obligations invalidate the affected evidence and require explicit re-verification. A changed requirement contract must never be mistaken for merely adding evidence.

This makes PARTIAL actionable: the output should identify the missing measurement and the worker or human needed to complete it.

### F. The validation workflow lets ordinary integration drift survive

The fresh CLI failure is at [cli.test.ts:57](../../packages/cli/test/cli.test.ts#L57): the test expects `40 keys`; the actual output contains `43 keys`. This is a stale structural expectation, not evidence that three new capabilities are incorrect. It nevertheless means the composed checked-out revision is not green.

There are no tracked GitHub Actions, GitLab CI, or Jenkins definitions in this checkout. Remote branch protections and external CI were not inspected. [Root tests](../../package.json) run workspace tests and doc guards; the four measurement instruments are separate. Phase 2 and full calibration write results and print metrics without making a bad measured headline set a nonzero exit code. Some package typechecks cover `src` only, while the production Mosaic JavaScript harness has no `typecheck` script.

**Change:** supply one reproducible release-check command and enforce it on each composed GOAT change. Include build, source and test typechecking, relevant tests, package-boundary checks, doc guards, and machine-checked instrument reports. Preserve uncached measurement runs and their denominators. Fail on unexpected outcome changes, missing cases, unmeasured required cases, or false passes; do not merely check process exit or a total test count.

Replace the stale count assertion with a reviewed catalogue compatibility assertion and behavior/compilation checks for new keys. Merely deriving an expected count from the implementation would conceal missing entries.

The roadmap previously declined build CI as premature. **Recommendation: revisit that decision now.** Native-reader desktop requirements do not prevent an offline build/unit lane or a browser integration lane. Put native-reader qualification in a separate controlled runner. The repaired [DR-010 incident](../history/evidence/2026-09-10-codex-calibration/bot-issues/DR-010-phase5-fallback-test-invoked-live-provider.md) also supports keeping routine tests offline regardless of ambient provider settings.

### G. GOAT changes and ticket changes need separate release boundaries

Live tickets have repeatedly required new keys, changed gates, and harness repairs during the same investigation. That is useful development feedback. It becomes risky when the new verifier is assessed only against the ticket that motivated its change.

**Change:** pin a known GOAT release for a ticket attempt. If the ticket reveals a verifier gap, record the target result as incomplete, extract good/broken controls, repair GOAT in a separate change, run the entire affected regression corpus, and release a new version. Then rerun the original baseline and candidate under that version. Keep held-out cases that were not used to design the repair. The current policy/version pins are useful foundations for enforcing this boundary.

## 4. Architecture to keep and architecture to change

Keep TypeScript, the modular workspace, strict schema validation, bounded driver, deterministic gates, explicit uncertainty, candidate worktrees, policy identity, and authoring/verifier separation. The [dossier import guard](../../packages/dossier/test/authoring-only-guard.test.ts) is an example of an architectural rule made executable.

The proposed arrangement is a modular monolith with explicit contracts:

```mermaid
flowchart TD
  T[Ticket and review findings] --> C[Reviewed requirements and scenario contract]
  C --> F[Bounded fixer in target worktree]
  F --> K[Immutable candidate revision]
  K --> I[Independent caller inventory]
  K --> W[Isolated verification workers]
  C --> W
  I --> A[Shared acceptance service]
  W --> E[Typed evidence tied to candidate and environment]
  E --> A
  C --> A
  A --> R[READY for review, PARTIAL, or BLOCKED]
  R --> L[Review and QE outcome ledger]
  L --> G[Regression corpus and qualification]
```

The fixer writes target code. Verification workers read an immutable candidate and produce observations. The acceptance service decides which claims those observations support. Qualification decides whether that behavior class is reliable enough for the intended automation level.

Extract code incrementally behind existing interfaces. Split `drive.ts` by process execution, Git workspace lifecycle, evidence persistence, and oracle adaptation. Split behavior scenarios into modules using a common observation/reset contract. Preserve real state sequences within a scenario while resetting independently between scenarios. Reordering independent scenarios should not change decisions.

A microservice rewrite, a new agent framework, more model seats, or more prompt instructions would add work without establishing the missing behavioral evidence. Start with the contracts and the release gate, then make refactoring behavior-preserving against them.

## 5. Concrete implementation sequence

Each item should be a separately reviewable change. These are completion criteria, not an estimated delivery promise.

| Order | Change and principal location | Completion test |
|---|---|---|
| 1 | Restore the current green baseline; add one release-check entry point in `scripts/`, root scripts, and CI configuration | A clean checkout reports the stale catalogue failure before its correction; the corrected release passes all required lanes. A deliberately changed instrument result or missing case makes the wrapper fail. Routine checks cannot start a live provider. |
| 2 | Promote historical failures to permanent acceptance cases in `eval/mosaic` and the release corpus | #1000's valid control passes; #1001/#1002 reviewed defects fail; corrected controls pass. Generic Dialog success cannot hide broken production callers. Include MOS-1908 disabled-control and scope-state cases. |
| 3 | Unify trusted execution context and policy identity across assertion-spec, MCP, CLI, driver, and the harness | The same candidate/profile/manifest/evidence produces the same readiness decision and reason codes through every supported entry point. A changed profile command, candidate, or verifier invalidates it everywhere. |
| 4 | Add independently reviewed requirement completeness and a bounded TypeScript caller adapter for Mosaic | Omitting “preserve data” from a two-outcome ticket is rejected before fixing. Barrel exports, aliases, JSX callers, and callbacks are covered by fixtures; unresolved dynamic edges stay explicit. External consumers have a declared compatibility policy. |
| 5 | Add candidate verification and evidence-waiting/resume | A candidate awaiting inventory/reader evidence can be completed without another model call. Evidence for another commit or weakened manifest is rejected. Restart retains budget, candidate and obligation identity. |
| 6 | Extract production acceptance runtime into a typed package; keep eval and CLI wrappers | Existing public contract tests and historical replay decisions remain unchanged. Production packages stop importing implementation from the eval directory. A second small fixture project runs the same core with a different profile. |
| 7 | Add controlled reader workers and qualify a small supported scenario set | Actual required speech/cursor observations, natural triggering actions, versions, and raw receipts are captured. Good and broken controls distinguish success from stale speech, wrong action, wrong subject, and capture failure. |
| 8 | Record independent review/QE outcomes and gate expansion on them | Every attempted ticket has an outcome; submitted candidates have first-pass/rework/pending QE status. Capability reports come from those rows and retain abstentions and pending verdicts. |

For change 2, maintain two layers: a small self-contained CI fixture corpus and the exact historical production-component replay. The existing replay is valuable but depends on an external Mosaic checkout/dependency installation. Run the historical lane in an environment that actually has those inputs; absence must be visible rather than counted as a passing replay. Fixture-only success does not replace actual-component evidence.

For change 4, automate what the supported TypeScript project makes decidable first. A static caller graph helps choose tests; it does not prove callback semantics or enumerate every runtime consumer. Review unresolved edges and test observable effects. A claimed complete graph without those limits recreates the original problem.

## 6. What every future ticket must prove

Before editing, freeze the ticket requirements, target baseline, reviewed recipe, supported environment, and GOAT release. Identify the exact baseline assertion that reproduces the ticket. Other already-correct obligations should stay correct; they need not all fail on the baseline.

After editing, freeze the candidate and produce evidence for:

| Obligation | Required evidence |
|---|---|
| The requested defect is fixed | Relevant baseline failure → candidate pass with the same reviewed assertion |
| Every requested outcome is covered | Reviewed requirement-to-scenario-to-assertion mapping, including unsupported requirements |
| Existing behavior is preserved | Caller-specific data, callback, route, and focus invariants; repeated actions where relevant |
| Accessibility does not regress in the declared scope | Baseline/candidate scans in named states, preserving unresolved findings and identity |
| The application still works | Trusted host checks plus targeted tests for changed contracts, run against the candidate |
| Required reader behavior works | Actual calibrated reader observations; browser state and predicted speech are separate evidence |
| The evidence belongs to this change | Candidate, manifest, policy/profile, build, browser/reader versions, configuration and artifact digests |

Add regression tests for each discovered defect in both the target project and GOAT where appropriate. A target callback defect needs a target caller test; a wrong acceptance verdict needs a GOAT contract test. They protect different things.

Useful generative/adversarial checks for the acceptance boundary include: removing required evidence cannot preserve READY; adding an unmet obligation cannot improve readiness; changing a caller/candidate/policy identity invalidates old evidence; unknown enums and duplicate IDs refuse; reordering independent inputs preserves the result; adding a detected regression blocks readiness. Keep positive controls so that stronger guards do not make every candidate fail.

## 7. How to tell whether reliability has improved

The mission's number is first-pass QE acceptance among submitted fixes. The current [ledger record](../../packages/ledger/src/types.ts) primarily records `PR-READY`/`ESCALATED` pipeline outcomes; [ledger statistics](../../packages/ledger/src/stats.ts) group those records. The driver has QE transitions, but those do not by themselves establish a durable independent first-pass QE metric. The roadmap still records an unestablished QE denominator; this audit did not check Jira for newer verdicts.

Record these separately, by supported behavior class and relevant environment:

- Submitted fixes with an independent first-pass QE verdict: pass, fail, and pending counts; pending is never a pass.
- Acceptance escapes: GOAT marked a candidate READY but review/QE found a missing requirement or regression.
- False refusals and operational failures: correct candidates blocked by verification or infrastructure, distinguished from product defects.
- Coverage and abstention: queued, attempted, submitted, and unsupported tickets. Do not improve precision by hiding the rejected workload.
- Completion effort: engineer intervention, verification time, model calls, rework, and cost when actually measurable.

Reuse [the existing Wilson interval implementation](../../eval/variance/wilson.mjs) for uncertainty reporting. With its 95% two-sided interval, 10/10 successes have a lower bound of about 72.2%; 35/35 have a lower bound of about 90.1%. These are mathematical illustrations, not a claim about GOAT's results or a magic graduation threshold. Correlated scenarios, selection bias, and changing software versions reduce what a small sample establishes. Qualification needs representative held-out cases and ongoing monitoring.

Do not use total test counts, ACT rule calibration, model agreement, or a browser PASS as substitutes for this outcome measure.

## 8. Immediate starting point

Start with changes 1–3: restore and enforce a green composed baseline, make known production failures permanent regression cases, and unify the acceptance context across public paths. Next make requirement/caller evidence and post-candidate verification an ordinary product workflow. That directly addresses the failure mechanisms observed here and gives later refactoring a measurable safety boundary.

Reproduction commands, run from the repository root:

```sh
pnpm exec turbo run build typecheck --concurrency=2 --force
pnpm --filter @wcag-bot/assertion-spec --filter @wcag-bot/job-report --filter @wcag-bot/driver --filter @wcag-bot/cli --filter @wcag-bot/mcp-server --filter @wcag-bot/eval-mosaic --workspace-concurrency=1 test
node docs/history/evidence/2026-09-21-reliability-audit/contract-probe.mjs
node scripts/check-doc-links.mjs
node scripts/check-repo-shape.mjs
git diff --check
```

The test command currently returns nonzero for the documented CLI count assertion. The synthetic probe demonstrates current contract behavior and is an audit diagnostic, not a passing release test. No production code was changed in preparing this report.
