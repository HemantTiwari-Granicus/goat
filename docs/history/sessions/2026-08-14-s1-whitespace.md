# SESSION-REPORT: S1 whitespace-hunk guard

Branch: `work/S1-whitespace`  
Base: generation 2 `b1209b5`  
Gates after change: `pnpm -r build && pnpm -r typecheck && pnpm -r test` green.

## Decision: drop inert hunks, refuse whitespace-only patches

**Drop** whitespace-only changes when a file also has a semantic edit. **Refuse**
with typed kind `whitespace-only` when every textual difference in the patch is
whitespace-only.

Justification:

1. Exit criterion requires the real edit to survive. Refusing a mixed patch would
   escalate tickets that already have a valid fix merely because the model also
   mangled whitespace (the measured live-Apex shape).
2. Dropping reconstructs `after` without the inert lines, so what lands on disk
   is the fix only. Counting scrubbed hunks out of `linesChanged` while still
   writing the corruption would only lie about the number.
3. An all-whitespace patch is not a fix. Refusing it (rather than emitting an
   empty success or collapsing into `no-change`) is what blocks PR-READY and
   names the real cause for a human.

## Where the guard is enforced (and why it cannot be bypassed)

`scrubWhitespaceOnlyEdit` in `packages/codemod/src/whitespace-guard.ts` is called
from `buildPatch` in `packages/codemod/src/patch.ts`, the single patch
constructor. Every codemod transform and the model path (`fix-agent`'s
`finishPatch`) go through `buildPatch`. Same lesson as the re-parse guard: a
property applied at call sites is not a property of the system.

Classification is line-granular inside each hunk. LCS merges an indent tweak with
a neighbouring real edit into one hunk; whole-hunk classification alone would
have left the inert lines in `after` and in `linesChanged`.

## What `linesChanged` now means

`linesChanged` is semantic lines added + removed in the **emitted** patch
(after whitespace scrubbing). It is still the number `checkScope` reads. No
second counter was added: after scrubbing, inert lines are gone from `after`, so
one honest number matches the name.

## Truncation-aware refusal cause

| Layer | Cause |
|---|---|
| `@wcag-bot/codemod` `RefusalKind` | `whitespace-only` (distinct from `no-change`) |
| `@wcag-bot/fix-agent` `ModelRefusalCause` | `patch-whitespace-only` (distinct from `patch-no-change`) |

`finishPatch` maps `built.kind === 'whitespace-only'` to `patch-whitespace-only`
so an escalation comment does not say "produced no fix" when the model produced
inert whitespace noise.

## Fixtures and what each proves

| Test | Proves |
|---|---|
| `patch.test.ts`: mixed whitespace + real edit | Real edit survives; inert indent dropped from `after`; `linesChanged === 2` |
| `patch.test.ts`: entire whitespace-only patch | Refuses with `whitespace-only`; cannot reach PR-READY as a success |
| `patch.test.ts`: byte-identical still `no-change` | Causes stay distinct |
| `provider.test.ts`: model whitespace-only reply | Cause is `patch-whitespace-only`, not `patch-no-change` |
| `provider.test.ts`: model mixed reply | Semantic fix kept; whitespace hunk stripped; `linesChanged === 2` |

## Frozen-artifact hashes

| Artifact | Before (sha256 first 16) | After |
|---|---|---|
| `packages/act-corpus/data/derived/calibration-full.json` | `55902f0174e3df9f` | `55902f0174e3df9f` (unchanged) |
| `eval/phase2/results.json` | `a764f1a812cd4edd` | `a764f1a812cd4edd` (unchanged) |

Oracle packages (`a11y-verify`, `gate0`) were not modified. `docs/learning.md` was not
edited. No existing test was weakened.
