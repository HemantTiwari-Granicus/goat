# Firefox resumption and full release qualification

Status: completed, 2026-09-25. The managed Firefox, focused engine gates, and
fresh full composed release passed. The [dated result](../history/evidence/2026-09-25-firefox-resumption/RESULT.md)
records the measured outcome. The September 22 partial result remains the
blocked baseline preserved by this plan.

Execution addendum, 2026-09-25: the user authorized this plan. The
[dated result](../history/evidence/2026-09-25-firefox-resumption/RESULT.md)
records the current managed-browser repair, focused verification, and composed
release status. The historical baseline below remains the starting state.

## What is being resumed

The [draft PR review plan](./2026-09-17-draft-pr-accessibility-review.md) left the
full repository suite red after the exact Firefox engine test timed out on both
candidate and clean baseline. The [fresh Mosaic ticket plan](./2026-09-17-fresh-mosaic-voiceover.md)
deferred Firefox after the pinned browser failed at launch; its MOS-1940 result
remains partial for separate acceptance and native-reader reasons. The subsequent
[release tooling result](../history/evidence/2026-09-22-release-tooling/RESULT.md)
marks reliability priorities 1–3 implemented and reviewed. Fresh build,
typechecks, guards, instruments and historical Mosaic replay passed, but the
Firefox exact-engine workspace test timed out at 180 seconds. Turbo completed
48/49 tasks; the test process survived until the release wrapper's 20-minute
deadline. The wrapper then captured and cleaned only its own descendant groups.
That composition recorded `ok:false`, `requestedScope:"full"`, and
`releaseScope:"partial"`. Preserve it as the blocked baseline.

The current installation is desktop Firefox 156.0. The installed Playwright
1.62.1 instead pins Firefox revision 1538, browser version 153.0, at its own
cached Nightly executable. A bounded default Playwright smoke attempt in the
Codex workspace sandbox launched that cached executable, then exited with
`SIGABRT` before a page was created ([sandbox probe](../history/evidence/2026-09-25-firefox-resumption/probe-sandbox.json)).
The same managed executable under approved host execution timed out after
25 seconds in `browserType.launch`, before a page was created. Its logs report
`plugin-container.app` sandbox-extension `Operation not permitted` and SWGL
framebuffer mapping errors ([host probe](../history/evidence/2026-09-25-firefox-resumption/probe-host.json)).
Those are observations, not a proven root cause. Neither probe established
a working browser lifecycle, and the desktop installation does not qualify
Playwright. The [cleanup observation](../history/evidence/2026-09-25-firefox-resumption/cleanup-observation.json)
checked only that the logged browser PIDs were absent; it did not prove that
all descendants were gone. The exact-engine test and full release were
therefore not rerun.

The [release check reference](../release-check.md) defines the full composed
gate and its machine-checked result. This plan uses that existing wrapper and
its offline-provider, concurrency, timeout and owned-process cleanup controls.

## Execution sequence

### 1. Freeze the identity and qualify the browser

Inventory GOAT's current branch/HEAD, dirty and untracked paths, hashes of
the actual relevant source and lockfile bytes, Node/Playwright versions,
OS/architecture, browser cache revision, desktop Firefox version, and relevant
Playwright/browser/environment overrides. Also snapshot the supplied Mosaic
checkout's HEAD and dirty/untracked state. The currently available checkout is
`/Users/Shared/sv-kubernetes/containers/sv-mosaic` at
`e821ba23e0d72ad61ac88fd4632573a08f3d5c50`; it already has a modified
`.gitignore` and untracked `.ignore` and
`draft-pr-accessibility-review.md`. Preserve those files. Historical replay
must still use its frozen source revisions, not infer identity from this HEAD.

Run one bounded default Playwright smoke with the managed Firefox: launch,
create a context and page, navigate to simple local content, record actual
`browserType().name()` and version, then close the page, context and browser.
Retain exit status, stderr, elapsed time and process-cleanup observation. Run
in the execution context intended for the later gate. If that context is
sandboxed, distinguish sandbox restrictions from host behavior with a bounded
normal-host probe; do not infer either from the other. The two initial failed
probes above are retained as the starting measurements. A desktop launch alone
is not this control.

Exit: source and browser identities are reviewable, and the exact managed
Firefox can create and close a page cleanly in the intended context. Otherwise
record the failed boundary and proceed only to diagnosis, not the full release.

### 2. Repair the pinned launch only if it still fails

Diagnose the first failed stage: executable start, profile creation, browser
transport, context/page creation, or shutdown. Inspect the retained process
and browser logs, cache integrity, permissions and documented runtime
requirements. Earlier forced and isolated cache reinstalls failed; do not
repeat a blind reinstall. Prefer the pinned managed executable and default
secure settings. Compare the minimal failing lifecycle probe under one
controlled change at a time where useful. Use the existing release wrapper's
owned-descendant cleanup for subsequent bounded gate runs. If evidence points
to changing the Playwright/browser pin or executable, write and review a
separate migration plan covering compatibility, version, binary identity and
fresh engine measurements before making that change. Do not assume stock
desktop Firefox can replace Playwright's build.

Do not substitute desktop Firefox silently, run Chromium under a Firefox
label, disable browser sandbox controls as a permanent fix, skip the test, or
raise a timeout as proof of correctness. A still-failing launch remains an
unresolved gate with its actual error and cleanup result.

Exit: the controlled smoke from step 1 succeeds, or a specific environment
blocker is documented with no full-release claim.

### 3. Recheck exact-engine and Tab-delivery behavior

Run the exact-engine regression in
`packages/a11y-verify/test/adversarial-round12.test.ts`: opening Chromium
followed by Firefox must yield the actual requested browser types and correct
CDP capability labels. Then run
`packages/a11y-verify/test/engine-tab-delivery.test.ts` across Chromium,
Firefox and WebKit. Its nine cells per engine include clean last-tab-stop,
real trap, refocus, suppression and containment controls. The existing
Firefox `clean/last`, `clean/body` and `contained?/clean` verdicts are
`INCONCLUSIVE` because the measured engine ignored focus movement after Tab;
preserve those as expected evidence until fresh behavior proves a change.
If a cell moves, investigate actual key delivery, focus movement, assertion
and browser version before updating the contract. A true trap must still be
detected; a clean fixture cannot produce a confident false failure, and a
non-contained dialog cannot produce a false pass.

Build current dependencies, then run the affected package tests with bounded
workers and an outer time limit, retaining raw outputs and actual engine
versions:

```bash
pnpm exec turbo run build --force --concurrency=2
pnpm --filter @wcag-bot/a11y-verify exec vitest run test/adversarial-round12.test.ts --testNamePattern 'does not hand back a firefox-labelled session running on chromium' --maxWorkers=2 --minWorkers=1
pnpm --filter @wcag-bot/a11y-verify exec vitest run test/engine-tab-delivery.test.ts --maxWorkers=2 --minWorkers=1
```

Use the exact-engine named test result within the first file, not a count
that omits it. Close all browser processes. A targeted success is evidence
for these controls, not a substitute for the composed release.

Exit: exact-engine identity and the full cross-engine matrix pass at the
recorded versions, with any changed verdict explained and reviewed. An
unmeasured or timed-out required cell leaves this step open.

### 4. Run one uncached, full local release

With Firefox qualified, use a fresh output directory and the existing Mosaic
checkout:

```bash
pnpm release:check -- --mosaic-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --out-dir .release/firefox-resumption-20260925-attempt-01
```

Choose the next unused attempt suffix if that directory already exists;
the wrapper refuses reuse.

The wrapper must run the core, all five contained instrument lanes, and both
historical Mosaic host and browser replays. Read `release-summary.json` and
raw lane artifacts; require `ok:true`, `requestedScope:"full"`,
`releaseScope:"full"`, every required row measured and correct, and zero false
passes. Compare fresh counts and identities against the retained September 22
baseline, investigating changes instead of relaxing expected results. A
diagnostic `--lane` run and `release:check:ci` are useful for diagnosis but
cannot qualify the full release. Preserve failed attempts and their cleanup
receipts rather than replacing them with only a later green report.

Exit: a fresh full summary and its raw artifacts meet the release contract.
If the gate fails, name the failing row and keep the release blocked.

### 5. Resolve findings and publish a dated local result

Use Sol for bounded engine, process or runtime repairs and execution. Use Luna
for bounded documentation and evidence work. Astra performs thinking,
coordination and plan decisions only; implementation and command execution go
to the other models. Have Terra or Luna independently review Sol's changes,
or a different model review any other builder's changes; label the verdict
`intra-family`. Preserve existing uncommitted work. After a repair, rerun the
affected controls and the full composition if source, browser identity or
release inputs changed. Record exact commands, versions, source hashes,
before/after outcomes, false-pass status, browser cleanup, review findings
and remaining limits in a dated result under
`docs/history/evidence/2026-09-25-firefox-resumption/` and link it from the
docs index and roadmap. A green test run alone does not create a QE verdict.

This Firefox work does not supply MOS-1940's missing formal acceptance
manifest, resolve its contrast identity uncertainty or establish native
VoiceOver speech/cursor evidence. Preserve the older native-status record
without trying to reconcile it through a Firefox result. Reliability
priorities beyond the first three stay in their separate queue. The user
subsequently authorized execution of this plan, resulting in the reviewed
managed Firefox repair and full local release qualification recorded above.
The execution did not start a new Mosaic ticket or native-reader session and
did not publish, commit, push, or create a PR.
