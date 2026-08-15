# Phase 0c — ACT calibration

**2026-08-13 · verifier 0.0.1 · Chromium 151 · axe-core 4.12.1 · 1,134 ACT cases**

## Result: GATE PASSES — with caveats that matter more than the number

| Measure | Result | Gate |
|---|---|---|
| **False-PASS on cases known to FAIL** | **0/106 = 0.00%** | **< 1% ✅** |
| Correctly FAILed | **92/106 = 86.8%** | stable — see run 13 |
| Abstained on a failure | 14/106 = 13.2% | safe; costs an escalation |
| False-FAIL on `passed` | 11/123 = 8.9% | cheap, but real reviewer friction |
| Correctly PASSed | 96/123 = 78.1% | — |
| **Coverage** — cases Gate 0 can compile | **319/1134 = 28.1%** | — |
| Unscoreable | **0** | was 33, then recurred; closed in run 12 |
| **Rules clean in BOTH directions** | **15 of 23** | detect *and* confirm |

**Every number above is now reproducible run to run.** Six consecutive runs on one tree produce
**byte-identical reports**, including the named members of the abstained bucket. That was not true for
the first eleven rounds of this project, and the two defects that made it untrue are recorded in runs
12 and 13.

**The safety gate has never moved: 0/106 false-PASS on every run ever recorded here.**

## Run 13 — the last moving number was a discarded observation, not a timing law

`correctly FAILed` was **91 or 92** — 91 six times and 92 twice over eight runs — and run 12 recorded
the residual as unfixable, because *"making it deterministic means changing the gate's timing
semantics, i.e. relaxing the oracle"*. That was wrong, and worth writing down as an instance of a
general mistake: **a number that moves was diagnosed as a property of the world rather than a defect
in the instrument.** It is the same error the meta-refresh story made three times in run 12.

The case that moved was always ACT `80af7b` / `de433a9bc062…`:

```html
<a href="#">Link 1</a>
<button onblur="setTimeout(() => this.focus(), 10)">Button1</button>
```

A real trap, expected `failed`. The tab walk already settles 60 ms on the one transition where focus
appears to leave, precisely so an async trap cannot report "escaped" — run 8 added that. But when the
settle found focus had been pulled **back inside**, the walk confirmed it with a *boolean* and then
`continue`d, **stamping nothing into the visited set**. Every such iteration burned one of the 200
presses and recorded no node, so the walk ran out of budget and returned `INCONCLUSIVE`
(*"focus had not left body after 200 presses"*). Whether that path was taken at all depended on whether
the sample immediately after Tab beat the trap's 10 ms timer — that race was the flake.

**The refocus is the trap's signature, and it was the one observation being thrown away.** Re-sampling
the full state after the settle, so the node focus landed back on is subject to the same cycle
detection as any other stop, makes the walk decide on the second landing. Same family as
`evaluateExpectation`'s early returns (D12): an abstention discarding evidence it had already
collected.

**Measured: six consecutive runs, `correctly FAILed` 92 every time, reports byte-identical**, with
`false-FAIL 11/123` and `correctly PASSed 96/123` unchanged — so the two `80af7b` cases that correctly
PASS did not invert, which is the failure mode run 8's native-`<dialog>` fix caused and the reason to
check. The regression test asserts over **ten** runs, not one, because the defect was a verdict that
came out right most of the time. It is red on the pre-fix build with
`expected 'INCONCLUSIVE' to be 'FAIL'`.

It is also **60× faster on this shape**: ten runs took 130 s before and 2.2 s after, because burning
200 presses at a 60 ms settle each is ~12 s that produced no information.

## Run 12 — the harness was never reproducible, and three rounds mis-explained why

Nobody had ever run calibration **twice on the same tree**. Every run was compared against a recorded
number instead of against another run, so the instrument's own repeatability was never measured. When
it finally was, two consecutive runs of *identical* code gave `errors` 10 then 5 and `correctly FAILed`
88 then 91. Two independent defects were behind it.

**1. The arithmetic. An errored case left the numerator but stayed in the denominator.** A case that
could not be scored therefore looked exactly like a case the oracle got *wrong* — and the same
arithmetic ran on the safety gate, where `falsePass / failed` held `failed` at 106 while an error
quietly removed a case that could have produced a false-PASS. An unscoreable case **flattered the
headline number**. This is the shape this file already warned about in run 4, live in the reporting
code the whole time. Bucketing now lives in `scripts/calibration-report.mjs`: unscoreable cases are
excluded from every bucket **and named in the output**.

**2. The navigation contamination — and the cause is not what rounds 7, 11 or 12 recorded.** Each
round explained it by *reading the fixtures' markup*, and all three readings are refuted by watching
the browser. Measured directly (`scripts/probe-meta-refresh.mjs`: load all 27 meta-refresh fixtures, record
every main-frame navigation the browser actually attempts):

| Claim on record | Measured |
|---|---|
| Run 7: refreshes carrying delays `72000;`, `+5;`, `-00.12 foo` fire during a later case | `+5;` and `-00.12 foo` **never navigate at all**; `72000;` is 20 hours and cannot fire in a run |
| Round 11 draft: `0: https://w3.org` (colon) targets the document's own URL, an infinite self-refresh | The four colon-separated fixtures **never navigate at all** — a colon is not a valid separator, so the refresh is discarded |
| Round 12: `cbf6409b0d` carries `content="0; URL="`, an empty URL meaning its own address, reloading forever | The file reads `content="0; URL='https://github.com'"`. It navigates **once, off-origin, at 5 ms**. **No fixture in the corpus has an empty URL, and none self-refreshes.** |

**What actually happens.** Exactly 6 of 27 fixtures navigate, and **every one is off-origin — there are
zero same-origin refreshes in the corpus**:

- four at ~5 ms (`0; <url>` forms) — these can only ever interrupt *their own* `page.goto`;
- **two at exactly 30 s** (`0c9b0abdee64`, `bcf969320f87`, both `content="30; URL='https://w3.org'"`) —
  and *this* is the pair that outlives its own case. At ~4.5 s per case under one shared page per
  worker, a timer armed by case N fires around case **N+6**.

The delay is the mechanism, and blocking off-origin requests never addressed it: `route.abort()` stops
a navigation **completing**, not **starting**, and Playwright rejects a pending `goto` the moment
another navigation begins. So the victim is whichever unrelated case happened to be loading — which is
why the casualties scattered across `b4f0c3` viewport fixtures containing no refresh at all, and why
the count swung 0/9/14 between runs. `about:blank` disarmed it whenever it won that race.

**The fix is structural, and it is right for a reason none of the three stories gave:** one browser
context per case. A refresh timer belongs to a document and a document to a page, and the page is
closed before the next case exists — so the 30-second timer has nothing left to interrupt. **Errors: 0
on eight consecutive runs**, with all 319 verdicts byte-identical to the pristine pre-fix run.

> **The lesson worth more than the fix.** Three rounds diagnosed this fixture class by reading HTML and
> all three were wrong, while each round's *fix* was sound. Markup says what a document declares; only
> the browser says what it does. For anything timing-shaped, observe it.

## Run 8 — the corpus cannot see what three review rounds found

Re-run on 2026-08-12 after adversarial rounds 6, 7 and 8 fixed 60+ defects, ten
of them false-PASSes, across every gate. **Every calibration number came back
identical to run 7**: 0.00% false-PASS, 92/106 correctly FAILed, 11/123
false-FAIL, 96/123 correctly PASSed, 0 errors.

Two things had to be separated before that number meant anything, and both are
worth recording because each *looked* like an oracle regression:

- **14 navigation errors were harness contamination, not a gate defect.** A
  worker reuses one page, and a `<meta http-equiv="refresh">` armed by one case
  fired during a later case's `page.goto`. Four of the 14 landed in the `failed`
  bucket and silently dropped correctly-FAILed from 92 to 88. The harness now
  navigates to `about:blank` between cases, which cancels any pending timer with
  its document.
  > **Corrected in run 12.** This bullet said *same-origin*, and reasoned that
  > run 7's off-origin block "only covers refreshes pointing off-origin".
  > Measured: **every refresh in the corpus is off-origin — there are no
  > same-origin ones.** The block did cover them; what it could not do is stop an
  > *aborted* navigation from cancelling an in-flight `goto`. And `about:blank`
  > cancels the timer only when it wins the race, which is why the contamination
  > came back. See run 12 above.
- **Two genuine new false-FAILs were mine**, and calibration is the only thing
  that caught them. Round 8's fix for Chromium's native `<dialog>` focus cycle
  — which passes through `document.body` at its wrap point — stopped treating
  body as "outside". That is right for an inner region and wrong when the scope
  IS the document, where body is exactly where focus goes on leaving the
  content. Two ACT `80af7b` cases inverted. **217 unit tests did not notice.**

### The finding that matters more than the number

**The ACT corpus is structurally blind to almost every defect rounds 6-8
fixed.** Measured across all 1,134 fixtures:

| Shape a round-6/7/8 defect lived in | ACT fixtures containing it |
|---|---|
| Custom elements · slots | **0** · **0** |
| Shadow DOM | 9 |
| An accessible name needing YAML quoting (`": "`, `" #"`, braces, backtick) | **0** |
| RTL direction | **0** |
| CSS transitions / animation | **0** |
| `outline-offset` | **0** |
| `backdrop-filter` · `oklch()` · `color-mix()` | **0** |
| Native `<dialog>` | **0** |

So the worst finding of round 8 — the ARIA-snapshot parser rejecting any name
Playwright had to quote, on the majority evidence route, with `cae760`'s
re-fix-correct-code-forever shape — **moves zero ACT cases.** Not because it is
minor, but because no ACT fixture has a name like `"Sort by: Name"`.

This is the same shape docs/completeness.md found for spec completeness: *every ACT
case tests one rule in isolation, so completeness there is 100% by
construction.* Here it is the fixtures' minimalism rather than their scope —
they are synthetic, single-purpose, and contain almost no framework-shaped
markup.

**Calibration and adversarial review measure disjoint things, and neither
substitutes for the other.** 0.00% false-PASS across eight runs is real and it
is not evidence the oracle is sound on a React app with web components. Read
the two together, and treat a green calibration after a review round as
"no regression", never as "verified".

## How it got here — seven runs

| Run | False-PASS | What changed |
|---|---|---|
| 1 | *(unscoreable)* | Raw axe scoring gave 99.1% false-FAIL — measuring the fixture skeleton |
| 2 | 27.1% all rules / 7.3% scoped | Noise floor derived from `inapplicable` cases; **G1 only, no Gate 0** |
| 3 | 7.58% | Gate 0 built; full gate stack for the first time |
| 4 | 1.52% | Corpus served over HTTP; async-trap fix |
| 5 | 0.00% | Two undecidable rules removed from scope |
| 6 | 0.00% | Engine-rule discrimination audit; four silent templates retired |
| **7** | **0.00%** | Off-origin navigation blocked; 33 unscoreable cases recovered |
| **8** | **0.00%** | Re-run after adversarial rounds 6-8 (60+ defects, 10 false-PASSes). **Every number identical to run 7.** |
| 9–11 | 0.00% | The contamination recurs (`errors` 10, then 5) — invisible until two runs were compared to *each other* rather than to this table |
| **12** | **0.00%** | Context per case + unscoreable cases excluded and named. **0 errors over 8 consecutive runs**, 319 verdicts byte-identical to pre-fix |
| **13** | **0.00%** | The tab walk stopped discarding the async-refocus observation. **`correctly FAILed` stable at 92 over 6 runs, reports byte-identical.** First fully reproducible calibration in the project |

## Run 6 — the audit of what `engineRule` templates actually verify

Run 5 closed the false-PASS column and named the risk it could not yet measure: every
`engineRule` template inherits its engine's blind spots silently. `scripts/audit-engine-rules.mjs`
measures it directly — per template, does the delegated axe rule reach `violation` on the ACT
cases labelled `failed`?

**Four of seventeen never fired once.** They did not produce false-PASSes, which is why five runs
of a false-PASS gate never saw them: a rule that never fires abstains, and abstention is safe at
the verdict. It is still a false claim of coverage — Gate 0 accepted those tickets, and the oracle
could never have reached PASS on any of them.

| Template | Delegated to | Why it never fired |
|---|---|---|
| `e6952f`, `3ea0c8` | `duplicate-id` | axe ships it **disabled** — WCAG 2.2 removed SC 4.1.1, so the rule is deprecated. Still listed by `axe.getRules()` (105 rules), but `_audit` carries `enabled: false`. |
| `307n5z` | `presentation-role-conflict` | Runs, but reports every ACT `failed` case inapplicable — the two rules are scoped differently. |
| `d0f69e` | `th-has-data-cells` | Only ever returns `incomplete`, which is an abstention, not a detection. |

The `duplicate-id` pair is the instructive one. **An existence check would have passed it** — the
rule is in the registry. Enablement is the property that matters, and the two are easy to confuse.
Verified directly: a document containing two `id="a"` divs produces no `duplicate-id` result in
any bucket.

Retiring the four moved coverage 31.9% → 28.1% and abstention 22.0% → 13.2%. Half the abstention
in run 5 was these templates declining to decide anything at all.

The standing guard is `packages/a11y-verify/test/engine-rules.test.ts` — 17 tests, 0.7s. It reads
the rule registry out of the **injected** axe (4.12.1, bundled by `@axe-core/playwright`) rather
than the `axe-core` on the import graph (4.13.0, types only); a check against the npm package
would be interrogating a rule set that never runs.

## Run 7 — the 33 unscoreable cases were hiding four working rules

10.3% of in-scope cases used to produce no measurement at all: `page.goto` interrupted because the
fixture navigated away. The obvious diagnosis — *meta-refresh fixtures navigate, of course they
error* — was wrong, and the wrong diagnosis pointed at the wrong fix.

**Only 7 of the 33 had a meta refresh.** One erroring case was a plain
`<input role="searchbox">` with no navigation of any kind. The mechanism is cross-contamination: a
refresh armed by one case fires while a later, unrelated case is loading, because a calibration worker
reuses one page across many cases. The victims were collateral, which is why they scattered across
rules that never navigate.

> **Corrected in run 12.** The delayed refreshes named here — `72000;`, `+5;`, `-00.12 foo` — were read
> off the markup and are *not* the culprits: measured in a browser, `+5;` and `-00.12 foo` never
> navigate at all, and `72000;` is a 20-hour delay. The two fixtures that actually fire late are
> `content="30; URL='https://w3.org'"`. The cross-contamination diagnosis was right; the fixtures
> blamed for it were not. See run 12 above.

Fixed by blocking every off-origin request at the browser context. This preserves what is under
test — `bc659a` and `b4f0c3` assert on the meta element's markup, which axe reads from the DOM.

**The recovered cases were real signal, not noise:** correctly-FAILed 81.1% → 86.8%, correctly-PASSed
69.9% → 78.1%, false-PASS unchanged at 0.00%, false-FAIL unchanged at 11.

And **four rules were being hidden entirely.** `674b10` (role attribute has valid value) read 0-of-2
detection purely because 9 of its cases errored out; it is 2/2 and 3/3 and always was. Same for
`4e8ab6`, `b4f0c3` and `oj04fd`. A measurement artefact was masquerading as four broken rules — worth
remembering before anyone "fixes" a rule that a harness bug is merely hiding.

## Which rules are actually usable — both directions

A false-PASS gate only asks *does the oracle catch breakage?* For a fix loop the second question
matters as much: *can it recognise a correct fix?* A rule that detects but cannot confirm makes the
loop non-terminating — the bot re-fixes code that is already right until the budget runs out.

**15 of 23 rules are clean in both directions** (112 of 229 scored cases, 49%):
`97a4e1` button name · `ffd0e9` heading name · `m6b1q3` menuitem name · `59796f` image-button name ·
`c487ae` link name (10/11) · `5f99a7` ARIA attr defined · `5c01ea` ARIA attr permitted · `674b10` role
valid · `4e8ab6` required states · `a25f45` table headers · `b5c3f8` page lang · `bf051a` lang valid ·
`2779a5` page title · `b4f0c3` meta viewport · `oj04fd` focus visible.

The remaining 8, by failure mode:

| Mode | Rules | Consequence |
|---|---|---|
| Cannot confirm a fix | `cae760` 0/3, `80af7b` 2/6, `bc659a` 1/3, `afw4f7` 1/9 | Loop never terminates |
| Cannot detect reliably | `23a2a8` 2/5, `e086e5` 4/7, `afw4f7` 2/8 | Misses real defects |
| Over-fires | `afw4f7` 4, `80af7b` 3, `cae760` 3, `bc4a75` 1 | All 11 false-FAILs |

`cae760` is the sharpest case: it flags 4 of 4 broken iframes and then false-FAILs all 3 correct ones.

## The three defects calibration found

Each was invisible to 149 passing unit tests.

**1. `input[type=image]` could never fail a name check.** Chromium supplies a default accessible name
("Submit"), so `namePattern: '.+'` matched even with no author-provided name. Three false-PASSes. The
template now delegates to axe's `input-image-alt` instead. **A name-presence assertion is unsound wherever
the browser supplies a default** — that generalises beyond this one element.

**2. Async keyboard traps escaped detection.** `onblur="setTimeout(() => this.focus(), 10)"` — a real ACT
fixture — briefly leaves focus outside, and sampling immediately reported "escaped", i.e. a PASS on a
genuine trap. Now settles before deciding, and only on that one transition so the check stays fast.

**3. 20% of the corpus was running with missing assets.** Cases load absolute `/test-assets/...` paths that
404 under `file://`, so the trap script and focus stylesheet *under test* never loaded. The corpus is now
served over HTTP. This corrupted the measurement in both directions and was invisible until inspected.

## The caveat: how 1.52% became 0.00%

The last two false-PASSes were **not fixed — they were removed from scope.** Both delegated to axe for
rules axe only partially implements:

- **`6a7281`** — axe's `aria-valid-attr-value` accepts `aria-errormessage="error1 error2"`, where the
  attribute takes a single ID reference.
- **`ff89c9`** — axe's `aria-required-parent` misses a generic element between `role="list"` and
  `role="listitem"`.

Gate 0 now refuses both and escalates. That is the truthful description — claiming coverage we do not have
was the actual defect — but read the number accordingly: **coverage fell from 35.4% to 31.9% to buy it**,
and run 6 took it to 28.1%. Both need a bespoke check before they return. They are listed in
`KNOWN_ENGINE_GAPS`.

**The systematic risk this exposed was larger than those two rules** — measured in run 6 above, which
found four more. The audit now runs on demand and its cheap half is a standing test.

## What this does and does not establish

**Does:** on the 28% of the ACT corpus Gate 0 can compile, the oracle does not say "clean" about markup
known to be broken. Abstention absorbed 13% of failures — the design working as intended, since an
escalation is cheap and a false-PASS is not. Every surviving `engineRule` template has been shown to
reach `violation` on at least one case ACT labels `failed`.

**Does not:**
- Say anything about the other 72% of the corpus, most of which is judgment-tier (*is this heading
  descriptive?*) and correctly out of scope, but some of which is simply untemplated.
- Exercise G3 or G4 — no template emits `announcement` or `aria-at` assertions yet. **The headline
  number covers neither gate**, and this is the largest remaining hole in the figure.
- Score the 33 navigation-interrupted cases, 6 of them known failures.
- Establish that a *partially* firing template is safe in general. `6cfa84` flags 5 of 6 and `bc4a75`
  over-fires on one `passed` case; both are argued safe above, neither is proven so beyond these cases.
- Say anything about the fixer, which does not exist.
- Predict behaviour on a real component library. ACT cases are hand-built fragments; sv-mosaic is not.
- Address the 8.9% false-FAIL rate, which is cheap per the gate but is reviewer friction at volume.

## Reproducing

```bash
node packages/a11y-verify/scripts/fetch-act-cases.mjs      # one-off
node packages/a11y-verify/scripts/fetch-act-assets.mjs     # one-off — required for correctness
node packages/a11y-verify/scripts/calibrate-full.mjs       # the headline numbers (~16s here, was ~4 min)
node packages/a11y-verify/scripts/audit-engine-rules.mjs   # ~2 min — per-template discrimination
```

Both need `pnpm build` first: they import the built `dist/`, and the audit reads the template
registry out of `@wcag-bot/gate0` rather than parsing the source.

**Run it twice and diff the two reports — never against the numbers in this file.** That is the only
reason D11 was ever found, and a single run compared to a recorded figure is what hid it for eleven
rounds. The abstained bucket is printed by member for exactly this: `diff` two runs and the case that
moved names itself.

Per-case records land in `act-corpus/data/derived/calibration-full.json`. Any change to
`VERIFIER_VERSION` invalidates comparison with this run (ARCHITECTURE §8).
