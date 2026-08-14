# AI-PLAN.md — making the model layer reliable

Scope: the **authoring** side only — classification, fix authoring, and the context/learning layer that
feeds them. The invariant *verification never talks to a model and never learns* is taken as binding and
is not argued against anywhere below. (§11 states why I did not even try.)

Everything here is grounded in code and docs I read on `main` (`b1c6f0c`) plus the `L0-ledger`,
`S0-skills`, `L1-recall`, `L2-replay`, `S1-skills` and `FP-abstain` worktrees. Where I am inferring or
speculating I say so inline. I did not enter `gate-parity` or `jsx-reparse`.

The three findings already established — gate composition asymmetry, the JSX insertion-transform guard,
and `calibrate-full.mjs` never touching `pattern:*` — are referenced only where they interact with the
model layer.

---

## 0. Verdict up front

**The authoring layer is unusually well-engineered per-component and essentially unmeasured as a
composition.** Every model-adjacent component in `packages/fix-agent` has typed refusals, bounded
budgets, and a test that proves the refusal fires. Meanwhile:

- the **classification** model call runs entirely outside that engineering (§1.1, §4.1, §6.1);
- every headline number about the model is **k = 1** on a set that is contaminated by construction (§7);
- the composition that actually runs live — classify → resolve → compile — is measured **nowhere**, and
  it is the one that is known to fail on the most common ticket class in the backlog (§1.2).

The learning layer (ledger, recall, replay, skills, tooling-fp) is built to the same per-component
standard and has **zero live measurements across all four worktrees** — every SESSION-REPORT says
"pending". Adding it now is adding four new nondeterministic inputs to a system whose existing
nondeterministic input has never been resampled.

---

## 1. Failure-mode taxonomy for the model-shaped steps

Ranked within each step by (frequency × harm). "Harm" is scored the way this repo scores it: a confident
wrong answer that survives is worst; a refusal is cheap; a crash is a defect in the repo, not the ticket.

### 1.1 Classification (prose → one catalogue key)

| # | Failure | Frequency | Harm | Evidence |
|---|---|---|---|---|
| C1 | **The classify call has no timeout, no process-group kill, no read-only mode, and no scratch cwd** | every live classify | **Critical** — hang + injection surface | `eval/demo/full-loop.mjs:338` spawns `cursor-agent -p --output-format text` with no `--trust`, no `--mode ask`, **no `cwd`** (inherits the bot repo), and `runPipeline` settles only when every child `close`s. `HANDOFF.md:145-148` records that exact `close`-vs-`exit` shape as *"an unbounded `wcag run` hang plus a leaked process per ticket"* — fixed in `packages/fix-agent/src/cursor.ts`, **not** here. The same file's own doc comment (`cursor.ts:86-87`) records that `-p` without `--mode ask` *"has access to all tools, including write and shell."* `ROADMAP.md:303-304` and `HANDOFF.md:53` document this shell pipeline as the unattended path. |
| C2 | **Name-absence tickets are structurally unresolvable, and the eval never sees it** | 2 of 10 tickets; `act:97a4e1` is the most-used key | **High** — silent capability hole hidden by a green harness | `HANDOFF.md:168-187`, `DEMO.md:115-156`. The classifier is *correct* (`act:97a4e1`, both live runs); the phrase (`"the Notes + button"`, `'the Notes "+" button'`) is exactly what `prompt.ts` RULES §2 demands; `resolve.ts:508-533` matches by role + accessible name, and the empty name **is** the defect. `UNRESOLVABLE-SELECTOR` at step 2, 21.5 s and 28.7 s, deterministic. Every harness that reports PR-READY on this ticket supplies the selector and bypasses resolution. |
| C3 | **Over-refusal by `looksLikeSelector`, terminal and unmeasured** | unknown — never measured | High | `validate.ts:130-194`, `retryable: false`. Its own comments record that a naive version already refused ordinary prose from a real ticket (`"the + button on the Notes card"`, DMSMVR-4569) and that *"refusing valid prose ends the classification"* while a leaked selector merely escalates later. It is a hand-tuned regex battery over model output with **no phrase corpus behind it**. |
| C4 | **The retry budget does not exist on the headless path, and the anti-bypass rule does not either** | every headless run | Medium-High | MCP path: `SessionStore` keeps closed sessions so a refused answer cannot be re-asked (`sessions.ts:11-27`). CLI path: `cmdClassify(args, io, store = new SessionStore())` (`packages/cli/src/commands.ts:176`) — **a fresh store per process**. In the shell pipeline nobody re-asks a malformed envelope; it prints `UNREADABLE` + the retry text to stderr and exits 1 (`commands.ts:200-205`). So `MAX_ATTEMPTS = 2` is 1 in practice, and re-running the pipeline is a *fresh budget* — the exact bypass `sessions.ts` was written to prevent. |
| C5 | **Wrong key** (the failure the whole design targets) | 0/10 measured on `prose`; 5/5 agreement in the Rung-B live hunt | Critical if it happens | `PHASE3.md:293-302`; `HANDOFF.md:274-276`. Genuinely the best-controlled failure in the system. But see §7: 9 of 10 tickets name the key in their own text (`PHASE3.md:211-214`), so the measured 0 is weak evidence. |
| C6 | **Param-slot vocabulary drift between catalogue and labels** | happened once, closed | Medium | D8 (`DEFECTS.md:235-251`): the catalogue said `element`, ground truth said `target`, and `validate.ts` *refuses* an undeclared slot — so it was a live incompatibility, not just a scoring artefact. The class is open: nothing pins catalogue slot names against `labels.json` beyond `test/labels-vocabulary.test.ts`. |
| C7 | **`tooling-fp` mis-fire → a real defect escalated as "the scanner is wrong"** | new, unmeasured | High (see §2.3) | `.worktrees/FP-abstain`, `catalogue.ts` + `validate.ts` + `baseline.ts:540-562`. |

### 1.2 Fix authoring (`packages/fix-agent`)

| # | Failure | Frequency | Harm | Evidence |
|---|---|---|---|---|
| F1 | **Silent whitespace corruption invisible to every gate** | reproducible — same 3 sites across 2 independent live runs | **High** — ships in a PR, no gate can see it | `HANDOFF.md:256-260`. `\n` for `\t` inside JSON-escaped whole-file content; semantically inert in TS. `diffLines` splits on `/\r?\n/` so `linesChanged` cannot count it — the same blindness that let round 15's mixed-EOL patch defeat `maxLinesChanged` (`HANDOFF.md:143-144`). The designed whitespace-only-hunk guard is **not built**. |
| F2 | **Test-hook scan is structurally impossible for model patches** | every model patch | High | `loadable.ts:98-109` deliberately throws; PR body reads `NOT CHECKED` (`HANDOFF.md:213-217`). And `COMPLETENESS.md:92-98`: **5 of 10** real fixes needed a lockstep Playwright-selector update. So the model path ships patches with a known-unscanned dimension on the exact axis that breaks CI. |
| F3 | **Model refuses / declines (`patch-empty`)** | 3 of 10 tickets reach the model; refusal rate unmeasured | Low (this is the product working) | `provider.ts:311-320`. |
| F4 | **Transport failure ends the ticket with zero retries** | unknown; spawn-failure is environmental | Medium | `provider.ts:149` returns on the first `!invocation.ok` for `spawn-failed`, `timeout`, `nonzero-exit`. But the repo's own doctrine (`validate.ts:26-30`, `types.ts:202-210`) is *"nothing was asserted yet, so there is no answer to talk the model out of"* → one retry. A spawn failure asserted nothing. This is an inconsistency, not a design. |
| F5 | **Truncated reply mislabelled as unparseable** | rare; unbounded when the launcher backgrounds a helper | Medium | `DRAIN_GRACE_MS = 500` caps post-`exit` stdio (`types.ts:200`). A reply cut by the drain produces `model-output-unparseable`, which blames the model for a harness timing choice. Nothing records whether the drain fired. |
| F6 | **Prompt over budget → hard refusal, not truncation** | not yet observed; the 4-file Apex case is closest | Medium | `provider.ts:132-143`, `MAX_PROMPT_BYTES = 120_000`. Refuses rather than narrowing scope. Correct *today* (the cap comes from Linux `MAX_ARG_STRLEN`), but the cap is a property of *how cursor.ts passes the prompt*, and it leaks above the `ModelInvoker` seam (§8). |
| F7 | **Model writes to / deletes its scratch cwd** | observed once (deletion) | Low — typed refusal | `provider.ts:228-256`. Handled well. |
| F8 | **Model names a file it was not given / leaves the boundary** | unmeasured | Low — refused twice, before any write | `provider.ts:322-402`, and `checkScope` again at step 8 (`run.ts:572`). Deliberate duplication. |

**The ranking that matters:** C1 and C2 dominate. C1 is a live hang-and-injection hole on the path the
product is meant to run unattended; C2 is a capability hole the measurement system is structurally
unable to report. F1/F2 are the two ways a model patch ships something no gate can see.

---

## 2. Abstention calibration

### 2.1 Is refusal well-calibrated? Unknown, and the instrument cannot tell you.

What is measured today (`eval/phase3/score.mjs:248-280`): an abstention **rate**
(`(abstained + missing) / n`), abstentions excluded from the precision denominator, and each
abstention's reason printed. What is *not* measured: whether any individual abstention was **correct**.

The repo already knows this and says so: `PHASE3.md:344-345` — *"Two of the three abstentions are
arguably more correct than the ground truth. Recall of 70% is therefore a floor."* When the ground truth
and the abstention disagree and the abstention is probably right, the metric is not measuring
abstention; it is measuring label quality.

So the honest position is: **the abstention rate is measured, the abstention calibration is not.**
Everything downstream that says "refusal is a feature" rests on 3 data points, 2 of which are contested.

### 2.2 The cheapest instrument that would tell you

Do not build anything new. `labels.json` is already frozen, adjudicated, and has the right shape.

1. Add to each in-scope ticket an adjudicated refusal expectation:
   `"expected": { "decline": true, "code": "no-key" | "too-vague" | "ambiguous" | "tooling-fp:<shape>" }`
   or `"decline": false`. Adjudicate **before** looking at any arm's output — and re-adjudicate 4584 and
   4913 properly, since `PHASE3.md:335-343` already argues both labels are wrong.
2. Emit a 2×2 in `score.mjs` (~50 lines, no new file):

   | | model emitted a key | model declined |
   |---|---|---|
   | **should emit** | correct-emit | **under-coverage** (costs escalations — cheap) |
   | **should decline** | **over-confidence** (the fatal cell) | correct-decline |

   Report **abstention precision** (`correct-decline / all declines`) and **abstention recall**
   (`correct-decline / should-decline`) separately, and never pool them into the existing recall number.
3. Break the decline column down **by family**. It currently cannot be: `abstain:*` and `tooling-fp:*`
   both set `abstained: true` (`validate.ts`, and `isAbstentionKey` in the FP branch returns true for
   both), so the two are indistinguishable in the score report. A new refusal family whose calibration
   is invisible in the only scorer is not calibrated.
4. Widen the taxonomy past classification. From a user's point of view the bot declines at seven places:
   `abstain:*`, `tooling-fp:*`, validator `refused`, `NO-KEY`, `UNRESOLVABLE-SELECTOR`,
   `GATE0-REFUSED`, `FIX-REFUSED`. Today they are counted in different places or not at all. One decline
   ledger with a per-cause correct/incorrect adjudication is the actual calibration instrument.

Cost: one adjudication session plus ~50 lines in `score.mjs`. This is the cheapest high-value change in
the whole document after §10.1.

### 2.3 The new `tooling-fp` family — does it increase false-negative risk? Yes, and structurally.

What was built (`.worktrees/FP-abstain`): 5 keys (`hover-contaminated-scan`,
`scrollable-region-activedescendant`, `framework-focus-sentinel`, `p-as-heading-explicit-role`,
`menu-toolbar-listitem`), namespace 33 → 38, gated three ways — deterministic `requires`/`vetoes`
scoring in `baseline.ts`, family precedence in `decide()` (`baseline.ts:540-562`), and an evidence gate
in `validateAnswer` that requires the model's **reason text** to contain a term from every `requires`
group, `retryable: false` otherwise. Plus a genuine oracle-side fix: `page.mouse.move(0, 0)` at the top
of `scanWithAxe`, with calibration byte-identical afterwards. There are 5 near-miss + 4 uncertainty-only
false-negative guard tests.

That is a careful build. Three things about it still increase false-negative risk:

1. **It is the first refusal key whose trigger is a claim about the oracle rather than about the
   ticket.** The other three say *"I cannot state this"* and fail safe — a human looks at a defect.
   `tooling-fp` says *"the thing that would state it is wrong"*, and its escalation invites a triager to
   **close** rather than fix. The failure is invisible: a real defect dismissed as scanner noise
   produces no artefact anyone re-examines.
2. **The evidence gate checks the model's own prose, not the page.** `validateAnswer` requires the reason
   to contain e.g. `aria-activedescendant`. The model writes the reason. The gate proves the model *said*
   the shape, never that the shape is *present*. That is a materially weaker gate than everything else in
   `validate.ts`, which checks structure the model cannot fake.
3. **Family precedence lets keyword co-occurrence beat a correct fix key.** `decide()` returns any
   surviving `tooling-fp` candidate ahead of every `act:`/`pattern:` survivor. The vetoes are the only
   guard, and they are hand-built strings.

**Bound it three ways, in this order:**

- **Make the tooling-fp claim substrate-verified.** The FP shapes are DOM facts:
  does the composite carry `aria-activedescendant`? does the sentinel carry `data-tabster-dummy`? does
  the `<p>` carry `role="heading"`? Compile a `tooling-fp:*` key into a **deterministic presence check**
  the runner performs at step 2/3, and downgrade to `abstain:ambiguous` when the shape is absent. This
  does **not** put a model near verification — it puts the model's *claim* under a model-free check,
  which is exactly the shape the rest of the system uses. Highest-value item in this section.
- **Prefer fixing the tool over naming the FP.** `hover-contaminated-scan` is already largely obsolete
  because the pointer reset landed. A `tooling-fp` key that papers over a fixable oracle bug becomes a
  permanent excuse. Each key should carry a note stating whether an oracle-side fix exists, and expire
  when one lands.
- **Label the Rung-B negatives and score against them.** `HANDOFF.md:291-296` already records that three
  of the bot's own `pattern:*` keys *would have FAILED a correct widget*, plus one genuine axe FP. Those
  are real, adjudicated tooling-FP cases collected from a live surface — the only uncontaminated
  labelled data in the repo for this family. FP's own open question 2 notes they are not modelled;
  they should be the family's eval set, not a caveat string.

---

## 3. Prompt architecture review

### 3.1 What is actually built

Fix prompt (`fix-agent/src/prompt.ts` + `provider.ts:211-278` on L1, extended in L2):
`# WCAG fix request` → `TICKET` (fenced, untrusted) → `THE GOAL` (compiled spec) → `RESOLVED PARAMS` →
**SKILLS** → **ANTI-EXEMPLARS** → **EXEMPLARS** → `WHAT THE ORACLE SAW` (failing assertions only) →
`FILES IN SCOPE` → `HOUSE STYLE` → `WRITE BOUNDARY` → `OUTPUT CONTRACT`.

Budget arbitration is three sequential fits against `MAX_PROMPT_BYTES = 120_000`: skills against
`MAX − bare`, anti-exemplars against `MAX − afterSkills`, positives against `MAX − afterAnti`, with a
backstop that drops positives → anti → skills → never the bare prompt. Exemplar admission is
all-or-nothing at the provider; the ledger renderer drops whole exemplars from the end; the skills
renderer drops whole skills, then binary-searches the longest guidance prefix that fits.

### 3.2 Is protecting curated skills over accumulated exemplars right?

**Yes — but for a reason nobody has written down, and the evidence either way is zero.**

The reason it is right today: a skill is human-reviewed, versioned, byte-capped at 8 KB, and every
`testableClaim` has a calibration fixture (`packages/skills/test/calibrate-*.test.ts`); `lore` is
explicitly quarantined under a header that says it is not calibrated. An exemplar is **the model's own
prior output carrying a one-bit oracle label from a single k=1 run**. This repo's own record shows a
PR-READY patch that simultaneously corrupted whitespace at three sites (`HANDOFF.md:256-260`) — i.e. a
"positive" exemplar can carry a known, unmeasured defect into the next prompt. Between reviewed content
and unreviewed content with a one-bit label, protect the reviewed content.

The reason it is currently **unfalsifiable**: the budget never binds. Measured prompt sizes are
5.16–5.17 KB bare and 9.5–16.8 KB with skills (S0/S1 A/B tables). Against 120 KB, precedence has never
had to choose. The precedence rule is a decision about a resource that is not scarce.

Two things that *are* scarce and are not managed:

- **Attention, not bytes.** On the DMSMVR-5192 prompt, skills add 11,611 bytes to a 5,163-byte prompt —
  the guidance is now **69%** of the prompt, and two skills apply because `pattern:composite-arrow-*`
  is claimed by both `dialog-modal-focus` and `composite-widget-keyboard` (S1's own unresolved
  ownership question). Nobody has measured whether that helps or dilutes.
- **Budget coherence.** There are now **three independent, un-unified budgets**: `MAX_PROMPT_BYTES =
  120_000`, `MAX_GUIDANCE_BYTES = 8192`, and a hardcoded `20_000` for each of anti- and positive
  exemplars inside `wrapFixerWithL2Recall` (`mcp-server/src/operations.ts`). The 20 KB constant is the
  one that will actually bind, and it lives in the MCP server, not in the package that owns the budget.

### 3.3 One concrete, near-free experiment

`OUTPUT CONTRACT` is last, after `FILES IN SCOPE` — the largest section. On a 4-file Apex prompt the
contract that says "read this twice" is tens of KB away from everything else. **Speculative:** emit the
contract *twice* — once immediately after the goal, once at the end — and measure first-attempt parse
rate. Cost: ~10 lines and a prompt-byte test update. If it does nothing, delete it; the point is that
this is the cheapest possible A/B and it has never been run.

### 3.4 What would measure the precedence question properly

A 2×2 (skills on/off × exemplars on/off), same tickets, k ≥ 5 per cell, on the hard tier
(5192 / 5071 / 4584). Outcome: **first-attempt parse-and-pass** (pre-registered). 4 cells × 3 tickets ×
5 = 60 model calls ≈ 90 minutes of wall-clock. Report **per cell**, never marginals — the interaction is
the interesting part, because a skill and an exemplar for the same fingerprint may be saying the same
thing twice.

---

## 4. Prompt injection and contamination

### 4.1 The fencing is good. There is one hole, and it is the big one.

The fencing idiom is consistent and genuinely well done: four independent tokens (`TICKET`, `SKILL`,
`EXEMPLAR`, `ANTI_EXEMPLAR`), each with the same collision-growth loop (`while (content.includes(token))
token += 'X'`), each tested against injection-shaped content, each labelled as DATA in prose. Resolved
param phrases are `JSON.stringify`-encoded so a newline cannot open a section header
(`prompt.ts:230-237`). Round 15 closed three *output*-side injections (Jira `{code}` macro breakout,
`gh pr create --title` newlines, model change-strings rendering as live markup).

**The hole:** the fence is, in the repo's own words, *"the cheap half"* (`prompt.ts:50-53`) — the real
containment on the fix path is a filesystem permission (empty `mkdtemp` cwd, asserted empty afterwards)
plus `--mode ask`. **The classification call has neither.** `eval/demo/full-loop.mjs:338` runs
`cursor-agent -p --output-format text` with tools enabled, in the bot's own repository, with untrusted
ticket prose inside the prompt. A ticket body that talks the model into writing a file has a writable
checkout under it — including `skills/*.json`, `ledger/*/records.jsonl`, `eval/phase3/labels.json`, and
the transforms. That is the highest-severity item in this document.

Note this is not hypothetical prose: `cursor.ts:83-88` records the measured behaviour of both flags and
explains exactly why the fix path uses them.

### 4.2 Smaller surfaces worth knowing about

- **Skill citation in escalations matches on free text.** `skillsForEscalation` (S1) scans a joined blob
  of `summary`/`action`/`reason` for skill rule keys as substrings. `FIX-REFUSED` reasons include the
  model's own words verbatim (`provider.ts:311-320` → `run.ts:517`). So model output can choose which
  skill is quoted into a Jira comment. Not a verification path and therefore not a safety break, but it
  is model output steering a human-facing artefact.
- **`--fixer <module>` loads arbitrary ESM by file URL** (`loadable.ts`). Expected for a CLI; worth a
  line in the docs since the module is trusted totally.
- **Ledger records embed target-repo source fragments** (LEARNING §2, §8.1) and are git-tracked in this
  repo (L0 decision 1). Fine locally; a publish decision, as LEARNING already flags.

### 4.3 Self-reinforcement and drift in the ledger

The mechanism: the ledger stores the model's own patches with a one-bit oracle label; retrieval injects
up to k=2 of them into the next prompt; L2 replays exact-tier patches with no model call; LEARNING §3d
promotes a shape into a permanent codemod at **≥3 structurally-equivalent verified fixes**.

Structurally this is bounded better than most such loops — verification is memoryless, `specHash`
demotes stale records, provenance is stamped end to end (`+recall:`, `+skills:`), and replay still runs
steps 8–12 from zero (proven by `runner/test/l2-replay.test.ts:91`, which asserts a `replay:` run and a
`model:` run produce the *identical* post-apply step sequence). Four residual risks, all in the
retrieval/promotion layer:

1. **The promotion threshold is reachable by self-reinforcement.** Exemplar injection makes the model
   more likely to repeat a shape; three repetitions of a shape the model was *shown* is not three
   independent confirmations. **Bound:** require the 3 clusters to come from **distinct components**,
   and require at least one member to have been produced with recall **off**. Never count a patch whose
   own prompt contained a same-cluster exemplar.
2. **Cold-start cross-rule exemplars.** `selectClassificationExemplars` falls back to *any* PR-READY
   record when no same-rule positive exists. A worked example from an unrelated rule teaches shape, not
   judgement, and shape is what a classifier over-generalises. **Bound:** no exemplar unless the rule
   key matches; an empty section is a correct answer.
3. **Stale exemplars are injected on the classification path.** `selectClassificationExemplars` computes
   `demoted` and does not use it to exclude (the fix path *does*: `selectFixExemplars` filters
   `!h.demoted`). A record whose `specHash` no longer matches is teaching an answer to a question the
   template no longer asks.
4. **Anti-exemplars deliberately include demoted hits** — correct, and worth keeping (*"a wrong shape
   under an old template is still a warning"*). Noted here so nobody "fixes" it for symmetry with (3).

Two smaller code observations from `retrieve.ts`: the classification path contains a dead ternary
(`tier: opts.ruleKey && r.ruleKey === opts.ruleKey ? 'rule' : 'rule'`), and `exact` tier is
`componentPath + ruleKey` **without requiring a fingerprint match** — so L2 will replay a stored patch
into a component whose failing node has changed shape. The strict byte-equality hunk match
(`applyHunks`, no fuzz) is what saves it, and that is the right design; but the tier name overstates the
identity.

---

## 5. Determinism and reproducibility on the authoring side

### 5.1 Already deterministic (and pinned)

Prompt bytes (`provider.test.ts:375` *"is byte-identical for the same request"*), the reply parser, patch
construction, `reconcileEol`, `checkScope`, spec compilation, skill rendering, exemplar rendering and
truncation, the fingerprint, retrieval ordering (tier → fingerprint-equality → `recordedAt` desc →
ticket asc — fully tie-broken). Absolute paths are deliberately kept out of the prompt so a `mkdtemp`
root cannot make two prompts incomparable (`prompt.ts:26-30`). This is a genuinely strong containment:
one nondeterministic step bracketed by two reproducible ones.

### 5.2 Nondeterministic today

| Source | Necessary? | Recorded? |
|---|---|---|
| The model's reply | Yes | **No** — only `reply.length`, in `Patch.notes` (`provider.ts:369`) |
| The backing model's identity | **No** | **No** — `CURSOR_ARGS` carries no `--model` |
| `cursor-agent` version | **No** | **No** |
| Sampling parameters | Not controllable via the CLI | **No** |
| Classification phrasing | Yes | Only in the eval output |
| Ledger `recordedAt` | Yes — the stated carve-out | Yes |

The gap that matters: **on a successful run the exact bytes that produced the patch are thrown away.**
A reviewer who finds the whitespace corruption in a PR cannot reproduce the call. And the repo's
governing rule — *"a number that moves is a defect in the instrument until proven otherwise"*
(`CLAUDE.md:69`) — is unenforceable against its largest moving part, because a silent Cursor-side model
swap is currently indistinguishable from a regression in this repo.

### 5.3 What to pin, and how to make a run replayable

**Pin:** `cursor-agent --version` (captured per process), the model id if the CLI will emit one, prompt
bytes + sha256, and the provider argv. Where pinning is impossible (sampling), **record**.

**Run capsule** — one JSON blob per model call, written under the ledger root (already outside the
verification path, already exempt from the byte-reproducibility rule):

```
{ ticket, step: 'classify'|'fix', promptSha256, promptBytes, prompt,
  reply, exitCode, killedWith, drainFired, durationMs,
  provider: { binary, version, argv }, patchSha256, outcome }
```

Then `wcag replay-call <capsule>` re-runs everything downstream of the model from the stored reply, with
no model call. This is L2's replay tier generalised one level up — from *patch* to *reply* — and it
makes debugging a bad patch a deterministic exercise. The invariant holds: the capsule feeds authoring
and debugging only; verification still re-runs from zero.

---

## 6. Retry, timeout, and failure semantics

### 6.1 The two paths are not the same path

| | fix (`cursor.ts`) | classify (`full-loop.mjs` / shell pipeline) |
|---|---|---|
| timeout | 300 s, worst case `timeout + 5 s + 500 ms` | **none** |
| kill | SIGTERM → 5 s → SIGKILL, to the **process group** | **none** |
| settles on | `exit` + bounded drain (`close` short-circuits) | **`close` on every child** |
| cwd | fresh `mkdtemp`, asserted empty afterwards | **inherited (the bot repo)** |
| tools | `--mode ask` (read-only) + `--trust` | **all tools** |
| stdin | closed, so an interactive prompt hits EOF | inherited pipe |
| failure shape | typed `ModelRefusal` with evidence | exit code |

Everything in the left column was paid for by a measured defect. None of it applies to the call that
runs first on every ticket. **Fix: reuse `createCursorInvoker` for classification.** The seam already
exists (`ModelInvoker`); classification needs an owner process rather than a shell pipe. This is one
new CLI subcommand (`wcag classify --live`) that does prompt → invoke → validate in-process, which also
fixes C4 (the retry budget and the anti-bypass rule become real headless).

### 6.2 Budgets

- **300 s fix budget vs 38–110 s observed** (`HANDOFF.md:126`, `:246`, `:249`; `DEMO.md:187-188`) is
  about 3× the observed max — defensible, but the tail is unmeasured because k=1. Add a **soft budget**
  at ~2× p95 that records a `slow-call` event without killing; the tail becomes visible before it
  becomes a hang.
- **Classification budget: 60 s** would be ~2× the observed 21.5–28.7 s. It is currently unbounded.
- Keep `KILL_GRACE_MS = 5000` and `DRAIN_GRACE_MS = 500`. Both are well-argued and measured.

### 6.3 Idempotency, and where one retry is doctrinally owed

The model call is **already idempotent by construction**: it writes nothing (scratch cwd asserted empty),
and the runner is the only writer. So retry is mechanically safe everywhere; the reason not to retry is
epistemic — *"re-asking a model that asserted something converts a refusal into eventual compliance"*
(`types.ts:202-210`). That distinction is right and should not be softened.

But it is applied inconsistently. `spawn-failed` and `nonzero-exit` are **transport** failures: the model
asserted nothing, which is the same category as a malformed envelope, which the doctrine says buys one
retry. Today they get zero (`provider.ts:149`). **Change: one retry for `spawn-failed` and
`nonzero-exit` only.** Do **not** retry `timeout` — a second 300 s doubles the worst case and a
stuck call is more likely stuck again; record it instead.

### 6.4 Partial and garbled output

The parser is strict and should stay strict — `parse.ts:1-15` is right that a lenient reader invents the
half it could not read, and the invented half lands on disk. Two gaps:

1. **Truncation is indistinguishable from a short reply.** Add `drainFired` to `ModelInvokeResult` and a
   distinct refusal cause `model-output-truncated`. Blaming the model for a harness timing choice
   corrupts the refusal taxonomy that triage routes on.
2. **The observed corruption class passes the parser.** Build the designed whitespace-only-hunk guard,
   and generalise it: after `buildPatch`, **reject** any file whose changed hunks are *entirely*
   whitespace-only (a patch that changed nothing but whitespace is not a fix), and **flag** a patch
   where whitespace-only hunks accompany real hunks — that is the shape actually observed on Apex 4569.
   Flagging (not rejecting) the mixed case keeps a good fix from being thrown away over indentation.

---

## 7. Evaluation methodology

### 7.1 What the current numbers can and cannot support

They are contaminated by construction, in four stacked ways, and the repo documents three of them:

1. **The schema was derived from the 10 tickets it is scored on** — `COMPLETENESS.md:69-70`, `:149-150`
   (five behaviour scenarios added because these tickets needed them; four retired because none did).
2. **The transforms are named after the tickets** — `codemod:name-card-icon-buttons`,
   `codemod:name-toolbar-actions` in `eval/fix-agent/phase5-fallback-results.json`.
3. **9 of 10 tickets name the key in their own text** — `PHASE3.md:211-214`; and 5 of 11 carry a
   `h2. Technical Requirements` block that *is* the answer (`PHASE3.md:60-62`), which is why the
   `full`/`prose` split exists at all.
4. **There is no held-out set** — `COMPLETENESS.md:180-182`, `ROADMAP.md:381`.

Done right, and worth preserving: `labels.json` is `"frozen": true`, adjudicated against ticket text and
human diff before any arm ran, and D8 was resolved by fixing the *code*, not the labels
(`PHASE3.md:370-371`). That discipline is the reason any of this is salvageable.

**Recommendation: relabel the existing sets.** They are excellent **change-detection harnesses** — a
moved number is a finding, exactly as `CLAUDE.md` says. They are not evidence of a rate. Stop quoting
"100% precision" and "10/10 PR-READY" as capability claims; quote them as regression baselines.

### 7.2 Held-out set construction — the protocol already exists

Do not wait for `sv-mosaic`. **Rung B is the generator.** `HANDOFF.md:268-282`: a live surface was swept
with the oracle plus manual triage, 5 real defects found, 5 honest tickets synthesised, live-classified,
run — *"no replay, no history to copy"* — yielding 5/5 agreement with expert triage, 0 wrong outcomes,
plus a genuine product bug found in passing. That is one evening's work and it is the only
uncontaminated measurement in the repo.

Scale it, with rules:

- **Target 40–60 tickets across ≥3 surfaces** (Apex search, inquiries grid, landing page, and at least
  one non-Apex app — the ACT corpus's blindness to real component libraries, `CALIBRATION.md:145-157`,
  applies here too).
- **Ticket text is written by someone who has not seen the intended key**, from the reporter's view, not
  from the fix. This is what kills contamination class 3.
- **Labels adjudicated by two people before any arm runs**; disagreements recorded as
  `acknowledgedAlternateKeys` (the mechanism already exists).
- **Per-ticket metadata**: `keyInText: boolean`, `hasTechnicalRequirements: boolean`,
  `keySpaceExistedBeforeLabelling: boolean`. Report the headline **on the `keyInText: false` subset** —
  that subset is the only honest measure of classification.
- **Freeze discipline:** no template, transform, or schema change after a ticket enters the set without
  re-freezing it as a new generation. Otherwise the held-out set decays into the development set, which
  is precisely how the current one got here.

### 7.3 Per-component metrics (the composition is what is missing)

Measure and report each stage separately, then the composition explicitly:

| Stage | Metric | Status today |
|---|---|---|
| classify | precision (the gate), recall, **abstention confusion matrix** (§2.2), per condition | rate only |
| **resolve** | **resolution rate given a correct key, split by cause** (`no-match` / `ambiguous` / `no-role-in-phrase` / `unstable-selector` / `empty-count`) | **measured nowhere** — and this is where the live path dies |
| compile | Gate 0 refusal rate given a correct key | implicit in phase 1 |
| fix | first-attempt parse rate; refusal rate **by cause**; gates-accepted rate; **review acceptance** | k=1, pooled |
| end-to-end | PR-READY rate **on the live composition**, not the harness rate with selectors supplied | never measured live |

The resolve row is the highest-value addition. Every phase-5 harness bypasses it; the two live runs that
did not, both died there.

### 7.4 Statistical power — concrete numbers

- **Unpaired binary rate**, p ≈ 0.7, δ = 20 pp, 80% power, α = 0.05 → **≈ 84 per arm**. The 10-ticket set
  can never show a 20 pp move.
- **Paired on/off (McNemar)** needs ~25–30 discordant pairs for 80% power at OR ≈ 4. At a 20% discordance
  rate that is **125–150 tickets**.
- **Therefore: no ledger-on/off or skill-on/off A/B at n = 10 can produce a trustworthy pass/fail delta.
  Do not run one and report it as evidence.** LEARNING §6 already says "build the instrument before
  moving the number"; this is the number that says how big the instrument has to be.

What 10 tickets *can* honestly support — and this is the useful part:

1. **Mechanism checks.** "Replay produces zero model calls" is deterministic; n = 1 is a proof, not a
   sample. Same for "the ledger-off path is byte-identical" (already tested) and "a `tooling-fp` key
   never reaches Gate 0".
2. **Large continuous effects.** Paired Wilcoxon on wall-clock at n = 10 detects d ≈ 1.0 at ~80% power.
   A 100 s → 40 s move is measurable; a 100 s → 85 s move is not.
3. **Within-ticket repeated sampling.** k = 10 on each of the 3 hard tickets = 30 draws per arm.
   That is enough to move a per-ticket first-attempt rate from 0.6 to 0.9 with a readable Wilson
   interval. **This is the only trustworthy A/B available at this size**, and PHASE3 §8 already
   prescribes it (*"Run k ≥ 5 per ticket"*).

### 7.5 What makes an A/B trustworthy here specifically

(a) one variable; (b) the same frozen ticket; (c) k ≥ 5, ideally 10; (d) **arms interleaved, not run in
blocks** — cursor-agent's backing model can change mid-experiment, and a blocked design aligns provider
drift with the arm; (e) provider version recorded per call (§5.3); (f) the oracle unchanged and re-run
from zero in both arms; (g) the outcome **pre-registered** (first-attempt parse-and-pass), not chosen
after looking; (h) **per-ticket rates with intervals reported, pooled rates refused**.

---

## 8. Model choice and provider dependence

**Coupling points**, in descending order of what breaks on a provider change:

1. **The prompt is passed as one argv element** — which is the *only* reason `MAX_PROMPT_BYTES` exists
   (Linux `MAX_ARG_STRLEN`, 131,072 bytes; `types.ts:212-219`). A stdin-based provider has no such cap,
   and the refusal text (`provider.ts:136-139`) would then be a lie.
2. **`CURSOR_ARGS = ['--output-format','text','--trust','--mode','ask']`** — Cursor-specific vocabulary,
   and `--mode ask` is the *only* thing making the call read-only. If a future release renames or drops
   it, the flag may be silently ignored and the sandbox becomes the empty-cwd check alone.
3. stdout-as-reply, exit-code semantics, one-shot `-p`, and the `exit`-vs-`close` behaviour of an agent
   CLI that backgrounds helpers.

**Is the abstraction right? Almost.** `ModelInvoker` is a clean seam and every test injects it — the
package genuinely never spawns a model in test (`provider.test.ts:4`). Two things are on the wrong side
of it:

- **`maxPromptBytes` belongs to the invoker, not the provider.** Give `ModelInvoker` a declared
  `limits: { maxPromptBytes }` so swapping the transport changes the cap with it.
- **Provider identity is not captured at all**, so "what breaks if the provider changes" is currently
  unanswerable — you would find out from a moved number with no way to attribute it (§5.3).

**Add a capability probe.** Once per process, run `cursor-agent --help` and assert that `--mode` and
`ask` appear; refuse with a typed cause otherwise. Cheap, and it converts a silent loss of the read-only
guarantee into a stated refusal. The same probe captures `--version` for the capsule.

**On model choice:** there is no evidence in the repo about which backing model is used, so any claim
about model choice would be invention. The correct first move is not to choose a model — it is to
**record which one ran**, then look at the variance (§10.2).

---

## 9. Cost and latency

**Measured.** Deterministic full loop ≈ 2 s total (classify skipped, run 1.4 s, prepare-pr 0.2 s;
`DEMO.md:88`). Live classification **21.5 s and 28.7 s** (`DEMO.md:125-134`). Model fix **38–110 s**
(`HANDOFF.md:126`, `:246`, `:249`). Live-Apex codemod ticket end-to-end **27.1 s**. Oracle ≈ 1.4 s on
fixtures.

So on a model ticket the model is **60–80% of wall-clock**; on a codemod ticket it is 0%. The
deterministic-first architecture is already the single biggest latency win in the system, and it was
taken for safety reasons.

**Where the time actually goes, and what is reducible:**

- **Classification: ~25 s to return ~100 bytes, behind a 38,489-byte static prompt** (measured directly
  from `packages/inference/dist`). That prompt is identical for every ticket and is re-sent every time.
  Through `cursor-agent -p` there is no cache control, so this is a **provider** cost, not a
  prompt-design cost. The lever is provider choice or a caching-capable transport — **not** trimming the
  catalogue, which is the one artefact that must not drift from the validator (`prompt.ts:11-14`).
- **Two-stage classification (family, then key) would cut bytes and I would not do it.** It adds a round
  trip, a second failure mode, and a place for the abstain family to get lost. The prompt's cost is real
  and its correctness properties are load-bearing.
- **The genuinely reducible cost is avoided model calls**, which the architecture already attacks: the
  codemod floor avoids 7 of 10, and L2 replay is designed to take repeat defects to zero calls. That is
  the right lever and it is already being built.

**What I would not optimise yet:** the fix-call latency. It fires on ~3 of 10 tickets, is bounded at
300 s, and is never on a human's critical path — this is a batch ticket→PR system. Shaving it trades
against patch quality on exactly the tickets that are hardest. **Spend on variance, not on the mean.**

**One latency item that is also a correctness item:** step 10's settle budget is 10 s per write × two
writes, and the round-16 finding (`HANDOFF.md:261-263`) records a substrate that *restarts* for 6–8 s
and escaped `runTicket` as an uncaught `TimeoutError` with no restore. That is worth fixing before any
latency tuning.

---

## 10. The ranked plan

Ordered by reliability per unit effort. Effort is calendar-days for one engineer who knows the repo.

---

### 10.1 Harden the classification model call to the fix path's standard — **0.5–1 day, cheap, highest severity**

**Change.** Add `wcag classify --live` that owns the round trip in-process: render prompt → invoke via
`createCursorInvoker` (`--trust --mode ask`, fresh `mkdtemp` cwd asserted empty, 60 s timeout, SIGTERM →
SIGKILL to the process group, exit-settled with drain) → `ClassificationSession` → validated prediction.
Replace the shell pipeline in `eval/demo/full-loop.mjs` and in the documented unattended command
(`ROADMAP.md:303-304`, `HANDOFF.md:53`). Persist the session store per ticket so `MAX_ATTEMPTS` and the
anti-bypass rule are real headless.

**Why.** `full-loop.mjs:338` vs `cursor.ts` — same binary, same failure modes, none of the fixes, plus
tools enabled in the bot's own checkout with untrusted ticket prose in the prompt (§4.1). Round 15 paid
for this hang class once already (`HANDOFF.md:145-148`).

**Measure.** A ticket whose body instructs the model to write a file leaves the scratch dir empty and
produces a typed refusal, not a write. A stalled classify is killed at 60 s with a typed cause. A
malformed envelope consumes exactly one retry; a second refused answer for the same ticket key is
rejected without re-asking.

---

### 10.2 Measure variance: k ≥ 10 repeats, everything else fixed — **1 day of wall-clock, mostly unattended, highest information**

**Change.** Nothing in `src`. Run the 10-ticket classify set ×10 and the 3 model-fix tickets ×10, with
the provider version recorded per call. Report per-ticket outcome distributions with Wilson intervals.

**Why.** Every model number in the repo is a single draw: 100% precision (`PHASE3.md:293-302`), 10/10
PR-READY, 3/3 live Apex. PHASE3 §8 already prescribes k ≥ 5 and says a 3–1 win is noise. Two live runs
of one ticket already produced different param phrasings (`DEMO.md:125-134`). **This is the number to
get before changing anything else** — every A/B in LEARNING §6, S0, S1, L1 and L2 is unreadable without
it, and all four worktrees list their live delta as "pending".

**Measure.** Per-ticket first-attempt parse rate and outcome rate with intervals; the width of those
intervals *is* the deliverable. Expect it to disqualify at least one currently-quoted number.

---

### 10.3 Run capsule for every model call, plus provider version capture — **1–2 days, cheap, enables everything downstream**

**Change.** §5.3's capsule, written under the ledger root; `cursor-agent --version` + `--help` capability
probe once per process; `wcag replay-call <capsule>` to re-run everything downstream of the model from a
stored reply.

**Why.** Successful runs currently discard the reply (`provider.ts:369` keeps only its length), so a
defect found in review is unreproducible, and a silent provider-side model swap is indistinguishable
from a regression here — against a codebase whose first rule is that a moved number is an instrument
defect (`CLAUDE.md:69`).

**Measure.** Replaying a stored reply reproduces the patch sha byte-for-byte. Every ledger record names
a provider version. A deliberately downgraded binary shows up as a version delta before it shows up as a
score delta.

---

### 10.4 Abstention ground truth and a decline confusion matrix — **1 day (adjudication + ~50 lines), cheap**

**Change.** §2.2 in full: `expected.decline` + code per ticket in `labels.json`, the 2×2 in `score.mjs`,
a per-family breakdown so `abstain:*` and `tooling-fp:*` are distinguishable, and re-adjudication of
4584 / 4913.

**Why.** Refusal is the product's central claim and its calibration is unmeasured; two of the three
measured abstentions are argued to be more correct than the labels (`PHASE3.md:344-345`). A new refusal
family (5 keys) just landed with no way to see its calibration in the only scorer.

**Measure.** Over-refusal and under-refusal reported separately, never pooled into recall.

---

### 10.5 Whitespace-hunk guard + truncation-aware refusal cause — **1 day, cheap**

**Change.** §6.4: reject whitespace-only patches, flag mixed ones; add `drainFired` and
`model-output-truncated`.

**Why.** `HANDOFF.md:256-260` — reproducible, gate-invisible corruption already shipped into a review
branch; and the corruption class is structurally the same blindness that let round 15's mixed-EOL patch
defeat `maxLinesChanged`.

**Measure.** A synthetic reply with a whitespace-only hunk is refused; the Apex 4569 reply is flagged;
`eval/phase4` and `phase5` results hashes unchanged.

---

### 10.6 One retry for transport failures only — **0.5 day, cheap**

**Change.** `spawn-failed` and `nonzero-exit` buy one re-invocation with the identical prompt. `timeout`
does not. Assertions remain terminal.

**Why.** §6.3 — the existing doctrine already licenses this and the code does not implement it.
`provider.ts:149` currently ends a ticket the model was never actually asked.

**Measure.** Refusal counts by cause before/after; `model-unavailable` should fall toward zero on a
flaky host without any change to `patch-*` causes.

---

### 10.7 Move `maxPromptBytes` behind the invoker; unify the three budgets — **1 day, cheap**

**Change.** `ModelInvoker` declares `limits`; `provider.ts` reads them. Replace the hardcoded `20_000`
exemplar budgets in `wrapFixerWithL2Recall` with a single budget policy owned by `fix-agent`, expressed
as fractions of the remaining budget.

**Why.** §3.2, §8. The binding budget currently lives in the MCP server, three constants disagree about
who owns the prompt, and the argv cap leaks above the seam it belongs to.

**Measure.** Prompt-byte tests still pin byte-identity; a stdin-based fake invoker with a 1 MB limit
produces a prompt over 120 KB without a refusal.

---

### 10.8 Gate DRAFT skills out of the default-on path — **0.5 day, cheap**

**Change.** Inject by default only when `reviewStatus === 'REVIEWED'`; DRAFT requires an explicit opt-in
flag and is named in the run output.

**Why.** All four skills are DRAFT and the product default is `on` (S0/S1 reports; `mode.ts` "fail
toward loading"). LEARNING §8 decision 4 sets the bar itself: *a skill is trusted prose entering every
hard-tier prompt — review it like code.* Default-on DRAFT inverts that. Also resolve S1's open
`pattern:composite-arrow-*` ownership before it doubles the prompt on 5192 (11,611 bytes of guidance
against a 5,163-byte base).

**Measure.** With no reviewed skills present, prompts are byte-identical to the skills-off path.

---

### 10.9 Make `tooling-fp` claims substrate-verified — **2–3 days, medium**

**Change.** §2.3: compile each `tooling-fp:*` key into a deterministic DOM presence check the runner
performs before the refusal stands; downgrade to `abstain:ambiguous` when the shape is absent. Adopt the
Rung-B negatives as the family's eval set. Add an "oracle fix exists" note per key, and expire keys when
one lands (the pointer reset largely retires `hover-contaminated-scan` already).

**Why.** The evidence gate checks the model's own prose, not the page, and this is the one refusal family
that invites a triager to **close** rather than fix. **This is model-free verification of a model claim
— it strengthens the invariant rather than weakening it.**

**Measure.** Every accepted `tooling-fp` refusal carries a substrate observation; a synthetic ticket that
names the shape without the shape being present downgrades.

---

### 10.10 Bound the promotion rule and clean up retrieval — **1–2 days, medium**

**Change.** §4.3: promotion requires ≥3 distinct **components**, at least one member derived with recall
**off**, and excludes any patch whose own prompt contained a same-cluster exemplar. Classification
exemplars: drop the any-rule cold-start fallback; exclude `demoted` records (as the fix path already
does); delete the dead ternary.

**Why.** With exemplar injection, three repetitions of a shown shape is not three confirmations — and
promotion writes a permanent codemod, which is the one place drift becomes irreversible.

**Measure.** Replay the ledger offline: how many candidate clusters survive the distinct-component and
recall-off rules? If the answer is "all of them", the bound costs nothing; if it is "none", the
threshold was measuring self-agreement.

---

### 10.11 Instrument the resolve stage, then design name-free resolution — **2 days to measure, ~1 week to build**

**Change.** First: emit resolution rate given a correct key, split by cause, on every eval run.
Then: give name-absence keys a classify-time signal that the target's name is **absent** (e.g. a
declared boolean rather than a phrase), and let `resolve.ts` fall back to role-only matching **within
`intendedScope`**, resolving on exactly one candidate and escalating with candidates otherwise.

**Why.** `HANDOFF.md:168-187` proves no phrasing resolves; `resolve.ts` is correct and must not be
loosened. The composition is what is broken. **Trade stated explicitly: I would keep ambiguity an
escalation even at the cost of coverage** — `resolve.ts:536` (*"naming one of them would be a guess"*)
is right, and a wrong selector produces a confident fix to the wrong element.

**Measure.** The live `--classify` path reaches PR-READY on DMSMVR-4569; resolution rate by cause is
reported; ambiguity escalations do **not** fall.

*(The line being protected: `resolveOne`'s ambiguity branch — "Two matches is not a ranking problem:
naming one of them would be a guess, and a wrong selector produces a confident fix to the wrong
element.")*

---

### 10.12 Build the held-out set with the Rung-B protocol — **2–4 weeks, expensive, highest long-run value**

**Change.** §7.2 in full: 40–60 tickets, ≥3 surfaces, blind ticket authoring, two-person adjudication
before any arm runs, per-ticket contamination metadata, freeze discipline.

**Why.** Without it, no rate this system reports is real, and `COMPLETENESS.md:180-182` /
`ROADMAP.md:381` already say so. The blocker was assumed to be `sv-mosaic`; **it is not** — the
generator already ran once, in one evening, and produced the only uncontaminated data in the repo.

**Measure.** Report classification precision on the `keyInText: false` subset, and end-to-end PR-READY
on the live composition. Expect both to be lower than the current headlines. That is the point.

---

### Cheap vs speculative, stated plainly

**Cheap and confident:** 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8.
**Medium confidence, real design work:** 10.9, 10.10, 10.11.
**Expensive but unavoidable:** 10.12.
**Speculative:** the duplicated output contract (§3.3); the claim that skills beat exemplars or vice
versa (§3.2 — genuinely unknown, which is why it is an experiment and not an intervention).

**Where I would trade capability for reliability:** keep ambiguity an escalation in name-free resolution;
do not add a second classification retry; do not two-stage the classifier; do not auto-promote codemods.
**Where I would trade the other way:** one transport retry (tiny latency cost, removes a class of
never-attempted tickets), and flagging rather than rejecting mixed whitespace hunks.

---

## 11. On the invariant

I am not proposing a model anywhere in verification, and I want to be explicit about why the argument
loses rather than leaving it unstated.

The oracle's entire value in this repo is that a moved number is a finding: 0/106 false-PASS on every run
ever recorded, six consecutive byte-identical calibration reports (`CALIBRATION.md:18-23`), and a D11
that stayed invisible for eleven rounds precisely because every run was compared to a number in a file
instead of to another run (`CLAUDE.md:65-68`). A model anywhere in that path makes every moved number permanently
ambiguous between "the code changed" and "the provider changed" — and §5.2 shows the system currently
cannot even detect the second. The vacuity guard is meaningful only because it is mechanical: revert,
require the defect back. A judge that could be talked into agreeing that the defect returned is not a
guard.

The correct version of "a smarter verifier" is what §10.9 proposes instead — take a **claim the model
makes** and put it under a **model-free check**. That direction strengthens the invariant. The other
direction has nothing to offer this system that better authoring and honest measurement do not.
