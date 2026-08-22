# WCAG fix bot

**Start here:** [docs/north-star.md](./docs/north-star.md) is the mission contract and outranks
every other document including this one. [docs/roadmap.md](./docs/roadmap.md) is the single live
queue. [docs/traps.md](./docs/traps.md) is the measured record of everything that has gone wrong
here — read it before you conclude something is easy.

**What this is.** Engineers spend their time on accessibility tickets instead of product tickets.
The bot takes that work: pulls a11y tickets from Jira, fixes them in whichever repo owns the
defect, verifies the fix the way QE would, and opens a PR carrying the evidence. The only version
of this that has ever produced fixes QE accepted is Shri's *manual* loop — paste the ticket,
prompt an AI, iterate, verify with Playwright + guidepup. **That working loop is the spec; the bot
is it, automated end to end.**

**The number that decides everything:** of the fixes the bot *submits*, more than **90% pass QE
verification on the first try**. Abstention is honest and free; a wrong fix is not. QE is ground
truth — not the oracle, not the gates, not any internal number.

---

## The five standing rules

1. **The verifier is the product.** Four planes, which are Shri's own list: ARIA (rule checks on
   the rendered page), keyboard (driven interaction), VoiceOver (AX tree + Virtual Screen Reader +
   ARIA-AT priority-1 assertions + a source-derived NVDA/JAWS verbalization model), functionality
   (the target repo's own tests still pass).
   Engineering goes into verification, not into making the fixer cleverer — a fix→re-scan loop over
   a weak oracle measured *zero* improvement over one-shot at +52% cost.
2. **The fixer is agent-first, verifier-gated.** An LLM agent reads the ticket, edits, runs the
   verifier, iterates — then submits or abstains. Templates and codemods are a **fast path, not the
   roadmap**: a template refusal routes the ticket to the agent instead of ending it.
3. **Verification never learns; only authoring learns.** A verifier that adapted to experience
   would grade its own recall. Dossiers, skills and the ledger feed authoring only — and that is
   enforced by an import-graph guard, not by convention.
4. **A false pass is a stop-the-line incident.** If the verifier said pass and a human found the
   defect alive, the campaign halts until root cause is known. The 90% rests on this.
5. **An admitted gap beats a fake pass.** A check that cannot fail is worse than no check. Fail
   closed on anything unverifiable, with a typed refusal carrying evidence.

## Rules that will otherwise get re-litigated

- **Two engines, two lanes, and they never swap.** Shri's directive, verbatim: *"use headless
  Claude to solve these tickets, and let's solve it in as less budget as possible."* Both halves
  are load-bearing.
  **(1) Solving a mosaic ticket runs on headless Claude (`claude -p`)** — that is the `FixerPort`,
  and judgment seats are fresh short-context `claude -p` calls fed only the packet.
  **(2) Building this repo's own machinery runs on cursor-agent**, because cursor's budget is the
  abundant subscription one and Claude Code's is metered. That is the "least budget" half, and
  [batch-two-headless](./docs/plans/2026-08-15-batch-two-headless.md) §3 states it: *"repo
  governance is untouched"*.
  **(3) Refutation is always cursor and always a non-Claude family** — with Claude in the fixer
  seat, a Claude refuter shares the builder's blind spots. This one is a safety property, not a
  budget choice.
  Misread on 2026-08-22: "the engine is Claude" was read as "Claude builds everything", which
  would have broken the budget half to satisfy a misreading of the engine half. Before you route
  a job, name which of the three lanes it is in.

- **No NVDA, no JAWS, no VoiceOver in the loop** — browser AX tree + a simulator + ARIA-AT
  priority-1 assertions, which are AT-agnostic by construction. Measured: **393 of 395 (99.5%)**
  are satisfiable without a real AT. Since 2026-08-16 there is also a *modelled* reader plane —
  [`@wcag-bot/at-vocab`](./packages/at-vocab/README.md), NVDA, JAWS and VoiceOver verbalization
  derived from their shipped source, string tables and resource bundles — which still runs no AT:
  it renders the tree the gates already read into a predicted utterance.
- **Skipping manual VoiceOver in the bot's own loop is the goal; removing QE's VoiceOver gate is
  not.** Those are different claims and only the first is bought. **QE is ground truth and QE runs
  VoiceOver**; a reader plane going green is not a QE verdict, and the ladder (north-star §7) is
  the only mechanism that ever lightens a human gate — per class, from ledger rows.
- **A third reader shrinks the safe-assertion set; it does not grow it.** Measured the day
  VoiceOver was added: NVDA and JAWS agree word-for-word on `check box`, `edit`, `graphic` and
  `not checked`, so all four read as safe cross-reader phrases. VoiceOver says `checkbox`,
  `text field`, `image`, `unchecked`. Assertions authored from the two Windows readers would have
  failed on the reader that decides the QE verdict and looked like page defects. Assert only what
  `stableSemanticUnits` returns; `DIVERGENCES` and `VOICEOVER_ROLE_DIVERGENCES` are the receipts.
- **Words and word-order are separate claims.** VoiceOver's vocabulary is extracted from shipped
  resources; the order it assembles an utterance in is inside a compiled binary and is *not known*.
  So a VoiceOver projection is a word set with no sequence, and anything that renders or asserts a
  sequence must gate on `ordering`. Closing it is ~an hour on a Mac — VoiceOver returns the rendered
  utterance over AppleScript — and it is the cheapest item in `CALIBRATION_QUEUE`.
- **No RAG, no vector store, no embeddings.** Gate 0 produces a *key*, so retrieval is dictionary
  lookup. Similarity search also makes the eval non-reproducible.
- **No agent framework.** Fixed gates + a bounded loop = ordinary control flow and a queue.
- **Node/TS is settled** — [ADR 0001](./docs/decisions/0001-node-typescript.md) — because 4 of 7
  gates are JS injected into the page and the codemods rewrite TSX.
- **Never couple verification to a host repo's existing e2e suite.** Their flake gets attributed to
  the bot and destroys precision-at-merge.
- **The bot holds no credential** and never will — cursor owns it; this repo starts a process.
- **The bot never invents work.** Strictly ticket-driven; the labeled queue is the boundary.
- **No capability claim without a ticket citation.** "The bot can fix X" is sayable only with a
  ledger row where it fixed X.

## Two things the charter demoted — do not re-promote them

- **The ACT corpus is an instrument-regression suite for the rules plane.** Its numbers are
  **never** cited as the safety number: it excludes the patterns real tickets need, and a green
  calibration after a review round means "no regression", never "verified".
- **Every eval must enter through the real seam** a ticket enters through. An eval that bypasses it
  measures a pipeline that does not exist.

## The defect shape that keeps recurring

**"Optional, with a safe-looking default."** Ten fields have now defaulted to the wrong side:
`expectedAssertionIds: []`, `EMPTY_REGRESSION`, `.catch(() => -1)`, `mutatesPage?`, `applyPatch?`,
`ApplyOutcome.written?` — plus four found in a single day on 2026-08-15: `aggregateMetrics([])`
returning `measured(0)` so an unmeasured run reported a confident zero; `couldNotVerify` able to
default to `[]` so "I verified everything" and "I did not look" shared a representation;
`severityRank`'s `indexOf` returning `-1` and ranking an unknown severity *below* `low`; and
`nonBlank`'s `.trim()` letting eleven invisible codepoints through.

**The tell is that the default is the reassuring answer.** A default meaning "nothing was wrong" is
a claim, and an absent value cannot make a claim.

Related, and just as expensive: **a mutation proves a test is not vacuous; it does not prove a
property is exhaustively enforced.** On 2026-08-15 a driver passed all four of its bypass mutations
and still had two real holes, one of which defeated stop-the-line.

## How to run it

```bash
pnpm install
pnpm build          # turbo: test depends on build, so stale dist/ can no longer bite
pnpm test           # every package, plus the doc-link and repo-shape gates
pnpm typecheck
```

The four eval harnesses are **exact-number instruments**, deliberately outside turbo and uncached —
a cache replay is not a measurement. A moved number is a finding, never a test to relax.

```bash
node eval/phase2/run.mjs                                     # 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
node eval/phase5/run.mjs                                     # 7 PR-READY / 3 escalated / 0 false PASS
node eval/phase4/verify-transforms.mjs                       # 38/38 decidable
cd packages/a11y-verify && node scripts/calibrate-full.mjs   # 0/106 false-PASS
```

**`eval/phase2/run.mjs` and `calibrate-full.mjs` contain no `process.exit` call — they always exit
0.** Judge them by their printed headline, never by their exit code. `phase5` specIds are
path-dependent: a moved specId after a path change is **not** a finding, and that misreading has
cost two jobs. Compare run-vs-run, never run-vs-recorded.

## Where files go — this is a gate, not a convention

`scripts/check-repo-shape.mjs` and `scripts/check-doc-links.mjs` run inside `pnpm test` and fail
the build if this is violated.

- **Never create a markdown file at the repo root.** Root is exactly `README.md` and `CLAUDE.md`.
- Session reports → `docs/history/sessions/YYYY-MM-DD-slug.md`
- **Fix-verification evidence → `docs/history/evidence/YYYY-MM-DD-slug/<TICKET>/`** — never the
  target repo. Committing the bot's `.refute/` working directory into sv-mosaic put a 34,166-line
  vendored axe-core into a one-line fix's PR diff (2026-08-21). Evidence a reviewer reads goes in
  the PR description; the full transcript lives here.
- Handoffs → `docs/history/handoffs/` · plans and phase specs → `docs/plans/`
- ADRs → `docs/decisions/` · living reference → `docs/`
- **A new doc under `docs/` needs a line in [docs/INDEX.md](./docs/INDEX.md)** or the shape gate fails.
- A worktree is removed when its branch merges — and only after `git status` in it is *checked*
  clean, never assumed. A merged branch's worktree once held the only copy of a real harness.

## Working here

- **Explain in simple words.** Short sentences. Plain English first; if a technical term is
  genuinely needed, define it in the same sentence you first use it. Prefer a concrete example over
  an abstract description. When something is blocked, say what is blocked, who has to do what, and
  how long it takes — in that order. This governs *prose*, never rigour: keep the exact numbers, the
  measured findings and the honest caveats, and just say them plainly. A correct answer nobody can
  act on has failed. (Added 2026-08-16 at Shri's request, after a handoff that said "assembly
  order" and "confidence axis" without unpacking either.)
- **Cursor builds, Claude adjudicates and merges.** Every change is gate-verified and
  adversarially refuted by a **different model family** before merge — green gates alone are not a
  merge bar. On 2026-08-15, six of six branches under refutation came back with real defects, every
  one having reported green gates.
- **Nothing is pushed and no PR is opened without Shri's authorization.**
- **Never `git stash`** — worktrees share one stack and parallel agents collide on it.
- **"Both sides only added things" does not make a merge concatenation safe** — only non-shared
  enclosing syntax does. A shared `/**` opener and a shared block closer both produced
  non-compiling code from "purely additive" conflicts.
- Brief format, model routing and the traps already paid for: [docs/cursor-playbook.md](./docs/cursor-playbook.md).
  Briefs are linted by `node scripts/check-brief.mjs`.

## Open questions

- **No git remote.** The project exists on one disk plus `~/wcag-bot-backups/*.bundle`.
- **The ledger denominator is zero** — five sv-mosaic fixes are built and reviewed by Shri
  (2026-08-21, 5/5 approved on substance, zero false passes), but unpushed and un-QE'd. Every
  sequencing decision is provisional until that changes. **Three of the five carry an oracle
  FAIL→PASS; two do not and never could** — MOS-1912's defect state is unreachable through story
  args, and MOS-1917's defect class is invisible to axe. Those two rest on component tests. Say
  "three oracle-verified and two component-test-verified", never "five verified".
- Full list, with evidence: [docs/roadmap.md](./docs/roadmap.md) §"Still open".
