# Close the circuit — the 2026-08-20 rethink

**Written 2026-08-20 on Shri's request.** His words: we keep trying to reach higher confidence
and we are not getting there. The manual loop was straightforward. The bot does a lot more and
delivers less. Analyse and plan better.

This document is the analysis and the plan. It proposes no new machinery. It re-sequences what
exists, freezes two programs, and names four decisions only Shri can make.

---

## 1. The finding

**The bot is not short on verification depth. It is short on contact with reality.**

The contract number ([north-star.md](../north-star.md) §2) is: of the fixes the bot submits,
more than 90% pass QE on the first try. That number is a fraction. Its denominator is the count
of fixes that reached QE. **That count is zero, and it has been zero the whole time.**

No amount of internal work can move a number whose denominator is zero. Confidence in this
project is only minted in one place: a QE verdict on a real PR. Every internal number —
calibration 0/106, phase5 7/3/0, at-vocab's citation tiers — is a proxy. The proxies are honest
and well built. They still cannot become the contract number.

The manual loop felt straightforward because it was a **closed circuit**: agent writes the fix,
agent verifies, Playwright checks, a real screen reader speaks, QE judges. Every ticket touched
ground truth within days. The bot today is a set of excellent **disconnected islands**, and the
current stops before reaching a human every time.

## 2. The evidence

Each fact below was re-verified today in the working tree, not quoted from memory.

1. **Fixes accumulate; verdicts do not.** Five STABLE-5 fixes have sat unreviewed since
   2026-08-15 ([roadmap.md](../roadmap.md) item 9). The 2026-08-20 headless batch added ten more
   candidate diffs in `sv-mosaic-worktrees/MOS-*` — and the oracle was never run on any of the
   ten ([2026-08-20-headless-claude-batch.md](../history/sessions/2026-08-20-headless-claude-batch.md) §6).
   Fifteen fixes exist. Zero have met a human or QE. `ledger/` contains only a README.
2. **Since STABLE-5, no session has put a fix in front of a human.** The session record shows
   one real campaign (08-15), then ~25 sessions of cost, telemetry, ledger, driver and
   screen-reader machinery built around the five waiting fixes.
3. **18% of package source has zero consumers.** `at-vocab` (4,397 lines, untracked),
   `driver` (3,188), `dossier` (853): 8,438 of ~46,800 lines, none imported by anything.
   All three are individually well built. None is connected.
4. **The reader-modelling program has hit its own stated ceiling.** Its docs say so in six
   places. Word order and separators live in compiled binaries and are only settled by
   observing a real reader ([reader-confidence-mining](./2026-08-20-reader-confidence-mining.md) §6).
   Every new evidence channel has **shrunk** the safe-assertion set (VoiceOver removed 7 role
   words; M1 removed `slider`; 9 remain). All 23 defects found across three passes pointed the
   over-confident direction. The package can annotate and demote, never pass — by design. The
   planned M2–M7 phases cost 9–14 more days and, in the plan's own words, raise the quality of
   a package nothing calls.
5. **The verifier itself is the largest recorded defect source.** [traps.md](../traps.md)
   tallies ~90 verifier defects, ~55 of them executed false-PASSes, across 16 adversarial
   rounds. Depth added surface. The marginal verification dollar buys more when spent on
   fidelity against QE than on new simulated planes.

**One operational near-loss, found and contained today.** The STABLE-5 evidence bundles were
written to a session scratchpad under `/private/tmp`. macOS cleaned the files; the directories
are empty. The `.refute/EVIDENCE.md` copies inside the five worktrees survived. All five are now
also backed up at `~/wcag-bot-backups/stable5-evidence-2026-08-20/`. The lesson is §4's rule:
evidence is a deliverable, and deliverables never live only in a scratchpad.

## 3. What the manual loop had — stated honestly

The manual loop's strength was structural: every fix reached a real reader and a real QE
verdict, fast. That is what to restore.

Two honest caveats, so nostalgia does not steer the plan:

- **The manual loop's own success rate was never recorded.** The nearest audit found that of
  "the 10 accepted fixes", only 7 reached PR-READY under gate standards
  ([2026-08-14-roadmap-next.md](../history/2026-08-14-roadmap-next.md), the denominator
  correction). No pass rate exists to return to.
- **The human baseline is not 90% either.** On ten closed tickets, five human fixes were
  follow-ups to earlier a11y fixes and two regressed something
  ([completeness.md](../completeness.md) §"human baseline"). The manual loop felt clean partly
  because nobody measured it.

So the answer is not "go back to manual simplicity". It is: **rebuild the manual loop's circuit,
and keep the instrumentation the manual loop never had.**

## 4. The plan

Three moves, in order. Nothing here invents work. Every item already exists in the roadmap or
in a standing doc — this plan changes their order and freezes what competes with them.

### Move 1 — close the circuit on the five STABLE-5 fixes (days, mostly human)

The goal state: the first non-zero ledger denominator.

| # | Step | Owner | Size |
|---|---|---|---|
| 1 | Regenerate durable evidence: re-run `eval/mosaic/acceptance.mjs` FAIL→PASS per worktree; write the bundle **into the worktree**, committed on the fix branch, never a scratchpad | cursor/Claude | hours |
| 2 | Agree the Phase-A QE session convention, so "first-pass" means one thing (roadmap item 8) | **Shri** | ~30 min |
| 3 | Review the five branches, Safari + VoiceOver (roadmap item 9) | **Shri** | an afternoon |
| 4 | Build the B6 watcher, Phase-B form (PR review + Jira state polling) — required before the first PR opens | cursor | M |
| 5 | Push + open PRs on Shri's authorization → QE verdicts → first ledger rows | Shri authorizes | — |

### Move 2 — reshape the loop to the manual spec (the north star's own origin)

| Manual-loop stage | Bot equivalent | Status | Action |
|---|---|---|---|
| "Agent codes it" | headless `claude-code` fix seat (B1) | **built**, uncommitted | commit it |
| "Agent verifies, Playwright tests" | the 12-step runner + 8 gates | built, not reachable headless | **B3-minimal**: wire only FixerPort → oracle → evidence → `wcag drive`. Not the full port roster. The full B3 is sized L; the circuit needs the 20% that connects fix to verify |
| "I test with JAWS/NVDA myself" | **missing** | — | **D2 (Shri's call):** one real-VoiceOver pass via guidepup/AppleScript on the final candidate only, before submission. The iteration loop stays virtual. See §5 |
| "QE judges" | B6 watcher + ledger row | unbuilt | Move 1 builds it |

Batch two then runs T6 onward through `wcag drive` per the
[batch-two plan](./2026-08-15-batch-two-headless.md) §5 — with verification actually in the
loop this time. The ten existing headless diffs stay what the session called them: cost
measurements, not candidate fixes. They entered through a measurement harness, not the real
seam, and six of their tickets carried the fix as literal code.

### Move 3 — stop the leaks (freezes, each reversible on evidence)

- **Freeze at-vocab investment** (M2–M7, P1/P2, the recheck worksheet): 9–14 planned days that
  improve a package nothing calls. Unfreeze trigger: a QE false-pass whose root cause is the
  reader plane, or guidepup recordings arriving as a free by-product of D2. The package itself
  stays exactly as built — annotation-only, quarantined, its two cheap calibration items folded
  into the D2 setup hour.
- **Park the driver's full vision and `dossier`.** Only B3-minimal gets built. The 08-20
  session already showed brief-rule effects sit inside run variance.
- **Freeze verifier expansion.** New planes need a ledger row naming the gap. Verifier work is
  defect fixes and one new instrument: the **QE back-test** — replay QE-decided tickets through
  the verifier and publish agreement, exactly what north-star §2 promised. Build it when the
  first QE rows exist. Note the calibration set needs enumerating first: "the 10 accepted
  fixes" is really 7 by gate standards.
- **Keep unchanged:** the four instruments, the refusal vocabularies, the provider seam, Gate 0
  abstention, cross-family refutation for this repo's own changes.

## 5. The four decisions — Shri only

1. **D1 — the review.** Steps 2, 3 and 5 of Move 1 are yours alone. Everything in this repo is
   sequenced behind them, and has been since 08-15.
2. **D2 — real VoiceOver at the submission gate.** One guidepup/AppleScript pass of the final
   candidate's announcements, per submission, on this Mac. Amends the *emphasis* of "no AT in
   the loop": the inner loop stays virtual, and north-star §4 already keeps the guidepup
   harness on macOS. At the current volume this is minutes per ticket, on the reader that
   decides the QE verdict — and it generates the ordering recordings at-vocab has been blocked
   on, for free. Setup: switch VoiceOver to en_US and allow AppleScript control (two settings,
   ~1 hour once). If declined, the submission gate stays as it is and at-vocab's ordering gap
   stays permanently open.
3. **D3 — the mining freeze** (Move 3, first bullet). Say yes or call it forward consciously.
4. **D4 — batch-two hygiene.** Confirm the ten headless diffs are measurement artifacts and
   batch two re-runs those tickets through the real seam. The alternative — submitting diffs
   the oracle never saw — would spend the 90% contract on unverified work.

## 6. The success test

Within two weeks of D1: the ledger holds ≥5 rows with QE verdicts, and one number exists that
never existed before — measured verifier-vs-QE agreement. From then on, verification investment
is chosen from false-pass root causes, never from imagination. If QE fails two or more of the
five, that is not a setback for this plan — that is the plan working: the first real
calibration signal the project has ever had, at a cost of comments, not trust.

## 7. What this plan does not claim

- It does not claim the machinery was wasted. The abstention vocabularies, the instruments and
  the at-vocab divergence tables each prevented a measured class of wrong output. at-vocab's
  one confirmed save is real: assertions authored from NVDA/JAWS agreement would have failed on
  VoiceOver and read as page defects.
- It does not claim the manual loop was better. It claims the manual loop was **connected**,
  and unmeasured. This plan connects the bot and measures it.
- It does not touch the standing safety rules: verification never learns, false pass stops the
  line, fail closed on the unverifiable, no credential in this repo, nothing pushed without
  Shri's authorization.

## 8. Repo hygiene surfaced by this analysis (small, do during Move 1)

- The 08-20 work is uncommitted: `at-vocab/` is untracked, `fix-agent`'s claude provider and
  the five docs are working-tree only. One session crash loses the day. Commit on main.
- `packages/at-vocab/.turbo/turbo-test.log` shows 293/293 green then `ELIFECYCLE Test failed`
  — a green suite with a red exit. Investigate before trusting at-vocab's green.
- [INDEX.md](../INDEX.md)'s line for the 08-20 batch cites the v1 mean (290,250 / $0.0834); the
  session's own final number is v2 (108,087 / $0.0538).
- [2026-08-16-screen-reader-verification.md](./2026-08-16-screen-reader-verification.md) §P1
  still points at the "7-candidate slate dry-run" that ticket-calibration deleted.
