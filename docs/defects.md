# Open defects — full record

**Written 2026-08-12**, after the Phase 3–5 build, two adversarial rounds (9, 10) and the first live-Apex
run. Every entry below was **confirmed against the source at `4b7ee9a`**, not carried from a report.

Each entry gives the evidence, the exact location, why it matters, the fix direction, and the bar the fix
must clear. The tiers are by *risk*, not effort.

> **The house rule that governs all of this:** "I could not look" is never a pass, and a number that moves
> is a finding rather than a test to relax. Every defect below is a variant of one of those two.

---

## Status — 2026-08-13, after round 12, an independent re-run, round 13, and D9's residual

**Closed:** D1 · D2 · D3 · D4 · D5 · D6 · D7 · D8 · **D9** · **D10** · **D11 (both halves)** · D12 · D13 · D14 · all six merge seams.
**Open:** Tier 4 reach only — every defect D1–D14 is closed.

Round 12 was an adversarial pass over the six merged fixes. It attacked each with an *independent* case
rather than re-running the author's test, closed the seams, and found **three defects nobody had listed**
— recorded as D12–D14 below. Re-verified here by execution, not from its report:

**These are round 12/13's numbers, recorded as measured then.** Current state after Phase 4 and its
review round is **954 tests** and phase-4's own gate at 38/38 — see ROADMAP §Phase 4.

| Check | Result |
|---|---|
| `pnpm build && pnpm test` | **886 passed, 0 failed** — 879 through round 13, +3 for D9's adversarial round and D15, **+4 for D9's residual** (17 · 29 · 71 · 118 · **378** · 57 · **88** · **111** · 17) |
| `eval/phase2/run.mjs` | 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED — re-run after D9's residual, unchanged |
| `eval/phase5/run.mjs` | **7 PR-READY / 3 escalated / 0 false PASSes** — re-run after D9's residual, unchanged |
| `calibrate-full.mjs` **× 14** | false-PASS **0/106 every run**; **0 unscoreable every run**; false-FAIL 11/123; correctly PASSed 96/123; coverage 319/1134. Since run 13, **`correctly FAILed` 92 and the reports byte-identical** |

The bar D11 set was two consecutive runs producing identical numbers. That is met and exceeded: since
run 13 **six consecutive runs are byte-identical**, `correctly FAILed` included.

**One claim in round 12 did not survive re-checking:** its stated *cause* for the navigation
contamination is refuted by the fixtures and by the browser. The fix is sound and the measurement holds;
only the explanation was wrong. See D11 and docs/calibration.md run 12.

---

## Tier 1 — can produce a wrong verdict

The oracle is the product. A gate that reports PASS for something it did not check is the only defect
class that destroys the system's value, and all five below are in that family.

### D1 — G4 evaluates 1 of N while claiming N

> **CLOSED.** Evaluates every match and collapses, as G2a/G2b do. Re-attacked independently in round 12.

**Where:** `packages/a11y-verify/src/ax/read.ts:42`, `:91` · `packages/a11y-verify/src/gates/aria-at.ts:172-173`

```ts
const locator = session.page.locator(selector).first();
```

**What happens.** The ARIA-AT gate resolves its target with `.first()` and evaluates that single node,
while its own message reports `matched ${matched} element(s)`. There is no `collapseNodes` call, so the
"every match must satisfy" contract G2a and G2b enforce explicitly does not exist here.

**Why it matters.** Three `<div>`s where only the *first* carries `role="tab"` certifies all three. WCAG
conformance is conjunctive — `collapse.ts` fails an assertion if any matching node fails, deliberately, so
that a 90%-complete fix returns FAIL. G4 opts out of that silently, and it does so on the **priority-1
ARIA-AT assertions**, which is the evidence route the whole no-screen-reader design rests on.

**Fix direction.** Evaluate every matching node and collapse, as G2a/G2b do. Where a scenario genuinely
can only act on one element, say so in the message instead of printing a count it did not honour. Do not
"fix" it by dropping the count from the message — the count is correct; the evaluation is not.

**Bar.** A fixture with N matching nodes where only the first satisfies the assertion must FAIL. Show the
test red before the fix.

---

### D2 — G2b's subset guard fails open

> **CLOSED.** A failed count is unknown, not zero: the gate abstains with the cause named.

**Where:** `packages/a11y-verify/src/gates/cdp-ax-tree.ts:132`

```ts
.catch(() => -1);
```

**What happens.** Round 6 added a guard so that when CDP's piercing query resolves fewer nodes than the
Playwright locator, the gate abstains rather than reporting "every match satisfies" from a subset. The DOM
count is obtained through a `.catch(() => -1)`, and `-1` makes the `domCount > 0` condition false — so the
comparison is skipped entirely and the gate proceeds on whatever subset it resolved.

**Why it matters.** This is the exact defect round 6 fixed, reopened by its own error handling: G2b
resolved 1 of 2 nodes and PASSed while claiming "every match satisfies". Web components are the first
adopter's surface, so this is not a corner.

**Fix direction.** A failed count is *unknown*, not zero and not "skip the check". Unknown must abstain
with a reason naming the cause.

**Bar.** Force the count query to reject and prove the gate abstains instead of passing.

---

### D3 — `mutatesPage` is optional, and `undefined` sorts to the dangerous side

> **CLOSED.** Required. Round 12 also verified the premise: read-only gates leave `outerHTML`, `activeElement` and scroll byte-identical.

**Where:** `packages/a11y-verify/src/types.ts:138`

```ts
readonly mutatesPage?: boolean;
```

**What happens.** `verify()` runs read-only gates before mutating ones so that a mutating gate cannot
create the state a later gate is asked to verify. A gate that omits the flag is treated as read-only.

**Why it matters.** The invariant exists because it was already violated once: an `aria-expanded`
assertion passed only because G6 had clicked the trigger, and reordering made the same spec correctly
fail. **The default is fail-open**, and it is silent — exactly the shape of `expectedAssertionIds`
defaulting to `[]`, which this repo already made required for the same reason.

**Fix direction.** Make it required. If a third state is genuinely needed, model it explicitly rather than
letting absence mean "safe".

**Bar.** A gate declaring nothing must be a compile error, or must sort into the mutating group and be
proven to. Every existing gate declares its real value.

---

### D4 — G3 accepts a whitespace phrase, and turns "not found" into FAIL

> **CLOSED.** Whitespace-only phrases rejected at schema *and* gate; a non-match abstains; and G3 now reads every matching container (seam 6).

**Where:** `packages/assertion-spec/src/schema.ts:196` · `packages/a11y-verify/src/gates/simulator.ts`

```ts
expectPhrases: z.array(z.string().min(1)).min(1),
```

**Two defects in one gate.**

1. `z.string().min(1)` accepts `' '`. The gate normalises before matching, so `' '` becomes `''`, and an
   empty needle matches an empty announcement segment. **An assertion that cannot fail.** This is the same
   validator-vs-consumer disagreement round 7 fixed for selectors, where `min(1)` accepted a whitespace
   string that `rules.ts` treated as absent.
2. G3 is the **only** gate that turns "no element matched the selector" into `fail`, and it does so on a
   `document.querySelector` that does not pierce shadow roots. Every other gate abstains — a stale
   selector is "I could not look", not a defect. On a web component this is a confident false-FAIL that
   sends a fixer to rewrite correct code.

**Fix direction.** Reject phrases that are empty after normalisation, at the schema *and* in the gate
(guards belong on the path, not only in a validator the gate may not call). Make a non-match abstain, and
pierce.

**Bar.** `expectPhrases: [' ']` must be rejected. A correct component inside a shadow root must not FAIL.

---

### D5 — `preferCdp` falls back to a weaker instrument without saying so

> **CLOSED.** The route that answered is recorded and abstains when it cannot satisfy the assertion. Round 12 measured the residual: of 395 priority-1 assertions, 46 require CDP and **0** could be vacuously passed by the snapshot through today’s corpus.

**Where:** `packages/a11y-verify/src/ax/read.ts:38-41`

**What happens.** When CDP resolves nothing, the reader silently drops to Playwright's ARIA snapshot. The
snapshot is documented in `CLAUDE.md` as strictly weaker — no accessible description, no range values, no
posinset/setsize/editable, no `aria-required`/`aria-current`/`aria-invalid` — which is why **78 of 395
priority-1 assertions require CDP**. Its `DOM.querySelector` also does not pierce shadow roots.

**Why it matters.** "I used a weaker instrument and it was fine" is reported identically to "I used the
right instrument and it was fine". Assertions that *cannot* be decided by the snapshot pass vacuously —
which is precisely the 22-assertion misrouting already found and pinned.

**Fix direction.** Record which route answered, and abstain when the assertion's own requirements are not
satisfiable by the route that actually ran.

**Bar.** A CDP-requiring assertion must not report `pass` from the snapshot route.

---

## Tier 2 — correct outcome, wrong diagnosis

These fail closed. They cost triage time and mislead, but they do not ship a wrong fix.

### D6 — `applyPatch` is optional, so "never written" reads as "didn't work"

> **CLOSED.** A run reaching step 8 with a patch and no applier escalates with its own cause. See also **D14**, the same defect one layer down.

**Where:** `packages/runner/src/types.ts:387`

```ts
/** Runs between step 8 and step 9, so nothing is written before it is allowed. */
readonly applyPatch?: PatchApplier;
```

**What happens.** Omit it and the runner produces a patch, passes it through `checkScope`, writes nothing,
then verifies the **unpatched** page and reports `FIX-DID-NOT-VERIFY`.

**Observed today**, in the live-Apex harness: step 8 reported success, the working tree was untouched, and
the escalation said the patch did not satisfy the spec.

**Why it matters.** It cannot produce a false PR-READY, so it is safe. But the escalation blames the
transform for something that never ran, and a triager acts on that sentence. Same family as
`EMPTY_REGRESSION` making "not measured" indistinguishable from "measured clean" — which round 10 fixed by
making the caller declare.

**Fix direction.** A run that reaches step 8 with a patch and no applier must escalate with its own cause,
or the dependency must be required. Silence is the defect.

**Bar.** A run with a patch and no applier reports a cause naming the missing applier, not `FIX-DID-NOT-VERIFY`.

---

### D7 — the substrate cannot carry auth

> **CLOSED.** Context options accepted additively; `ignoreHTTPSErrors` has an end-to-end test. Auditing this file is what exposed **D13**.

**Where:** `packages/a11y-verify/src/substrate/playwright.ts:82`

```ts
const context = await this.#browser.newContext();
```

**What happens.** No `storageState`, no `ignoreHTTPSErrors`, no viewport. Any application behind a login
is unreachable, and any local deployment with a self-signed certificate fails to load.

**Observed today.** Apex sits behind OAuth; the live run had to inject its own `openSession`. The runner
supports that, so the experiment was possible — but the library cannot verify a real application on its own.

**Fix direction.** Accept the context options a real substrate needs, additively, defaulting to today's
behaviour. Treat the stored session as a credential: never log it, never write it into a spec, and never
include it in a `specId`.

**Bar.** A page behind a login verifies with a supplied session, and the credential appears in no output.

---

### D8 — `labels.json` and the catalogue disagree on a param slot

> **CLOSED.** Unified on `target`, with a test that fails if the catalogue and labels ever diverge again.

**Where:** `eval/phase3/labels.json` (slot `target`) · `packages/inference/src/catalogue.ts` (slot `element`)

**What happens.** For `act:` keys the catalogue declares `element`; the frozen ground truth expects
`target`. Both the Phase-3 model arm and Cursor returned `element` — the catalogue's own name.

**Why it matters.** Param scoring marks a **correct** answer wrong, so the phase's param number is not
measuring what it claims. Ground truth that disagrees with the shipped vocabulary is a broken instrument.

**Fix direction.** Pick one name, deliberately, and add a test that fails if the catalogue and the labels
ever diverge again. Changing `labels.json` after seeing model output needs the argument written down —
adjudicating a held-out set against answers you have already read is how it stops being held out.

**Bar.** A test compares every catalogue slot against `labels.json` and fails on any mismatch.

---

## Tier 3 — structural; a decision, not a patch

### D9 — the vacuity guard cannot run on a single live substrate

> **CLOSED — revert-and-recheck**, chosen 2026-08-13 over a second deployment and a staged copy.
> `deps.revertPatch`, 6 tests, all red on `4615a1d`.

Proven. The bot fixed DMSMVR-4196 on live Apex, step 9 verified PASS with real evidence, and step 10
returned `VACUOUS-PASS` — because the source is hostPath-mounted and hot-reloads, so patching the app
destroys the very baseline the guard re-checks. **There is only one Apex.**

The runner is right to refuse: without a vacuity guard a PASS is not evidence. But it meant **a live
single-instance substrate could never produce a PR**.

**The fix.** Step 10 gains an injected `PatchReverter`. When the guard does not see the defect *and*
`patchedUrl === baselineUrl`, the runner reverts the patch, re-runs the spec — which must FAIL — and
re-applies before step 11. That is the evidence a second deployment would give, bought with two extra
writes to a live tree instead of another instance.

**The design decision worth keeping.** The first cut added a `VACUITY-UNCHECKABLE` escalation for "one
substrate, no reverter". That was wrong, and the repo's own tests caught it: *"the fixer wrote into the
baseline"* and *"this app has one instance"* are **the same observation** — one URL whose bytes have
already changed — and nothing the runner can read tells them apart. Promoting it to a missing-capability
error would soften a fixer that clobbered the baseline, a real oracle defect, into "inject a dependency".
So the kind stays `VACUOUS-PASS`, its `action` now names all three readings and the remedy, and **the
reverter is what converts the guess into a measurement**.

Every branch states where it left the substrate, because this writes to somebody's live tree:

| Kind | Meaning | Substrate left |
|---|---|---|
| guard `ok` | reverted, defect reproduced, patch re-applied | **patched** (step 11 needs it) |
| `VACUOUS-PASS` + `afterRevert` | fix physically removed and the defect still did not come back — the strong reading | **reverted** |
| `REVERT-FAILED` | the reverter refused, or reported ok having restored nothing (D14's rule, applied to the writer that puts things back) | **patched** — an unreviewed change is live |
| `SUBSTRATE-LEFT-REVERTED` | guard passed, re-apply failed. The fix is proven and this run cannot continue | **reverted** |

**Still open, and it is deliberate:** on a substrate this ambiguous the runner will not guess. A caller
that supplies no reverter still gets a refusal, not a PR.

### D9 — verified adversarially, 2026-08-13

The question that decides whether revert-and-recheck is safe is not "does the happy path work" — it is
**can any reverter buy a PR-READY that was not earned?** Five misbehaving reverters, measured:

| Reverter | Outcome | |
|---|---|---|
| honest | **PR-READY** | the happy path genuinely completes — *"not VACUOUS-PASS"* is a weaker claim and was all the unit tests checked |
| claims `restored`, writes nothing | VACUOUS-PASS | ✅ fails closed |
| restores the file, served app still patched (**the hot-reload race**) | VACUOUS-PASS | ✅ fails closed |
| throws | ~~uncaught exception~~ → REVERT-FAILED | ❌ **was a defect** |
| honest, re-apply throws | ~~uncaught exception~~ → SUBSTRATE-LEFT-REVERTED | ❌ **was a defect** |

**No unearned PR-READY is reachable.** Two real defects found and fixed:

1. **A throwing dependency rejected the run.** The runner's convention — a dependency that throws becomes
   a typed refusal — covers `deps.fix` and the step-8 applier, and covered neither call D9 added. Worse
   here than for either: the reverter runs *after* a write, so the exception left the substrate patched
   **and** removed the escalation that would have said so.
2. **The hot-reload race blamed the spec.** A revert that lands on disk while the served app has not
   rebuilt yet is the live-Apex condition. It fails closed, but the action said "the spec asserts
   nothing" — the same misdiagnosis D9 itself started as. It now names the not-caught-up reading and
   says what to check.

**VERIFIED ON LIVE APEX, 2026-08-13 — `PR-READY`.** The condition D9 exists for, measured end to end
against the running app rather than a fixture:

```
 5. baseline   ok  FAIL reproduced — exists:fail "no element matched" | skip:inconclusive
 9. verify     ok  PASS — exists:pass {"role":"link","name":"Skip to main content"}
                        | skip:pass "focus moved to #main-content and the next tab stop was outside nav"
10. vacuity    ok  reverted 1 file(s) and the defect reproduced — exists:fail "no element matched";
                        patch re-applied to 1 file(s)
11. regression ok  G5 clean — 727 of 727 element(s) outside the intended change
12. outcome    ok  PR-READY
```

**This exact run returned `VACUOUS-PASS` before D9.** It is the first time a live single-instance
substrate has produced a PR in this project, and the claim it now supports is the strong one: the defect
was reproduced *after the fix was physically taken off disk*, then the fix was put back.

**The hot-reload race did not bite.** Apex recompiles in ~500–800 ms and the re-check saw the reverted
state — had it read a stale build it would have seen PASS and escalated. That is one observation, not a
guarantee: the ordering was still unsynchronised, and a slower rebuild or a heavier page could lose it.
**Closed below.**

Run on a scratch branch off `DMSMVR-3695` with the skip link removed; branch deleted and the tree
restored byte-identical afterwards.

### D9 residual — the guard read the disk's word for what the app was serving ✅ CLOSED, 2026-08-13

> Both writes now **settle**: re-run the spec until the substrate agrees, bounded by
> `deps.substrateSettleMs` (default 10 s; `0` re-checks once, which is the old behaviour). +4 tests,
> **all four red on `1ba93c1`.**

Step 10 writes twice — the revert, then the re-apply — and read the substrate **once, immediately**,
after each. A write lands on *disk*; the page is served by an app that rebuilds on its own schedule.

**The half that was named, and the half that was not.** The two sides lose the race in opposite
directions, and the one that gets noticed is the one that fails safely:

| Side | Stale read | Verdict | Direction |
|---|---|---|---|
| after the revert | app still serving the patched build → PASS | `VACUOUS-PASS` | fails **closed** — costs a correct fix |
| after the re-apply | app still serving the reverted build | **`PR-READY`** | fails **open** |

The second one is the finding. Step 11 navigates to the patched URL and diffs against the step-6
before-scan; an app that has not rebuilt gets compared with a scan of *the same unpatched page*, so
nothing is new, G5 reports clean, and the run ships. Every fix verdict on that PR is honestly earned —
baseline FAILed, the fix PASSed, the defect reproduced with the fix off disk — and the **regression**
verdict measured a page the patch was never in. That is *"nobody looked"* wearing *"nothing broke"*: the
exact distinction `REGRESSION-NOT-MEASURED` exists to keep, arriving through the guard meant to protect
it. **Demonstrated, not deduced** — on `1ba93c1` the new case returns `PR-READY`:

```
× refuses to let step 11 measure a page the re-applied fix never reached
  → expected 'PR-READY' to be 'REAPPLY-NOT-OBSERVED'
× waits for the reverted app to catch up instead of blaming the fix
  → expected 'VACUOUS-PASS' not to be 'VACUOUS-PASS'
```

**It is not a sleep.** Every attempt is a full spec run, so the wait ends the moment the app agrees and
costs nothing on an app that was already ready. What a *spent* budget buys is the thing round 13 left
open — a **measured bound** on the escalation. `VACUOUS-PASS` said *"the re-check may have read the
still-patched build"*; it now says the spec was re-run N times over X ms, which tells a triager what to
compare their app's rebuild against and what to raise if it is slower.

New kind `REAPPLY-NOT-OBSERVED` carries the re-apply side. The finding survives it — the defect *did*
reproduce with the fix off disk, so the patch is real and worth opening by hand — and `substrateLeft` is
reported as **the applier's claim**, because the claim is precisely what went unobserved.

**Verified on live Apex, and the measurement qualifies the fix.** Two runs of DMSMVR-4196 on a scratch
branch, both `PR-READY`, step 10 reading in full:

```
10. vacuity  ok  reverted 1 file(s) and the defect reproduced — exists:fail "no element matched"
                 | skip:inconclusive; patch re-applied to 1 file(s) and the fix was observable again
```

**Neither settle printed a re-check count, because neither needed one** — `settleNote()` is empty at one
attempt. So on this substrate the race was being won by *margin*, not by luck: Apex recompiles in
394–575 ms (measured in the react pod across both runs) while one re-check is a full navigation plus
gate evaluation of a 727-element SPA, which is seconds. **The rebuild finishes inside the navigation
that was supposed to catch it stale.**

Say the honest version of both halves, then:

- The hole is **real and proven** — four tests red on `1ba93c1`, and any substrate whose rebuild
  outlasts a page load reaches it. A `PR-READY` whose G5 verdict measured an unpatched page is not
  hypothetical.
- On **this** app it was not firing. The settle here is insurance that costs nothing: zero extra
  re-checks on the happy path, and it converts "we got lucky twice" into a bounded guarantee.

That is the useful form of the result. A live run that had needed three re-checks would have said the
old code was losing; this one says it was winning, and now says so with a number instead of a hope.

### D9's `{ alreadyApplied }` + reverter path — designed-not-proven, now executed ✅

A caller whose patch is already materialised supplies no `PatchApplier`, so step 10 can take the fix away
and has nothing to put it back with. The runner escalates `SUBSTRATE-LEFT-REVERTED` rather than returning
a success flag for an action nobody took. **Reasoned through when D9 was built and never run until now;
it passes on `1ba93c1` unchanged** — the test proves a design rather than fixing a defect, which is the
honest way to record it.

---

## D15 — the live harness measures the login page and calls it a reproduced defect

**Where:** `eval/phase5/live-ticket.mjs`, `authedOpener`

**What happens.** An expired `storageState` redirects every navigation to the OAuth login page, **which
returns HTTP 200**. The opener's only check was `response.ok()`, so the run proceeded and measured the
login form for all twelve steps.

**Why it matters — this is the most dangerous shape in the project.** Every step reported success and
the trace is indistinguishable from a real run:

| Step | Reported | Actually |
|---|---|---|
| 4 open | `ok` — the substrate URL | the auth server |
| 5 baseline | `FAIL reproduced — exists:fail "no element matched"` | a login form has no skip link |
| 8 scope | `wrote 1: AppContent.tsx` | true, and irrelevant |
| 9 verify | `FIX-DID-NOT-VERIFY` | the transform was never given a chance |

A triager reads step 9 and goes to debug a working transform. It cannot produce a false PR-READY — the
guard still holds — but "confidently wrong about which code is broken" is exactly what D6 was raised to
stop, and this is a louder version of it. It is D7's family: `live-apex-findings.test.ts` already pins
*"measures the LOGIN page and reports a confident FAIL without one"* **for the oracle**. The harness that
supplies the session had no equivalent guard, and it is the only layer that knows where the substrate was
supposed to be.

**Fixed.** The opener compares the landed origin against the requested one and throws, which the runner
turns into `SUBSTRATE-UNAVAILABLE` at step 4 — *"Nothing about this ticket has been measured"*, which is
the truth. Verified by execution: the same run now stops at step 4 naming the redirect and the stale
state file.

**Left open, and now CLOSED (2026-08-14):** the same hole existed for any caller that supplied its own
`openSession` and forgot this check — which was every caller, since the fix above went into
`eval/phase5/live-ticket.mjs`, a harness script, and never into the library. The default opener had no
such check at all.

The helper is `a11y-verify/src/substrate/landed.ts` (`assertLandedOnRequestedOrigin`), and it is called
from **three** places so none of them can be the only one: `PlaywrightSubstrate.open` (before
`applySetup` — driving setup steps against the wrong document is how a run becomes plausible and wrong),
the **runner's step 4** immediately after `openSession` returns, and the live harness, which now calls
the shared helper instead of its own copy. The runner call is the one that closes the class: `openSession`
is injected, so a check that lives only inside an opener protects only the callers who did not need
protecting.

Judgement calls, pinned by `test/landed-origin.test.ts`: an `http`→`https` upgrade of the **same host**
passes (HSTS is not a swapped substrate) while an upgrade that also changes host does not; `file:` URLs
compare as one substrate, because the ACT corpus runs from them and a local file cannot be redirected to
an identity provider; an unparseable or opaque URL on either side is silent, since inventing a failure
there trades a false PASS for a false `SUBSTRATE-UNAVAILABLE`. **The stated limit:** an app that serves
its own login at the same origin is invisible to this check — it answers "was the substrate swapped",
not "am I authenticated". That limit is a test, not a footnote.

Proven by execution: the runner test fails on the pre-fix build (an injected opener reporting
`login.microsoftonline.com` reached `PR-READY`) and escalates `SUBSTRATE-UNAVAILABLE` after, with
`specId` null and no verdict anywhere in the outcome.

### D10 — host configs use relative paths

`.mcp.json` and `.cursor/mcp.json` point at `packages/mcp-server/dist/server.js`, which resolves only when
the editor's workspace root is this repo. Using the bot *on* Apex needs a global entry with an absolute
path. Documented in `docs/demo.md`; not yet shipped.

---

## Tier 4 — reach, not correctness

- **6 transforms of the 35-rule codemod backlog.** `packages/act-corpus/data/derived/codemod-backlog.json`
  ranks the rest by frequency × ease.
- **No Jira adapter and no PR adapter** — the two ends of the Phase 5 loop.
- **The one live defect found is not Apex's.** 36 unlabelled grid checkboxes are `mos:DataView:cellCheck`
  — sv-mosaic, which is not checked out. Matches the backlog's own finding that 20 of 24 tickets say
  "confirm when Mosaic has implemented".
- **Phase 3 is k=1.** No variance estimate, and no model arm on the `full` condition. PHASE3 §8 explains
  why the 10 tickets cannot support a precision *rate* regardless.

---

## Verification bar for every fix in Tiers 1–2

1. **A regression test that fails BEFORE the fix and passes after — demonstrated by executing both.**
   Stash the fix, rebuild, run, restore, rebuild, run. Report the counts. This is the protocol rounds 9
   and 10 used and it is the only evidence accepted here; "tests green" is not evidence, since all 25
   historical false-PASSes were green when written.
2. `pnpm build && pnpm test` green. **Build before test** — tests import the built `dist/`.
   Baseline at `4b7ee9a`: **749** tests (17 aria-at-data · 23 assertion-spec · 71 gate0 · 108 inference ·
   294 a11y-verify · 57 mcp-server · 59 runner · 103 codemod · 17 cli).
3. `node eval/phase2/run.mjs` → **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED**.
   `node eval/phase5/run.mjs` → **7 PR-READY / 3 escalated / 0 false PASSes**.
4. `cd packages/a11y-verify && node scripts/calibrate-full.mjs` → **0.00% false-PASS over 106**,
   **8.94%** false-FAIL, **28.13%** coverage. Calibration has caught an over-reach the entire unit suite
   missed; re-run it even when the change looks unrelated.
5. **Any number that moves is a finding to investigate and report, never a test to relax.**

---

## D11 — calibration's harness contamination has recurred (found during integration)

> **CLOSED — error half.** 0 unscoreable on 7 consecutive runs, first two byte-identical.
> **OPEN — reproducibility residual**, bounded to one named case (below).
> **The cause recorded by rounds 7, 11 and 12 was wrong three different ways** (below).

**Where:** `packages/a11y-verify/scripts/calibrate-full.mjs`

**Evidence.** Two consecutive runs of *identical* code on the integrated tree:

| | run 1 | run 2 | canonical (docs/calibration.md) |
|---|---|---|---|
| false-PASS | — | **0/106 = 0.00%** | 0.00% |
| false-FAIL | 8.94% | 8.94% | 8.94% |
| correctly PASSed | 94/123 | 96/123 | 96/123 |
| correctly FAILed | **88**/106 | **91**/106 | **92**/106 |
| errors | **10** | **5** | **0** |

The D1/D5 agent independently observed `errors` of 0, 1 and 4 across three runs, and correctly identified
its own 91/106 baseline as the flake rather than the finding.

**Why it matters, and why it is not a crisis.** The gate — false-PASS over cases known to fail — is
**0.00% and stable**, and `failed 106` is stable, so the safety claim's denominator has not moved.
False-FAIL and correctly-PASSed match canonical exactly. What varies is `errors`, and an errored case
leaves the correctly-FAILed bucket, which is why 88 and 91 appear where 92 is expected.

**88/106 is not a new number.** `CLAUDE.md` records it precisely: *"A same-origin `<meta refresh>` armed by
one case fires during a later case's `page.goto`; 4 of the 14 errors landed in the `failed` bucket and
dropped correctly-FAILed from 92 to 88."* The recorded fix was to navigate to `about:blank` between cases.
**That fix is either incomplete or has regressed**, and the class was already known to be dangerous for a
second reason: CLAUDE.md also notes that unscoreable cases *"leave the false-PASS denominator silently —
the same shape as the defect that corrupted run 4."*

**Why it surfaced now.** Nobody had run calibration twice in a row on the same tree. Every previous run was
compared against a recorded number, not against another run, so run-to-run variance was invisible —
the instrument's own repeatability was never measured.

**Fix direction.** Make the run deterministic, or make it report which cases errored and treat that set as
a first-class output rather than a count. An errored case must never silently reduce a scored bucket.
Until it is deterministic, **docs/calibration.md's `92/106` should be stated as a range with its error count**,
because asserting an exact number that the harness cannot reproduce trains everyone to ignore it.

**Bar.** Two consecutive runs on unchanged code produce identical numbers, including `errors`. If full
determinism is not reachable, the errored-case set is named in the output and excluded from every bucket
explicitly, with the exclusion visible in the report.

### D11 — resolution, and the correction to its stated cause

**Two defects, not one.**

**a) The arithmetic — CLOSED.** An errored case left the numerator but stayed in the denominator, so a
harness fault read as an oracle miss (`88/106`, where the truth was `89/103`), and on the gate itself an
error silently removed a case that could have produced a false-PASS — *flattering* the headline. Bucketing
moved to `scripts/calibration-report.mjs`; unscoreable cases are excluded from every bucket and **named**.
Bar met: 5 of 6 tests red on the pre-fix bucketing.

**b) The contamination — CLOSED, with the cause corrected.** One browser context per case, plus a route
refusing any main-frame navigation the script did not ask for. **0 errors on 8 consecutive runs** (was
9/0/14/0), all 319 verdicts byte-identical to the pre-fix run.

**The stated cause has been wrong in three successive rounds, and each was derived from reading markup
rather than observing a browser.** Measured with `scripts/probe-meta-refresh.mjs` over all 27 meta-refresh
fixtures, recording every main-frame navigation actually attempted:

- Run 7 blamed delays `72000;`, `+5;`, `-00.12 foo`. Measured: the latter two **never navigate at all**;
  `72000;` is 20 hours.
- Round 11's draft blamed `0: https://w3.org` (colon separator) as a zero-delay self-refresh. Measured:
  all four colon-separated fixtures **never navigate at all**.
- Round 12 blamed `cbf6409b0d` for carrying `content="0; URL="` — an empty URL meaning the document's own
  address, "reloading itself as fast as it can". Measured: the file reads
  `content="0; URL='https://github.com'"` and it navigates **once, off-origin, at 5 ms**. **No fixture in
  the corpus has an empty URL and none self-refreshes.**

**What is actually true:** 6 of 27 fixtures navigate and **every one is off-origin — the corpus contains
zero same-origin refreshes.** Four fire at ~5 ms and can only interrupt their own `goto`. The two that
outlive their case are `0c9b0abdee64` and `bcf969320f87`, both `content="30; URL='https://w3.org'"`,
firing at exactly 30 s — about 6 cases later at the old ~4.5 s/case. Blocking off-origin requests never
helped, because `route.abort()` stops a navigation *completing*, not *starting*, and Playwright rejects a
pending `goto` the instant another navigation begins.

**c) The reproducibility residual — CLOSED, and the "deliberately not fixed" verdict was wrong.**

`correctly FAILed` was **91 or 92** (91 six times, 92 twice over 8 runs), always moving on `80af7b` /
`de433a9bc062…`, `<button onblur="setTimeout(() => this.focus(), 10)">`. This entry previously recorded
it as unfixable, because determinism *"means changing the gate's timing semantics, i.e. relaxing the
oracle"*. **That was a misdiagnosis of the same kind as the meta-refresh story above: a number that moved
was attributed to the world instead of to the instrument.**

The tab walk already settles 60 ms on the one transition where focus appears to leave, so an async trap
cannot report "escaped". But when that settle found focus had been pulled **back inside**, it confirmed
so with a *boolean* and then `continue`d — **stamping nothing into the visited set.** Each such iteration
spent one of the 200 presses and recorded no node, so the walk exhausted its budget and returned
INCONCLUSIVE on a genuine trap. Whether that path ran at all depended on whether the sample immediately
after Tab beat the trap's 10 ms timer, and *that* race was the flake.

The refocus **is** the trap's signature, and it was the single observation being discarded — the same
shape as D12's early returns. Re-sampling the full state after the settle subjects the node focus landed
back on to the ordinary cycle detection, and the walk decides on the second landing.

**Bar met.** Six consecutive runs, `correctly FAILed` 92 every time, reports byte-identical, with
`false-FAIL 11/123` and `correctly PASSed 96/123` unchanged — so the two `80af7b` cases that correctly
PASS did not invert, which is exactly the failure mode run 8's native-`<dialog>` fix caused. The
regression test asserts over ten runs rather than one, since the defect was a verdict that came out right
most of the time; it is red on the pre-fix build with `expected 'INCONCLUSIVE' to be 'FAIL'`. Also 60×
faster on this shape — 130 s to 2.2 s for ten runs.

**Calibration is now fully reproducible for the first time in the project.**

---

## Round 12's three unlisted defects

### D12 — `evaluateExpectation` discarded definite failures in 2 of its 3 early returns

**Where:** `packages/a11y-verify/src/ax/node.ts:76` — `evaluateExpectation`, three early returns

An early `return` that abstains threw away mismatches it had already collected, so `{role:'tab',
state:{expanded:false}}` against a `<button aria-expanded="false">` reported INCONCLUSIVE while holding an
actionable role mismatch. One of the three branches carried the guard; two did not — including the
invalid-`namePattern` branch, reachable from any hand-built spec because `parseSpec` does not reject an
uncompilable pattern. **Closed**; red-before/green-after shown (`expected 'inconclusive' to be 'fail'`).

### D13 — a cached browser is not a cached engine

**Where:** `packages/a11y-verify/src/substrate/playwright.ts`

`#browser ??= launch(engine)` reused the first browser for every later session while `PageSession.engine`
and `supportsCdp` kept reporting the engine the *caller asked for*. Open chromium then firefox and the
second session claims `firefox`/`supportsCdp:false` while running on Chromium. G2b routes on
`supportsCdp`, so that session's CDP-only assertions abstain on a browser that could have decided them —
and **every cross-engine conclusion in `CLAUDE.md` is measured through this field**, so a run that believes
it measured WebKit and measured Chromium is a wrong measurement no gate can catch. **Closed:** one browser
per `(engine, headless)` pair — `headless` belongs in the key because it changes what is painted and G6/G7
decide on pixels. Red-before/green-after (`expected 'chromium' to be 'firefox'`).

### D14 — `ApplyOutcome.written` was optional and read by nothing

**Where:** `packages/runner/src/types.ts:342`

D6 one layer down: an applier returning `{ok:true}` having written nothing was byte-identical to one that
wrote, so step 8 recorded " — written", step 9 verified the **unpatched** page, and the run escalated
`FIX-DID-NOT-VERIFY` against a transform never on disk. **Closed:** required and checked non-empty; step 8
now names the files. Fifth instance of this repo's dominant defect shape — *optional with a safe-looking
default*.

---

## The six merge seams — all closed

| Seam | Outcome |
|---|---|
| 1. Duplicate piercing resolver in `cdp-ax-tree.ts` | **Deleted.** One `resolvePiercingNodes` in `ax/resolve.ts`; `read.ts` now names the degrade cause it previously dropped |
| 2. G2b `pass` + `mergeOutcomes` prefers a pass | **Not constructible** — `needsCdp` and `evaluateExpectation` abstain on the same shapes, and the schema refuses two assertions sharing an id. Pinned both ways |
| 3. `ApplyOutcome.written?` optional | Was a real defect — **D14** above |
| 4. `ignoreHTTPSErrors` untested | **Closed** — end-to-end test: a self-signed HTTPS server is refused by default and verifies with the flag |
| 5. `kind` vocabulary divergence | labels `count` ↔ gate0 `count` agree today; **now pinned**, so a number scored by token F1 fails loudly |
| 6. G3 read 1 of N containers | **Decision taken: conjunctive**, like every sibling gate, with a reset between containers (the simulator stamps `__vsrStamp`, and a stale stamp ends the next walk early) |

Also attacked and found clean by execution: **D5's own honesty claim** (395 priority-1 assertions, 296
derivable, 46 CDP-required, **0** whose derived expectation the ARIA snapshot could pass — the
vacuous-PASS half is unreachable through today's corpus), **gate order** under a hostile input order, and
**D3's premise** (read-only gates leave `outerHTML`, `activeElement` and scroll byte-identical).
