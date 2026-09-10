# Resolve the MOS-1910 contrast measurement hold

Shri resumed work with “proceed with resolution and validation” after the local Codex
calibration result. This phase resolves the remaining measurement limitation and validates
the existing focus repair. The live queue remains [the roadmap](../roadmap.md).

## Preserved starting state

- Bot working branch: `work/codex-calibration-2026-09-10`, base `46a021e`, with prior dirty
  M0 and calibration changes preserved.
- Mosaic target: `MOS-1910-codex-calibration-2026-09-10`, clean commit `e10c23e4`, against
  pristine `d088069214f0b70e2fdd34b506132b81d180d401`.
- Frozen focus spec: `df432e360f7235191690d59115cdafa3`; baseline focus FAIL, candidate PASS.
- Both arms have identical required-scope `color-contrast` uncertainty on Email under
  axe-core 4.12.1. Emitted ratio zero is not a measured contrast ratio.
- Prior post-DR-010 validation: 72 uncached tasks, 3,295 tests; all four calibration
  instruments preserved their M0 outcomes. Ordinary tests explicitly remain offline.

## Work and ownership

1. Sol diagnoses the engine/harness boundary from exact source and retained raw data.
2. Terra independently reproduces the failure and calibrates known-good, low-contrast,
   genuinely obscured and unsupported-background controls. Reviews are `intra-family`.
3. Luna inventories all blocking uncertainty, verifies target/base/spec identity and later
   runs combined checks after source freeze.
4. Astra coordinates scope, chooses the evidence-supported correction and records outcomes.

The first hypothesis is an upstream stacking-context defect. The
[upstream issue](https://github.com/dequelabs/axe-core/issues/4629) describes an ancestor
incorrectly ordered above its descendant. The [merged correction](https://github.com/dequelabs/axe-core/pull/5214)
shipped in [4.13.0](https://github.com/dequelabs/axe-core/releases/tag/v4.13.0).
This is a lead, not proof that Mosaic has the same cause. Compare exact engines on the same
page and minimal controls before adopting an upgrade. Prefer a supported pinned engine repair
over maintaining a custom contrast algorithm if the comparison supports it.

### Diagnosis update

Independent comparisons now refute an engine upgrade as a sufficient Mosaic repair.
Version 4.13 resolves the upstream nested-stack controls, including the deliberate
low-contrast violation, but both versions leave the actual Email input incomplete.
Its axe text stack starts with the outlined input's fieldset. High-contrast and
low-contrast outlined controls both reproduce this uncertainty; painted overlays
with `pointer-events:none` also remain non-PASS. The
[independent calibration](../history/evidence/2026-09-10-contrast-resolution/reader-axe-outline-overlay-calibration.md)
defines the required evidence before any secondary measurement can resolve it.

The uncertainty inventory must also use the current comparator: the retained scans
contain two anonymous div incompletes outside the nominated scope. DR-007 keeps
anonymous uncertainty blocking even when present in both arms. The older host
summary predates that correction and cannot establish the current blocker set.

Diagnosis also identified two separate engine-provenance defects: G1/G5 injected
the wrapper's nested 4.12.1 despite a direct 4.13 dependency, and the verifier
fingerprint omitted external engine bytes. Both were subsequently repaired and
independently reviewed, along with an operational-error validation-order defect.

## Completion and operating bounds

- Preserve prior evidence, checkpoints and exhausted oracle counters. Write new evidence to
  `docs/history/evidence/2026-09-10-contrast-resolution/` and index each Markdown record.
- After diagnosis and independent review, this renewed phase allows up to three fresh full
  two-arm host verification calls in its own counter. Use isolated instrument probes first;
  record each full call and its purpose. Do not relabel old observations with a new engine.
- No model authoring call is planned. MOS-1910 still has one unused slot under the original
  three-started-call ceiling; preserve that history if a real authoring need emerges.
- A fix must retain real low-contrast failures and genuine uncertainty. No target exemption,
  ignored incomplete result, changed application styling to accommodate the verifier, or
  expectation rewrite may create a passing result.
- Rebuild the actual dependency closure and record engine version/integrity and verifier
  fingerprint. If the engine changes, replay all four uncached instruments and explain any
  moved case; do not relax their expectations. Complete relevant controls and combined tests.
- Re-run the exact baseline/candidate contract through the host oracle. Aggregate PASS is
  claimable only if the required evidence becomes determinate with no introduced regression.
  Browser/oracle success still does not prove native speech or QE acceptance.
- VoiceOver permission work remains deferred. No PR, push, merge, Jira mutation, or external
  comment. Keep the local target branch and prior worktrees intact; clean only owned processes.

## Recorded outcome

The [final result](../history/evidence/2026-09-10-contrast-resolution/RESULT.md)
records three verifier repairs and 72/72 uncached tasks passing: 3,317 tests across
171 files. All four calibration instruments retained their prior outcomes.

Fresh isolated baseline and candidate suites passed 725 and 729 tests respectively,
each with 18 existing skips. The actual two-arm replay under pinned axe-core 4.13.0
and `oracle-46092af7fabe` measured baseline focus FAIL, candidate focus PASS, and no
regression. Aggregate acceptance remains **INCONCLUSIVE**: one required Email
contrast incomplete and two anonymous contrast uncertainties still block it.
The engine correction did not resolve the outlined-input measurement limitation.
The reused-candidate worktree's two type-test timeouts also retain an unproven cause.

This phase used two of three reserved host invocation slots and no model authoring
calls. Owned temporary worktrees and processes were cleaned; local branches and
prior evidence were preserved. No third run or uncertainty waiver was used.
The [phase session](../history/sessions/2026-09-10-contrast-resolution.md) records
the execution history. The reliability plan's unattended-operation sequence is
the next planning boundary; this outcome does not establish whole-ticket acceptance
or native screen-reader behavior.
