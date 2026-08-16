# Ticket Difficulty & Risk Assessment — Design Specification

> **FALSIFIED (2026-08-15) — do not build as written.** `work/D1-refusal-falsifier` dry-ran the
> mechanism: only 1 of 10 tickets emits a `RefusalKind`; 5071 and 4584 emit none and were model-solved,
> so `RefusalKind` cannot score difficulty. Evidence is in the `archive/D1-refusal-falsifier` tag
> (`dry-run-results.json`). The status line below is the original, kept for the record.

**Status:** design, ready to implement. **Base:** `main` @ `b1c6f0c`; the `learn/*` worktrees (ledger, skills, tooling-fp) were read but are not depended on.

**Audience:** an implementer who has read `CLAUDE.md`, `PHASE5.md` §0, `packages/runner/src/types.ts` and `packages/gate0/src/`. Every fact below was verified in source and is cited. Two claims that a build would settle are marked **[VERIFY]**.

---

## 0. The thesis, and the finding that forced it

The obvious design is a feature model: extract signals from the ticket and the classified key, weight them, threshold into levels. **The only labelled data this project has refutes that design**, and the refutation determines the shape of everything below.

From `eval/fix-agent/phase5-fallback-results.json`, read verbatim:

| Ticket | compileKey | author | emitted kind |
|---|---|---|---|
| DMSMVR-4569 | `act:97a4e1` | `codemod:name-card-icon-buttons` | `ax-node` |
| DMSMVR-4913 | `act:97a4e1` | `codemod:name-toolbar-actions` | `ax-node` |
| DMSMVR-4209 | `pattern:generic-wrapper-has-no-aria-label` | `codemod:strip-generic-aria-label` | `dom` |
| DMSMVR-4196 | `pattern:bypass-block-skip-link` | `codemod:insert-skip-link` | `ax-node`+`behavior` |
| DMSMVR-4195 | `pattern:focus-moves-into-region-on-open` | `codemod:focus-region-on-open` | `behavior` |
| DMSMVR-5055 | `pattern:composite-arrow-traversal` | `codemod:apply-roving-tabindex` | `behavior` |
| DMSMVR-5110 | `pattern:composite-arrow-traversal` | `codemod:apply-roving-tabindex` | `behavior` |
| DMSMVR-5192 | `pattern:composite-arrow-boundary` | `model:cursor-agent` | `behavior` |
| DMSMVR-5071 | `pattern:pointer-activation-reaches-target` | `model:cursor-agent` | `behavior` |
| DMSMVR-4584 | `pattern:dialog-focus-management` | `model:cursor-agent` | `behavior`×2 |

`LEARNING.md` §4 records the hypothesis that interaction-shaped tickets are the hard tier: *"The three tickets the codemods refuse are all interaction-shaped… Every label/lang/attribute-class ticket is deterministic at ~1 s; these three needed the model at 73–107 s each."* The first half is true. **The second half does not discriminate**: four of the seven codemod-solved tickets also emit `behavior`, and they resolve in under 1.3 s. `composite-arrow-traversal` (5055, 5110) is a codemod; `composite-arrow-boundary` (5192) — the adjacent key, the same widget, the same assertion kind, **the same transform** (`apply-roving-tabindex`, which all three route to) — is not.

What separates them is stated in `PHASE5.md` §3 and `decisions/0003` §2: **an additive codemod handles *missing* behaviour and cannot repair *wrong* behaviour.** `apply-roving-tabindex` refuses at `packages/codemod/src/transforms/apply-roving-tabindex.ts:90` with `existing-behaviour`, and the measured text is `#t5192-nav already binds keydown. This transform only ADDS …`. That property is not a property of the ticket, the key, or the assertion kind. **It is a property of the target source**, and no feature engineering over ticket prose recovers it.

**Therefore the mechanism is not a scorer with a fix path attached. It is a fix path used as an instrument.**

> Codemod transforms are pure — `Patch` is data and only the runner writes (`CLAUDE.md`; `PHASE5.md` §3) — cost under 1.3 s, and refuse with a **typed** `RefusalKind` from a closed ten-value union (`packages/codemod/src/types.ts:52-62`). Running a transform speculatively converts a prediction into an observation, and the refusal *kind* — not the fact of refusal — carries the routing decision.

This is the repo's own most-repeated rule one level up: *markup declares; only the browser acts.* Here — **the registry declares; only the transform refuses.**

Everything else in this spec exists to (a) decide whether the probe is worth running, (b) handle the many cases where it cannot be run, and (c) separate the cases where the question is not "how hard" but "can this be decided at all."

---

## 1. Scope, non-goals, and the invariant

**Produces:** for a ticket, at a named pipeline point, a `DifficultyAssessment` — an ordinal **level**, an independent **risk** grade, a **confidence**, a machine-readable **reason** naming exactly one firing rule, and a **routing** recommendation. Advisory by default; changes nothing.

**Does not:** estimate correctness (it estimates cost and containment); replace any refusal or escalation (it predicts them, and where the prediction is free and certain, lets the pipeline reach the same conclusion earlier and with a better cause); learn (it reads a ledger where one exists; rule changes are commits).

### 1.1 The invariant (constraint 1), enforced rather than asserted

**The oracle must not know a difficulty score exists.** Four enforcements, in the shape `learn/L1-recall` and `learn/S1-skills` already used for their own §0 proofs:

1. **Import-graph proof as an executed test:**
   ```
   rg '@wcag-bot/difficulty|DifficultyAssessment|scoreDifficulty|DifficultyLevel' \
     packages/a11y-verify/src packages/gate0/src packages/assertion-spec/src
   # must return no matches
   ```
   Consumers are `packages/runner` (opaque injected dep), `cli`, `mcp-server`, `scm-adapter`, `jira-adapter`.
2. **No difficulty member on any verification type.** `RunOptions`, `VerifyResult`, `VerdictInput`, `AssertionSpec`, `Regression` gain nothing. Critically, the assessment is **never** an input to `computeSpecId` (`packages/assertion-spec/src/index.ts:24-34`) — the spec is a content hash, and putting an authoring-side value in it would move every spec id.
3. **The scorer cannot see a verdict.** `DifficultyInput` (§8.2) is narrowed on purpose: it carries node counts and matched-selector facts, never `VerifyResult`. A compile error, not a discipline.
4. **The level may never lower the review bar.** See §12.2 and §14 — this is the failure mode that actually reaches production, and it is social rather than technical.

---

## 2. The categories

Six values. **Only four are ordinal.** Conflating the other two with difficulty is the defect this mechanism exists to prevent.

```ts
export type DifficultyLevel =
  | 'D0-DETERMINISTIC'   // ordinal 0
  | 'D1-MODEL'           // ordinal 1
  | 'D2-HARD'            // ordinal 2
  | 'D3-HUMAN'           // ordinal 3
  | 'UNDECIDABLE'        // NOT ordinal — a capability gap in the bot
  | 'UNKNOWN';           // NOT ordinal — the mechanism declines to score
```

| Level | Definition | Expected cost | Owner |
|---|---|---|---|
| **D0-DETERMINISTIC** | A deterministic transform produces a patch for this spec against this source. | < 2 s, 0 model calls (measured: 7/10 at < 1.3 s) | bot → normal reviewer |
| **D1-MODEL** | No deterministic patch, but the assertion is decidable and a wrong patch **fails a gate**. | 38–110 s, 1–2 attempts (measured 38.1–110.1 s) | bot → **stricter** reviewer |
| **D2-HARD** | Decidable, and the deterministic floor is defeated for a *structural* reason (wrong logic, not missing logic) or has refusal history. Model worth attempting; refusal expected at a real rate. | 38–110 s, refusal likely | bot attempts; escalation carries precedent + skill |
| **D3-HUMAN** | Decidable by the oracle, but the fix *content* rests on ground truth the oracle does not hold. **The oracle is not a brake here.** | 0 model calls; escalate with evidence | human author |
| **UNDECIDABLE** | The current oracle **configuration** cannot decide at least one assertion the key emits, or the target cannot be resolved, or the key cannot iterate. Not hard — unrunnable. Carries a `blocker`. | escalate **before** opening a browser | **bot maintainers** |
| **UNKNOWN** | The mechanism declines. Carries a `declineReason`. Routing falls back to policy default; the run proceeds and its outcome is harvested. | as policy default | nobody — a data-collection state |

### 2.1 Why D2, D3 and UNDECIDABLE are three categories and not one

- **D2-HARD:** the bot may fail, **and if it produces a wrong patch a gate catches it.** Behaviour is exactly what G6 decides. Spending model time is rational.
- **D3-HUMAN:** the bot may produce a patch that is **wrong and green.** Measured, not hypothetical: `eval/phase2/RESULTS.md` records 4569's first transform producing `"Add Approval"` where the human wrote `"Add Activity"`, and **every gate passed it** — `namePattern: '.+'` verifies a name exists, never that it describes the control. On this class the oracle provides no protection, so a model attempt converts engineering time into reviewer risk.
- **UNDECIDABLE:** the bot cannot reach a verdict at all. Filing this as "hard" is what produced round-16's `BASELINE-DID-NOT-REPRODUCE` on a substrate measured healthy and made the Rung-B result uninterpretable. The remedy is a wiring or a new check — a change to the bot, on a different backlog, owned by a different person.

---

## 3. The second axis: risk

Difficulty is *what it costs to produce a candidate*. Risk is *what it costs if the candidate is wrong, and how much scrutiny the diff needs*. They are independent, and the repo's own data shows it: `act:b5c3f8` (`html lang`) is D0 and touches one attribute on one node; `act:97a4e1` (button name) is D0 and the human fix for DMSMVR-4913 touched **10 button definitions**, for 4569 **4 files** (`COMPLETENESS.md` §2).

```ts
export type RiskLevel =
  | 'R0-CONTAINED'   // one node, narrow selector, additive, no test-hook coupling
  | 'R1-MODERATE'    // few nodes, component scope
  | 'R2-BROAD'       // many nodes, or a removal, or test-hook coupling, or an unscanned model patch
  | 'R3-SIGN-OFF';   // visible design change, page-scoped, or a shared design system target
```

Most inputs already exist as data:

| Input | Where | Note |
|---|---|---|
| **Selector breadth** | `RuleTemplate.applicability` (`packages/gate0/src/templates.ts`) | **The only per-key blast-radius signal that varies.** 8 keys are `body`; 5 are `html`; `afw4f7` is 14 tags; the rest are 1–7-tag families. Note `act:oj04fd` and `act:80af7b` are `scope:'component'` yet `applicability:'body'` — the widest loop-eligible keys in the namespace |
| **Pattern breadth** | `PatternTemplate.targetParam` (`patterns.ts:52-61`) | Always a resolved ticket phrase, never a literal — structurally narrower than the `act:` family's `body`/`html` defaults |
| Matched node count | the baseline run's per-assertion `nodes[]` | the honest number; stage `baseline-measured` only |
| Component vs page | `template.scope`; queryable as `isLoopEligibleKey(key)` (`gate0/src/index.ts:333-339`) | 18 `act:` component / 5 page; all 7 patterns component |
| **Test-hook coupling** | **already computed** — `deps.findTestReferences`, rendered as `## Test hooks` (`scm-adapter/src/render.ts:371-378`). `eval/phase2/results.json` shows DMSMVR-4209 carrying two `path:line` references that *"MUST be updated in the same commit or CI goes red"* | 5 of 10 real fixes needed a lockstep update (`COMPLETENESS.md` §4). **Model patches are declined by the scanner and report NOT CHECKED — treat unscanned as R2, never R0.** |
| **House-style agreement** | **already computed** — `eval/phase2/results.json` `notes[]`: `"house style: aria-label, by 4 usage(s) to 0 across 1 file(s) scanned."` Measured *before* the transform runs (`codemod/src/fixer.ts:49-109`) | a fix in the minority idiom is rejected in review regardless of the verdict |
| Removal vs insertion | the transform's `attributeChanges` direction | a wrong removal deletes live semantics — the 46-role incident (`CLAUDE.md`) |
| Lines changed | `Patch.files[].linesChanged` (`codemod/src/types.ts:92-93`) | post-transform, pre-apply — available from the probe |
| Visible design change | **must be declared** (§11 task 3) | `strengthen-text-contrast` "always changes a visible brand colour" and never auto-merges — today that rule lives only in `ROADMAP.md` prose |
| Shared design system | host config | `ROADMAP.md` Phase 6: a bad merge into a design system breaks every consuming app at once |

**Not a risk signal:** `spec.scope`. `DEFAULT_SCOPE` (`gate0/src/index.ts:65-73`) is `allowedWritePaths: ['**/src/**','src/**']`, `maxFilesChanged: 20`, `maxLinesChanged: 400` and is applied **identically to all 30 compile keys**. It is a ceiling, not a prediction, and carries zero per-key information.

**Risk is computed independently of level and never modifies it.** A D0 fix can be R3.

---

## 4. Signals: source and cost

Cost classes: **free** (registry lookup), **cheap** (pure function, < 1 ms), **probe** (~1 s per candidate transform), **page**, **history** (needs a ledger).

| # | Signal | Source | Cost |
|---|---|---|---|
| S1 | Key family `act:` / `pattern:` / `abstain:` (+ `tooling-fp:` on `learn/FP-abstain`) | `catalogue.ts` `entry.family`. **Verified counts: 23 / 7 / 3 = 33** | free |
| S2 | Template exists | `getTemplate` / `getPattern`; absence → `CompileRefusal{kind:'no-template'}` (`gate0/src/index.ts:88-96`) | free |
| S3 | Template helper — `named()` (7) / `engineRule()` (13) / literal (3) / pattern (7) | `templates.ts`, `patterns.ts` | free |
| S4 | **Emitted assertion kinds** | the template's `build()`. `engineRule` returns `[{kind:'rule',…}]` (`templates.ts:76`); `named` returns `[{kind:'ax-node', expect:{namePattern:'.+'}}]` | free |
| S5 | **Configured gate set + `appliesTo` coverage** | the caller's gate array. On `main` composition is per-call-site — `runner/src/run.ts:379-382` wires 4 (+G5 at `:1240`); `mcp-server/src/operations.ts:441-448` wires 8. Gate-parity work is in flight; read the *configured* set, never a constant | free |
| S6 | **Loop eligibility** | `isLoopEligibleKey(key)` — already exported, `gate0/src/index.ts:333-339`. False for the 5 page-scoped `act:` keys and for any unrecognised prefix | free |
| S7 | **Measured caveat** | `entry.caveat` — present on **9 of 30** keys. `act:cae760` (`catalogue.ts:473`) records *"detects but false-FAILs all 3 correct iframes"* — the non-terminating-loop class | free |
| S8 | Discriminator count | `entry.discriminators.length`, 1–5 per key | free |
| S9 | Required-param count | `requiredParams(key)` — **0 for all 23 `act:` keys, 1–2 for all 7 patterns** | free |
| S10 | `KNOWN_ENGINE_GAPS` membership | `templates.ts:124-131`, 6 rule ids. **Note:** `compileFromKey` does not read this constant; the mechanism is absence from `TEMPLATES`, and the refusal is indistinguishable from a typo | free |
| S11 | `NO_KEY_DEFECTS[].gateExists` | `catalogue.ts:1398-1466` — 23 named near-misses, **5 with `gateExists: true`** (G6 can decide them; no key compiles them) | free |
| S12 | **Transform probe outcome** | `FixOutcome = {ok:true;patch} \| Refusal`, `RefusalKind` ∈ 10 values (`codemod/src/types.ts:52-71`) | probe |
| S13 | Phrase offline-unresolvable | `readPhrase()` is **pure and exported** (`runner/src/resolve.ts:177-217`); decides `no-role-in-phrase` and `ambiguous-role` with no page. The other six failure causes need the DOM | cheap |
| S14 | Name-absence resolution trap | template asserts name-presence ∧ slot resolves by accessible name ∧ no caller selector | free |
| S15 | Ledger history | `packages/ledger` on `learn/L1-recall` (`retrieve.ts` tiers exact/class/rule, `precedent.ts`). **Absent from `main` — a repo-wide grep for `ledger` over `packages/*/src` returns zero hits** | history |
| S16 | REVIEWED skill covers the key | `skillsForRuleKey` on `learn/S1-skills`. Four skills exist, **all `reviewStatus: DRAFT`** | free |
| S17 | Declared human-ground-truth class | must be declared (§11 task 2) | free |
| S18 | Ticket-text features | SC citation present, code block present, file path present | cheap |

**Deliberately not signals:** ticket length, reporter, priority, sprint, age, comment count, and any embedding or similarity score. Each is unavailable at first adoption, host-specific, or non-reproducible — `CLAUDE.md`'s no-RAG rule applies for the same stated reason: *similarity search makes the eval non-reproducible.*

### 4.1 The exact kind → gate map (verified)

```
rule          → G1          ax-node  → G2a (+G2b only when needsCdp(expect))
announcement  → G3          aria-at  → G4
behavior      → G6          contrast → G7          dom → G8
(no kind)     → G5, whose appliesTo returns true unconditionally
```

Three facts an implementer must not get wrong:

- **No `act:` template emits `dom`, `announcement`, `aria-at` or `mustExist`.** Across all 23: `ax-node` ×7, `rule` ×13, `contrast` ×1, `behavior` ×2.
- **G3 and G4 are unreachable from the entire compile-key namespace** — no template emits `announcement` or `aria-at`. So the runner's missing G3/G4 costs nothing *today*; the live exposure is G1 (13 keys) and G7 (1 key, `act:afw4f7`). Say this precisely rather than over-claiming.
- **G2b never fires on the current namespace.** `needsCdp` (`cdp-ax-tree.ts:54-65`) requires `expect.description`, `expect.value`, or a non-snapshot state; every `named()` template emits only `{namePattern:'.+'}`.

---

## 5. Why a rule cascade and not a weighted score

1. **No data to fit weights.** The honest labelled set is ~15 distinct tickets (§13). `PHASE3.md` §8 already establishes the form: 9 of 10 correct gives a 95% Wilson interval of roughly [60%, 98%]. Fitting coefficients on that is the error the repo has named — *"precision 0.9 is not a real statement."*
2. **A sum makes signals fungible.** "No gate can decide this" must not be outvotable by three weak positives. Undecidability is a veto, not a term.
3. **A cascade is reproducible and diffable.** Exactly one rule fires; its id is in the output; two runs on identical features are byte-identical.
4. **Disagreement localises.** When the independent domain rubric disagrees, it disagrees with a *named rule*, not a coefficient. That is the difference between a finding and an argument.

---

## 6. The decision procedure

A **total, ordered** function over a `FeatureRecord`. The first rule whose guard holds fires and terminates. Rule ids are stable and appear in the output.

```
DOMAIN
 C0  no validated compileKey yet                    → UNKNOWN      decline: 'pre-classification'
 C1  key ∈ abstain:* ∪ tooling-fp:*                 → UNKNOWN      decline: 'abstention-key'
     — the classifier already refused; there is no fix to size.
       Sub-route on NO_KEY_DEFECTS[].gateExists (S11): true ⇒ a TEMPLATE gap
       (cheap for the bot team); false ⇒ a CHECK gap (expensive). Carried in
       `reason.signals`, not in the level.

DECIDABILITY — a veto block; nothing below overrides it
 C2  no Gate 0 template for the key                 → UNDECIDABLE  blocker: 'no-template'
 C3  actRuleId ∈ KNOWN_ENGINE_GAPS                  → UNDECIDABLE  blocker: 'known-engine-gap'
     — reachable ONLY from a direct compileFromRule caller. isCatalogueKey
       rejects all six, so a classified key can never land here.
 C4  ∃ emitted kind k with no gate in the CONFIGURED set declaring appliesTo(k)
                                                    → UNDECIDABLE  blocker: 'no-gate-for-kind' [names k + the gate]
 C5  engineRule template whose delegated axe rule is disabled in the INJECTED axe
                                                    → UNDECIDABLE  blocker: 'engine-rule-never-fires'
 C6  !isLoopEligibleKey(key)   (page-scoped)        → UNDECIDABLE  blocker: 'not-loop-eligible'
 C7  template asserts name-presence ∧ slot resolves by accessible name ∧ no caller selector
                                                    → UNDECIDABLE  blocker: 'target-unresolvable'
 C8  readPhrase() yields no role, or a compound role phrase, for a required slot
                                                    → UNDECIDABLE  blocker: 'target-unresolvable'

LOOP VIABILITY
 C9  entry.caveat marks the key as detect-but-cannot-confirm
                                                    → D3-HUMAN     rule: 'cannot-confirm-a-fix'

JUDGMENT
 C10 rule class declared human-ground-truth          → D3-HUMAN     rule: 'declared-human-class'

HISTORY (only when a ledger is configured)
 C11 exact-tier hit, outcome PR-READY, specHash current
                                                    → D0           rule: 'replay-candidate'
 C12 class-tier: ≥2 FIX-REFUSED and 0 PR-READY for this fingerprint
                                                    → D2-HARD      rule: 'refusal-precedent'

PROBE — the measurement
 C13 probe produced a patch                         → D0           rule: 'transform-applies'
 C14 refusal kind = 'existing-behaviour'            → D2-HARD      rule: 'wrong-logic-not-missing'
 C15 refusal kind = 'signal-missing'                → D3-HUMAN     rule: 'content-not-derivable'
 C16 refusal kind = 'ambiguous-target'              → UNDECIDABLE  blocker: 'target-ambiguous'
 C17 refusal kind ∈ {'target-not-found','attribute-conflict'}
                                                    → UNKNOWN      decline: 'baseline-suspect'
 C18 refusal kind ∈ {'unknown-codemod','missing-param','spec-tampered'}
                                                    → UNDECIDABLE  blocker: 'bot-fault'
 C19 refusal kind ∈ {'no-change','io-error'}        → UNKNOWN      decline: 'probe-inconclusive'

NO PROBE AVAILABLE
 C20 no transform maps to the key ∧ a REVIEWED skill covers it
                                                    → D1-MODEL     rule: 'no-floor-skilled'
 C21 no transform maps to the key                   → D2-HARD      rule: 'no-floor-unskilled'
 C22 transform(s) map to the key but the probe could not run
     (no fixHint, no source access, disabled, threw)
                                                    → D1-MODEL     rule: 'probe-unavailable'
                                                      confidence capped at 'medium'; may not short-circuit

 C23 otherwise                                      → UNKNOWN      decline: 'no-rule-matched'
```

### 6.1 Notes an implementer needs

**C1 — `tooling-fp:*` is not difficulty.** On `learn/FP-abstain` the classifier can answer "the scanner is wrong here" with five evidence-gated keys. There is nothing to fix, so nothing to size. The `gateExists` sub-route is genuinely useful triage for the bot team: *"a gate can decide this, no key compiles it"* is a template request; *"no gate exists"* is a check-design project.

**C4 is the highest-value rule** and the direct fix for the defect that motivated this work. Read the **configured** gate set. On `main` the runner wires G2a/G2b/G8/G6 (+G5), so all 13 `engineRule` templates — every one emitting `kind:'rule'`, decidable only by G1 — plus `act:afw4f7` (`contrast` → G7) are `UNDECIDABLE/no-gate-for-kind` in the unattended path today. **14 of 23 `act:` keys.** That is a correct and useful thing to say out loud; the gate-parity fix simply makes the rule stop firing.

**C6 is free and currently unmodelled anywhere.** `isLoopEligibleKey` already exists and returns false for the five page-scoped keys (`b5c3f8`, `bf051a`, `2779a5`, `b4f0c3`, `bc659a`). `ARCHITECTURE.md` §1 excludes page-scoped criteria from the loop by construction; nothing today refuses them at score time.

**C7 vs C8 — two offline predictions of the same escalation.** C8 is phrase-derived: `readPhrase()` is pure and exported, and decides two of the eight `ParamResolutionFailure` causes with no browser. C7 is template-derived and stronger: if the template asserts *"this control has a non-empty accessible name"* and resolution matches by accessible name, resolving the defective control is structurally impossible — the empty name **is** the defect. That is HANDOFF §4's measured case (DMSMVR-4569, twice, 21.5 s and 28.7 s, identical). Neither needs a page; both must fire before step 4.

**C9 is the non-terminating-loop guard.** `catalogue.ts:473` records `act:cae760` as *"correct key, unusable loop"* — it flags 4 of 4 broken iframes and false-FAILs all 3 correct ones. A key that detects but cannot confirm makes the loop re-fix correct code until the budget runs out. Routing it to D3-HUMAN is the honest answer; `CALIBRATION.md` names three more in this family (`80af7b` 2/6, `bc659a` 1/3, `afw4f7` 1/9) which should be given caveats as part of §11 task 4.

**C11/C12 are unreachable on `main`** — there is no ledger. Build them behind the ledger's own explicit configuration (`--ledger` / `WCAG_BOT_LEDGER`; absent means off and *says so*).

**C13–C19 are a total mapping over `RefusalKind`.** The union has exactly ten members. An 11th added later without a cascade entry must be a **compile error** — use an exhaustive `switch` with a `never` check.

**C15 is the sharpest and most counter-intuitive mapping.** `signal-missing` means the transform could not derive the *content*; the doc at `codemod/src/types.ts:41-43` names the case: *"DMSMVR-4569. Singularising a card heading was right three times of four and confidently wrong the fourth; every gate passed the wrong name."* When it fires, a model is precisely the wrong escalation — it will produce a fluent, plausible, gate-green name. Four sites across three transforms emit it (`name-card-icon-buttons:153`, `name-toolbar-actions:107`, `set-html-lang:70,83`, `wire-existing-label:137`).

**C17 is a deliberate refusal to guess.** `target-not-found` and `attribute-conflict` both mean *the world does not look like the ticket says it does* — a stale ticket, or one already fixed. Let the baseline decide; `BASELINE-DID-NOT-REPRODUCE` exists for exactly that.

**C23 must be counted, never absorbed.** A run reaching C23 is a shape the table does not model — a finding, and a backlog item.

### 6.2 The probe's real availability — read this before implementing

**There is no key → transform mapping in any shipped package.** Verified: `TRANSFORMS` (`codemod/src/transforms/index.ts:26-54`) is keyed by transform *name*; a `Transform` is a bare function with no rule-id field; dispatch is `TRANSFORMS[request.codemod]` (`codemod/src/fixer.ts:50`) where `request.codemod` is a **caller-supplied string** threaded through `fixHint` — which the runner explicitly *never reads* (`runner/src/types.ts:336`). The only key→coverage tables are in eval harnesses (`eval/phase5/fixer.mjs:34-53`, six keys; `eval/phase4/verify-transforms.mjs:60-99`, by bare rule id).

Two consequences:

1. **The relation is many-to-many, not a function.** `act:97a4e1` maps to *two* naming transforms; `set-html-lang` covers *two* keys (`b5c3f8`, `bf051a`). And `eval/phase5/fixer.mjs:91-100` refuses a covered key that arrives without a `hint.codemod`, with the reason that settles the design question: *"Two sources under one rule need different recipes — a card grid and a toolbar are both act:97a4e1 — and choosing without reading the source is a guess."*
2. **Transform param vocabularies deliberately do not match Gate 0's slot names.** `pattern:bypass-block-skip-link` resolves `link`/`bypasses`; `insert-skip-link` needs `nav`/`main`, and `runner-adapter.ts:58-66` states that *"inventing a mapping between them is the kind of guess PHASE5 §2 forbids."* So even with a key→transform table, params do not follow.

**How the probe is specified around this.** The probe answers *"does a deterministic floor exist for this source?"*, **not** *"which transform should run."* Those are different questions and only the second is forbidden to guess. Therefore:

- When a `fixHint` is present (today: every eval and demo path), probe that transform. `high` confidence.
- When a key maps to *k* candidate transforms and params are derivable, probe **all k** and take the best outcome. This does not choose a fix — the runner still does that from the hint — so the prohibition does not apply. Cost is *k* × ~1 s, and *k* ≤ 2 in the current registry.
- Otherwise C22 fires: `D1-MODEL`, `medium`, no short-circuit.

> **Elevate this for the founder:** the missing key→transform→params mapping is not merely a difficulty prerequisite. It is the same gap that stands between today's *"the caller names the codemod"* and an unattended orchestrator, which is the one component `ROADMAP.md` still lists as not built. Building it pays twice.

**One more seam to fix while implementing:** the typed refusal is **flattened to a string** at the runner boundary — `runner-adapter.ts:117-123` produces `` `[${kind}] ${reason}${evidence}` `` because `FixOutcome` on the runner side carries only `reason: string`. Do **not** re-parse the `[kind]` prefix. Plumb `refusalKind?: RefusalKind` through as a typed field; re-parsing a formatted string to recover a type the producer already had is the shape this repo has paid for repeatedly.

**And a known blind spot:** `strengthen-text-contrast` handles gradient/alpha/opacity/unparseable cases with `notes.push('skipped …')` (lines 78, 83, 92, 96, 105) rather than a typed refusal. Those skips are invisible to the refusal taxonomy, so the probe reports "produced a patch" for a transform that silently skipped the hard nodes. Either type those skips or exclude this transform from D0 (§11 task 5).

---

## 7. Confidence, and the stages that bound it

Confidence is not a probability. It states **what was observed versus assumed**, and it governs whether policy may act (§9.2).

```ts
export type Confidence = 'high' | 'medium' | 'low';
export type ScoreStage = 'ticket-only' | 'key-known' | 'spec-compiled' | 'baseline-measured';
```

| Confidence | Meaning |
|---|---|
| `high` | Every signal the firing rule read was **observed**: the probe ran, the gate set was enumerated, or a ledger hit carried a current `specHash`. |
| `medium` | Registry lookups only — a transform exists, kinds came from the template — with no probe. |
| `low` | Stage `ticket-only`, or any signal was absent and defaulted. |

Two hard bounds, both tested:

1. **Stage `ticket-only` can never emit `D0-DETERMINISTIC` and never exceeds `low`.** You cannot know from prose that a transform will apply — §0 is why.
2. **`UNDECIDABLE` from C2–C8 is always `high`.** These are registry and pure-function facts, not estimates. That is what makes the pre-browser short-circuit legitimate.

---

## 8. Interfaces and types

Package `packages/difficulty`, dependency-free except `@wcag-bot/assertion-spec` (types only) — the same posture as `gate0`.

### 8.1 Core types

```ts
// packages/difficulty/src/types.ts

export type DifficultyLevel =
  | 'D0-DETERMINISTIC' | 'D1-MODEL' | 'D2-HARD' | 'D3-HUMAN' | 'UNDECIDABLE' | 'UNKNOWN';

export type RiskLevel = 'R0-CONTAINED' | 'R1-MODERATE' | 'R2-BROAD' | 'R3-SIGN-OFF';
export type Confidence = 'high' | 'medium' | 'low';
export type ScoreStage = 'ticket-only' | 'key-known' | 'spec-compiled' | 'baseline-measured';

/** Every rule in §6, by id. One id per level assignment; adding a level without an id is a compile error. */
export type DifficultyRuleId =
  | 'pre-classification' | 'abstention-key'
  | 'no-template' | 'known-engine-gap' | 'no-gate-for-kind' | 'engine-rule-never-fires'
  | 'not-loop-eligible' | 'name-absence-unresolvable' | 'phrase-unresolvable'
  | 'cannot-confirm-a-fix' | 'declared-human-class'
  | 'replay-candidate' | 'refusal-precedent'
  | 'transform-applies' | 'wrong-logic-not-missing' | 'content-not-derivable'
  | 'target-ambiguous' | 'baseline-suspect' | 'bot-fault' | 'probe-inconclusive'
  | 'no-floor-skilled' | 'no-floor-unskilled' | 'probe-unavailable'
  | 'no-rule-matched';

export type UndecidableBlocker =
  | 'no-template' | 'known-engine-gap' | 'no-gate-for-kind' | 'engine-rule-never-fires'
  | 'not-loop-eligible' | 'target-unresolvable' | 'target-ambiguous' | 'bot-fault';

export type DeclineReason =
  | 'pre-classification' | 'abstention-key' | 'baseline-suspect'
  | 'probe-inconclusive' | 'no-rule-matched';

export interface SignalRef {
  /** S1..S18 from §4 — the signal's stable id. */
  readonly signal: string;
  /** Deterministically stringified. Never page-derived prose. */
  readonly value: string;
  readonly origin: 'observed' | 'registry' | 'absent';
}

export interface DifficultyReason {
  readonly rule: DifficultyRuleId;
  readonly signals: readonly SignalRef[];
  /**
   * One sentence a triager acts on — the `EscalationBase.action` convention
   * (`runner/src/types.ts:643-651`): imperative, unblocking action first, names a
   * dependency or capability by its path when one is missing.
   */
  readonly action: string;
}
```

### 8.2 The assessment, and the narrowed input

```ts
/**
 * What the scorer may read. **Narrowed on purpose.** There is no `VerifyResult`
 * and no verdict: the scorer must be unable to see whether the oracle said PASS,
 * so a difficulty level can never become a function of a verdict.
 * `baselineFacts` carries counts only, and is built by the runner rather than
 * passed through from `VerdictEvidence`.
 */
export interface DifficultyInput {
  readonly stage: ScoreStage;
  readonly ticket: { readonly key: string; readonly title: string; readonly body: string; readonly wcagSc?: string };
  readonly compileKey?: string;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly suppliedSelectors?: Readonly<Record<string, string | number>>;

  /** Catalogue facts (S6–S9, S11). */
  readonly catalogue?: {
    readonly family: 'act' | 'pattern' | 'abstain' | 'tooling-fp';
    readonly loopEligible: boolean;
    readonly caveat?: string;
    readonly discriminators: number;
    readonly requiredParams: readonly string[];
  };

  /** Present from stage `spec-compiled`. Kinds and breadth only — never the spec object. */
  readonly emitted?: {
    readonly assertionKinds: readonly string[];
    readonly assertionCount: number;
    readonly templateHelper: 'named' | 'engineRule' | 'literal' | 'pattern';
    readonly actRuleId?: string;
    /** `applicability` for act keys; the resolved `targetParam` value for patterns. */
    readonly targetSelector: string;
    readonly scope: 'component' | 'page';
  };

  /** The gate set that WILL run: ids plus the kinds each declares. Never a constant. */
  readonly configuredGates: readonly { readonly id: string; readonly kinds: readonly string[] }[];

  /** Present from stage `baseline-measured`. Counts only. */
  readonly baselineFacts?: { readonly matchedNodes: number; readonly fingerprint?: string };

  readonly probe?: ProbeOutcome;
  readonly history?: HistorySummary;
  readonly skills?: readonly { readonly id: string; readonly reviewStatus: 'DRAFT' | 'REVIEWED' }[];
  readonly hostProfile?: { readonly sharedDesignSystem: boolean };
}

/** Normalised probe result. Mirrors `@wcag-bot/codemod`'s `FixOutcome` without importing it. */
export type ProbeOutcome =
  | { readonly ran: true; readonly produced: 'patch'; readonly transform: string;
      readonly files: number; readonly linesChanged: number; readonly removals: boolean;
      readonly skippedNotes: readonly string[] }
  | { readonly ran: true; readonly produced: 'refusal'; readonly transform: string; readonly kind: string }
  | { readonly ran: false; readonly why: 'no-transform-mapped' | 'no-fix-hint' | 'no-source-access' | 'disabled' | 'threw' };

export interface HistorySummary {
  readonly tier: 'exact' | 'class' | 'rule' | 'none';
  readonly prReady: number;
  readonly fixRefused: number;
  readonly specHashCurrent: boolean;
}

export interface DifficultyAssessment {
  readonly level: DifficultyLevel;
  readonly risk: RiskLevel;
  readonly confidence: Confidence;
  readonly stage: ScoreStage;
  readonly reason: DifficultyReason;
  readonly blocker?: UndecidableBlocker;      // iff level === 'UNDECIDABLE'
  readonly declineReason?: DeclineReason;     // iff level === 'UNKNOWN'
  readonly routing: RoutingDecision;
  /**
   * **Derived, never a literal.** SHA-256 over the rule-table source, the template
   * registry, the transform registry, the configured gate-set identity and the
   * skill-catalogue ids; truncated to 16 hex chars.
   *
   * `VERIFIER_VERSION` sat at `'0.0.1'` across 122 commits and 60+ gate fixes while
   * `ARCHITECTURE.md` §8 named it the mechanism for detecting an oracle regression.
   * Do not repeat that: assessments are comparable only at equal `scorerVersion`,
   * and the version must move on its own.
   */
  readonly scorerVersion: string;
}
```

### 8.3 The dep, and the "not scored" value

Follows `RunTicketDeps` (`runner/src/types.ts:524-576`) exactly.

```ts
/**
 * Score a ticket's difficulty and risk. **Advisory unless `difficultyPolicy` says
 * otherwise.**
 *
 * Absence means **not scored**, which is never the same as "scored easy". The
 * runner therefore carries a discriminated `DifficultyOutcome` rather than
 * `DifficultyAssessment | undefined`: round 10's `EMPTY_REGRESSION` →
 * `UNMEASURED_REGRESSION` is the precedent, and six fields in this repo have
 * already defaulted to the wrong side.
 *
 * A scorer that throws becomes `{ scored: false, why: 'threw', detail }` and the
 * run continues at policy default — the standing convention that an injected
 * dependency's failure is a typed value, never an exception. **Wrap the call in
 * try/catch:** `deps.classify` (`run.ts:172`) is the one dep that is NOT wrapped,
 * so it is the wrong local model to copy.
 */
readonly scoreDifficulty?: (input: DifficultyInput) => Promise<DifficultyAssessment> | DifficultyAssessment;

/** Default `'advisory'`. `'route'` is opt-in and gated on confidence (§9.2). */
readonly difficultyPolicy?: 'advisory' | 'route';

export type DifficultyOutcome =
  | { readonly scored: true; readonly assessment: DifficultyAssessment }
  | { readonly scored: false; readonly why: 'no-scorer' | 'declined' | 'threw'; readonly detail?: string };
```

> **Implementer note.** Make `?? 'D0'` unrepresentable. Every consumer switches on `scored`; a test asserts no call site coerces a `DifficultyOutcome` to a level with a default.

---

## 9. Routing: how the two axes combine

### 9.1 The table

Routing decides **what to spend** and **who reviews**. It never decides correctness.

| | R0/R1 | R2 | R3 |
|---|---|---|---|
| **D0** | run; standard review | run; review must name the test-hook and house-style warnings | run; **design or component-owner** review; never auto-merge |
| **D1** | run with model budget | run; **stricter review** — model patches are whole-file and unscanned for test hooks | prefer human-authored; run only to produce evidence |
| **D2** | run with skill loaded; expect refusal | run; escalate with precedent + skill citation | do not spend model; escalate with evidence |
| **D3** | **escalate immediately with collected evidence** | escalate | escalate |
| **UNDECIDABLE** | escalate to **bot maintainers**, naming the missing capability | ← | ← |
| **UNKNOWN** | run at policy default and **record the outcome** | ← | ← |

The `UNKNOWN` row is deliberate: the right response to "I don't know" is to run and harvest the label, not to refuse. That is the only mechanism by which the labelled set grows (§13.3).

```ts
export interface RoutingDecision {
  readonly runPipeline: boolean;
  readonly allowModelProvider: boolean;
  readonly reviewTier: 'standard' | 'strict' | 'owner-sign-off';
  readonly escalateTo: 'none' | 'ticket-owner' | 'bot-maintainers';
  /** True only for UNDECIDABLE — refuse before step 4 opens a browser. */
  readonly shortCircuitBeforeSubstrate: boolean;
}
```

### 9.2 What policy may act on

**Only `confidence: 'high'` may change behaviour.** A `medium` D0 skips nothing; a `medium` D3 does not suppress the model. This is *"I could not look is never a pass"* applied to routing, and it is why C22 exists as a separate rule capped at `medium`.

---

## 10. Where it plugs in, and what it may short-circuit

### 10.1 Call sites

Steps are `PIPELINE_STEPS` (`runner/src/types.ts:48-61`), implemented across `run.ts:150-1141`. The scorer is called at up to four points, re-scoring with a richer input; the last wins and all are retained.

| Stage | Call site | Available |
|---|---|---|
| `ticket-only` | before step 1, or from `wcag triage` with no runner | ticket prose only |
| `key-known` | after step 1 (`run.ts:201`) | `compileKey`, catalogue facts, raw phrases. **Guaranteed pre-browser.** C1, C6, C8, C9 fire here |
| `spec-compiled` | after step 3 (`run.ts:351`) | assertion kinds, target selector, scope, `configuredGates`. **C2–C5, C7 fire here.** Still pre-browser when step 2 needed no page (`resolutionNeedsPage`, `resolve.ts:254-270`) |
| `baseline-measured` | before step 7, where `fixRequest` is built (`run.ts:487-494`) | matched node count, fingerprint, before-scan size; the probe runs here. **The routing decision policy acts on** |

### 10.2 What it may short-circuit — and the argument

Exactly **two** things, only at `confidence: 'high'`:

**(1) Refuse before step 4 when `level === 'UNDECIDABLE'`.** Strictly a gain. Today an undecidable key opens a browser, runs a baseline, and escalates at step 5 with a cause that blames the *ticket* — round 16's `act:afw4f7` returned `BASELINE-DID-NOT-REPRODUCE` on a substrate measured healthy, and the name-absence case burned 21.5 s and 28.7 s reaching `UNRESOLVABLE-SELECTOR` twice. Short-circuiting saves the browser work and, more importantly, **produces the right cause and routes to the right owner** — bot maintainers, not the ticket's assignee.

**(2) Suppress the *model provider* at step 7 when `level === 'D3-HUMAN'`.** Not the codemod — that still runs, because a deterministic patch is free evidence. The run becomes an evidence-collection run and escalates with the baseline and scan attached.

**Is burning 110 s on a model attempt still correct for "needs a human"? No — and the answer differs by level, which is the whole reason the levels are separate.**

- **D2-HARD: spend it.** The class is defined by behaviour, and behaviour is exactly what G6 decides, so a wrong model patch **fails a gate**. The record supports the attempt: all three FIX-REFUSED tickets (5192, 5071, 4584) were this class and the model solved all three, oracle-verified, at 38–110 s, with 0 false PASSes and 0 scope violations. n=3 is not a rate, but the downside is bounded — a typed refusal at worst, inside the existing 300 s timeout — and the vacuity guard plus G5 stand behind it.
- **D3-HUMAN: do not.** The class is defined by ground truth the oracle does not hold, so **the oracle is not a brake.** `namePattern: '.+'` verifies a name exists, never that it describes the control; 4569's `"Add Approval"` passed every gate. Spending 110 s does not buy a filtered candidate — it buys a fluent, plausible, gate-green patch a human must now catch by reading. That converts bot time into reviewer risk, the worst trade in the system.
- **UNDECIDABLE: emphatically not**, and today's behaviour is actively misleading.

### 10.3 What it may never do

Skip or reorder a gate · skip the baseline · skip the vacuity guard · skip G5 · alter a verdict · alter the spec or `specId` · alter `expectedAssertionIds` · promote anything. **A D0 assessment must reduce no work at all** — the fast path is already fast, and letting "easy" skip a check is exactly how difficulty would leak into correctness.

The asymmetry is the safety property: **the mechanism may only reduce work that would produce a *patch*; it may never reduce work that produces *evidence*.**

---

## 11. Prerequisite work in other packages

Five changes this design depends on. None is in the oracle; each is independently useful.

1. **A key → transform → params mapping, exported from `packages/codemod`.** `transformsForKey(key): readonly TransformId[]` (many-to-many) plus a declared param mapping per transform, and a pure `probe(transformId, files, params)` entry point. Raw material is scattered across each transform's doc-comment (11 of 17 name an ACT rule id in prose), `eval/phase4`'s `CASES` (10 rules), and `eval/phase5`'s `COVERAGE` (6 keys); the six DMSMVR-driven transforms have no ACT rule id at all. **This is the highest-value prerequisite and it pays twice** — it is also what stands between "the caller names the codemod" and an unattended orchestrator.
2. **Declared human-ground-truth classes.** Lift `ROADMAP.md` Phase 4's carve-outs into a template property: `humanGroundTruth: true` on `act:23a2a8` (alt text — "ground truth is in pixels") and on any template with no specific target. C10 has no data source today.
3. **Declared visible-design-change transforms.** `strengthen-text-contrast` "always changes a visible brand colour, so its diff goes to a PR with design sign-off and never auto-merges" lives only in prose. Make it `visibleDesignChange: true`, and let §3 read it. This also makes an existing never-auto-merge rule enforceable rather than remembered.
4. **Caveats on the three remaining cannot-confirm rules.** `CALIBRATION.md` measures `80af7b` 2/6, `bc659a` 1/3, `afw4f7` 1/9 as unable to confirm a fix; only `cae760` carries a `caveat` today. C9 needs all four.
5. **Type the `strengthen-text-contrast` skips**, or exclude it from D0. Its gradient/alpha/opacity/unparseable paths use `notes.push('skipped …')` rather than a refusal, so the probe would report a patch for a transform that silently skipped the hard nodes.
6. **A gate-set identity.** The mechanism needs "which gates will run" as data. The gate-parity work in flight should expose a named, versioned set with per-gate `appliesTo` kinds. Until then, read the array the caller composed — never a hardcoded list.

---

## 12. Output surfaces

### 12.1 Step record

`StepRecord` is `{step,index,status,detail,durationMs}` (`runner/src/types.ts:65-73`), built by `record(step,status,detail,since)` at `run.ts:118-126` and **returned, never logged**. Add a 5th optional parameter rather than changing arity at all 14 call sites; carry `difficulty?: DifficultyOutcome` on `RunResult`.

Rendered (`eval/phase5/live-apex.mjs:194` is the canonical formatter):

```
 3. compile      ok         act:afw4f7 → 1 assertion(s) [difficulty: UNDECIDABLE/no-gate-for-kind · risk R1 · high]
 7. fix          ok         codemod:name-toolbar-actions [difficulty: D0/transform-applies · risk R2 · high]
```

With no scorer injected the segment reads `difficulty: off`, matching the ledger's `ledger: off` convention. **It must never be silently absent.** `eval/phase5/run.mjs:276` renders only `${index}:${step}:${status}`, so `results.json` stays byte-identical — which is what keeps the standing hashes stable (§15 test 7).

### 12.2 PR body

`renderBody` composes a literal section array at `scm-adapter/src/render.ts:193-208`. Insert between `renderResolvedParams` and `renderTestHooks`.

**Heading: `## Expected effort` — not "Difficulty".** This is correctness-critical wording, not style. A `## Difficulty: trivial` badge is read as a claim about *this patch*, and it makes a reviewer skim. The level is a cost estimate made *before the patch existed*.

```markdown
## Expected effort

- **Level:** `D0-DETERMINISTIC` — a deterministic transform produced this patch; no model was involved.
- **Risk:** `R2-BROAD` — 10 matching nodes; 2 test selectors must change in this commit.
- **Basis:** rule `transform-applies`, confidence `high`, scorer `a91c4f20e8b3d517`.

_An estimate of effort and blast radius, made before the patch existed. It is not a statement about
whether this patch is correct — that is what the gate results above say._
```

Constraints from the file's own header (`render.ts:1-13`): byte-identical output for identical input — sort every record, no wall-clock, no random. Put every token through `codeSpan` (`render.ts:408-412`). Interpolate no page-derived string; the prose above is runner-authored. `PrReady` is `runner/src/types.ts:653-668` and `scm-adapter` imports the real runner types, so the field costs one re-export.

### 12.3 Escalation comment

`renderEscalationComment` (`jira-adapter/src/report.ts:227-242`). `escalationEvidence` (`:209-218`) is **generic** — anything outside `ESCALATION_BASE_KEYS` is serialised into the `{code:json}` block automatically, so a `difficulty` field on an escalation *variant* appears with no renderer change. For `renderPrReadyComment` (`:244-268`) add an explicit bullet wrapped in `wikiInline` (`:155-181`), which inserts U+200B after every `[` and `{` so Jira cannot render mentions, links or macros.

**One new escalation kind**, because folding this into an existing one recreates the defect:

```ts
| (EscalationBase & {
    kind: 'ORACLE-CANNOT-DECIDE';
    compileKey: string;
    blocker: UndecidableBlocker;
    /** The assertion kinds with no gate, and the gate that would decide each. */
    missing: readonly { readonly assertionKind: string; readonly wouldNeedGate: string }[];
    assessment: DifficultyAssessment;
  })
```

`action`, in convention (imperative, unblocking action first, names the capability by path):

> `Wire the gate that decides "rule" assertions (createRulesGate/G1) into this call site, or route this ticket to a human. This is a capability gap in the bot, not a defect in the ticket — do NOT re-file it as unreproducible.`

The union has **17** variants; three comments still say "thirteen" (`runner/src/types.ts:14`, `jira-adapter/src/report.ts:8` and `:225`). Adding an eighteenth is the moment to correct them.

---

## 13. Validation plan

### 13.1 The sample-size problem, stated plainly

- **10 eval tickets** (`eval/fix-agent/phase5-fallback-results.json`) — 7 codemod / 3 model, with per-ticket provenance.
- **3 live Apex tickets** (HANDOFF §5 rung A) — 4196 codemod 27.1 s, 4569 model 110.1 s, 5192 model 82.9 s. **These overlap the 10 by ticket key**, adding wall-clock, not cases.
- **5 Rung-B synthesized tickets** — 0 fixed / 5 refused / 0 wrong outcomes, live-classified, uncontaminated by replay.
- **Wall-clock**: ~1.0–1.3 s codemod vs 38–110 s model.

**That is ~15 distinct tickets, not 18, and they are not independent. No rate can be computed from them.** `PHASE3.md` §8 establishes the general form — 9/10 correct gives a 95% Wilson interval of roughly [60%, 98%], and two arms paired over 10 items cannot be separated — and it applies unchanged. **A separate AI-systems audit owns eval methodology (held-out sets, power, A/B design); this section defines only the hooks that mechanism needs and does not restate the theory.**

One claim needs **no** validation and must not be dressed as a prediction: **the D0/D1 boundary is a definition, not a forecast.** "A transform produced a patch" is the *cause* of the 1.3 s outcome, not a correlate. Reporting a correlation there would be circular. The genuinely open boundaries are D1/D2/D3 — and there n=3.

### 13.2 Hooks to ship with

1. Every assessment persists into the run record (and the ledger when one exists), including `scorerVersion` and the full `SignalRef[]`, so a back-test is reproducible.
2. **Advisory is the default**, and the default path must be byte-identical to today — the bar `learn/L0-ledger`, `learn/L1-recall` and `learn/FP-abstain` all held (standing artifact hashes unchanged: `55902f01…`, `a764f1a8…`, `e47341fa…`).
3. `--difficulty-policy advisory|route` as the **only** variable for an A/B, following `eval/ledger/ab.mjs`'s instrument-before-feature discipline.

**Advisory-first is the experimental design, not caution.** In advisory mode the assessment cannot have influenced the outcome it will be scored against, so the accumulating record is an uncontaminated labelled set. Ship in `route` mode first and every later measurement is confounded by the mechanism's own effect.

### 13.3 Measurements, in order

**M1 — the falsifier. Run it before writing code; it costs minutes.** Replay the three known refusals (5192, 5071, 4584) and **record the emitted `RefusalKind` for each.** The whole of C13–C19 rests on the claim that the *kind* discriminates. 5192's documented text (`existing-behaviour: … already binds keydown`) matches. The other two do not obviously: 5071's reads *"the fix is app-specific overlay state management"* and 4584's *"a browser-supplied confirm() is not an element in the page"* (`decisions/0003` §2) — the second sounds like `target-not-found`, which C17 routes to `UNKNOWN/baseline-suspect` even though the model in fact solved it. **If the kinds do not carry the discrimination, the spine of this design is wrong and everything downstream is wasted.** Cheapest test that can kill the design.

**M2 — the pinned agreement table.** Assign each of the 10 eval tickets an expected `(level, rule)` and pin it as an exact-number test in the repo's idiom, where a move is a finding rather than a test to relax. Not a statistical claim — the same epistemic status as `eval/phase2`'s 7/2/1: an existence proof that can only fail.

**M3 — the Rung-B back-test.** Score the five uncontaminated Rung-B tickets from the features available at classify time and compare against the recorded outcome (5 refused, 0 wrong outcomes, classifier 5/5 with expert triage). Expect all five in `UNDECIDABLE` or `D3-HUMAN` — **none in D2** — since none was a fixable defect. Closest thing to a held-out set that exists, and the first result that is not circular.

**M4 — the disagreement table; the first genuinely informative measurement.** A staff accessibility engineer is producing a domain rubric independently. Score the same ~15 tickets under both and publish the **disagreement cells**, not an agreement rate — at n=15 a percentage is meaningless, while a table of specific divergences is a real finding, and because every level is produced by exactly one named rule each divergence localises to a rule id. Shapes worth watching for: tickets the rubric calls hard that the probe fixes in 1 s (the mechanism is right; the intuition is over-cautious), and tickets the rubric calls easy that fall into `UNDECIDABLE` (the mechanism is right; the capability gap is invisible to a domain expert).

**M5 — the ledger back-test, once n ≥ 30.** Re-score historical runs from stage-appropriate features only, never from the outcome, and compare predicted routing against recorded outcome, provenance, wall-clock and escalation cause. This grows n without new engineering, and advisory mode is what makes it valid.

---

## 14. Failure modes of the mechanism itself

| Failure | Concrete shape | Cost | Detection |
|---|---|---|---|
| **Over-estimate** | C21 fires for a key whose transform would have applied | a model call, or an escalation, where 1.3 s would have done. Cheap and visible per instance; at volume the value proposition hollows out — *"the bot escalates everything"* | outcome PR-READY below predicted cost; queryable from the run record |
| **Under-estimate** | C13 fires on a probe patch that is semantically wrong (or on `strengthen-text-contrast`'s untyped skips, §11.5) | bounded model time. **The real harm is social:** an "effort: trivial" label biases a reviewer into skimming a patch that needed reading. Mitigated by §12.2's wording and by never lowering `reviewTier` below `standard` | reviewer rejection with the level recorded — requires the human-feedback loop `ARCHITECTURE.md` §6 specifies and nothing has built |
| **Undecidable filed as hard** | C4 skipped, or reading a constant instead of the configured set | **worst of the four, because it is silent.** The capability gap never gets fixed; the backlog grows with the wrong diagnosis. Exactly the defect that motivated this mechanism, reproduced one layer up | only by test 4 (§15) — which is why that test is the highest-value one in the set |
| **Hard filed as undecidable** | an over-broad C4 — a gate present but its `appliesTo` mis-declared | a fixable ticket escalated to bot maintainers as a capability gap; wasted engineering triage | self-correcting (the engineer looks and finds nothing missing), but log it: a recurring false `no-gate-for-kind` means the coverage manifest is wrong |
| **Probe side effects** | a transform that writes during the probe | puts the scorer on the fix path and corrupts provenance | test 11; transforms are pure today and the test keeps them so |
| **Probe picks the fix** | the probe's patch reused at step 8 | the scorer becomes an author; provenance lies | test 11 (distinct identity) |
| **Version drift** | `scorerVersion` hardcoded | the `VERIFIER_VERSION = '0.0.1'` failure repeated | test 8 |
| **Silent absence** | a consumer writes `assessment?.level ?? 'D0'` | "not scored" becomes "easy" — the `EMPTY_REGRESSION` failure | test 5; the discriminated union makes it unrepresentable |

---

## 15. Tests that lock the behaviour

To the repo's standing bar: **red on the pre-fix build, demonstrated by executing both** (`DEFECTS.md`, Verification bar 1).

1. **Totality and uniqueness.** Property test over the enumerated feature space: exactly one level and exactly one `DifficultyRuleId`; never zero (C23 is the floor), never two.
2. **Exhaustive `RefusalKind` mapping.** A `switch` with a `never` check; adding an 11th kind in `packages/codemod` must fail to compile here.
3. **Precedence.** A record satisfying both a decidability veto and a difficulty rule yields `UNDECIDABLE`. Red-before: reorder the cascade.
4. **Gate-set coupling — the highest-value test in this set.** With a configured set lacking G1, assert every `engineRule`-derived key flips to `UNDECIDABLE/no-gate-for-kind`, naming `rule` and `createRulesGate`; add G1 back and assert they leave. Pin the count at **13**. Do the same for G7 and `act:afw4f7`. *This is the test that would have caught round 16.*
5. **Not-scored is not zero.** No consumer coerces a `DifficultyOutcome` to a level with a default; `{scored:false}` propagates to `difficulty: off` and to no PR section.
6. **Oracle blindness.** The §1.1 `rg` proof as an executed test, plus type-level assertions that `RunOptions` / `VerifyResult` / `AssertionSpec` have no difficulty member and that `computeSpecId`'s input does not.
7. **Default path byte-identical.** With no scorer injected, `eval/phase2/results.json`, `eval/fix-agent/phase5-fallback-results.json` and `derived/calibration-full.json` hash unchanged.
8. **`scorerVersion` moves, and only when it should.** Change one rule → version changes; change nothing → two runs give identical versions and byte-identical assessments.
9. **Name-absence prediction without a browser.** DMSMVR-4569 with a name-phrase param and no caller selector → `UNDECIDABLE/target-unresolvable` at stage `spec-compiled`, asserting **zero** browser launches. Red-before against a build without C7, where it costs 21.5–28.7 s and returns a cause pointing at the resolver.
10. **Confidence bounds.** Stage `ticket-only` never emits D0 and never exceeds `low`; `medium` never sets `shortCircuitBeforeSubstrate` and never clears `allowModelProvider`.
11. **Probe purity and non-authorship.** With probing enabled, the filesystem is unchanged after scoring, and the probe's `Patch` is not the object applied at step 8 (distinct identity; provenance carries no probe marker).
12. **Loop eligibility.** All five page-scoped `act:` keys (`b5c3f8`, `bf051a`, `2779a5`, `b4f0c3`, `bc659a`) → `UNDECIDABLE/not-loop-eligible`; the other 18 and all 7 patterns do not.
13. **Pinned agreement table.** The 10 eval tickets with expected `(level, rule)` as exact-number assertions — a move is a finding.
14. **Render determinism.** Two `renderBody` calls with the same `PrReady` are byte-identical, including `## Expected effort`.

---

## 16. Implementation order

| # | Step | Exit condition |
|---|---|---|
| 0 | **M1: replay the three refusals; record the emitted `RefusalKind`** | C13–C19 confirmed or corrected **before any code is written** |
| 1 | §11.1 key→transform→params map + pure `probe()`; §11.2–11.5 declarations; plumb `refusalKind` through the runner seam instead of flattening to a string | `transformsForKey(key)` exists; the four declarations land; the `[kind]` prefix is no longer re-parsed anywhere |
| 2 | `packages/difficulty`: types, cascade, derived `scorerVersion` | tests 1, 2, 3, 8, 10 green |
| 3 | Decidability block (C0–C10) wired advisory at stage `spec-compiled` | tests 4, 6, 9, 12 green; test 7 byte-identical |
| 4 | Probe block (C13–C19) at stage `baseline-measured` | tests 11, 13 green; M2 pinned |
| 5 | Risk axis and `RoutingDecision` | test 14 green |
| 6 | Surfaces: step record, `## Expected effort`, `ORACLE-CANNOT-DECIDE` | test 5 green; the "thirteen"→"seventeen" comments corrected |
| 7 | `policy: 'route'` behind an explicit flag | M3 published; short-circuits gated on `high` |
| 8 | Ledger signals C11/C12 | only after a ledger branch merges |

Steps 0–3 pay for themselves immediately: they convert a class of misdiagnosed escalations into correctly-routed capability gaps, and they save a browser launch on every ticket that was never going to run. Step 1 pays twice, because it is also the orchestrator's missing piece.

---

*Prepared read-only against `main` @ `b1c6f0c`. `.worktrees/gate-parity` and `.worktrees/jsx-reparse` were not entered. No build, install, or test suite was run.*

**[VERIFY] — two claims a build would settle:** (1) the emitted `RefusalKind` for DMSMVR-5071 and 4584 (M1); (2) that `probe()` over all *k* candidate transforms for a key is side-effect-free in practice, not merely by construction.
