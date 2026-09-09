# docs/learning.md — the experience ledger, recall, promotion, and skills

**Status: PLAN ONLY.** Written 2026-08-13, after the adapters and the model fix path merged. Nothing
in this document is built. It exists so the next session can start building without re-deriving the
design — and so the design is constrained by this repo's rules *before* any code invites shortcuts.

The ask, verbatim: *solving problems should make the bot clever — if it solved problem X once, X
recurring should be solved seamlessly.* Extended the same day with a second hypothesis: *hard
classes (focus traps, modals) deserve prepared, researched skills, loaded when such a ticket
arrives* — checked against the measured record and adopted in §4.

The two halves are complements: **skills are what the bot knows before its first ticket; the ledger
is what it learns after.** Skills cold-start exactly the classes where experience has not
accumulated yet, and both graduate into the same deterministic floor (§3d, §4).

---

## 0. The one invariant everything else hangs on

**Verification never learns. Only authoring learns.**

The oracle's worth is that it is memoryless and deterministic: 0 false-PASSes over 106 known-failing
W3C cases, byte-reproducible calibration, `a11y-verify` never talks to a model. A verifier that
adapted to experience could grade its own recall — a wrong memory would then *confirm itself*. So:

- `a11y-verify`, `gate0`, the compiler, and the twelve-step runner's control flow read **nothing**
  from the ledger. Ever. This is the same separation as "`a11y-verify` never talks to a model, and
  the fix agent never emits a verdict" — extended one notch: *and neither of them remembers*.
- Learning attaches only at the two steps that are already model-shaped and already nondeterministic:
  **classification** (prose → key) and **fix authoring** (the cursor provider). A third, model-free
  reuse tier (replay, §3c) goes through the full pipeline like any other candidate patch.
- A recalled fix is a **candidate**, never a conclusion. Baseline must still FAIL fresh, all nine
  gates re-run, vacuity still reverts-and-requires-the-defect-back. Memory says "seen before" —
  it never says "still true". (The corpus rule generalizes: a green run means "no regression on
  what the corpus contains", never "verified". A ledger hit means "worked once", never "works".)

## 1. What "the same problem" means — identity, measured not vibes

Recurrence needs an identity key. Three tiers, strictest first:

| tier | key | reuse |
|---|---|---|
| **exact** | same target repo + same `componentPath` + same rule key | replay the stored patch as a candidate (§3c) |
| **class** | same rule key + same node fingerprint | inject as exemplar into the fix prompt (§3b) |
| **rule** | same rule key only | exemplar of last resort; classification few-shot (§3a) |

**Node fingerprint** = a deterministic structural hash of the failing node from the baseline
evidence: tag, role, relevant attribute *names* (not values), parent landmark kind. Never absolute
URLs or filesystem paths — `specId` already taught this lesson: it hashes `harnessUrl`, so the same
ticket run from a worktree moves all ten specIds. Fingerprints must survive a checkout moving.

No embeddings, no vector store (ARCHITECTURE deliberately excludes one). Retrieval is: filter by
rule key, rank by fingerprint match then recency, cap at k=2. Deterministic, dependency-free,
inspectable in a diff.

## 2. The ledger — what is worth remembering

Append-only JSONL under `ledger/`, one record per completed run, written by a `deps.ledger` writer
injected at the CLI boundary (same pattern as every other dep). **Explicitly configured, never
defaulted on**: `--ledger <dir>` or `WCAG_BOT_LEDGER`; absent means off, and the run's output says
`ledger: off` — six fields have defaulted to the wrong side in this repo; this one will not.

A record is a projection of the run's outcome — nothing the runner didn't already prove:

```jsonc
{
  "ticket": "DMSMVR-5192",
  "ruleKey": "pattern:focus-trap",          // or act:*
  "specHash": "…",                           // invalidates recall when the template changes
  "componentPath": "containers/react/...",   // when known; repo-relative, never absolute
  "fingerprint": "button|role=button|…",
  "outcome": "PR-READY" | "ESCALATED",
  "escalationCause": "FIX-REFUSED" | null,
  "provenance": "model:cursor-agent" | "codemod:insert-skip-link" | "replay:<recordId>",
  "patch": { "files": [...], "summary": "…" },   // the minimal before→after, not whole files
  "gateEvidence": { "baseline": "fail", "fixed": "pass", "vacuity": "pass", "g5": "pass" },
  "attempts": [ ... ],                       // the FixAttempt chain, incl. what FAILED a gate
  "recordedAt": "2026-08-13T…"
}
```

Three deliberate choices:

- **Failures are first-class records.** A patch that died at a gate is an *anti-exemplar* — "this
  shape was tried and the oracle killed it" goes into the fix prompt as a warning. The founding
  example is the reason this whole system exists: DMSMVR-5192's added-a-second-keyboard-handler fix
  that reported success while fixing nothing. Store what failed and why, or the model re-authors it.
- **Refusals are records too.** A recurring ticket the bot escalated before should escalate
  *immediately* with the precedent linked in the Jira comment (the adapter's write-back already
  renders evidence) — after a fresh baseline check only, because the page may have changed.
- **The determinism carve-out, stated rather than smuggled:** ledger records carry a timestamp.
  Every other persisted artifact in this repo is byte-reproducible and a diff is a finding; the
  ledger is the one exception, and it is exempt *because it is append-only and outside the
  verification path* — a ledger diff is always additions, which is expected, which is why it stays
  out of `eval/*/results.json` and calibration entirely. If a ledger entry ever influences a
  verification artifact's bytes, that is a defect.

**Git-tracked or local state?** Open decision (§8). Note before choosing: records embed fragments
of the *target repo's* source. For Apex that is company code in a bot repo — fine locally, a real
question the moment a remote exists.

## 3. Recall — where experience re-enters, and where it may not

### a. Classification few-shot
Retrieve up to 2 prior tickets (same rule tier, PR-READY outcomes only — oracle-verified, not
merely classified) and render them into the `wcag prompt` output as worked examples, including one
**REFUSED** exemplar when the abstain keys have precedent — abstention is enforced behavior and the
exemplars must teach it, not erode it. The catalogue validation is unchanged: exemplars cannot push
an answer outside the 33-key namespace.

### b. Fix-prompt exemplars
For class-tier hits: inject the prior verified minimal diff + the anti-exemplars for the same
fingerprint into the cursor provider's prompt, under the existing `MAX_PROMPT_BYTES` budget
(exemplars are the first thing truncated, never the ticket or the failing assertions). Expected
effect, to be measured not assumed: first-attempt parse-and-pass rate up, retries down, wall-clock
per model ticket down from the ~60–100 s measured today.

### c. Replay — the "seamless" tier
For exact-tier hits (the same defect literally recurring — a regression restoring a fixed bug):
re-apply the stored patch as a candidate **without any model call**, provenance `replay:<recordId>`,
and run steps 8–12 unchanged. Cost: one oracle run (~1 s on fixtures). If the replay fails any gate,
fall through to the normal codemod→model chain as if no memory existed. Replayed patches follow the
same PR rule as model patches: never auto-merge (a recurrence usually means something upstream keeps
reintroducing the defect — a human should see that pattern, and the PR body should name the prior PR).

### d. Promotion — experience becoming the safe floor
The deepest form of "clever": a model fix that keeps recurring is a **codemod candidate**. Ledger
analytics (offline, `wcag ledger promote`, not in the run path): cluster PR-READY model patches by
rule key + patch shape; at ≥3 structurally-equivalent verified fixes, emit a promotion report with
the cluster's evidence and a scaffolded transform + fixture tests **for human review**. Never
auto-added: transforms are measured code behind the 38/38 harness, and a new one enters through the
same review discipline as the existing 17. This is the codemods' own origin story made systematic —
"the subset of fixes that need no model at all" *growing* on evidence.

## 4. Skills — prepared knowledge for the hard tier

The hypothesis, checked before it was adopted: *interactive tickets are categorically harder than
declarative ones, so prepare knowledge ahead of time for those classes.* The repo's own boundary
confirms it —

- The three tickets the codemods refuse are **all** interaction-shaped: `5192` (focus trap), `5071`
  (popup teardown timing), `4584` (dialog focus management). Every label/lang/attribute-class
  ticket is deterministic at ~1 s; these three needed the model at 73–107 s each.
- The founding defect of the project (5192's fix that added a handler beside an existing one and
  reported success while focus still escaped) lived precisely in this tier.
- "**Markup declares; only the browser acts**" — the declarative tier is decidable by inspection,
  the interactive tier only by execution. The felt difficulty gradient *is* the measured one.

**What a skill is:** a curated, versioned knowledge pack for one hard class, loaded
deterministically by rule key (`pattern:*` and the named hard `act:*` keys) into the **fix prompt**
— and optionally into escalation comments, so a human inheriting a refusal gets the distilled
guidance too. **What a skill is not:** input to verification. §0 extends unchanged: the oracle is
skill-blind, so a wrong skill can waste a model attempt but can structurally never produce a false
PASS.

**Anatomy** (one file per skill under `skills/`, human-reviewed like code):

- `appliesTo`: rule keys, optionally fingerprint patterns (§1).
- `sources`: normative first — WAI-ARIA, the APG, HTML-AAM, ARIA-AT — each with a retrieval date.
  Web lore about ARIA is famously wrong; curation quality is the whole value. **ARIA-AT is already
  vendored** (`@wcag-bot/aria-at-data` — how NVDA/JAWS/VoiceOver interact with patterns, pinned to
  a commit): a skill imports from it and never restates it, the same rule the codemods obey with axe.
- `guidance`: the distilled 5–10 things that matter, ≤8 KB — skills enter under the same
  `MAX_PROMPT_BYTES` budget as everything else, truncated before the ticket or assertions ever are.
- `antiPatterns`: known-wrong fixes. Entry #1 is 5192's second-handler. **The ledger feeds this
  list**: anti-exemplars (§2) that recur for a class graduate into the skill's documented
  anti-patterns — experience hardening preparation.
- `atNotes`: real-AT interaction specifics (NVDA browse/focus mode, VoiceOver's `aria-modal`
  handling, JAWS forms mode). This is how real-screen-reader knowledge enters the system **without
  reopening the simulator decision** — decision 3 keeps verification on the Virtual Screen Reader +
  CDP; skills let AT reality inform *authoring* at zero runtime cost. The reviewer's manual
  Safari+VoiceOver pass over accepted fixes is a standing source for this field: every "VO reads
  this oddly" observation lands here with its date, and every real miss VO catches that the
  simulator passed is both a rejection label for the ledger and — if the misses accumulate — the
  measured evidence that would justify reopening decision 3 with data.
- `testableClaims` vs `lore`, labeled: where a claim is checkable ("focus returns to the opener on
  close" is an ARIA-AT assertion the simulator can decide), it gets a fixture calibration like
  everything else in this repo. Where it is not checkable, it is kept — and marked as lore.

**Curation workflow:** research draft (an agent, from the named sources) → human review → fixture
calibration of testable claims → versioned commit. A patch's provenance chain records the skill ids
that were in its prompt, so skill efficacy is measurable per §6 and auditable per PR.

**The trench-coat rule:** when a skill's guidance becomes mechanical — "for shape X always apply
edit Y" — it is a codemod wearing prose. It graduates through §3d's promotion pipeline. Skills, the
ledger, and the transforms share one end-state: the deterministic floor growing on evidence.

**First skills, chosen by the data, not by taste:** dialog/modal focus management (the 5192 + 4584
class), event timing and teardown on interactive controls (5071), live regions and announcements
(no codemod exists; classically hard), composite-widget keyboard patterns (the roving-tabindex
cases the simple transform refuses). Explicitly **not** skills: labels, names, `lang`, viewport —
the codemods own those outright and a skill there is dead weight.

**Seed research exists — checked 2026-08-13.** Two files at the repo root (currently untracked;
move under `skills/research/` and commit them when S0 starts) were produced by the user via
Cursor-side web research and reviewed against this plan:

- `docs/edgecases.md` — a disposition catalogue (AUTO-FIX / DETECT / HUMAN / NO KEY / PAGE / ENGINE
  GAP) mapping WCAG edge cases to this bot's actual keys, gates, transforms and refusal classes,
  plus a ~150-thread Stack Overflow triage. Two immediate uses beyond skills: its "Quick map"
  table is nearly a classification few-shot pack (usable at L1 without any ledger history), and
  its dispositions are the routing half of every hard-tier skill.
- `docs/unique-cases.md` — rare/counter-intuitive cases with per-case "oracle/bot risk" analysis and
  sources: AccName traps (`opacity:0` is not hidden; `aria-labelledby` pierces every hide;
  pseudo-content joins names), CSS hazards (`display:contents` on interactives, table `display`
  rewrites, forced-colors, `content-visibility`), platform-API gaps (Popover ≠ dialog; the
  `inert`-then-restore-focus close-path ordering; native `<dialog showModal()>` may Tab out to
  browser chrome — a distinction G6's trap logic inverted once already), WCAG 2.2 sharp edges
  with their normative exceptions, and §8's ten seed candidates.
- `docs/research/axe-rules.md` — an upstream axe rule dump. **Reading index only, never
  machine data**: axe is imported at runtime, and a committed restatement of it can only drift.

S0 therefore starts from distillation, not from scraping: verify each claim against its normative
source, label testable-vs-lore, structure into `appliesTo`/`antiPatterns`/`atNotes`, build
calibration fixtures for the testable claims, and keep each pack ≤8 KB. The files' own honest
limits (§10 of UNIQUE-CASES) carry over: no live-AT verification behind their claims, and the
time-sensitive ones (forced-colors, Safari table bugs) re-measure before encoding.

**What the research feeds beyond skills — two more routes, so nobody force-fits everything into
prompts:**

1. **A `tooling-fp` abstain family in the catalogue.** UNIQUE-CASES §1 documents *correct* APG
   markup that axe fails (aria-activedescendant scroll regions, framework focus sentinels,
   hover-contaminated scans). Today a G1 violation reads as a real defect; a bot that "repairs"
   correct markup is the worst output it can produce. The classifier needs a way to say "the
   scanner is wrong here", with the FP shapes as evidence — a catalogue/inference design item for
   the build, alongside skills. (The cheap oracle-side hardening it implies — reset pointer
   position before G1 — goes through the normal guarded path: calibration before and after.)
2. **Check-first backlog entries with their specs pre-written.** The 2.4.11 (focus-rect ∩ author
   sticky layers, UA chrome out of scope), 2.5.8 (geometry + five normative exceptions), 2.5.7
   (single-pointer alternative, not keyboard), and 3.3.8 (paste/autofill probes, split-OTP F109)
   write-ups are check specifications for the "remaining rules need bespoke checks first" list —
   verification work, not skill prose. Route them there; a skill must never compensate for a
   check the oracle doesn't have.

**Measurement:** identical discipline to §6 — the hard-tier tickets run with and without skill
injection, same tickets, skill presence the only variable; first-attempt success, attempts, and
wall-clock reported. 5192 / 5071 / 4584 are the standing testbed.

## 5. Poisoning and drift — why a wrong memory cannot become a wrong fix

1. Verification is memoryless (§0) — the primary defense; everything else is belt-and-braces.
2. Only oracle-verified outcomes become positive exemplars; human-merge/reject labels (once the SCM
   loop closes per ARCHITECTURE §6's failure-mode table) upgrade/downgrade them.
3. `specHash` on every record: when a rule's template or the oracle's treatment of it changes, stale
   records demote to rule-tier hints and replay is disabled for them.
4. Provenance makes recall visible end to end — in the step-7 record line, in the PR body, in the
   Jira comment. Nothing recalled is ever silent.
5. The ledger is data, never instructions: rendered exemplars are fenced exactly like ticket prose
   (the `<<<TICKET` idiom), because a past ticket's text is as untrusted as a new one's.

## 6. Measurement — or it didn't happen

The eval set runs with the ledger **off** stay the baseline forever (7/2/1 phase-2, 10/10
phase5-fallback). Learning claims are deltas with the ledger as the only variable:

- first-attempt success rate on model tickets, before vs after exemplars (5192/5071/4584 class);
- model calls and wall-clock per solved ticket (replay tier should take repeat defects to zero calls);
- refusal-rediscovery cost (time from trigger to escalation comment on a repeat refusal);
- promotions: model-fix clusters that became reviewed transforms (count, and their subsequent
  per-rule acceptance — feeding Phase 6's ≥50-PR/≥98% graduation ledger, which this design quietly is).

A/B harness first, features second: build the ledger-on/ledger-off comparison into `eval/` before
wiring recall into prompts, or improvements will be vibes. ("A number that moves is a defect in the
instrument until proven otherwise" — so build the instrument before moving the number.)

## 7. Phases — sized for one session each

| phase | build | exit criterion |
|---|---|---|
| **L0** | ledger writer behind `deps.ledger` + `--ledger`; records for all outcomes incl. escalations; `wcag ledger stats` | 10-ticket eval with `--ledger` produces 10 well-formed records; default path byte-identical to today |
| **L1** | retrieval (filter/rank/k=2) + classify & fix-prompt exemplar injection + the A/B eval harness | measured delta on the eval set, reported ledger-on vs ledger-off, same tickets |
| **L2** | replay tier + anti-exemplars + refusal precedent in Jira write-back | a repeat of a solved defect reaches PR-READY with zero model calls; a repeat refusal escalates in <5 s with precedent linked |
| **L3** | `wcag ledger promote` clustering + transform scaffolds; SCM merge/reject sync → failure-mode labels | first human-reviewed promotion lands with its own fixtures; ARCHITECTURE §6's rejection table exists and is fed |
| **S0** | skill file format + rule-key loader (prompt-budget aware) + the first skill: dialog/modal focus management, DISTILLED from the seed research (docs/edgecases.md + docs/unique-cases.md §4.1–4.3), claims verified against normative sources, human-reviewed; research files adopted under skills/research/ | measured delta on 4584/5192 with the skill on vs off, same tickets; patch provenance records skill ids |
| **S1** | remaining first-wave skills (event timing/teardown, live regions, composite keyboard) + fixture calibration of every testable claim + escalation comments citing the applicable skill | each skill's testable claims green in calibration fixtures; per-skill A/B report |

S0 is independent of L0–L2 and may run first — skills need no ledger. Both S\* and L1 touch the
fix-prompt renderer; whichever lands second rebases on the first.

Non-goals, explicit: no fine-tuning, no embeddings/vector store, no learning inside
`a11y-verify`/`gate0`/the compiler, **the oracle never loads a skill**, no auto-promoted codemods,
no cross-repo ledger sharing until the privacy question in §2 is answered, and no skill for a class
the codemods already own.

## 8. Four decisions to make before building (product calls, same spirit as the three that gated step 3)

1. **Where does the ledger live** — git-tracked in this repo (reviewable, survives machines, but
   embeds target-repo source fragments) or a local state dir outside version control (private, but
   invisible and losable)? Recommendation: decide now that a remote is configured, since the ledger
   may contain sensitive target-repo source fragments.
2. **One ledger per target repo, or one global?** Recommendation: per-target-repo namespace inside
   one store — fingerprints are repo-agnostic but patches are not, and Apex's source must not leak
   into another tenant's prompts.
3. **Does human PR feedback enter the loop now or at L3?** The merge/reject signal is the strongest
   label the system can get, but it needs the SCM adapter to poll PR state. Recommendation: L3 —
   oracle-verified labels are enough to prove the mechanism first.
4. **Who reviews a skill, and at what bar?** A skill is trusted prose entering every hard-tier
   prompt — review it like code, not like docs. Recommendation: the same human bar as codemod
   promotion (§3d), with its testable-claims calibration green before merge; a skill with zero
   testable claims should be rare and justified in the skill file itself.

---

*Prior art in-repo, so nobody reinvents it:* the runner's `deps` injection (the seam L0 uses), the
`FixAttempt` chain and `PatchProvenance` (landed 2026-08-13 — recall rides the same field), the
promotion precedent in ROADMAP Phase 4's "selection rule worth reusing", and ARCHITECTURE §6's
failure-mode table (the human half of the loop, specified since the start and still unbuilt).
