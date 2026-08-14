# Phases 4+5 — the spine: ticket in, PR or escalation out

**Started 2026-08-12.** Contract first so three tracks build against fixed interfaces. Results appended.

The oracle is done and calibrated. Everything below is the part that turns it into a product. **No more
oracle rounds** — defects found while building are recorded here and fixed after the spine runs
end to end.

---

## 0. The pipeline

One function, ordinary control flow, no agent framework (CLAUDE.md). Every step that cannot proceed
**escalates with evidence** rather than continuing on an assumption.

```
runTicket(ticket) →
   1  classify    prose → key + prose params        (host model, or the deterministic baseline)
   2  resolve     prose params → selectors           ← the new hard part, see §2
   3  compile     compileFromKey → AssertionSpec     (Gate 0; refuses = escalate)
   4  open        substrate
   5  baseline    verify() must FAIL                 (else BASELINE-DID-NOT-REPRODUCE)
   6  scan        scanForRegression → before          (G5's baseline)
   7  fix         codemod over real source files → patch
   8  scope       checkScope(patch)                   (the write boundary, on the path)
   9  verify      patched must PASS
  10  vacuity     unpatched must still FAIL           (proves the PASS was caused by the fix)
  11  regression  G5 after vs before
  12  outcome     PR-READY | ESCALATE(reason, evidence)
```

**Only `PASS` + vacuity-guarded + G5-clean produces a patch.** Everything else hands the ticket back.
That is the property ROADMAP §0 gates autonomy on, and it is already measured at 7 solved / 3 refused /
0 false PASSes — the spine must not weaken it.

---

## 1. Track split

| Track | Owns | Must not touch |
|---|---|---|
| **A — runner** | `packages/runner` — the 12 steps above, outcome types, evidence records | codemods, MCP |
| **B — codemods** | `packages/codemod` — real *file* transforms + write boundary | runner, MCP |
| **C — MCP + CLI** | `packages/mcp-server`, `packages/cli` | runner internals, codemods |

Tracks B and C consume A's types. A defines them first and they are frozen for this round.

---

## 2. The seam this phase exists to close: prose params → selectors

PHASE3 §3 deferred it here, deliberately. Inference emits `composite: "the main navigation"`; Gate 0
needs a CSS selector. Nothing resolves one to the other.

**It is not guessable from prose and must not be guessed.** Three legitimate sources, in order:

1. **Caller-supplied** — the ticket, or a human, names the selector. Always allowed, always wins.
2. **Resolved against the live substrate** — query the running page by role + accessible name, which is
   what the phrase actually describes. `"the main navigation"` → `[role="navigation"]` whose name matches.
   Deterministic, and it fails loudly when zero or >1 match.
3. **Escalate.** An unresolvable phrase is an escalation, never a guess. A wrong selector produces a
   confident fix to the wrong element — PHASE3 §4's fatal output, one layer down.

**Ambiguity is an escalation, not a ranking problem.** If two elements match, say so and hand it back.

---

## 3. What "real source" means for the codemods

**Since updated: `packages/codemod` now holds 17 transforms** — the original 6 plus 11 added in Phase 4,
each verified against the W3C ACT corpus by `eval/phase4/verify-transforms.mjs`. The paragraph below
describes the original generalisation and still holds.

`eval/phase2/fix.mjs` *held* 6 working transforms taking an **HTML string** and a fixture section id.
They were correct and adversarially tested; they were also not codemods. Track B generalised them to
operate on **files** — read, transform, write, report a patch — with `checkScope` enforced on the path,
and **deleted `fix.mjs`** rather than leaving a second implementation beside the package. There is now
one implementation of the transforms; `packages/codemod` is it.

The fixture must keep working: those 6 transforms, driven through the file-based layer against
`eval/phase2/fixtures/tickets.html`, must still produce **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED**.

**Carry the refusals forward, unweakened.** RESULTS.md's central finding is that a codemod handles
*missing* behaviour well and *wrong* behaviour not at all — 3 of 10 tickets were repairs of existing logic
and all 3 refused. A transform that starts repairing logic has crossed the line that keeps a model out of
the fix path.

---

## 4. Honest limits to design around, not paper over

- ~~**The fixtures are not Apex.**~~ **Closed 2026-08-12 — see §Results, "Live Apex".** The spine has now
  run against the running app with real source. It needed **two library fixes**, both invisible to 743
  tests and to all 1,134 ACT fixtures.
- **5 of 10 real fixes had to update test selectors in lockstep** (COMPLETENESS §4). A bot that changes an
  `aria-label` used as a Playwright hook turns CI red and the PR is rejected regardless of the verdict.
  The runner must at minimum *detect* and report this, even if it does not fix it.
- **The ticket names one instance; the fix touches N** (COMPLETENESS §2). Both name tickets in the set.
- **House style** (ROADMAP §5): a technically-correct `aria-label` in a codebase that uses
  `<VisuallyHidden>` everywhere passes every gate and is rejected in review. Resolve deterministically —
  count existing usages, follow the majority.

---

## 5. Exit criteria

1. `runTicket` drives all 10 tickets end to end through **all 12 steps** — not the phase-2 harness — and
   reproduces **7 PR-READY / 3 ESCALATE / 0 false PASSes**, with the same per-ticket outcomes.
2. The MCP server runs in Claude Code and Cursor with **no API key**, host-as-classifier (PHASE3 §6).
3. `pnpm build && pnpm test` green. Baseline **476** tests.
4. Every escalation carries evidence a triager can act on.

---

## Results

*(appended when measured)*

### Track A — the runner, measured 2026-08-12

`packages/runner`, one exported function. Reproduce with `node eval/phase5/run.mjs`.

| Ticket | Key | Baseline | Fixed | G5 | Outcome |
|---|---|---|---|---|---|
| DMSMVR-4569 | `act:97a4e1` | FAIL | PASS | pass | **PR-READY** |
| DMSMVR-4913 | `act:97a4e1` | FAIL | PASS | pass | **PR-READY** |
| DMSMVR-4209 | `pattern:generic-wrapper-has-no-aria-label` | FAIL | PASS | pass | **PR-READY** |
| DMSMVR-4196 | `pattern:bypass-block-skip-link` | FAIL | PASS | pass | **PR-READY** |
| DMSMVR-4195 | `pattern:focus-moves-into-region-on-open` | FAIL | PASS | pass | **PR-READY** |
| DMSMVR-5055 | `pattern:composite-arrow-traversal` | FAIL | PASS | pass | **PR-READY** |
| DMSMVR-5110 | `pattern:composite-arrow-traversal` | FAIL | PASS | pass | **PR-READY** |
| DMSMVR-5192 | `pattern:composite-arrow-boundary` | FAIL | — | — | FIX-REFUSED |
| DMSMVR-5071 | `pattern:pointer-activation-reaches-target` | FAIL | — | — | FIX-REFUSED |
| DMSMVR-4584 | `pattern:dialog-focus-management` | FAIL | — | — | FIX-REFUSED |

**7 PR-READY / 3 escalated / 0 false PASSes**, same per-ticket outcomes as `eval/phase2/RESULTS.md`,
through all twelve steps including the two the Phase-2 harness never ran: G5 (step 11) and the
resolver (step 2, which counts DMSMVR-4209's `count` off the substrate).

**The outcome is a discriminated union with one variant per escalation cause** — `PR-READY` plus
NO-KEY, UNRESOLVABLE-SELECTOR, GATE0-REFUSED, CRITERION-MISMATCH, SUBSTRATE-UNAVAILABLE,
BASELINE-DID-NOT-REPRODUCE, FIX-REFUSED, OUT-OF-SCOPE, PATCH-NOT-APPLIED, FIX-DID-NOT-VERIFY,
VACUOUS-PASS, REGRESSION-DETECTED, REGRESSION-NOT-MEASURED. Each carries typed evidence and one
`action` sentence; each is attacked in three directions in `packages/runner/test`.

### The defect the spine found in itself: a regression diff across two page STATES

The first full run reported **6 PR-READY / 4 escalated** — DMSMVR-4195 came back REGRESSION-DETECTED
with `landmark-one-main: 0 → 1, page-has-heading-one: 0 → 1` outside the intended change. G5 was right
and the runner was wrong.

Step 5 runs G6, which clicks. On DMSMVR-4195 that opens the search overlay (`role="dialog"`), and axe
suppresses its page-level rules while a dialog is open. The before-scan was therefore taken on an
**opened** page and the after-scan on a freshly loaded one, so two page states were being diffed and
the state difference read as collateral damage. Measured directly on the fixture:

```
FRESH  : button-name=6, html-has-lang=1, landmark-one-main=1, page-has-heading-one=1, region=10, region[in-scope]=1
CLICKED: button-name=6, html-has-lang=1, region=10, region[in-scope]=1, aria-dialog-name[in-scope]=1
```

Fixed by reloading and replaying `substrate.setup` before the before-scan, so both scans see the same
state and the only difference is the patch. **Generalise it: any before/after comparison must be taken
after the same reset**, which is the reason G6 already resets between assertions — the same class of
defect one layer out.

### `intendedScope` is the runner's input, not its inference

G5 removed its `spec.target.selector` default because that guess produced an executed vacuous PASS.
`RunTicketInput.intendedScope` is therefore **required**, and `null` ("nothing is exempt") is a
distinct value from a missing answer. The runner does not re-derive it from the target: the target is
what the assertions look at, and the intended scope is what the patch may change. For six of the ten
tickets they are different selectors.

### Step 2 needs a page before step 4 says it has one

Resolving a phrase by role and accessible name requires the live substrate, and the substrate cannot
be opened from a spec that does not exist yet. The runner opens at step 2 when any slot needs
resolving and reuses that session at step 4; the trace records `open` at its own index wherever it
actually happened, rather than reporting a tidier order than the one that ran.

---

## Live Apex — measured 2026-08-12

The gap ROADMAP called "the single largest between the demo and the product". Reproduce with
`node eval/phase5/live-apex.mjs` (needs Apex running and a current service-account session).

**Substrate:** the running local Apex — `https://dms-test.local.granicuscrm.com`, pods up 3+ days, source
hostPath-mounted from `applications/apex/containers/react/src` so a patch lands in a live app with no
rebuild. Auth is the service-account session Apex's own Playwright suite uses; **no human credential is
involved anywhere**.

| Run | Ticket | Baseline | Outcome |
|---|---|---|---|
| SAFETY | DMSMVR-4569 (closed) | **PASS** | BASELINE-DID-NOT-REPRODUCE |
| SAFETY | DMSMVR-4913 (closed) | **PASS** | BASELINE-DID-NOT-REPRODUCE |
| LIVE | `act:e086e5` — grid checkboxes | **FAIL reproduced** | FIX-REFUSED at step 7 |

**The safety property holds against the real app.** Both closed tickets verify PASS at baseline, so the bot
declines to "fix" code a human already fixed. That is the outcome that would have been a wrong PR.

**The oracle reproduced a real, currently-unfixed defect in production Apex:**
`hasAccessibleName:fail {"role":"checkbox","name":""}` — 36 `label` violations swept across every grid
page, MUI select-row checkboxes with no accessible name. Step 6 scanned 27 pre-existing findings; step 7
refused because no bounded transform covers form-field labels. **The refusal is the correct output**, and
the defect is now evidenced rather than hypothetical. Note these ids are React `useId`
(`_r_1k_`, `_r_25_`) — exactly the framework-generated identity `ax/identity.ts` already filters.

### Two defects only a live app could find

**1. The substrate stops at `waitUntil: 'load'`, which on an SPA is an empty document.** Measured on
`/inquiries/`: **0 buttons and 0 form fields at `load`; 39 and 9 at networkidle.** Every fixture in this
repo is static HTML, so `load` was always sufficient. Against Apex the oracle scanned a shell, matched
nothing, and returned INCONCLUSIVE on all three runs — safe, and unable to verify anything. The fix is the
`waitFor` setup step, which already existed and no spec had ever needed.

**2. `waitFor` used a strict locator, so it threw on any selector matching more than one element.** A
readiness probe matches many by nature — it threw on 39 buttons and on 8 checkboxes, and the runner could
not reach step 5 at all. Now `.first()`, and **deliberately not for `click`/`focus`/`hover`**: those act on
an element, so ambiguity there is a real authoring error that strict mode should keep raising. A probe asks
"has this rendered", an action asks "which one". Guarded in `test/live-apex-findings.test.ts`, including
that a selector matching *nothing* must still time out — otherwise the relaxation waves every spec through.

### Still open after this

- ~~**`PlaywrightSubstrate` cannot carry auth.**~~ **CLOSED** — `OpenOptions` carries `storageState`,
  `ignoreHTTPSErrors` and `viewport` since D7, so `createPlaywrightOpener({ storageState: '/path' })` is
  the whole of it. Pass a PATH, so the token never becomes a value this process holds. **And since
  2026-08-14 the library also checks where it landed** (`assertLandedOnRequestedOrigin`), from both the
  default opener and the runner's step 4 — the D15 hole where a stale session redirected to OAuth,
  returned HTTP 200, and got measured for twelve steps.
- **A 500 renders as a near-clean page.** `apex.local.granicuscrm.com` authenticates and then fails
  `getAcctIdByName` with "No account found"; the resulting document scans with 3 moderate violations and no
  buttons. `PlaywrightSubstrate` *does* refuse a non-OK response, so the runner escalates
  SUBSTRATE-UNAVAILABLE correctly — but a raw scan against that URL looks like a healthy, nearly-compliant
  page. **A substrate check belongs before any measurement.**
- **No live fix was applied**, because the one live defect class has no transform. The write path to real
  Apex source is wired and scope-checked but has not yet written a byte to that repo.
