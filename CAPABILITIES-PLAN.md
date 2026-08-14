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
  argument, in BUILD.md §I.1: six `rating-slider` assertions rest on the AT honouring the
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
| **B3** | State what an AT buys, with the 17/539 number and **named defect classes** from UNIQUE-CASES.md (flex/grid tables where AT table commands die; Popover API without `dialog` role; virtualized lists with stale `posinset`; native `<dialog>` tabbing to browser chrome) — none of which is in the ACT corpus. Commit each to a fixture so the value is measurable rather than asserted | S | — |
| **B4** | ADR 0005 amending decision 3 + quarantine tests: pin `VERIFIER_VERSION` **exactly** (today only a regex and `!== '0.0.1'`), and fail if any AT identifier appears in `GateId` / `STANDARD_VERIFY_GATE_IDS` / `ASSERTION_KIND_DECIDED_BY`. Promotion bar in house idiom: **0 verdict-flips per 100 runs** | S | B1, B3 |
| **B5** | **Measure the flake.** Nobody has published one — searched Guidepup, ARIA-AT and Assistiv Labs, found none. `probe/at-flake.mjs`, N=30 consecutive runs, one machine, idle: how many produce byte-identical announcement logs. The repo's bar is not "low flake" but byte-identical, so any nonzero number settles the quarantine permanently | M | B6 (or hand-driven first, cheaper) |
| **B6** | VoiceOver harness, macOS-only, advisory output. Typed `AT-LANE-UNAVAILABLE` with cause (`sip-enabled`/`permission-denied`/`at-not-installed`/`fka-off`) — an empty log must not be byte-identical to a clean one | M | B4 + decision D1 |
| **B7** | **JAWS spike, ≤2 days.** Three numbers: a dealer quote, Assistive-Webdriver's last-commit date, and whether its JAWS path still runs. Any failure ⇒ ADR records **JAWS = OUT with the reason** and the ask is answered "2 of 3, honestly" | S | — |
| **B8** | **Consume ARIA-AT's published per-AT results as data.** PLAN §3 already answers this — *"No, consume as data"*. The cheapest, flake-free, licence-free source of real-AT knowledge is sitting unconsumed while the expensive one is being planned | M | — |
| **B9** | Advisory AT evidence in the draft PR (`## Assistive technology (advisory — not a gate)`). Real demand signal: DMSMVR-4209 writes AT verification into its own acceptance criteria | S | B6 |
| **B10** | NVDA lane — **ADR 0004 explicitly declines this.** Native Windows is "best-effort only", the headless pipeline "unsupported", and no session has ever booted a Windows box. Requires meeting ADR 0004's own bar on Windows first | L | B4–B6 + ADR 0004 amendment |
| **B11** | CI does not exist (no `.github/`, every gate a local `node eval/…`). If CI is wanted, build it for the deterministic lane first and price everything else against that | L | — |

### The verified costs

- **Guidepup drives VoiceOver (macOS) and NVDA (Windows). It does not support JAWS.**
- **`@guidepup/setup` on macOS writes to the TCC database and therefore requires disabling System
  Integrity Protection**, which its own docs warn has *"serious security implications"*.
- **There is no headless mode** — guidepup issue #83 asks for one and is closed `wontfix`. A run owns
  the desktop session and locks the machine.
- **JAWS has no vendor automation API.** The JAWS Script API scripts JAWS's behaviour inside
  applications; it is not a harness interface. The vendor's answer to "capture what JAWS said" is
  JAWS Inspect, a separate paid human tool. The one real path is `AmadeusITGroup/Assistive-Webdriver`
  — NVDA and JAWS in a VM, keystrokes at hypervisor level, speech via a TTS shim — which means a
  Windows VM per run plus a per-seat licence.
- **W3C AT Driver is a draft** with an NVDA-only implementation. No JAWS, no VoiceOver.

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
contained / text buttons) — and CALIBRATION.md must say plainly that this gate's safety rests on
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
| **D1** | **Disable SIP on a Mac?** Guidepup's macOS setup writes to the TCC database and requires it. Its own docs warn of "serious security implications" | Blocks B6, and therefore the entire VoiceOver lane |
| **D2** | **Does "Safari" mean Playwright WebKit or real Safari?** WebKit is CI-able today, one install line. Real Safari needs `safaridriver` — WebDriver only, macOS host, one session at a time, no CDP, **not drivable by Playwright**, i.e. a second `Substrate` implementation | Sizes all of workstream A |
| **D3** | **JAWS budget.** No vendor automation API; the only path is a Windows VM per run plus a per-seat licence. Freedom Scientific publishes no prices | B7 either returns a quote or records JAWS = OUT |
| **D4** | **Is a machine-locking, non-headless, nonzero-flake lane acceptable at all**, given the repo's credibility rests on byte-identical reproducibility? | Decides whether B5/B6 ever start |

---

## Honest limits of this plan

- **Calibration numbers in C1/C2 are predictions, not measurements.** They were computed by running
  axe directly per case; calibration compiles a Gate 0 spec and runs `verify()`. The repo already
  documents that gap for `bc659a`. Confirm by running before trusting.
- **No published flake rate for real-AT automation exists, from anyone.** That is why B5 exists.
- **Headed Firefox was not measured** — the P0 stick may be a headless artifact. It is still a wrong
  verdict in the configuration the repo actually runs.
- **Whether Guidepup's VoiceOver integration drives real Safari or Playwright's WebKit** is unverified
  and load-bearing for B6. Settle it in the first hour.
- **Whether VoiceOver can decide the 17 mode-switch assertions** is an assumption, inferred from their
  NVDA/JAWS framing. The corpus's own reason field names "VO quick nav" as the analogue. Treat as open.
- **No adopter-repo markup was examined** for C3b's false-FAIL risk. Per CLAUDE.md's standing rule,
  measure a transform against the real idiom before trusting it — that should happen before C3b is
  scoped, not after.
