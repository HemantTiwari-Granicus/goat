# 2026-08-15 — cost ladder + repo reorg, run in parallel

Orchestrated session. Both plans were worked simultaneously across isolated worktrees:
**TICKET-CALIBRATION §9 (the cost ladder)** and **docs/plans/2026-08-15-repo-reorg.md**.
Ended early: the Claude session limit terminated seven agents mid-task at ~17:15.

## Merged to main

| Change | Plan | Evidence |
|---|---|---|
| Charter tracked + tagged `pre-reorg-2026-08-15` + off-repo bundle | Reorg P0 | `NORTH-STAR.md`, `TICKET-CALIBRATION.md`, the cost critique and the reorg plan were **untracked** — the whole charter was one `rm -rf` from gone |
| pnpm workspace manifest cleaned | Reorg P3.1 | dead `adapters/*`/`services/*` globs removed; three `allowBuilds` placeholders resolved to `false`, verified none is in the lockfile at all |
| 57 root markdown files swept into `docs/` | Reorg P1 | root 58 → 2 files; all 58 accounted for; `git log --follow` preserved; `docs/INDEX.md`, `check-doc-links.mjs`, `check-repo-shape.mjs` added and wired as gates |
| `CLAUDE.md` references repaired | Reorg P2 (partial) | the sweep broke 12 links in the file every session reads first; paths fixed and all 12 allowlist entries removed |
| `packages/dossier` — component dossiers | Cost §9 lever 2 | SHA-stamped, fresh/stale/**undeterminable**, authoring-only enforced by an import-graph guard *proven to fail* (caught the transitive `a11y-verify → gate0 → dossier` edge). **Not yet refuted.** |
| Folder renamed to `goat` | Reorg P5 | see below |

## The rename

`/Users/shrinivas.shah/Wcag bot` → `/Users/shrinivas.shah/goat`. Folder only; the
`@wcag-bot/*` package scopes are unchanged. All 31 worktrees repaired, zero prunable.

**Exactly one functional path dependency existed** — `probe/d9-adversarial.mjs`, three
absolute imports. Everything else naming the old path was prose. `.mcp.json` and
`.cursor/mcp.json` needed no change (already relative).

The space-in-path tests were **kept** with their synthetic `/Users/example/Wcag bot/...`
fixture. A space in a checkout path is still a real hazard for other users and the
`.pathname` trap they pin has not gone away; only the prose calling it "this checkout's own
shape" was stale.

### Post-rename verification

Per the specId lesson, the path-dependent gates were run **twice and diffed run-vs-run**,
never against recorded numbers.

| Gate | Result |
|---|---|
| `phase5` ×2 | **0 lines differ** after stripping the `ms` column — 7 PR-READY / 3 escalated / **0 false PASSes** |
| `calibrate-full` ×2 | 0/106 false-PASS both runs, 92/106 correctly FAILed; only diff is the ephemeral port |
| `phase2` | 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED, exit 0 |
| `phase4` | 38/38 decidable, exit 0 |
| `pnpm build` | exit 0 — pnpm's workspace symlinks survived the move |

No specId moved. Nothing needed re-pinning.

## What refutation caught — the session's main finding

**Five of five branches reviewed were green-with-defects.** Every one reported passing gates.

- **L0 ledger — 2 blockers.** The node fingerprint is **degenerate in production**: every real
  run collides onto one constant string, because `fingerprintFromEvidence` reads only
  assertion `actual` values, most gates put a *string* there, and `summarise()` carries no
  `tag`. Three of the four components LEARNING §1 specifies are dead. No test saw it —
  deleting the whole fingerprint loop left 17/17 green. Row-counting still works, so the
  cost-ladder use survives; **class-tier recall (L1) cannot be built on it**, and existing
  rows cannot be repaired later because no node evidence is stored.
- **C1 telemetry — 2 blockers.** An unmeasured run reported
  `costUsd: {status:'measured', value:0}` with `unmeasuredSegments: 0` — unknown reading as
  a confident zero, the exact failure the brief named. Also: with the preflight probe on, a
  run makes two model calls and reports one while typing itself complete.
- **C5 brief lint — 4 blockers, and the metric was wrong.** It scored similarity against
  template exemplars, so it caught *echo* — but the real headless-driver failure is fluent
  generic filler that echoes nothing. 14/14 realistic lazy lines passed, most scoring *below*
  the real briefs. Padding also defeated it (verbatim boilerplate: 1.000 alone, 0.140 wrapped
  in 200 words).
- **C6 structured outputs — 2 blockers.** A gate self-reporting `failed` with `exitCode: 0`
  was silently dropped; a job that ran **zero** gates routed as needing no judgment.
- **S0 skills — 2 serious.** The central invariant held under deeper scrutiny than the
  author's own proof (skills provably cannot reach the verifier). But a key typo silently
  drops curated content, skill text is spliced into prompts unescaped, and
  `eval/fix-agent/phase5-fallback.mjs` — LEARNING §6's **permanent skills-off baseline** —
  does not pin `skills:'off'`, so merging would have silently changed what a standing
  measurement measures.

## Two structural facts for the cost plan

1. **cursor-agent reports no cost field** — only `inputTokens`, `outputTokens`,
   `cacheReadTokens`, `cacheWriteTokens`, confirmed against the live binary. `costUsd` is
   permanently unavailable from this provider and no pricing table exists in the repo, so
   §9's ladder is denominated in tokens; a *dollar* figure is not derivable today.
2. **`effectiveTokens` is cache-neutral, not cache-penalising.** cursor's `inputTokens` and
   `cacheReadTokens` are disjoint (constant-sum across three measured runs), so a cached and
   an uncached run of the same prompt score identically. This is what makes the raw-sum
   definition in ADR 0005 safe for a before/after comparison when the orchestration goes
   headless.

## Final state — everything above landed

After the session limit reset, all seven terminated agents were resumed and every branch
merged. Tagged **`generation-5-cost-ladder`**.

| Final gate | Result |
|---|---|
| `pnpm test` | **2392 passed**, exit 0 |
| `pnpm build` / `typecheck` | exit 0 |
| `eval/phase2` | 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED |
| `eval/phase4` | 38/38 decidable |
| repo shape / doc links | green (root = 2 files, all docs indexed) |

**Cost §9's entire "sequencing before batch two" list is now merged:** telemetry, the L0
ledger, component dossiers, the headless driver + budget cap, and the brief template — plus
the adopted items (structured outputs, the scripted sweep).

Branches went 45 → 11; worktrees 31 → 11.

### What the resumed agents added beyond their briefs

- **Driver:** two bypasses that mutation testing never reached. A duplicate refuter finding id
  defeated full-coverage-or-abstain (Sets deduped it), so an unjudged blocker read as an
  overruled one — **the bypass landed on stop-the-line**. And gated ports received live
  references, letting a `BriefRenderer` rewrite the spec the oracle verifies against. Its own
  lesson is the keeper: *a mutation proves a test is not vacuous; it does not prove a property
  is exhaustively enforced.*
- **Telemetry:** the blocker-1 class ("absent telemetry becomes a confident number") had **four
  more sites**, three live. And enumerating every `invoke()` found classify's call genuinely
  outside any accumulator — measured at the seam, dropped because `ClassifierResult`'s contract
  is frozen, and now recorded as an explicit unmeasured segment so such runs report INCOMPLETE
  rather than zero.
- **Brief lint:** redesigned from echo-similarity to grounding **density**, which beats the
  verbosity attack by construction. Held out 12 sections written by a separate agent barred
  from reading the lint code, after thresholds were frozen: 10/12 caught, and 11 of those 12
  came from the density channel rather than the length floor. It refused to tune away the two
  survivors.
- **Sweep:** found that `eval/phase2/run.mjs` and `calibrate-full.mjs` contain **zero
  `process.exit` calls** — they always exit 0. Any gate reading them by exit code was reading
  nothing. They must be judged by printed headline.

### Two mistakes made and corrected

1. **A botched merge.** Resolving the ledger conflicts by concatenating both sides produced
   non-compiling code twice — two sides sharing a `/**` opener, and two sides sharing a block
   closer. Both parents parsed alone, which identified the composition as the fault. Rule:
   *"both sides only added things" does not make concatenation safe; only non-shared enclosing
   syntax does.* The working technique was `diff base ours > p; patch theirs < p`.
2. **`phase2 exit 0` was cited as evidence all session.** It never meant anything (see above).
   The headline counts were the real evidence throughout.

## Still open



- **`packages/dossier` is merged but unrefuted** — unwired, so blast radius is zero.
- **`learn/L1-recall` is blocked**, not merely unmerged: class-tier recall is "same rule key +
  same node fingerprint", and the fingerprint collides everything onto one constant. See
  `docs/branch-triage.md` for a verdict on every remaining unmerged branch.
- **The driver's rework caps are unenforced** — `qe-cap-hit` is a dead edge nothing emits, so a
  caller can loop rework rounds forever.
- **Reorg P2 (full)** — CLAUDE.md diet, merging the four next-queues into one roadmap,
  merging `edgecases.md` into `unique-cases.md`. Deliberately deferred: the plan scopes it as
  judgment work to review with the user. All four queues moved intact.
- **No git remote.** Reorg P0 step 2 needs the user's GitHub auth and publishes the repo, so
  it was not done unattended. Local tag + `~/wcag-bot-backups/*.bundle` cover the loss risk.
