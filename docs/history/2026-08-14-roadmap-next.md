> **SUPERSEDED 2026-08-15.** Merged into [docs/roadmap.md](../roadmap.md), the single
> live queue. Kept for its history and its ticket detail; do not plan from it.

# ROADMAP-NEXT — the road to the first merged fix

**Written 2026-08-14**, against `main` at `cfaf660`. Supersedes the sequencing in
[docs/next-session.md](./2026-08-14-next-session.md) §"The work queue" and in
[docs/plans/capabilities-plan.md](../plans/capabilities-plan.md) §"Sequencing across all three". It does **not** supersede
their ticket detail — every ticket id below refers to those files.

Note before reading: docs/next-session.md:10 says `main` is at `f1fa814`. It is at `cfaf660`, one commit
further on. Small, but it is the first line of the handoff.

---

## 0. Status — updated 2026-08-14, `main` at `e770943`

**1635 tests green.** Calibration `0/106` false-PASS, hash `55902f0174e3…` **byte-identical** across
every change below. phase2 `7/2/1` · phase5 `7/3/0` · phase4 `38/38`.

| Landed | What it changed |
|---|---|
| **A0** (`6685c63`) | Firefox's stalled Tab no longer produces verdicts. Also found a **false PASS** the ticket did not know about: `focus-trapped-in-dialog` certified containment on markup with no trap. Two recorded claims corrected — it is not `body`-scoped (it is *any* scope holding the document's last tab stop) and the key *is* delivered |
| **M1** (`7806215`, `e770943`) | **Funnel re-measured: 4/9 → 6/9 at k=5.** Both predicted mechanisms confirmed stable 5/5 |
| **C3a demonstrated** (`f17ba0b`) | `VERIFIER_VERSION` was *identical* either side of A0 while G6's verdicts changed. No longer hypothetical |
| **B2** (`25191fd`) | Gate 0 emits **0** `aria-at` / **0** `announcement` across 31 keys + 23 templates. Pinned, with both halves of the anti-vacuity guard |
| **DX** (`d2ae609`) | A clean clone had no runnable `wcag`. One provider-selection point; `WCAG_BOT_PROVIDER`; `wcag provider` prints verified **and** notVerified, exits 1 on failure. Bedrock/API-key seam ready |

**What did not change: the bot has still fixed zero real tickets.** Everything above is upstream of
that, which is why §2's new **E2E gate** exists.

### 0.2 The E2E gate was walked — 2026-08-14 late. Read §2.3.1 before re-planning anything.

Links **0, 1, 2 and 3 pass**, on **1 manual intervention and 1 human action**. Link 5 reproduced a
real SC 1.4.13 defect on live Apex (DMSMVR-5139). **Link 6 is blocked: the fix lives in sv-mosaic.**

The gate's own exit criterion — a draft PR URL — is **not met**, so the gate remains formally open.
What the walk produced is the re-plan §2.3 predicted as its likely outcome.
Full log: [docs/history/sessions/2026-08-14-e2e-walk.md](./sessions/2026-08-14-e2e-walk.md).

### 0.1 Execution policy — cursor-first

**cursor-agent is the execution engine. Claude Code orchestrates, adjudicates and merges.** Cursor's
budget is the abundant one; Claude Code's is the scarce one, so every piece of work that can be
written as a brief goes to cursor. **[docs/cursor-playbook.md](../cursor-playbook.md) is the operational
how-to** — brief template, model routing across the 208 available ids, worktree hygiene, and the
traps already paid for.

The two things that make this work rather than just shift cost:

1. **Review moves into cursor too, on a different model family.** Build with `composer-2.5`, then
   refute with `gpt-5.3-codex-xhigh` or `cursor-grok-4.6-xhigh` under `--mode plan` (read-only). A
   same-family reviewer shares the builder's blind spots. Claude Code then reads only the refutation
   and the diff-stat.
2. **Claude Code verifies by *running*, not by reading.** Gates and the calibration hash are shell
   commands and cost almost nothing; a byte-identical `55902f0174e3…` is stronger evidence of
   verdict-neutrality than any amount of diff-reading.

**The evidence this is calibrated correctly, and its limit:** B2 was built by `composer-2.5` and was
good — and it still shipped a hole that only reading caught (it proved its inputs existed and its
counts were zero, but never that the counter could see an assertion at all). That is exactly what the
cross-model refuter in step 1 is for. Dropping the review entirely is the one way this policy fails.

**Caveat carried forward:** the routing table is *priors, not measurements* — nobody has A/B'd it on
this repo. That is docs/next-session.md's Ticket 0, and it is now load-bearing rather than optional.

Three defects found; two are now fixed, one deliberately still open. ~~`MODEL_PROVENANCE` is a
hardcoded `'model:cursor-agent'` that `scm-adapter` reads to decide auto-merge (wrong the moment
Bedrock lands)~~, **fixed 2026-08-15** on `work/D1-provenance`: the stamp now follows the resolved
provider, and `createFallbackFixer`'s own hardcoded secondary label (a second instance of the same
defect class, found in the same round) is gone too, since `names.secondary` has no default and a
caller that omits it is refused at construction. `FIX-REFUSED` conflates "no bounded pattern covers
this" with "the binary is not installed", and its stock advice is actively wrong in the second case:
**still open**. `eval/fix-agent/phase5-fallback.mjs` overwrites its own recorded baseline, so a moved
number there is undetectable: **still open**.

---

## 1. Verdict — where the product actually is

**The oracle is trustworthy and the product is unproven, and those are two different sentences.**

Measured: 1536 tests, five gates green from a clean install, calibration byte-identical at hash
`55902f01…` across two runs with **0/106 false-PASS** (docs/next-session.md:10-13). Measured: on live Apex the
bot went **3/3 PR-READY** on three *historical* tickets, two of them model-authored and **byte-identical
to the human fix that actually shipped** (docs/history/handoffs/2026-08-13-handoff.md:241-251). The machinery works.

Also measured, and this is the part the docs bury: on **open** work the bot is 0-for-everything. Rung B
was re-run on 2026-08-14 with the gate-parity fix in place and came back **0 of 5 PR-READY again**
(`.worktrees/live-apex/SESSION-REPORT.md:1`). The breakdown is the finding: **4 of 5 are
`abstain:no-key` at step 1** — the catalogue cannot state the defect — and the fifth,
`APEXSEARCH-2`, reproduced correctly at G7 (3.91:1) and then failed at step 9 because the model's patch,
correctly confined to the frozen write scope, did not move the served computed colour
(`SESSION-REPORT.md:23-25`). Separately, `work/jira-tiers` pulled **9 real open unblocked DMSMVR
tickets** and classified **4 of 9** (`.worktrees/jira-tiers/SESSION-REPORT.md:12`).

**The gap between "the oracle is trustworthy" and "the bot fixes tickets" is not a gate gap.** Gate
composition was the one finding three independent expert analyses converged on
(`.worktrees/plans/plans/README.md:24-26`); it was fixed and merged; the number did not move. That is the
single most informative negative result in the repo, and it invalidates the reflex to keep hardening the
verifier. What is measured to bind instead, in order: **catalogue vocabulary** (4/5 rung-B refusals,
1/9 jira-tiers refusals), **ticket prose quality** (4/9 `too-vague`), **fix efficacy inside a bounded
write scope** (1/5), and underneath all of them **the addressable backlog itself** — 20 of 24 DMSMVR
tickets (83%) are Mosaic work (docs/backlog-triage.md:30) and `work/jira-tiers` found the unblocked pool
"dominated by short QA / `AI_Assisted_QE` verification tickets" (:20).

**Assumed, not measured, and worth naming:** that a human would accept a bot PR. `eval/at-review/` does
not exist; docs/plans/capabilities-plan.md:140 records "zero recorded observations" from the review channel; no
bot-authored patch has ever been through a completed human review. **Precision-at-merge has a
denominator of zero.** Every acceptance-rate target in docs/roadmap.md Phase 6 (≥50 PRs at ≥98%) is currently
being planned against a statistic with no first observation.

Two things this verdict does *not* say. It does not say the 0/5 is a fair sample — five defects
self-hunted from one widget on one page is not the backlog. And it does not say the refusals were wrong:
all five were honest, and the classifier scored 5/5 against expert triage including one unprompted
refusal of a trap (docs/history/handoffs/2026-08-13-handoff.md:282-284). **The bot is safe. It is not yet useful.**

---

## 2. The critical path to the first real merged fix

Seven steps. Everything in §3 is subordinate to this.

| # | Step | Who | Blocking today | Instrument |
|---|---|---|---|---|
| **0** | **Fresh `APEX_STATE`** | **human only** | `eval/phase5/capture-session.mjs:29` launches `headless:false` and polls the URL for up to 8 min while a person authenticates; it types nothing. There is **no TTL and no refresh path** — the only automated guard is `assertLandedOnRequestedOrigin` (`substrate/landed.ts:98`), which fires *after* a run starts and by its own stated limit cannot see a same-origin login page. D15 is what happens without it | `eval/phase5/capture-session.mjs` |
| ~~**1**~~ | ~~Re-measure the funnel on generation-3~~ | — | **DONE 2026-08-14 — 4/9 → 6/9, k=5** | [docs/history/sessions/2026-08-14-m1-funnel-remeasure.md](./sessions/2026-08-14-m1-funnel-remeasure.md) |
| **2** | **Pick one ticket on evidence, not ambition** | agent | Nothing | §2.1 below |
| **3** | **Run it live, with a human-supplied selector** | agent + step 0 | `APEX_STATE`; Apex running | `eval/phase5/live-ticket.mjs` |
| **3.5** | **🛑 STOP — walk the whole chain, Jira → PR, once, by hand** | **human + agent** | **Never been done. Six of the twenty steps have no command behind them** | §2.3 — the E2E gate |
| **4** | **Hand a human a reviewable diff and record the verdict** | **human** | The review-ledger instrument does not exist | build `eval/review-ledger/` (M3) |
| **5** | **Decide sv-mosaic** | **human** | The repo has never been checked out (docs/roadmap.md:388) | — |

### 2.1 Which ticket, and why not the obvious one

Four of the nine open tickets compiled. They are not equally good first bets:

| Ticket | Key | Verdict | Evidence |
|---|---|---|---|
| **DMSMVR-4994** skip link moves focus into main | `pattern:bypass-block-skip-link` | **FIRST CHOICE** | Same key as DMSMVR-4196, the only key with a **live-Apex PR-READY at 27.1 s** via `codemod:insert-skip-link` (docs/history/handoffs/2026-08-13-handoff.md:245). Deterministic path, no model, shortest review |
| **DMSMVR-5098** header actions missing names | `act:97a4e1` | **SECOND** | `97a4e1` is one of the 15 rules clean in **both** directions (docs/calibration.md:258-262); same class as 4569, whose model fix was byte-identical to the human's (docs/history/handoffs/2026-08-13-handoff.md:247-248) |
| DMSMVR-5187 arrow traversal | `pattern:composite-arrow-traversal` | **not first** | Hard tier, 95.7 s to classify, and 3 of the 7 `pattern:` keys **would have FAILED a correct widget** in the rung-B hunt (docs/history/handoffs/2026-08-13-handoff.md:302-304) |
| DMSMVR-4577 global contrast | `act:afw4f7` | **actively avoid** | `afw4f7` confirms a fix on **1 of 9** cases and produces 4 of the 11 false-FAILs (docs/calibration.md:268-270); it is the rule that just failed on APEXSEARCH-2; and docs/backlog-triage.md:95 already ruled it not Tier A — no specific target, app-wide blast radius |

**Do not gate the first fix on autonomous resolution.** `eval/resolve-live/run.mjs --resolve-live`
measured **1 of 14 slots resolved = 7.1%**, and **0 of 2** on name-absence keys
(docs/history/sessions/2026-08-14-i2-resolve.md:49-59). A human supplying a selector is legitimate — the tickets themselves
often name the file (docs/backlog-triage.md:52-53). Name-free resolution is a Milestone-4 item, not a
Milestone-2 blocker.

### 2.3 🛑 The E2E gate — walk the whole chain once, Jira to PR

**Stop here. Do not start M4, M5, or anything in §3 until this passes.**

Every number this repo owns is measured on a *segment*: calibration on the oracle, phase2/phase5 on
the loop, jira-tiers on classification, live-Apex on reproduction. **Nobody has ever run the chain
end to end** — from a ticket pulled out of live Jira to a pull request a human can open in a browser.
A product assembled from separately-green segments and never run whole is a product whose seams are
untested, and the seams are where this one is weakest: of the 20 steps
[docs/plans/ux-plan.md](../plans/ux-plan.md) §1 counts, **six have no command behind them**.

#### The chain, and what is actually missing at each link

| # | Link | State today | What the gate must establish |
|---|---|---|---|
| 1 | **Pull the ticket from live Jira** | `HttpJiraTransport` exists and **has never been pointed at a live Jira**. `wcag jira-pull` reads a *fixtures directory* | One real ticket, fetched over HTTP with a real credential, read-only |
| 2 | **Classify → key + params** | Works. 6/9 at k=5 | The key it returns for a *freshly pulled* ticket matches the frozen-file result |
| 3 | **Prose params → CSS selector** | **No command performs this.** Autonomous resolution measured **1 of 14 slots = 7.1%** | A human supplies it. **That is allowed** — but the gate records that a human was required, so the cost is visible |
| 4 | **Author `run-input.json`** | **Hand-written. No generator.** `jira-pull` emits only the `ticket` fragment | Either a command that emits it, or an explicit decision that a human writes it — recorded either way |
| 5 | **Reproduce the defect on live Apex** | Works — this is the one link with a green measurement | Baseline **FAIL**, on the real app, not a fixture |
| 6 | **Produce a patch** | Works for codemod keys; model keys are the weaker half | A diff inside `intendedScope` |
| 7 | **Verify: patched → PASS, vacuity-guarded, G5 clean** | Works | No false PASS |
| 8 | **Author the PR-wrapper JSON** | **Hand-written. No generator.** Second of the three | As link 4 |
| 9 | **Open the PR** | `prepare-pr --publish` does `git push` + `gh pr create --draft`. Correct by construction — never non-draft, never default | **A real draft PR URL a human can open** |
| 10 | **Record the human verdict** | **Nothing records it.** This is M3's denominator-of-zero | A row in the ledger, accept *or* reject |
| 11 | **Restore Apex, delete the credential** | Protocol proven in `.worktrees/live-apex/SESSION-REPORT.md:27-50` | `git status --porcelain` and `git rev-parse HEAD` byte-identical to baseline; credential gone |

#### Which lane each link runs in

Per §0.1. Most of the missing plumbing is ordinary building work and belongs in cursor.

| Link | Lane | Model |
|---|---|---|
| 1 — point `HttpJiraTransport` at live Jira | **cursor** build + refute | `claude-sonnet-5-thinking-high` (a live credential path — an admitted gap here is dangerous), refuted by `gpt-5.3-codex-xhigh` |
| 3 — selector | **human** supplies it | — |
| 4, 8 — generators for the two hand-authored JSONs | **cursor**, cheap | `composer-2.5`; the shape is fully determined by existing types |
| 9 — open the PR | already built (`prepare-pr --publish`) | — |
| 10 — the review ledger (M3's ⚒) | **cursor** build, **Claude** adjudicates the schema | `claude-sonnet-5-thinking-high` |
| 0, 10-verdict, 11 | **human** | — |
| **The walk itself** | **Claude Code + human, together** | Not delegable: the deliverable is a judgment about what the chain costs |

The walk is the exception to cursor-first, and deliberately so — it is one session, its output is a
written judgment, and its whole value is that a person saw every link with their own eyes.

#### Exit criteria

| Criterion | Instrument |
|---|---|
| **One draft PR URL exists**, opened by the tool, for a ticket that came out of live Jira | `gh pr view <url>` |
| **A written step-by-step log of the walk**, naming for each of the 11 links: what ran, what a human did by hand, and how long it took | ⚒ `docs/history/sessions/2026-08-14-e2e-walk.md` |
| **A count of manual interventions**, stated as a number | the same report |
| Apex tree byte-identical to baseline; credential deleted | `git status --porcelain`, `git rev-parse HEAD` |
| Every standing gate still at its recorded value afterwards | `pnpm test` · `calibrate-full.mjs` · phase2 · phase4 · phase5 |

#### What counts as passing

**A PR opened after six manual interventions passes this gate.** The point is not automation — it is
to find out what the chain actually is. The manual-intervention count is the *output*, not a failure
condition.

**What fails it:** a link that cannot be walked at all, and a walk that gets a PR open by doing
something the next run could not repeat. If a link is impassable, that is the finding and it becomes
the next ticket. **Do not skip a link and declare the chain walked** — a chain measured with a
segment omitted is exactly the evidence class this repo has been burned by, and the same mistake as
grading coverage over a corpus that excludes the pattern keys.

#### Why this is a stop and not a milestone

Because its likely outcome is a **re-plan**. If the walk shows the binding cost is six hand-authored
artefacts and a selector no command can produce, then M4's coverage work is optimising a funnel whose
real bottleneck is elsewhere — and that is worth knowing before spending a week on `act:de46e4`. The
E2E walk is the cheapest experiment on this roadmap that can invalidate the rest of it.

### 2.3.1 What the walk returned — and the re-plan it forces

Walked 2026-08-14. Apex tree byte-identical afterwards (`101241be9`, porcelain 0); credential deleted.

| Link | Result |
|---|---|
| 0 `APEX_STATE` | **PASS** — 1 human action, under 2 minutes. The 8-minute poll is generous, not binding |
| 1 live Jira pull | **PASS** — `HttpJiraTransport` fetched DMSMVR-4994 in 8.1 s, read-only. **No new credential and no new integration were needed**; the class was already correct and had simply never been called. 1 manual intervention: `wcag jira-pull` is fixtures-only (`pull-cli.ts:90`), so a 25-line driver was hand-written |
| 2 classify | **PASS on the key** across a frozen→live re-pull, on two tickets. **Params drift** on byte-identical input (`"header actions"` → `"the header actions on module summary pages"`) — harmless while link 3 is human, load-bearing the moment it is automated |
| 3 selector | **PASS, and it needed no human** — the roadmap budgeted one. Resolved by reading the live DOM. Do **not** generalise: this was one favourable case (Apex-authored `data-testid`s), resolved by scratch probes, not by a command. `eval/resolve-live`'s 7.1% stands |
| 5 reproduce | **Two results.** DMSMVR-5098 **PASSES** — 64 buttons across 4 module summary pages, 0 unnamed. DMSMVR-5139 **FAILS** — 2 of 4 header actions render a tooltip on hover and nothing on keyboard focus |
| 6 patch | **BLOCKED — the fix is in sv-mosaic** |

**The three assumptions this invalidates.**

1. **Link 1 was not a risk.** It was budgeted as a cursor build job carrying "an admitted gap here is
   dangerous." The dangerous part did not exist.
2. **Link 3 was not a human step.** At least not always.
3. **The blocking cause is none of the 14 measured refusal causes.** Catalogue vocabulary, ticket
   prose, and resolution all worked. §3's opening test — "nothing in workstreams A, B or C appears in
   the measured refusal causes" — is still true and is now *insufficient*, because the thing that
   actually stopped the chain does not appear there either.

**Root cause, confirmed against the exact running version (sv-mosaic 46.1.0) and against its
`develop` HEAD:** `useTooltip`'s `anchorProps` binds `onMouseEnter`/`onMouseLeave` and **no
`onFocus`/`onBlur`**; separately `Button.tsx`'s `ButtonWithState` consumes `anchorProps` as `ref` plus
the two mouse handlers and **never applies the `aria-describedby` the hook computes** — which is why
the live buttons measure `aria-describedby=null` rather than a dangling id.

**`GET /repos/simpleviewinc/sv-mosaic` returns 200** with the credential already on this machine.
docs/roadmap.md:388's "the repo has never been checked out" was never an access denial — it was never
attempted. It was cloned read-only during the walk; the defect is live on `develop`, tests are vitest
+ `@testing-library/react`, and `Tooltip.test.tsx` holds one mouse-over case a focus case sits beside.

**Two links the 11-link chain does not model.** The authorising ticket is `DMSMVR-*`; sv-mosaic
branches are `MOS-*`. A fix therefore needs a ticket in a **different Jira project** — and creating it
is a Jira **write** the read-only transport deliberately does not do.

**An existing MOS ticket covers half of it, and its fix does not reach Apex.** MOS-1917 ("Tooltip
Popper unmounts when closed, leaving dangling aria-describedby references") prescribes `keepMounted`.
With `Button` never setting `aria-describedby`, that gives Apex's header actions nothing to point at.
No open MOS ticket names the missing `onFocus`/`onBlur`.

#### The second finding: a yield constraint, not a capability one

All three candidate tickets were verify-only ("Verify that…"), and **two verified as PASS** —
DMSMVR-5098 outright, and DMSMVR-4994's area was fixed in June by the shipped DMSMVR-4196 fix, which
§2.1 did not know when it named 4994 FIRST CHOICE. A verify ticket yields a PR only when the
verification fails. `work/jira-tiers` recorded this pool shape as a *classification* observation; it
is really a **yield** bound, and it caps M2's achievable rate independently of anything the bot does.

#### The re-plan

1. **The next ticket is a `MOS-*` fix in sv-mosaic, not a capability ticket.** Its acceptance fixture
   already exists — `packages/a11y-verify/test/fixtures/focus-description.html#hover-only-actions`,
   which the gate FAILs today.
2. **Demote everything in §3 below sv-mosaic access.** Not because those items are wrong, but because
   none of them is what stopped the chain, and one `git clone` is.
3. **Decide the backlog question deliberately.** If the addressable pool is mostly verification
   requests over already-correct behaviour, the bot's yield is bounded by the backlog's shape. Better
   to settle that now than to discover it at M2.
4. **Ticket 0 (routing calibration) drops from load-bearing to ordinary.** It prices *how* work gets
   built; the walk showed the constraint is *what can be built at all*.

### 2.2 What unblocks each blocker

- **`APEX_STATE`**: a person, five minutes, `OUT=… node eval/phase5/capture-session.mjs`. Delete it after.
  Nothing else on this roadmap should be scheduled ahead of a session in which a human is available.
- **The review verdict**: the instrument (M3). A rejection counts as a success for M3 — a recorded
  rejection is worth more than a fifth green gate.
- **sv-mosaic**: 83% of DMSMVR tickets say the remediation belongs there (docs/backlog-triage.md:30-37). Until
  it is checked out, the addressable Apex backlog is the QA-verification residue `work/jira-tiers`
  measured. This is the largest single lever on the roadmap and it is a human/access decision, not
  engineering.

---

## 3. Workstream sequencing — keep / defer / kill

The measured funnel decides this. **Nothing in workstreams A, B or C appears in any of the 14 measured
refusal causes** (5 rung-B + 9 jira-tiers). That is the test each item below has to pass.

> **Amended 2026-08-14 after the E2E walk (§2.3.1).** That test is still true and is no longer
> sufficient: the thing that actually stopped the chain — **repository access to sv-mosaic** — does
> not appear in the 14 causes either. **Every call below now sits under a `MOS-*` fix in sv-mosaic**,
> which is the only work with a live, reproduced, root-caused defect behind it. Nothing in this
> section is re-scored; it is all deferred one rank. Re-read this section after the first merged fix,
> when there is finally a denominator to sequence against.

### A — cross-browser

| # | Call | Reason (evidence) |
|---|---|---|
| **A0** | **KEEP — ship it** (in flight) | A live wrong verdict, and the live session's correction makes it worse than docs/plans/capabilities-plan.md:52 records: it fires for **any scope containing the document's last tab stop**, which is the shape a component harness always produces, so it is the common case, not an edge case. The recorded "all four cells" claim is wrong — Firefox was correct in 3 of 4. The mechanism sentence is also wrong: the `keydown` **is** delivered and not `defaultPrevented`; Firefox's focus manager declines to move. Fix the abstention on *focus did not move*, not on *key not delivered* |
| **A7** | **KEEP — 1 hour, ADR only** | "Does Safari mean Playwright WebKit or real Safari" sizes all of A and half of B (docs/plans/capabilities-plan.md:321). Cheap to decide, expensive to discover mid-build |
| **A9** | **KEEP — folded into A0** | Stale `56 of 395` still live in `substrate/playwright.ts:11` and `cdp-ax-tree.ts:39` (should be 78). A wrong number in an abstention message a triager reads |
| A1–A6, A8 | **DEFER behind M3** | Real, well-specified, and answering a question nothing has asked. The measured cost of the CDP gap is 46 of 296 assertions losing their *confirm* direction off Chromium (docs/plans/capabilities-plan.md:97) — but Gate 0 emits `aria-at` **zero** times (docs/plans/capabilities-plan.md:20), so on the product path that 46 is currently 0 |
| **A10** | **KILL as scoped** | An in-page recomputation beside the browser's AX tree is structurally the `ARIA_ROLES` defect — a second source of truth that disagreed with axe on 46 roles, every disagreement in the deleting direction (CLAUDE.md:177-183). docs/plans/capabilities-plan.md:120 already says the honest outcome is "declared undecidable once up front". Take that outcome; skip the L-sized measurement |

### B — real assistive technology

| # | Call | Reason (evidence) |
|---|---|---|
| **B2** | **KEEP — cheap honesty fix** | Gate 0 emits `announcement`/`aria-at` exactly **0** times, so G3 and G4 are unreachable from the product path and calibration cannot see them (docs/plans/capabilities-plan.md:20-25, docs/calibration.md:320). Pin 0/0 so a change is a finding. Hours, not days |
| **B1** | **KEEP, but re-scope before running** | Its premise is shaky: it says "the 10 accepted fixes", but "accepted" means *the gates reached PR-READY*, and only **7 of 10** did. `decisions/0003:98` argues from "the 10/10 PR-READY result", which is the fallback harness, not `eval/phase5`'s 7/3/0. Fix the denominator, keep the ≥2 known-bad controls, then run it — a falsifier with a stated N of 10 that is really 7 cannot close a workstream |
| **B8** | **DEFER** | Licence-free and flake-free, and may satisfy the need outright (PLAN §3 already answered "consume as data") — but no measured demand exists yet |
| **B7** | **KILL for this cycle** | $1,003/yr plus an **undocumented** vendor API that "can vanish in a point release" (docs/plans/capabilities-plan.md:186-189), bought to strengthen an evidence channel that has **zero recorded observations** and feeds a product with zero merged fixes. Revisit after M5 |
| B3, B4, B5, B6, B6a, B9 | **DEFER behind M5** | The entire real-AT-only surface is **17 of 539 assertions**, all one statement — a mode switch — which docs/plans/capabilities-plan.md:133 notes "there is no patch that fixes". The honest value is confidence, not coverage, and confidence is not the binding constraint |
| **B10, B11** | **KILL** | B10 is explicitly declined by ADR 0004 and needs an amendment plus a Windows box no session has ever booted. B11 (build CI) is a real want but it is infrastructure for a product with a zero denominator — and `workers: 1`, `headless: false` means the AT lane cannot use it anyway (docs/plans/capabilities-plan.md:204) |

### C — geometry and layout

| # | Call | Reason (evidence) |
|---|---|---|
| **C1 + C2** | **KEEP — the only coverage work with corpus grading** | 3.1.2 and 1.4.12 have 33 and 53 corpus cases; the three criteria actually requested have **0** (docs/plans/capabilities-plan.md:230-234). Also closes two live traps: `off6ek` would ship 4 false-PASSes, `78fd32` fails open in proportion to severity. **But the 9/9 and 8/8 figures are predictions, not measurements** (docs/plans/capabilities-plan.md:330-332) — they were computed by running axe directly, not by compiling a Gate 0 spec |
| **C3a** | **KEEP — promote to a safety ticket** | Widening the `VERIFIER_VERSION` hash to cover gate **behaviour** and not just composition. Today extending a gate in place changes what the oracle decides without moving the version. That is a hole in the repo's central determinism claim and it is independent of 1.4.11 |
| **C3b** | **DEFER** | 1.4.11 adds **0** corpus cases, so calibration would hold at 0 false-PASS *without having tested it*. Its safety would rest entirely on author-written fixtures — the weaker evidence class this repo has been burned by twice (CLAUDE.md:153-159, 186). And **no adopter markup has been examined** for the two named false-FAIL risks (docs/plans/capabilities-plan.md:349-351). Do that examination first; it is a day |
| **C4** | **DEFER** | Sound (5 corpus failures grade it) but not on the critical path |
| **C5** | **stays deferred** | AAA vs `z.enum(['A','AA'])`, axe rule disabled, zero corpus |
| **1.4.10 reflow** | **stays declined** | "The gate is most confident exactly when it is most wrong" (docs/plans/capabilities-plan.md:283). Nothing has changed |

### Learning (L0–L3, S0/S1) — freeze the stack, extract one ticket

**FREEZE L0–L3 and S0/S1 behind M3.** docs/learning.md:254-265 requires every learning claim to be a measured
delta against a ledger-off baseline. There is nothing to learn from: the ledger's positive exemplars are
oracle-verified outcomes, and the count of oracle-verified outcomes on *open* tickets is zero. Learning is
a scaling technology, and there is not yet one unit to scale. `learn/L2-replay` alone is 77 files and
+7310 lines against a denominator of 0.

**One exception, and it should be pulled out of the stack and treated as safety work:**
`learn/FP-abstain`. It answers a *measured live finding* — 3 of the 7 `pattern:` keys would have FAILED a
correct widget, plus one genuine axe false positive observed (docs/history/handoffs/2026-08-13-handoff.md:302-304). That is a false-FAIL
source sitting directly on the path to the first merged fix: a bot that "repairs" correct markup is the
worst output it can produce. Rebase it (it collides with the merged tooltip key — see §4) and land it.

---

## 4. The unmerged-branch decision

**Carrying 10 branches is itself a risk, and it has already started costing.** All 10 have live worktrees;
the six `learn/*` are **50 commits behind** `main` and introduce two packages (`packages/ledger`,
`packages/skills`) that do not exist on `main`. The catalogue has already diverged in two incompatible
directions — `main` asserts 34 keys / 8 patterns (`packages/inference/test/catalogue.test.ts:24,91`) while
`learn/FP-abstain` asserts 38 / 7 — so the merge is now semantic, not textual. Worse, **the two branches
holding this product's most important measurements are off `main`**: docs/next-session.md cites a 0/5 that
cannot be reproduced from a clean checkout, because both the rung-B harness (`eval/rung-b/run.mjs`) and
the 9-ticket funnel data live only on branches.

Six of the ten collapse: `L0 ⊂ L1 ⊂ {L2, FP-abstain}` and `S0 ⊂ {S1, L1}`. Only three tips carry unique
work.

| Branch | Call | Reason |
|---|---|---|
| `work/live-apex-rungb` | **MERGE NOW** | 1 file of overlap (`pnpm-lock.yaml`). The only uncontaminated live capability measurement this project has, and the source of its own headline. Merge the results *and* the harness — M1 needs to re-run it |
| `work/jira-tiers` | **MERGE NOW** | **0 files of overlap.** The only measurement of the real open funnel (4/9) and the input to M1. Its "unblocked pool is QA tickets" finding is the most important product fact in the repo |
| `docs/expert-plans` | **MERGE NOW (docs only)** | 0 files of overlap, 5124 lines, pure docs. It is the provenance for four already-merged fixes and it records one **falsification** (`EM-DIFFICULTY-MECHANISM.md`). Losing a falsification guarantees someone rebuilds it |
| `work/D1-refusal-falsifier` | **MERGE** (after resolving the `SESSION-REPORT.md` modify/delete) | A negative result worth keeping: only 1 of 10 tickets emits a typed `RefusalKind`, and 5071/4584 emit none despite being model-solved. Without it, `RefusalKind`-as-difficulty gets re-proposed |
| `learn/FP-abstain` | **REBASE AND MERGE — priority** | The one learning branch answering a measured live defect. Reconcile the catalogue to 39 keys / 8 patterns against `main`'s tooltip key. Budget a session; it is the most expensive merge here |
| `learn/L2-replay` | **REBASE AND REVISIT after M3** | Tip of the ledger stack. Real work, zero denominator to learn from |
| `learn/S1-skills` | **REBASE AND REVISIT after M3** | Same. Note its focus-return skill overlaps `fix/focus-return-gap`, already on `main`. **Its worktree has an uncommitted `SESSION-REPORT.md`** — commit or discard before touching it |
| `learn/L0-ledger` | **ABANDON — delete branch + worktree** | Fully contained in L1/L2/FP-abstain |
| `learn/L1-recall` | **ABANDON — delete branch + worktree** | Fully contained in L2/FP-abstain |
| `learn/S0-skills` | **ABANDON — delete branch + worktree** | Fully contained in S1-skills |

**Housekeeping with a deadline:** 14 already-merged branches and their worktrees are safe to delete
today. `.worktrees/I1-variance` holds uncommitted `eval/variance/` work on an already-merged branch —
the only other loss risk on disk.

---

## 5. Milestones and exit criteria

Every criterion is a number produced by a named instrument. Where the instrument does not exist,
**building it is part of the milestone** and is marked ⚒.

### ~~M1~~ — DONE 2026-08-14. Funnel 4/9 → **6/9**, both mechanisms confirmed at k=5.

| Exit criterion | Result |
|---|---|
| Compiled ≥ **6 of 9** | ✅ **6/9** at the modal answer (baseline 4/9) |
| The two named blockers move | ✅ DMSMVR-5139 `abstain:no-key` → `pattern:keyboard-focus-exposes-tooltip` (**5/5**); DMSMVR-4996 `abstain:too-vague` → `pattern:generic-wrapper-has-no-aria-label` (**5/5**) |
| All standing gates unmoved | ✅ 1635 tests · phase4 38/38 · phase2 7/2/1 · phase5 7/3/0 · calibration hash `55902f01…` byte-identical |
| `NO-KEY` ≤ 3 of 5 on rung B | ❌ **not run** — needs `work/live-apex-rungb`, still unmerged |

**A methodological result worth carrying forward:** the first batch returned 5/9, and only k=5
distinguished that from the true 6/9 — one ticket abstained once and never again in 8 further
observations. **No funnel number in this repo should be quoted without a stated k.** Conversely,
docs/plans/phase3.md:219's prediction that model variance would *dominate* the between-arm gap was **not**
supported: 20/20 runs returned the modal answer on a pinned build.

Remaining M1 work: the rung-B half, which is gated on merging `work/live-apex-rungb` (§4).

### M2.5 — 🛑 THE E2E GATE. One ticket, live Jira to a real draft PR. See §2.3.

| Exit criterion | Instrument |
|---|---|
| A draft PR URL, opened by the tool, for a ticket pulled from live Jira | `gh pr view <url>` |
| A written walk-log naming all 11 links: what ran, what was manual, how long | ⚒ `docs/history/sessions/2026-08-14-e2e-walk.md` |
| Manual interventions stated **as a number** | the same report |
| Apex tree byte-identical to baseline; credential deleted | `git status --porcelain`, `git rev-parse HEAD` |

**Nothing in M4 or M5 starts until this passes.** A PR opened after six manual interventions *passes*
— the intervention count is the output, not the failure condition. What fails it is a link that
cannot be walked, or a walk that omits one and calls the chain complete.

### M2 — One bot patch on an OPEN ticket reaches PR-READY against live Apex.

| Exit criterion | Instrument |
|---|---|
| PR-READY = **1** on ≥1 of {DMSMVR-4994, DMSMVR-5098}; false-PASS = **0** | `eval/phase5/live-ticket.mjs` with human-supplied selector |
| Apex `git status --porcelain` and `git rev-parse HEAD` **byte-identical** to the pre-run baseline | the restoration protocol proven in `.worktrees/live-apex/SESSION-REPORT.md:27-50` |
| Credential deleted, confirmed in the report | — |

### M3 — The first human review verdict. This is the denominator.

| Exit criterion | Instrument |
|---|---|
| `eval/review-ledger/` contains ≥ **1** row: `{ticket, compileKey, provenance, reviewerVerdict, reworkCount, testHookVerdict}` | ⚒ **does not exist — build it** |
| The row's `testHookVerdict` is filled, not `NOT CHECKED` | `findTestReferences` declines model patches (docs/history/handoffs/2026-08-13-handoff.md:213-217), and **5 of 10** historical fixes needed a lockstep test-selector update — so the reviewer must cover it explicitly |
| Verdict recorded **either way** | A rejection passes this milestone. A missing row does not |

### M4 — Coverage and false-FAIL where the funnel actually leaks.

| Exit criterion | Instrument | Baseline |
|---|---|---|
| Calibration coverage ≥ **32%** with false-PASS still **0/106** and false-FAIL ≤ **8.9%**, two runs byte-identical | `calibrate-full.mjs` (C1 + C2) | 28.1% / 0 / 8.9% |
| ≥ **3 of 7** `pattern:` keys graded in **both** directions, with the 3 rung-B false-FAIL widgets as fixtures; the pattern-set false-FAIL is a **number, not blank** | ⚒ **does not exist — build it.** Verified directly: `calibrate-full.mjs:30` is `testcases.filter((tc) => hasTemplate(tc.ruleId))` over the ACT corpus, so the 7 `pattern:` keys — which carry **8 of the 10** real tickets — are structurally outside the headline | no measurement exists |
| Compiled rate ≥ **50%** on a **20-ticket** real-open set | extend `work/jira-tiers`' harness | 4/9 (and 9 is not a rate — PHASE3 §8) |

### M5 — Repeatability, and the sv-mosaic decision.

| Exit criterion | Instrument |
|---|---|
| ≥ **3** accepted rows across ≥ **2** distinct compile keys, **0** reverts | `eval/review-ledger/` |
| Live resolution rate ≥ **30%** (from 7.1%) *or* a written decision that selectors stay caller-supplied | `eval/resolve-live/run.mjs --resolve-live` |
| sv-mosaic checked out and ≥1 ticket run against it — **or** an ADR declining it with the 83% number stated | — |

---

## 6. Risks that would invalidate this plan, ranked

| # | Risk | The observation that confirms it |
|---|---|---|
| **1** | **The addressable open backlog is effectively empty.** 83% Mosaic-blocked; the unblocked residue is QA verification tickets | A fresh read-only pull of open unblocked `Apex-Accessibility` returns **< 5** tickets naming an observable defect. Then M2's ticket menu is exhausted and sv-mosaic stops being optional |
| **2** | **A patch can be well-formed, in-scope, and still not move the measurement.** APEXSEARCH-2's override lost to `Link`'s `StyledA` | A second `FIX-DID-NOT-VERIFY` where the patch parsed, applied, and stayed in scope. Two occurrences make this a structural limit of bounded write scopes in a themed component system, not a transform bug |
| **3** | **The 7 `pattern:` keys are uncalibrated and over-fire.** 3 of 7 would have failed a correct widget; calibration structurally cannot see them | The first real PR is rejected for "fixing" something that was not broken. This is the failure that costs the most trust per occurrence, and the headline 0/106 would stay green through it |
| **4** | **Nobody reviews.** The whole plan routes through one human act | M3's denominator is still 0 at the end of the next cycle. Mitigation: make M3 a scheduling constraint, not a hope |
| **5** | **Branch reconciliation exceeds its value.** Two divergent catalogues, 50 commits, 2 new packages | `learn/FP-abstain`'s rebase does not land in one session. Then abandon it and re-derive the `tooling-fp` family from the three recorded rung-B cases — the *finding* is cheap to keep even if the branch is not |
| **6** | **A0's fix over-corrects.** Abstaining on "Tab moved nothing" is close to abstaining on a real terminal-element trap | After A0, `calibrate-full.mjs` `correctly FAILed` drops below **92**, or an `80af7b` trap fixture abstains. Both are visible in the standing run — check it in the same commit |
| **7** | **The headline safety number does not cover the product path.** Calibration excludes G3, G4 and every `pattern:` key | A false-PASS is found in a `pattern:` key while calibration still reads 0/106. The number would not be wrong; it would be about something else |
| **8** | **Model routing is being reasoned about, not measured.** docs/next-session.md:71-75 says so itself | Ticket 0's A/B, if run, contradicts the priors table. Low impact — deprioritised below M3 precisely because it is a cost question, not a capability one |

---

## 7. What I could not verify

Stated explicitly, because an unverified claim presented as fact is the worst outcome here.

1. **That M1's predicted 6/9 is achievable.** It is an inference: DMSMVR-5139's `no-key` names the exact
   capability `pattern:keyboard-focus-exposes-tooltip` now provides, and DMSMVR-4996's blocker is exactly
   what `probedFromSubstrate` fixed. Neither has been re-run. Both could still refuse for a second reason.
2. **That APEXSEARCH-1 would now classify.** Same inference shape — the tooltip key's own fixture is
   Apex's dangling `aria-describedby` (docs/history/generations/GENERATION-3.md:113-117) — but that key's fix side is **HUMAN**, so
   even if it classifies it converts a `NO-KEY` into a `FIX-REFUSED`. It moves M1's number and cannot
   produce M2's.
3. **That `landmark-unique` (APEXSEARCH-5) or an `aria-current` key (APEXSEARCH-3) is templatable.** Both
   look like ordinary catalogue gaps and axe reports `landmark-unique` on the live page — but I did not
   check whether axe ships it **enabled** (9 rules are disabled by default; CLAUDE.md:212-214) and there
   is no corpus-case count for it.
4. **The current open-backlog shape.** docs/backlog-triage.md is dated 2026-08-11 and queries `labels = wcag`;
   CLAUDE.md:504 says the real label is `Apex-Accessibility` (43/28/15) and that the triage "never found
   it". So the 83%-Mosaic figure is measured over a set the repo itself says is the wrong set. **Re-derive
   before sizing anything on it.**
5. **Whether the four `too-vague` jira-tiers tickets are recoverable.** They may be prose quality, or they
   may be genuine verify-only QA tickets with no defect to fix. That difference decides whether M4's
   50%-of-20 target is reachable at all.
6. **Anything about C1/C2's 9/9 and 8/8.** The plan labels them predictions; I did not run them.
7. **The rung-B tickets' representativeness.** Five defects hunted from one widget on one page. The 0/5 is
   real and the sample is not random. I have treated it as a lower bound on difficulty, not as a rate.
8. **Everything in `.worktrees/plans/plans/`** beyond its own README's verification column. 5124 lines; I
   read the index and one cited line (`EM-PLAN.md:65`, the calibration/pattern-key exclusion). The
   merge-it-as-docs recommendation rests on it being docs-only and 0-file-overlap, both of which I did
   verify.
9. **A0's current state.** It is being fixed in a parallel session as this was written. The two
   corrections in §3 are taken as fact from that session's measurements, not re-derived here.
10. **Any claim about what a reviewer will accept.** There is no data. That is the point of M3.
