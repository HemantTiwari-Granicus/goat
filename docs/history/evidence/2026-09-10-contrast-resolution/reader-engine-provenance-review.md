# Independent review: explicit axe engine and provenance

## Scope

Read-only review of the engine/provenance patch that adds
`packages/a11y-verify/src/axe-engine.ts` and routes G1 and G5 through its
explicit `AxeBuilder({ page, axeSource })` constructor seam. This review does
not approve a raster/fieldset exception or a contrast PASS path.

## Observed implementation

`AXE_SOURCE` is the direct dependency's `axe.source`, and `AXE_ENGINE` records
its version and SHA-256. On this checkout that is:

```json
{
  "name": "axe-core",
  "version": "4.13.0",
  "injectedSourceSha256": "21f1c9ce363ff394c7064446c787b99d21a7bb5332422cb6a5fda6bbfaff5be5"
}
```

This is the identity of the string injected into the browser. It is not the
SHA-256 of the installed `axe.js` file (`138a93a4ce7b7c6c08ed84144e45dcd8cc36d2d4ff8ed673619faf0406906d88`), so
new evidence must label it as an injected-source hash. Historical MOS-1910
4.12.1 `axe.js` evidence remains immutable and is legacy/unmeasured for a new
mandatory-engine comparison.

The source routes G1 through `createPinnedAxeBuilder`, records the identity in
G1 detail, routes G5 scans through the same helper, rejects a result whose
reported name/version differs, compares before/after identities, and folds the
identity into `VERIFIER_VERSION`.

## Review hold

Two correction requirements were sent before focused validation:

1. G5 must publish the exact engine identity in its `GateResult.detail`, for
   both comparable arms or as an explicitly proven common identity. Keeping it
   only inside `RegressionScan` does not record it in the G5 result.
2. Tests must exercise `assertPinnedAxeResult` with wrong live
   `testEngine.name` and `testEngine.version`, plus a real builder-injection
   result. The existing synthetic cross-SHA comparator test is necessary but
   does not prove live mismatch refusal.

Recommended hardening: freeze the exported `AXE_ENGINE` object; TypeScript
`readonly` does not prevent runtime mutation of the identity used in scans and
version derivation.

Focused test results and final disposition are pending Sol's corrected frozen
packet. No source or test was changed by this reviewer.

## Final independent review

Approved for the stated engine/provenance scope.

The final packet closes both review holds. G5 publishes the common identity on
comparable arms and publishes both identities when refusing a cross-engine
comparison. `assertPinnedAxeResult` has wrong-name and wrong-version controls,
and an actual browser `createPinnedAxeBuilder(...).analyze()` reports
`{ name: "axe-core", version: "4.13.0" }`. The engine identity is frozen.

A repository-local default-builder search now finds only the shared constructor
inside `axe-engine.ts`. The standing engine-rule guard and both maintained ACT
calibration scripts use that constructor, assert the runtime result, and retain
`AXE_ENGINE` in their generated evidence. This closes the prior 4.12 wrapper
split without changing historical artifacts.

Focused independent replay passed:

```text
pnpm --filter @wcag-bot/a11y-verify exec vitest run \
  test/axe-engine.test.ts test/engine-rules.test.ts \
  test/regression-g5.test.ts test/standard-gates.test.ts \
  test/verifier-version.test.ts test/gates.integration.test.ts
# 6 files, 100 tests passed

pnpm --filter @wcag-bot/a11y-verify exec tsc --noEmit
# passed
```

The focused suite includes transform and opacity nested-stack controls through
both production paths: G1 passes the high-contrast controls and fails the
low-contrast controls; G5 records the same injected identity and reports the
low-contrast candidate as a `color-contrast` regression. The verifier-version
test proves a source-digest-only change moves the `oracle-*` fingerprint.

This approval does not approve a Mosaic Email contrast PASS. Its 4.13.0
`bgOverlap`, the persistent anonymous incompletes, and raster/reorder probes
remain blocking or diagnostic as recorded elsewhere in this phase.

## CR-003 integration review

Approved. The full combined run exposed a real production fallback in
`eval/mosaic/lib.mjs`: a reset or regression-scan exception travels as the
error-only envelope `{ scanError: "…" }`. The earlier completed-scan schema
checked `engine` first and replaced that actionable cause with a missing-engine
message.

The correction accepts only an own, nonempty string `scanError` before
completed-scan metadata validation. That envelope becomes unmeasured
`scan-invalid` evidence and cannot be paired or passed. A completed
`scanError: null` still requires the engine identity and every evidence field;
missing, empty, and non-string statuses refuse. The original Mosaic acceptance
control retains `{ scanError: "axe threw" }` and now asserts the exact
operational cause while rejecting the unrelated engine-identity message.

Independent replay passed:

```text
pnpm --filter @wcag-bot/a11y-verify exec vitest run test/regression-g5.test.ts
# 39 passed
pnpm --filter @wcag-bot/a11y-verify exec tsc --noEmit
# passed
pnpm --filter @wcag-bot/eval-mosaic exec vitest run test/acceptance.test.mjs
# 80 passed
```

The prior standalone Mosaic 80/80 was a stale-dist result and is not used as
post-engine-build proof. The corrected rebuilt verifier is
`oracle-46092af7fabe`; injected-source SHA remains
`21f1c9ce363ff394c7064446c787b99d21a7bb5332422cb6a5fda6bbfaff5be5`.

## Host acceptance preflight review — hold

Read-only review of `run-host-acceptance.mjs` found no fixer/provider/model
path and no assertion bypass. It rejects a dirty or wrong candidate head,
pins the MOS-1910 spec hash, runs the candidate project suite before reserving
a new phase-local three-run counter, records the reservation before calling the
host acceptance API, and validates both arm outcomes and their runtime engine
identity after the call. The prior campaign's three-run counter is in a
separate immutable evidence directory and is not reused.

Approval is held for these concrete pre-invocation corrections:

1. Run and retain distinct project-test evidence for the baseline worktree as
   well as the candidate. `runAcceptance` builds and serves its baseline arm;
   it does not run that arm's project suite.
2. Pin and record immutable hashes for the two parameter-fact inputs, not only
   the compiled spec: `parameter-facts.json`
   (`fab92f6cee63cc3736a5c226684a9a287883a3f0f8d98f6fc692be64f22b330c`) and
   `parameter-facts-keyboard-invalid-email.json`
   (`2d42e32e71facabdb394aa6c7fb6040d6b8ef4b8f8bab87e12da98e88413d20c`).
3. Refuse before counter reservation unless the imported built runtime is the
   reviewed engine (`axe-core` 4.13.0, injected-source SHA
   `21f1c9ce363ff394c7064446c787b99d21a7bb5332422cb6a5fda6bbfaff5be5`) and
   verifier `oracle-46092af7fabe`. Recording whichever dist is imported does
   not detect stale output.
4. Use an exclusive reservation lock or equivalent fail-closed mechanism so
   concurrent launches cannot both read zero and record attempt one.

No host, browser, provider, or model invocation was performed by this review.

## Host acceptance preflight review — approved

Approved for one host-owned two-arm invocation only. The corrected script now:

- holds an exclusive phase-local lock before any preflight work;
- refuses any target other than clean candidate
  `e10c23e44689e1bc4ca47f35518df485ec8df584` and uses baseline
  `d088069214f0b70e2fdd34b506132b81d180d401` only through a detached worktree;
- pins the compiled spec, both parameter-fact artifacts, and accepted classifier
  input to their recorded SHA-256 values;
- imports and asserts the reviewed built runtime before testing or reservation:
  axe-core 4.13.0 with injected-source SHA
  `21f1c9ce363ff394c7064446c787b99d21a7bb5332422cb6a5fda6bbfaff5be5` and
  verifier `oracle-46092af7fabe`;
- runs and records separate frozen-install/project-test evidence for baseline and
  candidate, and refuses if either fails or candidate becomes dirty;
- reserves and records one of a new phase-local maximum of three slots before
  calling the host acceptance API. The old campaign's exhausted 3/3 counter is
  not read or altered.

The script calls only the production Mosaic acceptance API with its default host
dependencies. It does not select a provider, construct a fixer, invoke a model,
or relax any gate. Its post-call checks require baseline focus FAIL, candidate
focus PASS, both exact runtime identities, and a still-clean candidate.

Independent static checks passed: script syntax, diff whitespace, current
immutable input hashes, current built engine/version, target head, and clean
status. `host-acceptance-run/` contains only the recorded command: no lock,
counter, attempt, browser, or host invocation exists at approval time.

## Attempt 02 preflight review — held

Attempt 01 is retained as a pre-arm refusal: both project suites passed and it
consumed phase slot 1/3, but production rejected the hard-coded port 10025
against the frozen spec's port 10021 before a worktree, browser, or gate arm was
created. The outer zsh `status` variable error is separately retained.

Changing the constant to `10021` and using `run_status` is insufficient for
attempt 02. As reviewed, the script still calls `parseCliArgs` only after both
project suites and counter reservation. It must parse the already hash-pinned
`substrate.harnessUrl` before those effects, derive its port rather than keep a
second port constant, require the expected localhost/story/path contract, and
prove that port free before project tests or reservation. Otherwise a later
spec/constant drift can consume another finite host slot before production
rejects it.

## Attempt 02 preflight review — approved

Approved for exactly one full host-owned two-arm invocation, consuming attempt
2 of this phase's independent maximum of 3. The previous attempt remains an
immutable pre-arm operator/evidence-harness refusal and its recorded 1/3 slot
is preserved.

The corrected runner reads the hash-pinned spec and rejects any harness other
than the exact frozen `http://localhost:10021/iframe.html` URL with only the
Validators story and `viewMode=story` query keys. It derives the port from that
URL, runs the production `parseCliArgs` and `resolveSpec` before either project
suite or counter reservation, requires the resolved spec ID, and records an
`lsof` no-listener result for that derived port before expensive work. There is
no independent `10025` or other server-port constant.

The checked run directory has `oracle-runs.count` of `1`, a completed
attempt-01 JSONL record, no active lock, and a no-listener proof for port
10021. Script syntax and diff-whitespace checks pass. The runner retains the
existing immutable candidate, baseline, spec, facts, accepted input, injected
axe 4.13.0 source SHA, and `oracle-46092af7fabe` preconditions; it continues
to run real baseline and candidate project suites before atomically recording
attempt 2, then calls only host-owned `runAcceptance`. It does not construct a
provider/fixer or invoke a model. No host, browser, or acceptance execution was
performed by this review.

## Attempt 02 project-test hold — independent diagnosis

The two identical pre-counter candidate checks, recorded as
`preflight-02a-*` and `preflight-02b-*`, are valid fail-closed refusals. Each
started the repository's unchanged quality test
`packages/mosaic/src/__tests__/quality/types.test.ts`, whose only operation is
`execSync("pnpm types")` from the Mosaic package and whose explicit Vitest
deadline is 30,000 ms. Both runs report that exact deadline: 32,341 ms and
32,499 ms for `Check types`; both exit 1 with 728 passing tests and 18 skipped.
There is no TypeScript diagnostic or child-process exit result in either raw
log from which to establish a source type error.

The same clean e10 candidate completed the same test in 14,880 ms in retained
attempt-01 project evidence (729 passing, 18 skipped), and in 12,622 ms in the
earlier retained drive project log. The target's `types.test.ts`, Mosaic
`package.json` `types` command, and `tsconfig.json` are unchanged from e10.
The detached d088 baseline also completed its types test in 11,623 ms and
11,410 ms in 02a and 02b respectively, with 725 passes and 18 skips.

This establishes a repeatable deadline failure during the current candidate
preflights, not a demonstrated product type error and not a proven
environmental cause. The logs are compatible with an operational duration or
scheduling problem, but they do not prove why the compiler exceeded the
deadline or whether it would have succeeded after it. No timeout/config/source
change, third preflight, browser, host acceptance arm, provider, or model call
is approved on this evidence. The phase counter remains 1/3 because neither
preflight reserved attempt 2; the previous port refusal is still its sole
completed counter record.

## Symmetric host-admission plan — independent review

The clean detached e10 diagnostic is material: it used the same frozen install,
unchanged project-test command, and unchanged 30-second deadline, and passed
729 tests with 18 skipped (`Check types` 11.12 seconds). It shows that the
prior fresh-baseline/reused-candidate arrangement is an uncontrolled state
asymmetry. It does not erase the two reused-worktree deadline refusals.

The production acceptance API supports the narrow symmetric path without a
source or policy change. `parseCliArgs` accepts `--fix-ref`, and
`runAcceptance` calls `runArm` with that value. A defined arm ref causes
`runArm` to make a detached temporary worktree, run `pnpm install
--frozen-lockfile`, build, serve, verify, and remove it. Therefore
`--baseline-ref d088… --fix-ref e10…` makes both acceptance arms fresh frozen
worktrees; omitting `--fix-ref` is the only path that builds the reused target
in place.

The recommended one-shot admission protocol is:

1. Keep the original clean e10 repository only as the Git worktree parent.
   Pin its HEAD, status, candidate form/test hashes, lockfile, Node and pnpm
   versions, spec/facts/accepted-input hashes, injected engine identity, and
   verifier before any work.
2. Before the phase counter, make detached d088 and e10 **preflight**
   worktrees from that parent. In each, run exactly `pnpm install
   --frozen-lockfile` and `CI=true pnpm --filter @simpleview/sv-mosaic test`;
   record separate raw stdout/stderr/result/timing files and remove each in a
   fail-closed `finally`. Both must pass. This is equivalent fresh/locked
   project readiness evidence, not a timeout extension.
3. After those checks, require the host port free and take the existing
   exclusive phase lock. Record attempt 2 of the still-1/3 phase counter, then
   call production acceptance with explicit `--fix-ref e10…`; do not inject
   dependencies or substitute a custom arm.
4. Retain the production logs that show both `git worktree add --detach` calls,
   their exact refs and frozen installs, require the existing two-arm outcomes
   and engine/verifier identities, candidate-parent cleanliness, and successful
   teardown. A test or cleanup failure cannot reserve or pass an arm.

This controls the particular checkout/install asymmetry. It cannot identify
the mechanism behind the two original timeouts, and those raw refusals remain
part of the record. No acceptance run was performed by this review.

## Symmetric host attempt 02 — final preflight clearance

Approved for exactly one host-owned two-arm attempt, consuming phase attempt
2 only after both fresh project preflights pass. The frozen runner implements
the reviewed protocol: it pins the clean e10 parent, immutable spec/facts/input
and engine/verifier identities, derives and checks the spec port before work,
then makes separate detached d088 and e10 worktrees. Each receives the
unchanged frozen install and `CI=true pnpm --filter @simpleview/sv-mosaic test`;
each has separate raw logs and fail-closed cleanup. Only afterward can it write
the existing counter from 1 to 2.

Its production arguments explicitly contain both `--baseline-ref d088…` and
`--fix-ref e10…`. The production `runArm` contract therefore creates fresh,
frozen-install worktrees for both oracle arms; neither arm uses the reused
candidate directory for build or serving. Post-call identity, focus outcome,
cross-arm engine, candidate cleanliness, and teardown checks remain required.

Static review passed: script syntax and diff-whitespace checks, counter `1`,
no active lock, and no listener on port 10021. No script, test, browser, or
host execution was performed by this reviewer. The two original candidate
deadline refusals remain historical evidence and are not reclassified by this
clearance.

## Symmetric host attempt 02 — independent raw-packet verification

Verified [`host-acceptance-run/attempt-02-raw.json`](host-acceptance-run/attempt-02-raw.json).
This is a completed, symmetric two-arm measurement, not a wrapper-only claim:
the artifact pins the reviewed spec and all three input hashes, reports
`oracle-46092af7fabe`, and records the same injected axe-core 4.13.0 source
SHA (`21f1c9…f5be5`) on both scans. Its preflight records separate fresh
detached/frozen project suites: d088 passed 725 tests with 18 skipped and e10
passed 729 with 18 skipped; the candidate type check completed in 13.003
seconds.

The target assertion is measured as required: the d088 baseline is FAIL because
focus did not remain on `#email-input`, while e10 is PASS after trusted Save
activation kept exact focus on that field. Both arms have no scan error or
teardown failure. The production logs record distinct detached baseline and
fix worktrees, each frozen-installed and removed. The original e10 parent is
clean, no run lock or port-10021 listener remains, and the phase JSONL records
attempt 2 completed with counter 2/3 and no wrapper integrity failures.

This is **not** aggregate acceptance PASS. The returned code is 5 because the
cross-arm scan is measured and non-regressed but still has one persistent
required-scope Email `color-contrast` incomplete and two persistent anonymous
`div` identity ambiguities. Five identifiable outside-scope baseline
limitations are recorded separately. Those uncertainties remain blocking; an
empty `integrityFailures` array only means the evidence wrapper's post-call
checks held. No browser or rerun was performed by this review.
