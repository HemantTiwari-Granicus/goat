# Next moves — 2026-08-21 snapshot

**[roadmap.md](../../roadmap.md) is the only live queue.** This is a dated snapshot, written on
Shri's request at the end of the Move 1 session. If this file and the roadmap disagree, the
roadmap wins. Full evidence for every claim here:
[2026-08-21-move-1-close-the-circuit.md](../sessions/2026-08-21-move-1-close-the-circuit.md).

## Where things stand

- `pnpm test` 44/44, exit 0. It was red this morning. Both causes are fixed and recorded.
- All five STABLE-5 fixes are reviewed (5/5 approved), reworked per the review, re-verified, and
  carry their evidence as commits on their own branches. Nothing is pushed.
- The honest count: **3 fixes are oracle-verified** (MOS-1850, MOS-1913, MOS-1929) and **2 rest on
  component tests** (MOS-1912, MOS-1917 — their defect classes are out of the oracle's reach).
- The ledger denominator is still **zero**. Only a QE verdict on a real PR moves it.
- New guard: `node scripts/check-diff-hygiene.mjs` — line endings, diff inflation, comments,
  disabled code, deprecated APIs. All five branches pass it.

## Path 1 — first QE verdicts (the circuit; order matters)

| # | Move | Owner | Size | Why it is next |
|---|---|---|---|---|
| 1 | **Phase-A QE session convention** (roadmap item 8) | **Shri** | ~30 min | Defines what "first-pass" means. Without it the 90% number cannot be measured, only argued |
| 2 | Two comment judgments: MOS-1917's popper note (recommend **keep** — it guards the fix), MOS-1929's `onClose` WCAG citations (recommend **trim** to host style) | **Shri** | ~5 min | Last open review items on approved branches |
| 3 | **B6 watcher, Phase-B form** — poll PR review comments + Jira workflow state | bot | M | Required before the first PR opens. A QE verdict lands days after merge; no interactive session can sit and wait for it |
| 4 | **Authorize push + open the five PRs** | **Shri** | — | The standing rule: nothing is pushed without your authorization |
| 5 | QE verdicts → first ledger rows → the first measured verifier-vs-QE agreement number | QE | days | The plan's success test: ≥5 rows within two weeks of the review. If QE fails two of five, that is the plan working — it is the first real calibration signal |

## Path 2 — the next ten tickets (batch two)

Runs after or alongside Path 1. Everything here is a bot build unless marked.

| # | Move | Size | Why |
|---|---|---|---|
| 1 | **B3-minimal** — wire `FixerPort → oracle → evidence → wcag drive` | the critical path | The driver (3,188 lines) still has zero consumers. This is the 20% of B3 that connects fix to verify. Not the full port roster |
| 2 | **B2** — re-measure ADR 0005 on the Claude envelope (3 runs, `input` vs `cacheRead` disjoint) | S | Gates every before/after cost claim for the batch |
| 3 | **B4** — `ClassifierResult` accounting | S | Classify's spend currently drops at the seam. The $5 cap cannot produce a complete dollar number without it |
| 4 | **B5** — campaign scaffolding, prediction block frozen **before** intake | S | A scorecard frozen after intake grades nothing |
| 5 | **B7** — ADR 0006 (batch-two engine is `claude-code`) + engine lines in north-star §5 and ticket-calibration §2 | S | The engine swap is an amendment, never a quiet change |
| 6 | **Intake**: fresh pull of open unblocked `MOS-*` tickets → tier → classify through the real seam → run T6 onward under the $5 cap | the batch | The ten 08-20 headless diffs stay measurement artifacts (D4). Batch two re-runs those tickets through the real seam |

B8 (recalibrate `DEFAULT_CALL_ESTIMATES`) runs during the batch, off the first two tickets, then
freezes for the window.

GATE A is now satisfied on its own terms: 5/5 approved, zero false passes, and the rework drill
ran for real on MOS-1850 (review comment → fix → re-verify FAIL→PASS → exit 0).

## Decisions only Shri can make (close-the-circuit §5)

- **D2 — real VoiceOver at the submission gate.** One guidepup/AppleScript pass per final
  candidate, on this Mac. ~1 hour setup once (en_US voice + AppleScript control). Minutes per
  ticket after that, on the reader that decides the QE verdict — and it produces the ordering
  recordings at-vocab is blocked on, free. If declined, the gate stays as is and the ordering gap
  stays open.
- **D3 — confirm the at-vocab freeze** (M2–M7, 9–14 days, improving a package nothing calls).
  Unfreeze trigger: a QE false-pass rooted in the reader plane, or D2 recordings arriving.
- **D4 — confirm** the ten headless diffs are measurement artifacts, and batch two re-enters
  through the real seam.

D1 (the review) happened 2026-08-21. Done.

## Deliberately not next

- at-vocab M2–M7: frozen. Driver full vision + `dossier`: parked. Verifier expansion: frozen
  until a ledger row names a gap.
- No pushes, no PRs, no Jira writes without Shri's word. The bot holds no credential.

## Two risks, one line each

- **One disk.** No git remote; the repo exists here plus `~/wcag-bot-backups/*.bundle`. Worth a
  private remote the day PRs start flowing.
- **Scratchpads eat evidence.** Two losses in five days (STABLE-5 bundles, 3 of 4 real briefs).
  The rule stands: evidence is a deliverable, and a deliverable never lives only in a scratchpad.
