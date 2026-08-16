# WCAG Fix Bot — Engineering Plan

**Frame:** design-review discipline, explicit quality bars, operational readiness, a ranked risk register, and a clear-eyed read on what one person can deliver. Every substantive claim is grounded in a file I read; paths are inline. Where I infer past the evidence, I label it.

**Repo state as read:** `main` at `b1c6f0c`. **No git remote.** 122 commits, one author, all dated 2026-08-12/13. ~28.7k lines of package source, ~19.2k lines of tests, ~7.1k lines of root documentation, 6 third-party runtime dependencies. Thirteen packages; the `adapters/*` and `services/*` globs in `pnpm-workspace.yaml` match nothing.

---

## 0. The verdict in one paragraph

The oracle is a genuinely serious piece of engineering — the verdict ladder, the read-only/mutating split, the vacuity guard with revert-and-recheck, and content-addressed regression identity are all better than what I would expect from a team of five, and each exists because a measured false-PASS forced it. The system's central invariant (the verifier never talks to a model and never learns) holds structurally. What does **not** hold is the invariant one level down, which ARCHITECTURE.md §0 states as principle 1: *one oracle, three call sites*. Gate composition is a caller concern, and the consequence is that **the unattended pipeline runs a strictly weaker verifier than the demo and than the eval harnesses that certify it** — to the point where 13 of the 23 ACT rule templates are structurally undecidable in `runTicket`. That gap, plus a transform that still reproduces a previously-shipped source-corruption defect, is where the next month of engineering belongs.

---

## 1. Architecture assessment

### 1.1 What is genuinely well-built

**The verdict ladder fails closed, in a deliberate precedence order.** `packages/a11y-verify/src/verdict.ts:156-357` runs eight ordered checks: any gate-level `inconclusive` → INCONCLUSIVE outright (carrying surviving failures forward as *"observed before the gate failure"*); then failures; then an expected-but-missing regression check; then undecidable assertions; then **reconciliation** — every `expectedAssertionIds` entry must be `pass` or `fail`, with `inapplicable` counting as undecided; then zero-passing-assertions; then an undeclared run. The comment at :291-294 names the thing most verification systems get wrong: an assertion id that *"appears in no gate output at all… is the purest false-PASS there is, since nothing anywhere records that it was skipped."* That single decision is why the composition gap in §1.2 produces a wrong *escalation* rather than a wrong *merge*. `expectedAssertionIds` is required in `VerdictInput` (`verdict.ts:45-59`), so a caller cannot opt out of the reconciliation.

**The read-only/mutating split is structural.** `verify()` ignores caller order and partitions on `mutatesPage` (`index.ts:282-285`), and throws on any gate that does not declare it (:259-269). Real execution order is therefore {G1, G2a, G2b, G4, G7, G8} then {G3, G5, G6}. This exists because it was violated: an `aria-expanded: true` assertion passed only because G6 had clicked the trigger. D3 then found the flag optional with `undefined` sorting to the dangerous side; it is now required, and `test/mutates-page-declaration.test.ts` sweeps every shipped gate to confirm it declares its real value. The premise was independently measured — read-only gates leave `outerHTML`, `activeElement` and scroll byte-identical.

**The vacuity guard is the strongest idea in the system.** Step 10 does not re-check the fix; it *reverts the patch, requires the defect to come back, and re-applies* (DEFECTS.md D9). D9's residual then closed the half nobody had written down: the revert side fails closed and was named in three documents, while the identical race on the *re-apply* side failed **open** — step 11 would diff a page the patch never reached against a scan of that same page, report G5 clean, and ship. Both sides now settle through `deps.substrateSettleMs`, and the settle is a bounded loop of real verifications (`run.ts:410-424`), not a sleep. The validation method was right too: five deliberately misbehaving reverters, none of which can buy an unearned PR-READY.

**G5's identity scheme was decided by measurement.** ADR 0002 measured axe ancestry (3 distinct keys for one unchanged element under sibling insertion) and generic xpath (2), then installed IBM Equal Access 4.0.30 and **read its `BaselineManager.js` source** to confirm it reduces every issue to `{ruleId, xpath}` — positional by construction — then removed the dependency after the inspection. `ax/identity.ts` is content-addressed on rule + author-controlled attributes + role, excludes text (a fix legitimately changes it), filters React `useId`/MUI ids, and diffs as a **multiset** so one broken button becoming two is not zero new violations. Refusing to build the gate until identity was settled was the right call.

**The write boundary is on the path.** `checkScope` (`packages/assertion-spec/src/scope.ts:76-101`) normalises before matching so a traversal segment cannot satisfy a glob by prefix, and deny beats allow. `schema.ts:341` rejects catch-all globs *semantically* — strip `**`/`*`/`.`/separators/brace-alternatives, then require a literal segment. `fix-agent` runs it a second time at `provider.ts:391` before the runner's step 8 does, and the SCM adapter routes its file list through the same function rather than reimplementing it.

**`specId` makes "the agent may not edit its own test" structural.** `canonical()` (`assertion-spec/src/index.ts:8-15`) is a stable stringifier — recursive, `undefined`-dropping, key-sorted — and `computeSpecId` is SHA-256 over everything but the id, truncated to 32 hex chars. `parseSpec` throws on mismatch. The related trap is documented at `schema.ts:360-365`: a zod `.default()` rewrites the object the hash was taken over, so `deniedWritePaths` is `.optional()` and defaults are exported constants. **Adding any zod default or transform is a hash-breaking change** and should be a written rule.

**The fix-agent's containment is the best-engineered part of the authoring side.** The model is spawned via `spawn(binary, ['-p', prompt, '--output-format','text','--trust','--mode','ask'], { cwd: mkdtemp, shell: false })` (`cursor.ts:129`, `:90`) — `--mode ask` is read-only. The scratch cwd is `readdir`-checked for emptiness **before the model's output is even read** (`provider.ts:207-263`), with ENOENT treated as its own refusal (`model-removed-scratch`) and any other errno left as a throw. Output is a strictly-parsed fenced envelope with **allowlisted keys** on both the object and each file (`parse.ts:39-40`), rejecting absolute paths, drive letters, backslashes, `..` segments and duplicates. Ticket prose is wrapped by `ticketFence()` (`prompt.ts:72-76`), which grows the delimiter until it does not occur in the body — a real heredoc-collision defence against prompt injection from a tracker. `MAX_MODEL_ATTEMPTS = 2`, and the one retry is spent **only on an unparseable envelope**; anything the model asserted is terminal. Timeout 300s with a SIGTERM-to-process-group then SIGKILL, settling on `exit` rather than `close` so a backgrounded helper cannot hang the promise. `MAX_PROMPT_BYTES = 120_000` because the prompt is one argv element and Linux caps at 131,072.

**Dependency and determinism discipline.** Six third-party runtime dependencies across thirteen packages: `playwright`, `axe-core`, `@axe-core/playwright`, `@guidepup/virtual-screen-reader`, `zod`, `picomatch`. No agent framework, no vector store, no LLM SDK, no credential. The Virtual Screen Reader bundle is `readFileSync` from `node_modules` and injected via `addScriptTag`, with a shape assertion that throws if the bundle's export clause changed (`simulator.ts:49-77`) — not a CDN. `Math.random()` appears twice, both node-identity stamps, never verdict inputs. The only network in `src` is Playwright's own; the ACT fetchers are one-off scripts.

**"Import the oracle's data; never restate it."** The hand-written `ARIA_ROLES` table disagreed with axe on **46 roles, every disagreement in the deleting direction** — `aria-expanded` omitted from 43 roles axe permits it on, so an ordinary disclosure `<li>` had its state stripped and the deletion reported as a fix. Both tables now derive from `axe.commons.aria` at runtime (`codemod/src/html/aria-allowed.ts:26-35`). This is the most transferable lesson in the repo.

**The abstain taxonomy is a product decision.** Nineteen typed escalation kinds (`runner/src/types.ts:670-868`), each carrying evidence and one `action` sentence, each attacked in three directions in `packages/runner/test`. `INCONCLUSIVE` routes to a human and never to a retry. And the MCP classification tool deliberately declares **no enum** for `key`, pinned by a test, because an enum of valid keys cannot express "none of these apply" and therefore manufactures a confident wrong answer on exactly the tickets that should escalate (PHASE3.md §6). That analysis is better than most production LLM-tool design I have reviewed.

### 1.2 What is fragile

#### (a) The one-oracle invariant is false, and the cost is larger than the repo has recorded

ARCHITECTURE.md §0 principle 1: *"One oracle, three call sites — loop, CI, eval harness run identical code | `a11y-verify` is a versioned package; no gate logic exists anywhere else."* That was enforced for gate **logic** and never for gate **composition** — and composition decides what gets checked. `verify()` takes the gate array as a required caller-supplied parameter (`packages/a11y-verify/src/index.ts:72`); there is no canonical set anywhere in the package.

| Call site | Gates wired |
|---|---|
| `packages/runner/src/run.ts:379-382` **(the loop)** + G5 at `:1240` | G2a, G2b, G8, G6, G5 |
| `packages/mcp-server/src/operations.ts:441-448` (the demo) | G1, G2a, G2b, G8, G7, G4, G6, G3 |
| `eval/phase2/run.mjs:234` | G2a, G2b, G8, G6 |
| `eval/phase4/verify-transforms.mjs:241-245` | G1, G2a, G2b, G7, G6 |
| `packages/a11y-verify/scripts/calibrate-full.mjs:166-180` | G1, G2a, G2b, G7, G6 |

**The consequence nobody has written down: 13 of the 23 `act:` templates are structurally undecidable in the unattended pipeline.** `packages/gate0/src/templates.ts` contains 13 `engineRule(...)` templates and 7 `named(...)` templates. `engineRule` emits `kind: 'rule'` assertions, which **only G1 can decide** — and the runner wires no G1. The `operations.ts` doc comment at :425-428 states the danger in the file that gets it right: *"13 of the 23 `act:` templates delegate to axe, and without G1 those specs would report a confident verdict having checked nothing."* Add the contrast template (`afw4f7` → G7) and every `aria-at`/`announcement` shape (G4/G3), and more than half the ACT key space cannot reach a verdict through `runTicket`.

**Why this has stayed invisible: the eval set is shaped like the gate set.** The ten Phase-2/5 tickets route to `97a4e1` (a `named()` template → `ax-node` → G2a) and to `pattern:` keys (→ G6/G8). Not one of them exercises an `engineRule` template through the runner. So `eval/phase5`'s "7 PR-READY / 3 escalated / 0 false PASSes" is true and tells you nothing about the 13 templates the loop cannot decide. HANDOFF.md §5 records the first time reality intruded — round-16's `act:afw4f7` contrast key died at step 5, **mislabelled `BASELINE-DID-NOT-REPRODUCE`** on a substrate measured healthy, while the same spec through the 8-gate set returns a real `FAIL 3.91:1` for which a transform already exists.

**Third consequence: `verdict.ts:265-267` bakes the drift in.** The comment justifying a conditional regression check reads: *"the Phase 2 eval runs four gates and no G5; escalating those would destroy 7 SOLVED verdicts to fix a defect none of them has."* A reduced gate set has become load-bearing for a headline number. That is how a temporary composition becomes permanent.

#### (b) `VERIFIER_VERSION` is inert

`packages/a11y-verify/src/index.ts:37` is `'0.0.1'`, unchanged across 122 commits, fifteen adversarial rounds, 60+ gate fixes and ten repaired false-PASSes. ARCHITECTURE.md §8 designates it the mechanism for detecting the worst possible bug — an oracle regression — and CALIBRATION.md's closing line says any change to it invalidates comparison with the recorded run. Neither can be true today. It also captures none of what actually changes a verdict: the composed gate set, the *injected* axe build (4.12.1, bundled by `@axe-core/playwright`; the `axe-core@^4.13.0` on the import graph supplies types only), the Virtual Screen Reader version, or the browser build. This is the mirror image of the defect shape the repo hunts: a number that *doesn't* move.

#### (c) The `pattern:` half of Gate 0 has never been calibrated

`calibrate-full.mjs:34` filters to `hasTemplate(tc.ruleId)` over the ACT corpus — 319 of 1,134 cases, all `act:` rules. The seven templates in `packages/gate0/src/patterns.ts:113` never appear. Those seven keys carry **8 of the 10 real Apex tickets** (PHASE3.md §1). So the headline "0/106 false-PASS" covers 23 of 30 templates and excludes the half that decides most real work. The repo is honest at the type level — `patterns.ts:14-16`: *"A pattern is not a rule and deliberately does not pretend to be one: it has no `actRuleId`, because inventing one would make the spec claim ACT-calibrated provenance it does not have"* — but the headline is quoted without that qualifier throughout ROADMAP, HANDOFF and CLAUDE. And the rung-B live hunt already measured the exposure: **three of the seven** (`focus-moves-into-region-on-open`, `dialog-focus-management`, `composite-arrow-boundary`) *would have FAILED a correct widget*.

#### (d) Four live "I could not look is never a pass" residuals, in G6 and G8

This repo has fixed this exact shape six times and names it as its dominant defect class. Four instances are still live:

- **`packages/a11y-verify/src/gates/dom.ts:136-142`** — a `count: 0` assertion PASSes when the selector matched nothing, with `actual: "no element matches <selector>, as asserted"`. Nothing cross-checks that the selector is well-formed or that the element family exists. **This is the PASS path for `pattern:generic-wrapper-has-no-aria-label`** (`patterns.ts:281`). A stale or misspelled selector is byte-identical to a fixed page. That is a vacuous PASS on a shipped pattern key.
- **`gates/behavior.ts:1100-1109`** — `focus-visible-at-every-stop` confirms the style prefilter with a pixel check, and `paintsOnFocusNow` returns `undefined` from a bare `catch` (`:1542-1544`), a failed blur (`:1496`), a zero/clipped rect (`:1470`, `:1483`) or a decode mismatch (`:1518`). `undefined` keeps the prefilter's `true` → the stop counts as focus-visible → PASS. The comment at :1475-1477 acknowledges the asymmetry as by design.
- **`gates/behavior.ts:1579-1591`** — `waitForDismissed` maps *any* locator error to "dismissed" via `.catch(() => true)`, which is the PASS branch for `escape-closes` and `focus-returns-to-invoker`. A detached execution context or a mid-poll navigation reads as a correctly-closing dialog.
- **`gates/behavior.ts:369-373` and `:646-652`** — `expanded-state-flips` with no `aria-controls`, and `activation-moves-focus-to-target` with no `bypasses`, both return `status: 'pass'` while their own message says the substantive property *"was NOT checked."* Honest text; the verdict still counts it as a pass.

#### (e) A transform still reproduces the source-corruption defect that was declared fixed

`packages/codemod/src/html/tags.ts` now has a real guard — `endOfTag()` (`:66-93`) scans characters tracking quote state and JSX `{}` brace depth so a `>` inside an arrow function cannot terminate a tag, and `inertRegions()` (`:47-58`) skips comments and script/style bodies. **It was applied to the six batch-2/3 removal transforms and not to the insertion transforms that shipped the original defect.** `packages/codemod/src/transforms/name-toolbar-actions.ts:49` is still `/<button\b[^>]*>/g`, feeding `setAttribute` at `:78`, and `attrs.ts:129-131` inserts before the tag's last character. On `<button data-action="Save" onClick={() => save()}>` the regex truncates at the arrow's `>`, `getAttribute(tag,'data-action')` still succeeds (the attribute precedes the arrow) so the guard at `:70-73` does not fire, and the emitted tag is `<button data-action="Save" onClick={() = aria-label="Save">`. `name-card-icon-buttons.ts:61,81` uses the same idiom and is saved only by accident — it looks up `class`, which JSX spells `className`. `elementExtent` (`edit.ts:51-65`) has a second residual: its self-closing test runs on a possibly-truncated tag.

**There is no re-parse, no syntax validation, no format check anywhere in `packages/codemod`.** The structural guards that do exist are about *edit bookkeeping* — overlapping edits refuse, byte-identical edits are dropped, a claimed change with a zero diff refuses, staleness is checked before the first write. None of them can see a syntax error. And `eval/phase4/verify-transforms.mjs` cannot either: it grades against ACT fixtures that contain **zero JSX** and zero `>`-inside-an-attribute cases. This is the corpus-green-while-source-corrupted case the repo already documents, still live in the insertion direction.

#### (f) Provenance claims that no artifact backs

`ARCHITECTURE.md:230` and `:599` both state that `aria-at-data` is *"pinned to a commit"*. **No SHA, tag, or fetch date exists in the package** — the only provenance string is `generatedFrom: 'w3c/aria-at tests/apg'` (`scripts/build-data.ts:193`). The ARIA-AT corpus is the evidence route the entire no-screen-reader thesis rests on (393 of 395 priority-1 assertions satisfiable without a real AT), and it is vendored but not reproducibly pinned. `act-corpus` handles the identical problem honestly by contrast — `README.md:47-50` makes `data/raw/` itself the pin and says so. Relatedly, `aria-at-data`'s Python regeneration path is dead: `scripts/extract.py:15` opens a `pattern_names.txt` that does not exist and reads `scripts/assertions/` where the CSVs live under `data/raw/`; `classify.py:238` reads an absent `master_assertions.csv`. `classification.csv` is effectively hand-maintained.

#### (g) Smaller but real

- **Calibration cannot see G3 or G4.** No template emits `announcement` or `aria-at` assertions, so the headline covers neither. G4 carries the thesis and sits outside the instrument that validates the oracle.
- **Keyboard verification is Chromium-only.** Firefox never returns focus from an iframe to the parent document; WebKit will not Tab to a plain button without macOS Full Keyboard Access, which Playwright does not expose. G2b is Chromium-only because CDP is. Both abstain accurately — the right behaviour, and a real coverage ceiling.
- **`patchedSubstrateUrl` is the one channel where authoring selects what the verifier reads.** `codemod/src/runner-adapter.ts:187-194` derives it from an authoring-side hint; `runner/src/run.ts:737` verifies that URL. Guarded (the applier's return wins; `NO-PATCH-APPLIER` names `wouldHaveVerified`; the vacuity guard compares it against `baselineUrl`) and unreachable by the *model* (`parse.ts`'s key allowlist), but reachable by a caller or a transform.
- **Mutable module state in `codemod`.** `TRANSFORMS` is not frozen anywhere; six module-level `/g` regexes carry `lastIndex`; `eachOpenTag` is not re-entrant (`wire-existing-label.ts:91` calls it from inside a loop over it — sequential today, unguaranteed).
- **The live `--classify` path cannot handle the highest-volume ticket class.** `runner/src/resolve.ts` matches by role + accessible-name substring, and a name-absence ticket's whole defect is the empty name. Measured twice, identically (HANDOFF §4). Not flake, not a resolver bug — a design corner on the class the backlog is dominated by.
- **`@guidepup/virtual-screen-reader` is `^0.32.1`** — a pre-1.0 dependency on the oracle's critical path, caret-ranged.
- **Two round-16 findings are designed, not built**: the whitespace-only-hunk guard in `fix-agent` (the model corrupted whitespace at three sites across two independent runs, **semantically inert so no gate sees it**), and runner hardening for a substrate that restarts rather than hot-reloads — 5000ms hard-coded readiness, no settle at step 9, and the failure escapes `runTicket` as an uncaught `TimeoutError` with **no restore**, leaving someone's tree patched.
- **D15's residual is a class.** Any caller supplying its own `openSession` can repeat "measure the login page and call it a reproduced defect." A shared authenticated-opener helper would close it; it does not exist.
- **Two stale in-repo claims**: `assertion-spec/src/schema.ts:357-359` says "no runner enforces any scope field today" (step 8 does), and `packages/codemod/src/types.ts:201` / `fixer.ts:5` describe transforms as "a regex, a ts-morph pass or anything else" — today it is 100% regex over raw strings, with no AST library in the package's dependencies at all.

### 1.3 What is missing

- **No CI.** No `.github`, no CI configuration anywhere. The four gates that define correctness run only when a human remembers.
- **No git remote.** The entire product exists on one laptop, unbacked — including `eval/phase1/cases/*.diff` (proprietary Apex source) and `tickets/*.json` (internal Jira prose), both committed deliberately with the decision point flagged in COMPLETENESS.md as something to settle *before* a remote exists.
- **No orchestrator, no queue, no concurrency.** A grep for `Promise.all|p-limit|worker|pool` across `runner`, `cli` and `mcp-server` returns zero production hits. `runTicket` is strictly sequential and there is no multi-ticket driver anywhere. Concurrency exists only in offline scripts — and `calibrate-full.mjs`'s six workers with **one browser context per case** is the proven shape to copy.
- **No persistence, observability, or cost accounting.** ARCHITECTURE.md §8's schema does not exist. `budget.perTicketUsd` is config prose. Model cost belongs to Cursor and is invisible.
- **No redaction anywhere.** `JIRA_TOKEN`/`JIRA_EMAIL` are read from `process.env` at call time with nothing cached or logged (`jira-adapter/src/http-transport.ts:29-42`) — good — and one test asserts the token does not leak into error text. But there is no scrubbing helper, and D7's rule ("treat the stored session as a credential: never log it, never write it into a spec") is enforced by care.
- **No held-out eval set.** COMPLETENESS.md: *"Held-out set: none yet."*
- **`act-corpus` is not a workspace package** (no `package.json`), so `pnpm -r build/test` never touches it, and its Python derivation scripts are referenced by no script entry.
- **The model path has zero automated coverage against a real model.** `packages/fix-agent/test/provider.test.ts` uses a `FakeInvoker` and never runs `cursor-agent`; the only real-model harness is `eval/fix-agent/smoke.mjs`, hard-gated on `RUN_CURSOR_INTEGRATION=1` and in no `pnpm test` path.
- **Two architecture packages do not exist**: `@wcag-bot/pattern-library` and `@wcag-bot/context-pack`.

### 1.4 Do the two load-bearing ideas hold up?

**Oracle/authoring separation: yes, and it is stronger than claimed — but it is a fact, not an enforced property.** `packages/a11y-verify/package.json` does not depend on `fix-agent` or `codemod`; grepping `a11y-verify/src` for `spawn|child_process|anthropic|openai|cursor` finds only Playwright options and the Virtual Screen Reader's own "cursor". `deps.fix` is invoked once, at `run.ts:497` (step 7); steps 9–12 never call it. LEARNING.md §0 extends the rule correctly to memory, with the right reasoning: a verifier that adapted to experience could grade its own recall, and a wrong memory would confirm itself. What is missing is a dependency lint. Nothing fails the build if someone imports a model client into `a11y-verify`, and nothing fails the build if the ledger ever appears on the verification import graph. That is a one-line rule and it should exist *before* the ledger does.

**Byte-reproducible calibration: yes for what it covers, and its coverage is narrower than the headline implies.** Six byte-identical runs including the named members of the abstained bucket is real and hard-won, and the discipline that produced it — *run it twice and diff the two runs, never against a number in a file* — is the single highest-leverage habit in the repo. But the instrument does not cover G3, does not cover G4, does not cover the seven `pattern:` templates, and does not use the gate set the runner runs. The calibration is reproducible; it is not yet *representative*. The correction is not to weaken the prose claim again — the repo has already done that honestly twice — it is to widen the instrument.

---

## 2. Engineering risks, ranked

Ranked by expected cost = probability × blast radius, with a concrete scenario and an engineering mitigation.

### R1 — The bot writes syntactically broken source into a customer repo *(live defect, highest near-term probability)*

**Scenario.** `name-toolbar-actions` runs against React source, the `[^>]*>` regex truncates at an arrow function's `>`, and `setAttribute` splices `aria-label` into the middle of a JSX expression: `<button data-action="Save" onClick={() = aria-label="Save">`. This is the exact defect class CLAUDE.md records as shipped once and fixed — and the fix was applied to the removal transforms, not the insertion ones. The transform harness cannot see it (zero JSX in the corpus). On a live substrate it fails loudly at compile, which means: a burned run, a confusing escalation, and a patched tree the runner may not have restored. On a static or fixture substrate it is not caught at all. The affected transforms are the accessible-name ones — the highest-volume ticket class.

**Mitigation.** Sweep `eachOpenTag`/`endOfTag` across every remaining `[^>]*>` site (`edit.ts:52`, `section.ts:37,55`, `name-card-icon-buttons.ts:61,81`, `name-toolbar-actions.ts:49`, `insert-skip-link.ts:51,52,67`, `strip-generic-aria-label.ts:27`). Then add the mechanical control that makes the class impossible to reintroduce: **re-parse every transform's output and fail the transform** — a JSX/TS parse for `.tsx`/`.ts`, an HTML well-formedness check otherwise — inside `buildPatch`, not in the harness. Add a JSX fixture set to `eval/phase4` so the harness can fail on this class at all. This is the repo's own rule applied one level up: *a safety argument that holds in one direction is not a safety argument*, and the guard that holds for one transform is not a guard.

### R2 — A false PASS reaching a merged PR *(catastrophic; four brakes, each already failed once)*

**Scenario.** A `pattern:` key compiles a spec whose assertions all pass on a still-broken widget. Already measured twice: DMSMVR-4584's baseline FAIL existed *only* because of a param retarget, and the round-9 sweep produced **nine executed false-PASSes** from unrecognised param names alone. COMPLETENESS.md records one shipped in the wild — DMSMVR-4196's first skip-link fix put `id="main-content"` on a wrapper `div`, and a spec asserting "a skip link exists and targets `role=main`" passes it. Now add §1.2(d): `pattern:generic-wrapper-has-no-aria-label` PASSes on a selector that matched nothing, and two G6 scenarios PASS while stating they checked nothing.

**Why it is not reaching merge today:** `verdict.ts:279-307` fails closed, `checkScope` bounds the diff, the vacuity guard requires the defect to return, and nothing auto-merges (ADR 0003 decision 1). Four independent brakes — and each has been found broken once in a reviewed, tested state.

**Mitigation.** (1) Close the four "I could not look is a pass" residuals in G6/G8; each is a small change and each is the repo's own named defect shape. (2) Build a `pattern:` calibration corpus in both directions, with the three rung-B false-FAIL cases as its first fixtures. (3) Institute a single named false-PASS regression corpus with a stated count — ARCHITECTURE.md §11 already requires "every false-PASS should permanently become a test," and today those tests are scattered across four `adversarial-round*.test.ts` files with no count. (4) For any pattern key whose ticket class has a structural-pass precedent, require an *effect* assertion, not only a structural one.

### R3 — More than half the ACT key space is undecidable in the unattended pipeline *(coverage catastrophe hiding behind green numbers)*

**Scenario.** A customer files a ticket that classifies to one of the 13 `engineRule` templates. `runTicket` compiles a valid spec, opens the substrate, and escalates at step 5 with a cause that blames the ticket or the substrate — because no wired gate can decide a `kind: 'rule'` assertion. Round 16 measured exactly this for the contrast template. At scale this reads as "the bot escalates everything," and the diagnosis will be sought in the classifier or the templates, where it is not.

**Mitigation.** §10. Make the gate set an oracle property; require every call site to name one; refuse a run whose composed set cannot decide every assertion kind in the spec it was handed, **at entry** rather than five steps in.

### R4 — The bot "repairing" correct code *(worst possible output; already measured)*

**Scenario.** UNIQUE-CASES.md §1 and the rung-B hunt document correct APG markup that axe flags (aria-activedescendant scroll regions, framework focus sentinels, hover-contaminated scans), plus one observed genuine axe false positive. Three of the seven `pattern:` keys would have FAILED the correct global-search widget. Compounding: **eight of 23 rules cannot confirm a fix** (`cae760` 0/3, `80af7b` 2/6, `bc659a` 1/3, `afw4f7` 1/9), so in a loop the bot re-fixes correct code until the budget runs out.

**Mitigation.** Build the `tooling-fp` abstain family LEARNING.md §4 designs, gated on a **false-FAIL budget per rule class** measured against a correct-markup corpus. Mark rules that cannot confirm a fix as non-loopable in the template registry so the runner refuses to iterate rather than discovering it at exhaustion. Ship the cheap oracle-side hardening (reset pointer position before G1) through the guarded path — calibration twice, before and after.

### R5 — Loss of the repository *(low glamour, highest probability of total loss)*

One disk, no remote, no backup. 122 commits, ~48k lines, and a body of measured findings that took fifteen adversarial rounds to produce. **Mitigation:** a private remote today, after deciding — deliberately, as COMPLETENESS.md instructs — whether the proprietary eval artifacts move to a separate private store first. Do not let that decision be made by an accidental push.

### R6 — Model-provider dependence and unmetered cost *(structural; currently priced at zero)*

**Scenario.** `fix-agent` spawns `cursor-agent` with no SDK and no credential in the repo — a genuinely strong call. It is also a single unmetered third-party CLI in the critical path, with no second provider, no token accounting, no per-ticket dollar ceiling despite `budget.perTicketUsd` in the config schema, and **zero automated test coverage against a real model** (the only such harness is env-gated out of `pnpm test`). Measured latency 38–110s per ticket. The failure mode already seen: the spawn settled on `'close'` not `'exit'`, producing an unbounded hang and a leaked process per ticket.

**Second-order:** whole-file replacement is a wide-blast-radius patch format. Round 16 found the model corrupting whitespace at three sites in JSON-escaped whole-file content, semantically inert so **no gate sees it**. And because model patches carry no attribute-level record, `findTestReferences` declines to scan them and the PR body reads **NOT CHECKED** — while **5 of 10 real fixes needed a lockstep test-selector update**.

**Mitigation.** Ship the whitespace-only-hunk guard. Move toward a hunk format the test-hook scanner can read. Put attempts and wall-clock on the path as a real budget, and enforce ARCHITECTURE §6's monotonic-progress rule in the runner now, since the orchestrator does not exist. Prove the provider seam with a second implementation before it is needed — `createFallbackFixer` already is the seam, so this is a day, not a project.

### R7 — The learning ledger embedding customer source *(legal/commercial)*

LEARNING.md §2 records `patch.files` — the minimal before→after from the *target* repo — plus `componentPath` and ticket text. §8 leaves git-tracked-vs-local open and recommends git-tracked "while there is no remote." This is not future risk: `eval/phase1/` **already contains** committed Apex diffs and internal Jira prose. **Mitigation:** decide before the remote. Ledger and eval artifacts live outside the product repo in a per-target-repo namespace (LEARNING.md §8's own recommendation 2); the shared/promotable tier carries **fingerprints only** — the structural hash §1 already specifies is repo-agnostic by construction — never patch bodies; a scrubber with its own test, because "we were careful" is not a control. Same rule for PR bodies and Jira comments, which today carry live page markup (round 15 fixed the *rendering* of that content, not its presence).

### R8 — Verification wall-clock and the single-substrate concurrency ceiling *(misdiagnosed as throughput)*

Per ticket: codemod path under 1.3s on fixtures; model path 38–110s; live Apex 27–110s. Each `verify()` is a full navigation plus gate evaluation of a 727-element SPA; step 10 adds two more. **The real constraint is not CPU — D9 exists because there is only one Apex.** The substrate is a hostPath-mounted single instance the bot *writes to*. Two runners against one mutable substrate would interleave patches and reverts, and the vacuity guard would report on the other run's state. Nothing in the code prevents this, and there is no batch driver to accidentally introduce it — yet. **Mitigation:** put substrate exclusivity in the adapter contract (`exclusive` vs `isolatable`) and have the orchestrator hold a lease. Scale through hermetic component harnesses — ARCHITECTURE §1's own adoption gate #1 — not by parallelising against a shared app. When a worker pool does arrive, copy `calibrate-full.mjs`'s one-context-per-case shape; its D11 postmortem explains exactly why a shared page fails.

### R9 — Flaky live-browser verification *(recurring; four instances paid for)*

D11 (both halves), D13 (a cached browser is not a cached engine — `#browser ??= launch(engine)` made a session claim `firefox`/`supportsCdp:false` while running Chromium, and *every cross-engine claim in CLAUDE.md is measured through that field*), D9's residual, and round 16's `tsnd --respawn` escape. The last is open. **Mitigation:** ship the runner hardening so every escape path is a typed escalation naming where it left the substrate; adopt the repo's own rule as a standing gate — any timing-shaped diagnosis is observed in a browser before a cause is written down; extend "run twice and diff" from calibration to `eval/phase5` and the transform harness in CI.

### R10 — Escalation mislabelling *(underrated; erodes trust as fast as a wrong fix)*

Three recorded instances of "confidently wrong about which code is broken": D6 (missing applier → blamed the transform), D15 (measured the login page for twelve steps and reported `FIX-DID-NOT-VERIFY`), round 16 (contrast key → `BASELINE-DID-NOT-REPRODUCE` on a healthy substrate). None can produce a false PR-READY; all three send a human to debug working code. The escalation channel is *half the product* — ROADMAP §0: "the three escalations are the load-bearing half." **Mitigation:** every escalation kind gets a test that the *cause* is right, not merely that an escalation occurred; and no escalation may be reachable from two root causes without naming both — D9's `VACUOUS-PASS` treatment, which names all three readings and the remedy, is the model.

### R11 — Ticket→spec coverage caps the commercial story *(strategic)*

**2 of 10** real tickets compile at all; the dominant failure is a *vocabulary* gap. **20 of 24** DMSMVR tickets say "confirm when Mosaic has implemented" — the fixes belong in a design system that is not checked out. The deck's "63 open" does not reproduce against any Jira query; the real label is `Apex-Accessibility` (43/28/15), not `wcag` (148/60). **Mitigation:** name-free target resolution (role-only when exactly one candidate of that role exists in scope is the cheapest credible path and is measurable); get `sv-mosaic` checked out, since it is simultaneously the right fix target and the only source of a held-out eval set; re-derive the backlog under the right label.

### R12 — Bus factor of one *(certain, ongoing)*

122 commits, one author, two calendar days. The institutional memory is 7.1k lines of markdown — genuinely excellent, and the only copy. Mitigation is §6.

---

## 3. Quality bars to institutionalize

The repo practices most of this. The work is to make it mechanical — a gate that fails, not a habit that holds.

### 3.1 Before any change to the oracle merges

1. **A regression test red on the pre-fix build, demonstrated by executing both builds** — not asserted. This is DEFECTS.md's existing bar ("stash the fix, rebuild, run, restore, rebuild, run; report the counts") and it is the only evidence the repo accepts, correctly: *all 25 historical false-PASSes were green when written.*
2. **Calibration run twice, and the two reports diffed against each other** — never against a number in a file. Byte-identical, including the named members of the abstained bucket.
3. **Both directions measured.** A false-PASS gate never asks whether the oracle can recognise a *fix*. Three templates detect and can never confirm; that is a loop-termination bug, not a footnote.
4. **`VERIFIER_VERSION` bumped, and derived** (§9 debt 2). A gate change that does not move the version is a silent oracle change.
5. **The class swept, not the instance.** "Fix a class, not an instance" was paid for three times (shadow-root blindness across G2b, G8, G7 and `retarget.ts`). Make the sweep an explicit PR checklist item: *which other gates, and which other transforms, have this shape?*
6. **The finding becomes a permanent fixture** in one named false-PASS corpus with a count.
7. **No zod `.default()` or `.transform()` in `assertion-spec`** without an explicit hash-compatibility argument — `schema.ts:360-365` records why.

**Inconsistently applied today:** rules 2 and 3 are held rigorously for `act:` rules and not at all for `pattern:` keys, G3, or G4. Rule 4 has never been applied. Rule 6 is applied but unaccounted.

### 3.2 Before a new codemod transform merges

1. **Verified against markup the ACT maintainers labelled `failed`** — never a fixture written by the transform's author. This is the single reason the transform harness is credible, and it caught two findings a self-authored fixture would have hidden.
2. **Refusals declared in advance (`mustRefuse`), and an *unexpected fix* on a declared-refusal case fails the run.** Accepting any refusal as "working as intended" makes the harness unable to fail; the reverse direction catches a transform inventing content.
3. **A new abstention fails the run**; declared abstentions carry their measured reason.
4. **The output re-parses.** Non-negotiable after R1. JSX/TS parse for `.tsx`/`.ts`, well-formedness otherwise, inside `buildPatch`.
5. **Run against the real target repo's idiom before trusting it.** Eleven transforms passed 38/38 and adversarial review then found ten critical defects, every one reproduced by execution. The corpus has no JSX, no nested tables, no `>` inside an attribute value, no DPUB/Graphics roles, and none of the modern `:focus-visible` idiom.
6. **No restatement of the oracle's data.** Derive from `axe.commons.aria` at runtime.
7. **A removal transform needs a second `dom` assertion** built from its own `attributeChanges`, where absence is a FAIL and never an abstention — deleting the only element carrying a bad role makes the rule *inapplicable*, and the oracle is right to say INCONCLUSIVE.
8. **A safety argument that holds in one direction is not a safety argument.** The docstring that argued truncation was safe "because a truncated tag fails the attribute lookup" was true of removals only — and R1 is that argument's unpaid bill.

### 3.3 Before a "learned" behavior is trusted

1. **It never enters verification.** `a11y-verify`, `gate0`, the compiler and the runner's control flow read nothing from the ledger. **Enforce with a dependency lint, not a document.**
2. **The A/B harness exists before the feature** (LEARNING.md §6). Build ledger-on/ledger-off in `eval/` first, or improvements are vibes.
3. **Ledger-off numbers are the frozen baseline forever.**
4. **A recalled fix is a candidate, never a conclusion** — fresh baseline must FAIL, all gates re-run, vacuity guard unchanged.
5. **Only oracle-verified outcomes become positive exemplars**, and `specHash` demotes stale records when a template changes.
6. **Exemplars are fenced as data**, exactly like ticket prose. `ticketFence()` already exists; reuse it rather than writing a second fencer.
7. **Promotion to a codemod is human-reviewed with its own fixtures**, at ≥3 structurally-equivalent verified fixes, entering through §3.2 unchanged.
8. **A skill is reviewed like code**, with its testable claims calibrated green before merge.

---

## 4. Test strategy assessment

### 4.1 Where coverage is real

- **The red-before/green-after protocol, executed.** Round 9: 21 of 27 tests fail on the pre-fix build, nine as `expected 'pass' to be 'inconclusive'` — nine *executed* false-PASSes. Round 10: 14 of 17 red, five executed false-PASSes. D11c's regression test asserts over **ten** runs rather than one, because the defect was a verdict that came out right most of the time. This is rare anywhere and it is the repo's strongest practice.
- **Fixtures labelled by a third party.** The transform harness verifies against markup W3C ACT maintainers marked `failed`, which removes the author-writes-their-own-oracle failure mode entirely.
- **Calibration as an instrument whose own repeatability is measured**, with the abstained bucket printed by member so a moved case names itself.
- **Tests that pin cross-package agreement.** `inference/test/labels-vocabulary.test.ts` reads `eval/phase3/labels.json` from disk and closes the catalogue↔labels↔Gate-0 triangle — the repair for D8, where a slot-name disagreement scored correct answers wrong with every test green. `gate0/test/patterns.test.ts:270` refuses to compile any pattern whose behaviour params G6 does not read, which is the compile-time half of a runtime contract.
- **Adversarial hostility as a scheduled activity**, fifteen rounds, each finding real defects in code with passing tests.
- **Test hygiene.** Across all thirteen packages there are exactly **three** conditional skips — one `skipIf(!OPENSSL)` in `substrate-auth.test.ts:367` (with a comment explaining why an in-body `return` would have reported as a pass) and two `win32` skips in `fix-agent`. No `.skip`, no `.todo`, no feature-flagged tests. That is unusually clean.

### 4.2 Where it is theater

- **"1391 tests green" is the weakest number in the repo, and the repo says so in four places.** All 25 historical false-PASSes were green when written; 217 unit tests did not notice the native-`<dialog>` over-reach calibration caught; 149 passing unit tests missed all three calibration-found defects; round 15 found eight findings in code that merged with passing tests the same day. It is quoted as a headline in ROADMAP §1, HANDOFF §2 and §3, and CLAUDE.md's state table. **Stop quoting it.** Replace the headline with the four gate results plus the false-PASS corpus count.
- **The eval numbers describe four different verifiers**, and the most-cited one describes the weakest. `eval/phase2` and `eval/phase5` run the four-gate composition; `eval/phase4` and calibration run five; the MCP path runs eight. "0 false PASSes" under a four-gate set is a materially weaker claim than it reads as, and the numbers cannot be combined.
- **The eval set is shaped like the gate set.** None of the ten Phase-2/5 tickets exercises an `engineRule` template through the runner, which is exactly why 13 dead templates stayed invisible. Any eval suite that cannot fail on a known structural gap is not measuring the system, it is measuring itself.
- **The model path has zero automated coverage against a real model.** `provider.test.ts` uses a `FakeInvoker`; `eval/fix-agent/smoke.mjs` is gated on `RUN_CURSOR_INTEGRATION=1` and is in no test path. The 38–110s latencies, the 3/10 refusal rate, and the whitespace corruption are all single-session observations.
- **`packages/act-corpus` has zero test files and is not a workspace package.** Its loader, its fixability triage and its derived `codemod-backlog.json` are unguarded, and derived artifacts are exactly where a silent shift hides. `derived/detect_list.md` is a zero-line file.
- **n is small, and the repo is unusually honest about it.** PHASE3.md §8: 9 of 10 correct gives a 95% Wilson interval of roughly [60%, 98%]; the two arms cannot be separated over 10 paired items; **9 of 10 ticket summaries name the key on their own**, so the task is near-saturated before the model arrives. The conclusion — "what 10 tickets can support is a floor on abstention discipline and a catalogue of failure modes" — is right and should govern how every downstream document quotes Phase 3.
- **No coverage measurement.** None configured; `coverage/` is gitignored. I would not chase a coverage *number* here — the repo's own evidence is that coverage does not predict false-PASSes — but I would want to know which modules have none. `inference` is 3,424 source lines (1,512 of them in `catalogue.ts`) against 6 test files, and `mcp-server` is 2,216 against 6.
- **The corpus is structurally blind to the failure surface.** Across 1,134 ACT fixtures: **zero** with custom elements, slots, RTL, CSS transitions, `outline-offset`, native `<dialog>`, modern colour syntax, or a name needing YAML quoting; nine with shadow DOM. Round 8's worst finding moves zero cases. *"Calibration and adversarial review measure disjoint things, and neither substitutes for the other"* is exactly right, and the engineering consequence is that a third corpus is needed: real framework markup.

### 4.3 The specific case the repo documents, and why the stated lesson is insufficient

Eleven transforms passed **38 of 38** decidable ACT cases (26 fixed + 8 fixed-rule-inapplicable + 4 correctly refused, from 48 runs with 10 declared abstentions); adversarial review then found **ten critical defects, every one reproduced by execution**, including a syntax error emitted into a `.tsx` file and a self-closing `<span aria-hidden="true" />` removing a visible button from the tab order. The stated lesson — *"run a transform against the real codebase's idiom before trusting it"* — is right and is not a control, because it depends on someone remembering. §1.2(e) is the proof: the memory held for six transforms and lapsed for two. The mechanical version is §3.2 rule 4.

---

## 5. The productionization gap

**CI.** None exists. Minimum viable, on every push: `pnpm build && pnpm test && pnpm typecheck`; the four gates; **calibration twice with a byte-diff between the two runs**; and a diff of `eval/phase5/results.json`, `eval/phase4/results.json` and `derived/calibration-full.json` against the committed copies — the repo already treats those as reproducible artifacts where a diff is a finding, and nothing currently checks. Install Playwright through the owning workspace package (`pnpm --filter @wcag-bot/a11y-verify exec playwright install --with-deps chromium firefox`); bare `npx playwright install` fails with exit 127, and chromium-only fails a real adversarial Firefox test (ADR 0004). The whole suite is ~1 min and calibration ~11s/run, so a full gate run is minutes. There is no excuse for this not existing.

**Secrets.** Posture is better than most: no credential in the repo, `JIRA_TOKEN`/`JIRA_EMAIL` read at call time and never cached or logged, the model credential owned by Cursor, `scm-adapter` reading no environment at all and delegating to the ambient `git` helper and an authenticated `gh`. Gaps: no redaction helper, so a stack trace or evidence body can carry a session; `storageState` has a documented rule and no enforcement; and the `gh` token must be least-privilege *push + open PR, never merge* — a repo/org configuration item that belongs in an onboarding checklist. The good news on the last point: `publish.ts:16-18` makes merge structurally absent — an explicit `<branch>:<branch>` refspec, unconditional `--draft`, and four typed preconditions.

**Observability.** ARCHITECTURE §8's schema is the right one and does not exist. Before rung C the minimum is a durable per-run record: spec id, verifier version, gate results, verdict, escalation kind and cause, timings, substrate-left state, provenance, model wall-clock. Two metrics are the product — **precision at merge** and **false-PASS rate** — and given R10 a third is needed: **escalation-cause accuracy**, human-sampled.

**Error budgets.** The budget here is not uptime, it is the `INCONCLUSIVE` rate and its composition. Abstention is designed-in and cheap; a *rising* abstention rate is either the world changing or the instrument degrading, and nothing would notice. Budget per rule class; alert on movement, not level.

**Rate limits.** Neither adapter implements backoff or a request budget. At rung C a retry storm against a ticket-state API is a data-integrity risk, not a latency one.

**Idempotency.** Not modelled. Branch names are ticket-derived (`wcag/DMSMVR-4196-bypass-block-skip-link`), which is a start, but there is no run key and no "this ticket already has an open PR" check. Adopt `(ticketKey, baseSha, specId)` before the queue exists, not after.

**Concurrency.** See R8. Exclusivity belongs in the adapter contract and a lease belongs in the orchestrator, *before* the first worker pool.

**Cost controls.** `budget.perTicketUsd` is prose; the only real ceiling is `WCAG_BOT_CURSOR_TIMEOUT_MS`. Add attempt caps and enforce ARCHITECTURE §6's monotonic-progress rule in the runner now.

**On-call and runbooks.** The bot **writes to somebody's live tree.** D9's four-state table — guard `ok` / `VACUOUS-PASS` / `REVERT-FAILED` / `SUBSTRATE-LEFT-REVERTED`, each naming where it left the substrate — is the closest thing to a runbook and should be promoted into one, extended across all nineteen escalation kinds, and shipped with the product. `REVERT-FAILED` in particular means *an unreviewed change is live* and needs a named human action.

---

## 6. Team shape and staffing

**What the founder keeps.** The oracle's semantics, the escalation taxonomy, the adversarial-review cadence, and the recorded product decisions (never auto-merge, model-fallback-only, simulator-stays — each with an explicit reversal condition, which is the right way to hold a decision). These are where being wrong is expensive and where the context in CLAUDE.md and DEFECTS.md is not transferable in a week.

**What the founder stops doing.** Writing adapters, writing transforms past the first dozen, and being the CI system.

**Hire 1 — Verification / browser-infra engineer (senior IC).** Owns `a11y-verify`, calibration, the corpora, cross-engine behaviour, the gate-set contract. First 90 days: land the one-oracle change; close the four G6/G8 vacuous-pass residuals; build the `pattern:` and correct-markup corpora; bring G3 and G4 into calibration; make `VERIFIER_VERSION` derived. Needs genuine comfort with CDP, the AX tree and Playwright internals, and temperamental fit with *"a number that moves is a defect in the instrument."*

**Hire 2 — Platform engineer with SRE instincts (senior).** Owns CI, secrets, the orchestrator and queue, observability, idempotency, rate limits, cost, and the rollout ladder as automation rather than as a session protocol. First 90 days: CI on day one; durable run records; a repeatable rung-A/B harness.

**Hire 3 — Accessibility domain specialist (staff-level; part-time or contract is fine and probably better).** Owns the skills packs, the pattern-library review bar, the ACT/ARIA-AT upgrade path, the manual Safari+VoiceOver protocol, and — the load-bearing part — adjudicates every "real defect or tooling false positive" call. This role decides whether a PR is *accepted*, which is the metric every phase gate depends on. Hiring it third is defensible; hiring it never is not, because the founder is currently also this person.

**Delegate freely:** tracker/SCM/substrate adapters (best-specified, least differentiated), transforms after the first ten, eval plumbing, documentation consolidation.

**Do not delegate, at any seniority, until §10 lands and CI exists:** any change to `verify()`, `computeVerdict`, `checkScope`, `ax/identity.ts`, or the calibration harness.

**On the working method.** 122 commits in two days by one author, with quality controlled by fifteen adversarial rounds rather than by elapsed time, is a genuinely effective pattern and the artifacts show it. Its structural weakness is that reviewer and author share priors: round 12's *stated cause* for the calibration contamination was refuted by the browser, and three consecutive rounds got the same fixture class wrong while each round's fix was sound. That is what independent eyes buy, and it is the strongest argument for hire 1 being an IC peer rather than a junior.

---

## 7. Milestones with exit criteria

Verifiable conditions, not dates. The three tiers are distinct and the product sits between the first and second.

### M0 — Custody *(blocks everything; days)*
- Private remote; the repo exists in two physical places.
- The location of `eval/phase1/cases/*.diff` and `tickets/*.json` is a decision on record, made **before** the first push.
- CI runs build/test/typecheck, the four gates, and calibration twice with a byte-diff, red on any moved number or any diff against a committed reproducible artifact.
- **Exit:** a deliberately-introduced one-line gate change turns CI red for the right reason.

### M1 — One oracle *(the trustworthiness prerequisite; 1–2 weeks)*
- Gate composition is a versioned property of `a11y-verify`; every call site names a set; a test fails if any call site composes an ad-hoc array.
- A run whose composed set cannot decide every assertion kind in its spec refuses **at entry**, with a cause naming the missing gate.
- `VERIFIER_VERSION` derives from gate-set identity + a hash of gate source + the injected axe build + the VSR version + the browser build, and is stamped on every result and calibration report.
- **Exit:** `act:afw4f7` reaches a real `FAIL 3.91:1` through `runTicket`; at least one `engineRule` template is exercised end-to-end by the eval set; every eval number is re-measured under the full set and each movement is explained in writing rather than relaxed.

### M2 — Calibrate what actually ships *(2–4 weeks)*
- Transform output re-parses; a JSX fixture set exists in `eval/phase4`; the tag-truncation sweep is complete.
- A `pattern:` corpus exists in both directions, with the three rung-B tooling-FP cases as fixtures.
- G3 and G4 are instantiated in calibration.
- The four "I could not look is a pass" residuals in G6/G8 are closed, each with a red-before test.
- A false-PASS regression corpus exists as one named directory with a stated count.
- `aria-at-data` carries a real pin, or ARCHITECTURE stops claiming one.
- **Exit:** every one of the 30 Gate 0 templates has a measured false-PASS **and** false-FAIL number against third-party-labelled or expert-reviewed markup; rules that cannot confirm a fix are flagged non-loopable and the runner refuses to iterate on them.

### M3 — Demo-able *(already met — declare it and stop re-proving it)*
Live Apex, DMSMVR-4196 PR-READY three times across two sessions; rung A 3/3 PR-READY with two model-authored fixes byte-identical to the human's post-fix file. Remaining work here is presentational.

### M4 — Trustworthy *(the real gate)*
- 30 consecutive live tickets processed unattended across ≥3 rule classes and ≥2 repositories with **zero wrong outcomes** — a wrong outcome being a false PASS, a PR rejected on correctness, *or an escalation whose stated cause is wrong*.
- Escalation-cause accuracy ≥95% against expert triage, sampled (rung B's 5/5 is the precedent; it needs n≫5).
- Zero unhandled exceptions escape `runTicket`; every escape path is a typed escalation naming the substrate state.
- Abstention rate stable and decomposed by cause.
- **Exit:** a person other than the founder runs the ladder end to end from the runbook.

### M5 — Sellable
- A second adopter installs from a published package with no founder present, configures `.wcagbot.yml`, supplies their own harness, and reaches PR-READY on their own ticket in under a day using documentation only.
- Per-rule-class acceptance rate published and updated.
- A runbook covers all nineteen escalation kinds and every "substrate left" state.
- Multi-tenancy decided before, not during.
- **Exit:** the adopter's first three tickets need no support conversation.

### M6 — Direct merge
Unchanged from ROADMAP Phase 6, and the bar is right: ≥50 merged PRs at ≥98% acceptance **per rule class**, automated revert on the rollback path, component-scoped rules only, leaf app before shared design system.

---

## 8. Build vs buy

**Never build in-house:**
- **Browser automation** — Playwright.
- **The rule engine** — axe-core, with the corollary rule that cost 46 wrong roles: *import the oracle's data, never restate it.*
- **The AT simulator** — Guidepup Virtual Screen Reader.
- **The corpora** — W3C ACT and ARIA-AT, vendored and pinned, never fetched at runtime. ARCHITECTURE §9's reasoning is right: a network dependency inside the oracle makes verdicts non-reproducible, which breaks the eval harness. (Then actually pin ARIA-AT — §1.2(f).)
- **The model** — the host owns the credential. No key to manage, no cost centre, no separate ToS surface, and the classification lands where a human can see it. Keep it.
- **The queue** — Postgres `FOR UPDATE SKIP LOCKED`.
- **Tracker and SCM APIs** — Jira REST and the `gh` CLI.
- **Baselining/diffing** — already correctly *not* bought; IBM Equal Access was evaluated by source inspection and rejected because it inherits positional identity.
- **A JS/JSX parser**, when §3.2 rule 4 lands. Use the TypeScript compiler API or babel; do not extend the regex layer to understand syntax.

**Must be built, because it is the differentiation:**
- **The `AssertionSpec` IR and Gate 0's refusal discipline.** *"A rule the gates cannot decide never gets an invented check"* is the product thesis in one line.
- **The verdict ladder and the abstain taxonomy.** Nothing off the shelf distinguishes "I could not look" from "nothing is wrong," and that distinction is the entire safety argument.
- **The vacuity guard, the reverter and the settle.** Revert-and-require-the-defect-back is, as far as I can tell, unique. It is what converts a PASS into evidence.
- **Content-addressed node identity for G5**, measured to be strictly better than both available alternatives.
- **The calibration harness and its reproducibility discipline.** The instrument is as much the product as the oracle.
- **The nineteen typed escalations with evidence.** This is what makes the refusal half sellable.
- **The write boundary**, and the fix-agent's containment (scratch-cwd emptiness check, key allowlist, prompt fencing).

**Borderline — build, do not over-invest:** the transforms. Individually replicable; the *refusal* logic ("an additive codemod cannot repair wrong logic") is the differentiated half. The ledger and skills are correctly scoped as authoring-side and should wait until M2.

---

## 9. Technical debt register

| # | Debt | Location | Pay |
|---|---|---|---|
| 1 | Tag-truncation guard applied to removal transforms only; insertion transforms still corrupt JSX; no re-parse anywhere | `codemod/src/transforms/name-toolbar-actions.ts:49`, `name-card-icon-buttons.ts:61,81`, `insert-skip-link.ts:51,52,67`, `strip-generic-aria-label.ts:27`, `html/edit.ts:52`, `html/section.ts:37,55` | **NOW** |
| 2 | Gate composition at call sites; 13 `engineRule` templates undecidable in the loop | `runner/src/run.ts:379-382`, `mcp-server/src/operations.ts:441-448`, `eval/phase2/run.mjs:234`, `eval/phase4/verify-transforms.mjs:241-245` | **NOW** |
| 3 | `VERIFIER_VERSION = '0.0.1'`, never moved, covers nothing | `a11y-verify/src/index.ts:37` | **NOW** |
| 4 | Four "I could not look is a pass" residuals | `gates/dom.ts:136-142`; `gates/behavior.ts:1100-1109`, `:1579-1591`, `:369-373`, `:646-652` | **NOW** |
| 5 | Seven `pattern:` templates uncalibrated in either direction | `gate0/src/patterns.ts:113`; `calibrate-full.mjs:34` | **NOW** |
| 6 | No CI, no remote, no backup | repo-wide | **NOW** |
| 7 | Round-16: whitespace-only-hunk guard missing in `fix-agent` | `packages/fix-agent` | **NOW** |
| 8 | Round-16: restarting substrate escapes `runTicket` as an uncaught `TimeoutError` with no restore; 5000ms hard-coded readiness; no settle at step 9 | `packages/runner` | **NOW** |
| 9 | D15's residual: any caller-supplied `openSession` can measure the login page | needs a shared authenticated-opener helper | **NOW** |
| 10 | No redaction of credentials or page content in logs, PR bodies, Jira comments | `jira-adapter`, `scm-adapter` | **NOW** (before rung C) |
| 11 | `aria-at-data` claims a commit pin that does not exist; its Python regeneration path references four absent files | `ARCHITECTURE.md:230,599`; `aria-at-data/scripts/extract.py:15`, `classify.py:238` | **NOW** (the claim), LATER (the scripts) |
| 12 | No dependency lint enforcing the oracle/authoring separation | build config | **NOW** (one rule, before the ledger) |
| 13 | `@guidepup/virtual-screen-reader ^0.32.1` — pre-1.0, caret-ranged, on the oracle's critical path | `a11y-verify/package.json` | **NOW** (pin exactly) |
| 14 | G3 and G4 outside calibration | `calibrate-full.mjs` | NOW–LATER |
| 15 | `TRANSFORMS` not frozen; module-level `/g` regexes carry `lastIndex`; `eachOpenTag` not re-entrant | `codemod/src/transforms/index.ts:23`, `html/tags.ts:36` | LATER |
| 16 | `findTestReferences` returns NOT CHECKED for model patches, while 5 of 10 real fixes needed lockstep selector updates | `fix-agent` patch format | LATER |
| 17 | Name-free target resolution | `runner/src/resolve.ts` | LATER |
| 18 | Orchestrator, queue, durable run records, ARCHITECTURE §8 schema, substrate leases | not built | LATER |
| 19 | `act-corpus` not a workspace package; zero tests; `derived/detect_list.md` is empty | `packages/act-corpus` | LATER |
| 20 | Model path has no automated coverage against a real model | `eval/fix-agent/smoke.mjs` gated out of `pnpm test` | LATER |
| 21 | Stale in-repo claims: `schema.ts:357-359` ("no runner enforces scope"), `codemod/src/types.ts:201` ("a regex, a ts-morph pass or anything else") | as listed | LATER |
| 22 | Cross-repo dependency modelling (a mosaic fix unblocks N app tickets) | orchestrator design | LATER |
| 23 | The 22 ACT rules with no oracle — each needs a bespoke check *first*, then a transform | `gate0/src/templates.ts`, `KNOWN_ENGINE_GAPS` | LATER (correctly deprioritised) |
| 24 | Multi-tenancy | ARCHITECTURE §10 | LATER (decide before M5) |
| 25 | Documentation volume: 7.1k lines across 20 root files with real overlap | root `*.md` | LATER — consolidate **once**, at M4, and let hire 1 do it |
| 26 | Real NVDA/JAWS/VoiceOver in the loop | — | **NEVER** (ADR 0003, with a defined reversal channel) |
| 27 | Vector store, RAG, embeddings, agent framework, fine-tuning | — | **NEVER** |
| 28 | Auto-merge for model-authored patches absent Phase 6 evidence | — | **NEVER** without the bar |
| 29 | A second implementation of the transforms, the write boundary, or the prompt fencer | — | **NEVER** (already paid once: `eval/phase2/fix.mjs` deleted rather than left beside the package) |
| 30 | Restating axe's tables | — | **NEVER** |

On #25: this documentation is unusually good — mostly measured findings with evidence, not description. The overlap is a real cost for a new engineer and a real asset for the founder. Consolidate when hire 1 lands, and let hire 1 do it, because the pass that removes the redundancy is also the pass that finds what only one document knows.

---

## 10. The single highest-value engineering action

**Make the gate set a versioned property of the oracle, require every call site to name one, refuse at entry any run whose set cannot decide the spec it was handed, and re-measure every recorded number under it.**

Concretely: export named sets from `a11y-verify` (`GATE_SETS.full`, `GATE_SETS.readOnly`, …); change `verify()` to take a set identity rather than an arbitrary array; before any browser work, compare the spec's assertion kinds against the set's `appliesTo` coverage and refuse with a cause naming the missing gate; add a test that fails if any call site composes an ad-hoc array; derive `VERIFIER_VERSION` from the set plus gate source plus the injected axe and VSR builds; then re-run `eval/phase2`, `eval/phase5`, `eval/phase4` and calibration under the full set and write down every movement.

**Why this, ahead of everything else:**

1. **It is the architecture's own principle #1, and it is false.** ARCHITECTURE §0 promises that loop, CI and eval harness run identical code. They run four different verifiers, and everything else in the repo assumes otherwise.
2. **The scale is larger than anyone has recorded.** `runTicket` wires no G1, and 13 of the 23 `act:` templates are `engineRule` — they emit `kind: 'rule'` assertions that **only G1 can decide**. More than half the ACT key space cannot reach a verdict in the only unattended path. Add G7, G4 and G3 and the hole is wider still. Round 16 found one instance of this; the class is much bigger.
3. **The reason it stayed invisible is itself the finding.** Not one of the ten Phase-2/5 tickets routes to an `engineRule` template, so the eval set could never fail on this. An eval suite shaped like the gate set is measuring itself. Fixing the composition also forces the eval set to grow a case it cannot currently express.
4. **It silently invalidates the comparability of every number in the repo.** The four gates the entire review discipline hangs on describe four different verifiers. Until that is fixed, "0/106 false-PASS," "38/38," and "7 PR-READY" cannot be reasoned about together — and reasoning about numbers together is this project's whole method.
5. **It forces the second-most-important fix.** A gate set is exactly what `VERIFIER_VERSION` must cover, so this makes the version real as a side effect rather than as a separate act of discipline.
6. **It is small.** A named export, a signature change, an entry-time coverage check, one test, four call-site edits, and a re-measurement afternoon. The re-measurement *is* the value: it is the only way to learn what the full oracle says about work already declared done.

**One thing must land first, in the same week, because it is a live hazard rather than a measurement gap:** the tag-truncation sweep and the post-transform re-parse (debt #1). That defect writes syntactically broken React into a target repo, on the highest-volume ticket class, using an idiom the repo already declared fixed — and the transform harness structurally cannot see it. It is a two-hour fix plus a fixture set. It is not the *highest-value* action only because it is a known bug with a known fix, whereas the composition gap is what currently prevents you from knowing what else is wrong.

**Expect green numbers to move.** `verdict.ts:265-267` already anticipates it in a comment. When they do, the repo's own rule applies, and it is the right one: *a number that moves is a finding to investigate, never a test to relax.*

---

*Prepared from a read-only pass over the repository at `main` (`b1c6f0c`). No files in the repo were modified; `.worktrees/` was not entered; no build, install, or test suite was run.*
