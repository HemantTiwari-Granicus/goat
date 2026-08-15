# Capabilities plan — real ATs, geometry, and cross-browser

Written 2026-08-14 against `main` at generation 3 (1536 tests). Three capability requests from the
product owner, planned together because they interact:

1. Automate JAWS, NVDA and Safari VoiceOver testing
2. Geometry and layout criteria (1.4.11, 2.5.5, 1.4.10, 1.4.12, 3.1.2)
3. Browser compatibility — Safari, Chrome, Firefox

Every number below was produced by execution this session, or is marked as unverified. Claims
carrying **[verified here]** were re-run independently after the research that produced them.

---

## The finding that reframes all three requests

**Each of these is partly "wire up what already exists", not "build something new" — and one is
entirely so.**

- **Gate 0 emits `announcement` and `aria-at` assertion kinds exactly zero times.** **[verified
  here]** Across all 34 catalogue keys the emitted kinds are `behavior`×11, `ax-node`×2, `rule`×1,
  `dom`×1, `contrast`×1. G3 (Virtual Screen Reader simulator) and G4 (ARIA-AT assertions) are
  reachable only from unit tests. So the "393 of 395 priority-1 assertions are satisfiable without a
  real AT" figure describes the **corpus**; the product path evaluates **0 of 395**. ROADMAP already
  records the matching half — *"Calibration cannot see G4"*.
- **Cross-browser is nominal.** All three engines launch, but every automated measurement in the repo
  is Chromium, and `calibrate-full.mjs` hand-builds `{engine:'chromium', supportsCdp:true}` rather
  than going through `PlaywrightSubstrate` at all. Zero code anywhere launches WebKit.
- **The geometry criteria have no corpus.** **[verified here]** 1.4.11, 2.5.5, 2.5.8 and 1.4.10 have
  **0 cases** in the vendored 1,134-case ACT corpus. 1.4.12 has 53 and 3.1.2 has 33.

This is the same defect shape recorded six times already in this repo: a capability exists, is
well-tested, and is not on the path anything actually takes. The plan below fixes reachability before
buying capability, in all three workstreams.

---

## P0 — a live wrong verdict, independent of all three requests

**Firefox reports a keyboard trap on clean markup.** **[verified here]**

```
chromium  | tab walk from #a: b -> c -> BODY -> a -> b -> c
firefox   | tab walk from #a: b -> c -> c -> c -> c -> c
```

Firefox headless never moves focus off the last focusable element. `collectTabStops` terminates on
the repeat with `truncated = false`, so the walk does **not** abstain; `tabOutOfScope` sees
`visited.has(identity)` and returns `'trapped'`; `no-keyboard-trap` calls `failed(...)`.

Measured across {clean, real-trap} × {inner scope, `body`}, Firefox returned `trapped` in **all four
cells** — the scenario has zero discriminating power on that engine. This is not budget exhaustion
(which correctly abstains). It is the oracle producing a confident wrong FAIL.

The fix is to distinguish the mechanisms: **a cycle proves a trap; a Tab that moved nothing proves
the engine did not deliver the key.** The second must abstain, never fail. This is CLAUDE.md's own
"budget exhaustion does not decide" rule, one case further out.

Ship this before anything else in workstream A.

> **DONE 2026-08-14 — and two claims above are wrong.** See
> [docs/history/sessions/2026-08-14-a0-engine-tab.md](../history/sessions/2026-08-14-a0-engine-tab.md); the guard is
> `packages/a11y-verify/test/engine-tab-delivery.test.ts`.
>
> 1. **Not "all four cells".** Firefox was measured **correct in 3 of 4**. The defect is not about
>    `body` scope — it fires for **any scope containing the document's last tab stop**, which for a
>    component harness is the component itself. Larger blast radius than recorded, not smaller.
> 2. **The key IS delivered.** A `keydown` for Tab arrives and is not cancelled; Firefox's focus
>    manager declines to act on it. "Did not deliver the key" names the wrong mechanism.
> 3. **A worse defect sat next to the recorded one.** `focus-trapped-in-dialog` reads the same
>    `trapped` outcome as a **PASS**, so on Firefox a region with no trap at all was certified as
>    containing focus — a **false PASS**, invisible to calibration because calibration runs on
>    Chromium.
> 4. **"A Tab that moved nothing ⇒ abstain" would have been the wrong fix.** A `blur`→refocus trap
>    also moves nothing, and that rule would have stopped detecting it on all three engines. The
>    discriminator is what the *page* did: cancelling the key, or a `focusout` proving focus left and
>    was taken back. Neither ⇒ the engine, ⇒ abstain.

---

## Workstream A — cross-browser (do this first)

Sequenced first because **the AT matrix is a browser matrix**: VoiceOver pairs with Safari, NVDA with
Chrome/Firefox, JAWS with Chrome. Real-AT testing on top of a browser lane that has never been
measured would produce findings nobody can attribute.

### Measured today

| | Chromium | Firefox | WebKit |
|---|---|---|---|
| launches | yes | yes | yes (hand-installed on this box only) |
| `ariaSnapshot()` on 5 probe elements | — | identical | identical |
| Tab reaches 3 plain `<button>` | yes | yes | **yes** |
| Tab reaches `<a href>` | yes | yes | **no** |
| Tab wraps out to BODY | yes | **no** | yes |
| `no-keyboard-trap` on a clean page | PASS | **FAIL** | PASS |

**Two CLAUDE.md claims are falsified by measurement** and must be corrected — they are load-bearing
in abstention messages a triager reads:

- *"WebKit reaches neither buttons nor most controls"* — false. WebKit tabbed to all three buttons,
  a `div[tabindex=0]` and an `<input>`, and wrapped correctly. What it excludes is **links**, which
  is Safari's documented default.
- *"Firefox — focus enters an iframe and never leaves, so the walk burned its budget"* — true but
  incomplete, and the missing half is the dangerous one (see P0). No iframe is required, and it
  produces a FAIL rather than an abstention.

Also: **7 committed calibration records carry a WebKit-worded abstention produced by a Chromium
run.**

### Runtime cost of the CDP gap

`requiresCdpRoute` is true for **83 of 395** priority-1 assertions (21.0%), not the 78 recorded. Of
296 derivable assertions, **46 lose the ability to PASS off Chromium** — they can still FAIL, since
`aria-at.ts:237` withdraws only the PASS. So off Chromium the oracle **keeps its detect direction and
loses ~15.5% of its confirm direction** — and confirm is what the fix loop depends on.

### Tickets

| # | Ticket | Size | Depends |
|---|---|---|---|
| **A0** | **Firefox false-FAIL (P0 above).** 2×2 cross-engine matrix test; stuck-Tab abstains instead of failing | M | — |
| **A1** | Three-engine calibration run. `--engine` flag; session from `PlaywrightSubstrate`, never a hand-built literal; per-engine `{falsePass, correctlyFailed, falseFail, abstained}` with abstentions bucketed by gate | M | — |
| **A2** | `VerifyResult` carries `engine` + `enginesCovered`, both required, read from the session not from an option | S | — |
| **A3** | Typed `cause: {kind:'engine-cannot-decide', engine, needs, property}` on `AssertionOutcome`; a test that no abstention message hard-codes an engine name that isn't interpolated from `session.engine` | M | A2 |
| **A4** | `gateCoverageGaps` becomes capability-aware, not presence-aware; new typed `ENGINE-CANNOT-DECIDE` escalation refusing **before** the run rather than abstaining 46 times during it | M | A3 |
| **A5** | Correct the WebKit tab-order claim from a committed probe (`probe/cross-engine-tab-order.mjs`); regenerate the 7 stale calibration records | S | A1 |
| **A6** | `ENGINE_EXPECTED_DIFFERENCES` table — declared per-engine differences, enforced in the gate; undeclared delta count must be 0 | M | A3, A5 |
| **A7** | ADR 0005: decide what "Safari" means (see decision D2 below) | S | — |
| **A8** | Plumb `engine` through `runTicket` — it currently reaches only `wcag verify` and one MCP tool, so the product cannot run on another browser at all. Validate the flag (`--engine safari` currently dies as a `TypeError`) | S | A2 |
| **A9** | Number hygiene: `56 of 395` still live in `substrate/playwright.ts:11` and `cdp-ax-tree.ts:39` (should be 78); `aria-invalid` is over-routed to CDP when Playwright renders `[invalid]` on all three engines | S | — |
| **A10** | **Can the 46 be bought back?** Measure only — VSR (already a dependency, already injected by G3) computes description/posinset/valuetext on all three engines. Phase A: run both routes on Chromium where both exist and publish the disagreement rate **before writing production code** | L | A1, A3 |

**A10 is the one to be careful with.** An in-page recomputation is a second source of truth beside
the browser's AX tree — structurally identical to the hand-written `ARIA_ROLES` table that disagreed
with axe on 46 roles, every disagreement in the deleting direction. A route that disagrees in the
*passing* direction is disqualified outright. **"46 assertions are undecidable off Chromium, declared
once up front" is a perfectly good outcome** and is better than abstaining silently 46 times a run.

**Minimum honest deliverable:** A0 + A1 + A2 + A3 + A4 + A7.

---

## Workstream B — real assistive technology

### What the ask is really worth

- **The entire real-AT-only surface is one assertion class.** Of 539 assertions, 17 are UNSAT (2 at
  P1, 15 at P2), and all 17 are the same statement — *"Screen reader switched from reading mode to
  interaction mode"* — which the corpus's own `reason` field calls *"AT product-internal state, not a
  property of the page's accessibility tree."* **There is no patch that fixes a mode switch.**
- **So the honest value is confidence, not coverage** — and the repo already wrote down the real
  argument, in docs/build.md §I.1: six `rating-slider` assertions rest on the AT honouring the
  spec-mandated `aria-valuetext` override, and *"a simulator that implements the spec will agree with
  itself and miss exactly the class of bug ARIA-AT exists to catch."* **That circularity is what a
  real AT buys.** Not corpus coverage.
- **ADR 0003's reversal channel has never been run.** The manual Safari+VoiceOver protocol is fully
  specified in HANDOFF §5 / LEARNING §4, and there are **zero recorded observations**. The clause
  that reopens the decision has an empty dataset, so both sides are arguing from priors.

### The quarantine, defined mechanically

`VERIFIER_VERSION` is a sha256 over `{STANDARD_VERIFY_GATE_IDS, ASSERTION_KIND_DECIDED_BY,
pipelineOnly:['G5']}`. Five constraints keep an AT lane out of it: no new `GateId`; no entry in either
hashed list; never passed in `RunOptions.gates`; output lands in `PrReady.warnings` (already rendered
as `## Warnings`, already documented as *"Never a substitute for a refusal"*); separate cadence
outside `runTicket`'s twelve steps. The precedent already exists — `aria-at.test.ts:149`: *"Advisory
means 'not verified', so it must not produce a PASS on its own."*

### Tickets

| # | Ticket | Size | Depends |
|---|---|---|---|
| **B1** | **THE FALSIFIER.** Run the manual VO protocol that ADR 0003 already defines, over the 10 accepted fixes. `eval/at-review/census.json`, one row per fix, with AT/OS/Safari versions and Full Keyboard Access recorded. **Plus ≥2 known-bad control rows** — if the reviewer records "no miss" on a known-bad page the instrument detected nothing and the census is void | S | — |
| **B2** | **The dead lane.** Pin the count of `aria-at`/`announcement` assertions Gate 0 emits — today **0/0** — so it is visible and a change is a finding. Then a written determination: deliberate or not? If not, map `pattern:*` → APG pattern (`dialog-focus-management` → `modal-dialog` carries 4 of the 17 VSR assertions) and make calibration instantiate G4 | S–M | — |
| **B3** | State what an AT buys, with the 17/539 number and **named defect classes** from docs/unique-cases.md (flex/grid tables where AT table commands die; Popover API without `dialog` role; virtualized lists with stale `posinset`; native `<dialog>` tabbing to browser chrome) — none of which is in the ACT corpus. Commit each to a fixture so the value is measurable rather than asserted | S | — |
| **B4** | ADR 0005 amending decision 3 + quarantine tests: pin `VERIFIER_VERSION` **exactly** (today only a regex and `!== '0.0.1'`), and fail if any AT identifier appears in `GateId` / `STANDARD_VERIFY_GATE_IDS` / `ASSERTION_KIND_DECIDED_BY`. Promotion bar in house idiom: **0 verdict-flips per 100 runs** | S | B1, B3 |
| **B5** | **Measure our own flake, with the prior now known.** Guidepup's CI gives 95.9% (VO) / 98.6% (NVDA) job-level **after up to 5 retries** — so single-attempt reliability is still unmeasured, and single-attempt is what a byte-identical bar requires. `probe/at-flake.mjs`, N=30 consecutive runs, **retries: 0**, one machine, idle: how many produce byte-identical announcement logs. Any nonzero number settles the quarantine permanently | M | B6 (or hand-driven first, cheaper) |
| **B6** | **NVDA harness first, not VoiceOver** — push-based capture, 98.6% vs 95.9%, and 6× cheaper per runner-minute. Advisory output only. Typed `AT-LANE-UNAVAILABLE` with cause (`at-not-installed`/`permission-denied`/`remote-disabled`) — an empty log must not be byte-identical to a clean one. **Pin an exact AT version**, since a Guidepup bump can silently change the AT underneath | M | B4 |
| **B6a** | VoiceOver harness, second. Its AppleScript polling is the mechanism W3C ruled out in 2022, so expect the lower ceiling and do not treat a VO miss as evidence about the page until B5 has a single-attempt number | M | B6, decision D1 |
| **B7** | **JAWS: confirm the undocumented server, then buy a licence.** Not "does a path exist" — it does (`REMOTECOMMANDSERVER=1` → `ws://127.0.0.1:9002/session`, first-party, in W3C's CI). ≤2 days to confirm it works on a current JAWS build and that AT Driver's `interaction.capturedOutput` yields usable text. **Do not use demo mode** — the EULA is silent on automation, and farming 40-minute windows via snapshot restore is exactly what Vispero sells JAWS Inspect for. Professional Subscription is **$1,003/yr**, which is not the expensive part of this plan | S | — |
| **B8** | **Consume ARIA-AT's published per-AT results as data.** PLAN §3 already answers this — *"No, consume as data"*. The cheapest, flake-free, licence-free source of real-AT knowledge is sitting unconsumed while the expensive one is being planned | M | — |
| **B9** | Advisory AT evidence in the draft PR (`## Assistive technology (advisory — not a gate)`). Real demand signal: DMSMVR-4209 writes AT verification into its own acceptance criteria | S | B6 |
| **B10** | NVDA lane — **ADR 0004 explicitly declines this.** Native Windows is "best-effort only", the headless pipeline "unsupported", and no session has ever booted a Windows box. Requires meeting ADR 0004's own bar on Windows first | L | B4–B6 + ADR 0004 amendment |
| **B11** | CI does not exist (no `.github/`, every gate a local `node eval/…`). If CI is wanted, build it for the deterministic lane first and price everything else against that | L | — |

### The verified costs — **CORRECTED 2026-08-14 after a second research pass**

An earlier draft of this section was wrong on four counts. Corrections below are verified against
primary sources, two of them re-checked directly.

- **NVDA should lead, not VoiceOver.** The capture mechanisms are not equivalent. NVDA uses a
  **push/event stream** — a TLS socket to `127.0.0.1:6837`, i.e. NVDA's Remote Access, merged into
  NVDA **core** in 2025.1. VoiceOver uses **AppleScript polling** with a word-count-based wait
  estimate (`APPROX_WORDS_PER_SECOND = 90/12`) and comments in Guidepup's own source reading *"Attempt
  to combat VO picking up previous spoken phrase"*. **W3C ruled this exact mechanism out in 2022**
  (`w3c/at-driver#32`: polling can miss vocalizations dispatched between queries and cannot detect
  repeated utterances), and Guidepup's maintainer confirmed the consequences in 2024. Windows runners
  are also **$0.010/min vs macOS $0.062/min — 6× cheaper.** More reliable *and* cheaper.
- **~~JAWS has no vendor automation API.~~ FALSE. JAWS ships a first-party AT Driver server inside
  `jfw.exe` today.** **[verified here, primary source]** W3C's own ARIA-AT CI
  (`bocoup/aria-at-gh-actions-helper`) installs JAWS with `MSIProperties=REMOTECOMMANDSERVER=1` and
  connects to `ws://127.0.0.1:9002/session`. The asymmetry is decisive: **NVDA needs a third-party
  add-on plus a separate Go server process on `:3031`; JAWS needs one MSI property.** No SAPI shim, no
  VM, no demo-mode licensing risk. **The real risk is that Vispero documents none of this** — three
  independent searches found no first-party mention of `REMOTECOMMANDSERVER`, port 9002 or AT Driver.
  Treat it as an undocumented API that can vanish in a point release, and pin the JAWS version.
- **~~SIP must be disabled.~~ Not for hosted CI.** **[verified here, primary source]** GitHub's macOS
  runner images already write `/private/var/db/Accessibility/.VoiceOverAppleScriptEnabled` at
  image-build time, guarded by `csrutil status`. On hosted runners Guidepup only touches the *user*
  TCC DB plus a `defaults` key. **SIP is only a decision for a developer Mac or a persistent
  self-hosted runner** — and there it is a real one, since the setup grants Full Disk Access,
  Accessibility and Screen Capture to `/bin/bash` and `sshd`.
- **~~Guidepup is stale.~~ The real-AT packages ship every few weeks** — `@guidepup/guidepup` 0.33.0
  published 2026-08-09. **It is `@guidepup/virtual-screen-reader` — the one this repo actually depends
  on — that is frozen**, last released 2025-05-19, every commit since then Dependabot. The repo
  depends on the stale part of a healthy stack.
- **Real ATs on stock GitHub-hosted runners work today** — Guidepup's own CI is green on
  `[macos-14,15,26] × [chromium,firefox,webkit]` and `[windows-2022,2025] × [chromium,firefox]`, via
  two commands. Not a research problem.
- **Headless is still impossible, and it is unparallelisable** — `headless: false`, **`workers: 1`,
  `fullyParallel: false`** in Guidepup's own shipped config: *"We can only run a single instance of
  Screen Readers"*. **Wall-clock, not runner price, is the cost driver.**
- **A flake number now exists** — derived from Guidepup's own post-merge CI, 2025-07 → 2026-08:
  VoiceOver **95.9% job-level** (402/419), NVDA **98.6%** (213/216). Two caveats that matter more than
  the numbers: those are **after up to 5 retries per test**, and at workflow level VoiceOver is
  **67.3%**, because a ~4% per-job failure compounds across a 9-cell matrix (0.959⁹ = 0.685). The
  ~3-point NVDA advantage is exactly what the push-vs-poll mechanism predicts.
- **W3C AT Driver is an Editor's Draft** (16 July 2026, never published to `/TR/`), but implementations
  exist for all three: NVDA (third-party add-on), VoiceOver (`@bocoup/macos-at-driver-server` 0.1.3),
  and JAWS (first-party, undocumented). Its `interaction.capturedOutput` event is the push-based
  announcement stream designed to replace polling.
- **AT version churn is a first-class determinism hazard.** JAWS 2026's *December update* changed what
  JAWS says on **every page load** ("JAWS No Longer Reads Web Pages Automatically When Loaded"), and
  its AI Labeler now generates sentence-length descriptions for unlabeled graphics — non-reproducible
  by construction. Guidepup's own NVDA pin sat at 2021.3.1 until 2026-06-28 and then jumped to
  2026.1.1 in one step, so **upgrading `@guidepup/guidepup` can silently change the AT you assert
  against.** Copy ARIA-AT's discipline: pin an `exactAtVersion`, not a floor.

---

## Workstream C — geometry and layout

### The corpus decides the order

| SC | ACT rules | cases | failed | passed |
|---|---|---|---|---|
| 1.4.11 non-text contrast | **none** | 0 | 0 | 0 |
| 2.5.5 target size | **none** | 0 | 0 | 0 |
| 1.4.10 reflow | **none** | 0 | 0 | 0 |
| 1.4.12 text spacing | `24afc2`, `78fd32`, `9e45ec` | 53 | 14 | 26 |
| 3.1.2 language of parts | `de46e4`, `off6ek` | 33 | 13 | 10 |

**The three criteria most wanted have zero calibration evidence; the two adjacent ones have 86 cases
and are cheap.** That inverts the order the request implies.

### Two live traps found in the adjacent rules

- **`78fd32` line-height fails open in proportion to severity.** axe's `important-line-height` carries
  `multiLineOnly: true` and short-circuits when `isMultiline(el)` is false. `isMultiline` counts line
  boxes with `prevBottom + 0.5 <= top`; on a `line-height:20px` at `font-size:20px` the rects overlap,
  so a visually three-line paragraph reads as single-line. **The tighter the line-height — the worse
  the violation — the more certainly axe passes it.** A new third class beside the existing
  WRONG/SILENT taxonomy.
- **`off6ek` would ship four false-PASSes** if templated to `valid-lang`, which decides whether a
  `lang` value *names* a language, not whether it *matches the text*. All four ACT `failed` cases land
  in axe's `passes`.

Also verified: **2.5.5 is level AAA and `CriterionSchema.level` is `z.enum(['A','AA'])` — the
criterion as requested is not expressible in the IR.** axe's `target-size` implements 2.5.8, and is
one of the 9 rules axe ships **disabled**.

### Tickets

| # | Ticket | Size | Depends |
|---|---|---|---|
| **C1** | `act:de46e4` — the decidable core of 3.1.2. 9/9 corpus failures detected, 0/5 over-fires. A one-line `engineRule` plus a catalogue entry. `off6ek` becomes a named `no-key` entry with the measured reason | S | — |
| **C2** | `act:24afc2` + `act:9e45ec` — the decidable core of 1.4.12. 8/8 detected, 0/16 over-fires. **`78fd32` goes into `KNOWN_ENGINE_GAPS`** with the `isMultiline` mechanism recorded. The only one of the five with a clean deterministic codemod (strip `!important` from one declaration) | S | — |
| **C3a** | Widen the `VERIFIER_VERSION` hash to cover gate **behaviour**, not just composition — extending G7 in place currently changes what the oracle decides without moving the version. Prerequisite for C3b | S | — |
| **C3b** | **1.4.11 — control boundary contrast only**, as a `contrast` variant in G7 (reusing its ratio arithmetic, shadow-piercing walk, and — most valuable — its entire abstention list for unmodellable paint). Decidable core: an element whose **computed role** is interactive, whose boundary is a solid border/outline, against the first opaque background **outside** it, at 3:1. Everything else abstains | L | C3a |
| **C4** | `act:59br37` zoom clipping — the honest substitute for 1.4.10. 5 failed / 4 passed in the corpus, opens at the rule's own 640×512 via existing `OpenOptions.viewport`, no mid-run resize so the gate stays `mutatesPage: false` | M | — |
| **C5** | 2.5.8 target size — **defer and re-scope.** AAA/enum blocker, axe rule disabled, zero corpus, and two of four exceptions undecidable in principle | M | owner decision |

### C3b is the real ask, and it cannot be proven safe by this repo's standard

1.4.11 adds no corpus cases, so calibration will hold at 0 false-PASS **without having tested it**.
That must be stated on the report line rather than letting an unchanged number imply coverage. The
substitute evidence is a hand-built fixture suite in the **adopter's own idiom** (MUI outlined /
contained / text buttons) — and docs/calibration.md must say plainly that this gate's safety rests on
author-written fixtures, which the corpus note already warns is weaker.

**The two false-FAIL risks that would sink it:** MUI text buttons are `border: 0`, so "no boundary
found" must be `inapplicable`, never FAIL; and reusing G7's ancestor walk unchanged compares the
border against the control's own fill, which is wrong in both directions depending on the palette.

### What NOT to build: 1.4.10 reflow

**Decidable as a measurement, undecidable as a verdict, in both directions.** Overflow present ⇒ FAIL
is wrong: 1.4.10 exempts content requiring two-dimensional layout, so any page with a wide table
legitimately scrolls. Overflow absent ⇒ PASS is worse: content that is *clipped* at narrow widths
produces no overflow at all, so **the gate is most confident exactly when it is most wrong.**

Take C4 instead — it delivers the half of the intent that is decidable, against 5 corpus failures
that can grade it. If reflow is still wanted, add it as a `no-key` entry with a typed abstention. An
admitted gap is worth more than a check that cannot fail honestly.

---

## Sequencing across all three

```
NOW      A0  Firefox false-FAIL                  ← a live wrong verdict
         B1  Run the VO protocol (falsifier)  ‖  B7 JAWS spike  ‖  B2 dead lane
         C1  +  C2                                ← 2 days, measured, 28.1% → 32.6% coverage

GATE     B1 returns 0 misses with controls detected  ⇒  STOP workstream B.
         Record in ADR 0003 that the clause was exercised and returned no.

THEN     A1 → A2 → A3 → A4    ← cross-browser becomes real
         A7  what "Safari" means
         B3 → B4              ← only if B1 says continue
         C3a → C3b            ← the 1.4.11 build

LATER    A5 A6 A8 A9 · B8 (independent, may satisfy the need outright) · C4
LAST     A10 · B5 B6 B9 · B10 B11 · C5     ← only on evidence
```

**B8 deserves attention out of order.** Consuming ARIA-AT's published per-AT results is
licence-free, flake-free, needs no macOS runner and no SIP change — and it may satisfy the underlying
need ("do real screen readers handle what we ship?") outright.

---

## Decisions only the owner can make

| | Decision | Why it blocks |
|---|---|---|
| **D1** | **SIP — only if you want VoiceOver on a developer Mac or a persistent self-hosted runner.** Hosted GitHub runners already have it handled at image-build time, so this is **not** a blocker for CI. On a dev Mac it grants Full Disk Access, Accessibility and Screen Capture to `/bin/bash` and `sshd` | Blocks B6a only, not the AT lane as a whole |
| **D2** | **Does "Safari" mean Playwright WebKit or real Safari?** WebKit is CI-able today, one install line. Real Safari needs `safaridriver` — WebDriver only, macOS host, one session at a time, no CDP, **not drivable by Playwright**, i.e. a second `Substrate` implementation | Sizes all of workstream A |
| **D3** | **JAWS licence — $1,003/yr Professional** (or $319 for a 90-day timed licence to run B7). The capability is free and first-party; the licence is the cost. **Demo mode is not an acceptable CI basis** | B7 |
| **D4** | **Is a non-headless, `workers: 1`, nonzero-flake lane acceptable at all**, given the repo's credibility rests on byte-identical runs? The honest framing: it will never meet that bar, which is why it stays advisory. The question is whether advisory evidence is worth the wall-clock | Decides whether B5/B6 ever start |
| **D5** | **CI host.** This repo has no CI at all. Real ATs cannot parallelise (`workers: 1`), so the cost is wall-clock, not the $0.062/min macOS rate. Build CI for the deterministic lane first and price the AT lane against that measured baseline | B11, and the real cost of B6 |

---

## Honest limits of this plan

- **Calibration numbers in C1/C2 are predictions, not measurements.** They were computed by running
  axe directly per case; calibration compiles a Gate 0 spec and runs `verify()`. The repo already
  documents that gap for `bc659a`. Confirm by running before trusting.
- **No one has *published* a flake rate for real-AT automation.** The 95.9%/98.6% figures above were
  derived from Guidepup's own CI history this session, not taken from a vendor or a study — and they
  are post-retry. Treat them as a prior, not a measurement of what this repo would see.
- **Vispero documents none of the JAWS AT Driver capability.** It works and W3C runs it in production,
  but there is no support contract behind it and no announcement to point at. It can vanish.
- **This section was rewritten after a second research pass falsified four claims in the first
  draft** (Guidepup staleness, the SIP requirement, the absence of a JAWS automation path, and the
  VoiceOver-first ordering). Both load-bearing corrections were re-verified against primary sources.
  The lesson is the repo's own: a plan built on a single research pass is a plan built on one
  reading.
- **Headed Firefox was not measured** — the P0 stick may be a headless artifact. It is still a wrong
  verdict in the configuration the repo actually runs.
- **Whether Guidepup's VoiceOver integration drives real Safari or Playwright's WebKit** is unverified
  and load-bearing for B6. Settle it in the first hour.
- **Whether VoiceOver can decide the 17 mode-switch assertions** is an assumption, inferred from their
  NVDA/JAWS framing. The corpus's own reason field names "VO quick nav" as the analogue. Treat as open.
- **No adopter-repo markup was examined** for C3b's false-FAIL risk. Per CLAUDE.md's standing rule,
  measure a transform against the real idiom before trusting it — that should happen before C3b is
  scoped, not after.
