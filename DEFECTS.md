# Open defects — full record

**Written 2026-08-12**, after the Phase 3–5 build, two adversarial rounds (9, 10) and the first live-Apex
run. Every entry below was **confirmed against the source at `4b7ee9a`**, not carried from a report.

Each entry gives the evidence, the exact location, why it matters, the fix direction, and the bar the fix
must clear. The tiers are by *risk*, not effort.

> **The house rule that governs all of this:** "I could not look" is never a pass, and a number that moves
> is a finding rather than a test to relax. Every defect below is a variant of one of those two.

---

## Tier 1 — can produce a wrong verdict

The oracle is the product. A gate that reports PASS for something it did not check is the only defect
class that destroys the system's value, and all five below are in that family.

### D1 — G4 evaluates 1 of N while claiming N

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

Proven today. The bot fixed DMSMVR-4196 on live Apex, step 9 verified PASS with real evidence, and step 10
returned `VACUOUS-PASS` — because the source is hostPath-mounted and hot-reloads, so patching the app
destroys the very baseline the guard re-checks. **There is only one Apex.**

The runner is right to refuse: without a vacuity guard a PASS is not evidence. But it means **a live
single-instance substrate can never produce a PR**. Options, none free: a second deployment for the
baseline; revert-and-recheck around the guard; or a staged copy as the fixture harness uses. This needs a
decision before Phase 5 can run unattended against a real app.

### D10 — host configs use relative paths

`.mcp.json` and `.cursor/mcp.json` point at `packages/mcp-server/dist/server.js`, which resolves only when
the editor's workspace root is this repo. Using the bot *on* Apex needs a global entry with an absolute
path. Documented in `DEMO.md`; not yet shipped.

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

**Where:** `packages/a11y-verify/scripts/calibrate-full.mjs`

**Evidence.** Two consecutive runs of *identical* code on the integrated tree:

| | run 1 | run 2 | canonical (CALIBRATION.md) |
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
Until it is deterministic, **CALIBRATION.md's `92/106` should be stated as a range with its error count**,
because asserting an exact number that the harness cannot reproduce trains everyone to ignore it.

**Bar.** Two consecutive runs on unchanged code produce identical numbers, including `errors`. If full
determinism is not reachable, the errored-case set is named in the output and excluded from every bucket
explicitly, with the exclusion visible in the report.
