# Screen-reader ground truth into the verifier — no AT in the loop

**Status:** proposal for adjudication · **Date:** 2026-08-16 · sequencing is Shri's call (§10)

**Input:** [docs/research/screen-reader-ground-truth.md](../research/screen-reader-ground-truth.md) —
a consolidated model of how NVDA (re-derived from the source checkout, master `4c2ce75b`) and JAWS
2026 (read from the extracted installer) turn a page into utterances, precise enough to predict the
utterance for an element. Every load-bearing claim carries a provenance tag — **[SRC]** (NVDA
source, `path:line`), **[JAWS-FILE]** (shipped scripts/config read directly), **[JAWS-BIN]**
(symbol exists in the binary; behavior inferred), **[UNVERIFIED]**.

**The test this plan passes** ([north-star.md](../north-star.md)): every phase strengthens the
verifier or the honesty of its evidence. Nothing makes the fixer cleverer, nothing runs an AT in
the loop, and nothing claims a capability without a ticket citation.

---

## 1. Where the verifier stands on this plane — the measured facts this plan starts from

1. **The screen-reader plane is built and dormant.** G3 (Virtual Screen Reader) and G4 (ARIA-AT)
   exist, are tested, and are reachable only from unit tests: Gate 0 emits `announcement` and
   `aria-at` assertions **exactly zero times** across all 31 catalogue keys — measured and pinned
   ([B2 session](../history/sessions/2026-08-14-b2-dead-lane.md),
   `packages/gate0/test/dead-assistive-tech-lane.test.ts`). "Calibration cannot see G4"
   ([roadmap.md](../roadmap.md) §broken-or-limited). B2's written determination — deliberate or
   not? — is still open.
2. **The real-AT lanes are closed on purpose and stay closed.**
   [ADR 0003](../decisions/0003-fix-path-and-at-decisions.md) decision 3 ("the AT simulator
   stays"), [ADR 0004](../decisions/0004-platform-support.md) (no native Windows), B7 killed
   (JAWS licence), B10 declined ([roadmap.md](../roadmap.md) §killed). The only reversal channel
   is the manual VoiceOver protocol, which has zero recorded observations.
3. **QE — the ground truth — verifies with VoiceOver.** The reference models **NVDA and JAWS**.
   So nothing in it substitutes for the QE-fidelity question; what it adds is the two readers
   real tickets actually quote, and mechanism-level depth the VoiceOver plane's instruments lack.
4. **G4 decides "X is conveyed" from the accessibility tree** (CDP preferred, snapshot demoted);
   G3 decides `announcement` assertions against VSR output with whole-segment matching
   (`packages/a11y-verify/src/gates/simulator.ts`). The VSR dependency is deliberately confined
   behind G3, and upstream is frozen (last release 2025-05-19 — capabilities plan, verified).
5. **The standing objection to simulators is circularity** — [build.md](../build.md) §I.1: *"a
   simulator that implements the spec will agree with itself and miss exactly the class of bug
   ARIA-AT exists to catch."* G3's own header says the same: a green result is
   "cross-implementation spec conformance, not 'NVDA said this'". Both honest; neither measured.

## 2. What the ground truth buys — and the one thing it must never become

Each purchase below is a phase in §4–§8:

- **An implementation-derived conveyance model, not a spec-derived one.** The circularity
  objection in fact 5 does not apply to rules read out of NVDA's shipped source and JAWS's
  shipped string tables: they describe what the readers *do*, not what the spec says they
  should. That is the depth this document adds, and it is the first artifact in this repo that
  can answer "would a real reader actually say this?" without booting one.
- **Ticket language becomes checkable.** Real tickets quote reader output ("JAWS reads X",
  "NVDA says clickable twice"). Reference §4/§7 give a deterministic reverse map: spoken token →
  AX property. A dictionary keyed by exact string — consistent with the no-RAG rule.
- **A new honest-abstention evidence class.** Some complaints describe *default reader
  behavior*, not a page defect: JAWS at default verbosity is silent on
  banner/complementary/contentinfo/search/form landmarks the tree correctly exposes (§7.5);
  NVDA suppresses role words in `silentRolesOnFocus` and drops `not selected` outside a
  multi-selection (§3.1, §3.2). A page-side "fix" for those is the wrong-PR failure mode — the
  worst output this system can produce. The lexicon turns them into evidence-carrying
  abstentions.
- **PR evidence in QE's language.** North-star stage 6 wants "expected vs. actual
  announcements". A focus-utterance projection over the AX tree can write "NVDA
  (source-derived): `Save  button`" lines — clearly tagged as predictions, never as recordings.
- **A measured G3.** Fixtures with expected semantics derived from the reference give VSR's
  three load-bearing behaviors an instrument-regression suite and a pinned divergence table,
  replacing "the simulator is honest about being a simulator" with numbers.

**The thing it must never become: a second source of truth for the tree.** A10 was killed for
recomputing the AX tree beside the browser's — the `ARIA_ROLES` shape, 46 disagreements, every
one in the deleting direction ([roadmap.md](../roadmap.md) §killed). This model is different in
kind and must stay so: it consumes the **same one tree** the gates already read and models the
*rendering* of it — a layer nothing currently models at all. A10's disqualification rule carries
over verbatim as constraint **C1** (§9): the model may annotate, abstain, and add
failure/abstention power; it may never grant a PASS the tree route denied.

## 3. Shape of the build: knowledge as a data package, consumed in phases

One new package, four consumers, strictly ordered so the risky step is last and optional.
P0 → P1/P3 (independent, parallel-safe) → P2 (the only verdict-affecting phase) → P4 (each item
evidence-gated). Every phase ends with the four instruments compared **run-vs-run** — phase2,
phase5, phase4, calibration — never run-vs-recorded.

## 4. P0 — `packages/at-vocab`: versioned, fail-closed reference data (S–M)

Same precedent as `aria-at-data`: static data + pure lookups, importable by both authoring and
verification because it is reference material, not experience — the learning firewall
(verification never learns) is untouched by construction.

Contents, every entry schema-required to carry `{provenance, source, pin}`:

- Role→spoken-word and state→spoken-word tables for NVDA (§4.1–4.2) and JAWS (§7.3–7.4),
  including negative-polarity forms (`not checked` / `Off` / `collapsed`).
- The suppression/filter rules that decide conveyance at default config: NVDA
  `silentRolesOnFocus`, `silentValuesForRoles`, state filtering (§3.1, §4.3); JAWS verbosity
  gates and `[HTML]` defaults (§7.5, §7.8).
- A default-profile conveyance table: (AX property, reader-at-pinned-default) →
  `conveyed | suppressed | verbosity-gated`, seeded from the §8 divergence matrix.
- The ticket-phrase lexicon, both directions (spoken token ↔ AX property/state).
- Pins: NVDA `4c2ce75b` · JAWS J2026.2608.25.400 · en-US · Chromium-IA2 semantics.

Fail-closed by construction — this is the repo's ten-times-paid defect class, so it is designed
in, not reviewed in:

- Every lookup returns a typed value or a typed `Unknown` carrying the query. **No boolean
  defaults, no `?? conveyed` anywhere**; the schema uses required discriminated unions so an
  absent conveyance value cannot exist, and `Unknown` propagates to abstention at every consumer.
- **[UNVERIFIED] and behavior-level [JAWS-BIN] entries are not importable by decision paths** —
  a separate advisory-only entry point, enforced by a test on the package's export graph. String
  existence ([JAWS-BIN] tables) is usable; inferred *behavior* is advisory only.
- **Cites are re-checked before first consumption.** The capabilities plan's own lesson: a plan
  built on one research pass is built on one reading — and it was falsified on four counts by a
  second pass. Protocol in the brief: every [SRC] entry that will feed a decision path gets its
  `path:line` re-read against the public NVDA repo at the pinned commit; JAWS-FILE strings stand
  as read; discrepancies demote the entry to advisory and are recorded in the reference doc.
- Tests: every worked example in reference §3.2/§3.4/§8 round-trips through the lookups;
  totality (every entry has provenance + pin); unknown role/state → `Unknown`, never a value.

Exit: builds green, consumed by nothing. Number-neutral by construction — prove it run-vs-run
anyway.

## 5. P1 — authoring and evidence consumers first (M; zero gate-behavior change)

The two lowest-risk consumers, both on the authoring side of the firewall:

1. **Classify/triage** (`inference`): when ticket prose quotes reader output, the lexicon's
   translation is added to the classifier prompt's evidence. The three `abstain:*` keys gain an
   evidence line when the quoted behavior matches a known default-profile divergence — e.g.
   *"JAWS at default verbosity does not announce contentinfo; the tree exposes it — reader
   configuration, not a page defect [JAWS-FILE enu_Default_JCF]"*. Measure it on whatever
   classify run comes next. It used to say "coordinate with the 7-candidate slate dry-run",
   and that dry-run was dropped on 2026-08-16 — the slate of seven tickets was never written
   down anywhere ([ticket-calibration.md](../ticket-calibration.md) §"dropped").
2. **Job-report / PR evidence** (`job-report`): advisory announcement-projection lines per
   reader, provenance-tagged, under a heading that already exists for non-gate evidence
   (`## Warnings` semantics: never a substitute for a refusal, never an input to the verdict).
   Option for Shri: pilot the format on the five STABLE-5 branches while they are under review —
   they are the only real fixes in existence.

Hard constraint: verdicts on phase2/phase5/calibration are identical run-vs-run across this
change. Report *text* may gain lines; no verdict, bucket, or count moves.

## 6. P2 — activate the dormant plane through the real seam (M–L; the verifier change)

This phase executes B2's open determination, with the knowledge needed to do it correctly. It is
the only phase that can move a verdict, so it lands after the roadmap's Next safety items unless
Shri calls it forward.

- **Map the real `pattern:` keys to APG patterns where the mapping is true.**
  `pattern:dialog-focus-management` → `modal-dialog` (carries 4 of the 17 VSR-bucket
  assertions); `pattern:composite-arrow-traversal` / `-boundary` → the composite patterns they
  exercise (tabs/toolbar/radiogroup); `pattern:bypass-block-skip-link` → landmark structure. A
  key with no honest mapping stays unmapped — an admitted gap, listed in the brief.
- **Gate 0 emits `aria-at` assertions** (priority-1, for the mapped pattern) and — only where
  the assertion is VSR-bucket — `announcement` assertions. That makes G4/G3 product-path
  reachable for exactly the mapped surface, through the seam a ticket actually enters
  (north-star §8: an eval that bypasses the seam measures a pipeline that does not exist).
- **`expectPhrases` are authored from the ground truth's *semantic units*, in VSR's segment
  format.** G3's instrument is VSR: comma-delimited segments, whole-segment matching. NVDA joins
  utterance items with two spaces; JAWS phrases differently again. The reference's role in
  authoring is to say **which units are stable across readers at default profiles** (name, role
  word family, state polarity) and which are profile-dependent and must not be asserted (JAWS
  landmark markers at Medium verbosity, tutor hints, table dimension *order* — rows-first vs
  columns-first, §8). Asserting verbatim NVDA strings against VSR would manufacture a
  false-FAIL wave; the brief must carry this rule explicitly.
- **Calibration instantiates G4/G3** for the mapped patterns — closes "calibration cannot see
  G4" for that surface, with fixtures entering the corpus as instrument-regression cases.
- **Verdict-flip audit.** New assertions may only add FAIL/INCONCLUSIVE power (C1). Run phase2 +
  phase5 before/after: a PASS→REFUSED flip is a *finding for adjudication* — it may be a correct
  new refusal, and it changes eval headlines, so it is Shri-visible either way. Any assertion
  that PASSes where the tree route alone abstained or failed is disqualifying and reverts the
  emission.
- **Moves `VERIFIER_VERSION`** — and lands inside the standing C3a hole (the version covers
  composition, not behavior; roadmap Next). The brief bumps it explicitly, and notes that
  `at-vocab`'s package version belongs in the hash once C3a is fixed.

## 7. P3 — measure G3 against the model (M; instrument-regression only)

Fixture pages for the three behaviors G3 actually decides — structural boundary announcement,
reading-cursor containment at a modal boundary, live-region modelling — each with expected
semantic units derived from the reference. Run VSR over them; pin the divergence table
(`KNOWN_SIMULATOR_GAPS`, the `KNOWN_ENGINE_GAPS` shape). Where VSR diverges on a behavior G3
relies on, that area **fails closed**: G3 abstains with the gap named, rather than passing on a
simulator artifact.

Two standing rules inherited on day one: these fixtures are an instrument-regression suite and
are **never cited as the safety number** (the ACT lesson, north-star §8); and a moved number in
the divergence table is a finding, never a test to relax. Upstream VSR being frozen makes the
divergence table stable once measured — which is the one good property of a frozen dependency,
and worth recording when it is measured.

## 8. P4 — evidence-gated extensions (each opens only with a ticket citation or a stop-the-line)

None of these start on a schedule. Each has a named trigger, honoring "the bot never invents
work" while keeping the design ready:

| Extension | What it is | Trigger |
|---|---|---|
| Focus-utterance renderer | §3.2/§7.2 as a pure per-element function → richer PR evidence lines (full predicted Tab utterance) | A ticket whose acceptance criteria quote reader output (DMSMVR-4209's shape) |
| Live-region checks (4.1.3) | §6.1's page-side conditions as a G6 behavior scenario: container pre-exists before mutation, computed politeness, atomic ascent, busy suppression | A status-message ticket the catalogue currently abstains on |
| The two UNSAT mode-switch assertions | NVDA's auto-focus-mode trigger list is source-verified (§5.2), so a source-derived *advisory* prediction exists; the verdict stays INCONCLUSIVE (C1) | A ticket blocked on exactly those two assertions |
| Utterance-diff regression | G5's philosophy on the speech plane: a fix must not silently change announcements outside its scope — e.g. an explicit name on a name-as-content role **replaces its subtree** in the buffer (§2), which is axe-clean when the label subsumes the text | A real fix ships a speech regression current gates missed — that arrives as a stop-the-line, which is the trigger |
| Table-semantics checks | §3.6/§7.6 header/coordinate re-announcement contract; the flex/grid-table defect class in [unique-cases.md](../unique-cases.md) | A table-navigation ticket |

Independent small deliverable, any time (authoring side): distill fixer-facing **skills** from
the reference into `skills/` — "an explicit name on a name-as-content role replaces its subtree;
check 2.5.3 label-in-name", "a live container must exist before the update it announces",
"role=presentation on a focusable hides the node entirely", "a switch announces on/off, never
checked". The S0 loader and format exist; the firewall is untouched.

## 9. Constraints, stated as enforceable rules — the refuter's checklist

| # | Constraint | Enforcement |
|---|---|---|
| C1 | Rendering model, never a second tree: annotate / abstain / fail only — no channel by which the model produces or upgrades a PASS | Type-level: the consumer API exposes `{annotation}` and `{demote: 'inconclusive' \| 'fail'}` and has **no pass-shaped return**; plus the P2 verdict-flip audit |
| C2 | Fail-closed vocabulary | Required discriminated unions (no optional conveyance field can exist); unknown → typed `Unknown` → consumer abstains; tests per §4 |
| C3 | Provenance mandatory; [UNVERIFIED]/behavioral-[JAWS-BIN] never on a decision path | Schema field + separate advisory entry point + export-graph test |
| C4 | Verification never learns | `at-vocab` is static, hand-versioned reference data (the `aria-at-data` precedent); no runtime writes; the import-graph guard stays as-is |
| C5 | Behavior changes move `VERIFIER_VERSION` | P2 brief checklist; note the interaction with the open C3a defect rather than pretending it's solved |
| C6 | Fixture suites are instrument-regression, never the safety number | The same sentence calibration.md carries for ACT, written into P3's report |
| C7 | The real seam only | New assertion kinds exist on the product path only via Gate 0 emission; all evals via phase2/phase5, run-vs-run |
| C8 | en-US, pinned reader versions | Package pins (§4); a reader/browser upgrade is a re-derivation with a version bump, never an in-place edit |

## 10. Sequencing, and what this plan does **not** do

**Sequencing.** Nothing here preempts roadmap **Now** (ladder prerequisites, STABLE-5 review) or
**Next** (live safety defects). P0, P1, P3 and the skills item are parallel-safe cursor briefs
that change no gate behavior. P2 is the verdict-affecting step: default after the Next safety
items, unless Shri pulls it forward. All briefs go through the standard path — cursor builds,
gates verify, a different model family refutes, Shri authorizes any push.

**Not in this plan, explicitly:**

- **No NVDA, no JAWS, no VoiceOver in the loop** — unchanged. The reference's §9 capture designs
  (NVDA spy-synth + guidepup, the JAWS script tap) and §11.1–.2 empirical-harness queue are
  **preserved as reference, not scheduled**: they become relevant only if ADR 0003's reversal
  channel (the manual VO protocol) ever produces misses that matter, and even then under ADR
  0004's platform constraints. B7 (JAWS licence) and B10 (Windows NVDA lane) stay killed.
- **No new safety-number claims.** The ledger denominator is zero; nothing here changes "the bot
  has fixed zero real open tickets", and no phase's green fixtures are citable as verification.
- **No re-litigation** of the simulator decision — this plan is the opposite: it invests in
  making the no-AT position *measurably* honest instead of arguably honest.

## 11. Decisions Shri owns

| Decision | Why it matters |
|---|---|
| Sequence P2 before or after the ladder starts | The only phase that can move a verdict; the ladder wants a stable verifier under it, but P2 is also what makes the VSR/ARIA-AT plane real for the dialog tickets the ladder will contain |
| Advisory NVDA/JAWS lines in PR evidence while QE tests with VoiceOver | Tickets quote NVDA/JAWS; QE speaks VoiceOver. Recommendation: include, tagged "source-derived prediction, not a recording" — engineers reading the PR get the reader language the ticket used |
| Pilot the evidence format on the STABLE-5 branches mid-review | They are the only real fixes that exist, and they are in review right now — adding evidence mid-review is a call only the reviewer should make |

## 12. Honest limits

- **The reference is one derivation pass.** Its NVDA claims cite source lines but were produced
  outside this repo's refutation loop; that is exactly why P0 re-checks decision-path entries
  against the public NVDA source before anything consumes them, and why JAWS behavior-level
  claims stay advisory until the (unscheduled) empirical harness ever runs.
- **VoiceOver is still the QE-fidelity gap**, and this plan does not close it — the reference
  covers the two Windows readers. The VoiceOver plane keeps its existing basis (AX tree + VSR +
  ARIA-AT), and the manual VO protocol remains the only real-VO channel.
- **The conveyance model describes defaults.** Users change verbosity; en-US only; JAWS strings
  can drift per release. Every consumer therefore speaks in "at the pinned default profile"
  terms, and the pins are in the data, not in prose.
- **P2's value is bounded by the mapping.** Only pattern keys with an honest APG mapping gain
  assertions; the act-rule path (23 templates) is untouched by design. If the mapped surface
  turns out to be small, that is the measured answer to B2's determination, not a failure of the
  phase.
