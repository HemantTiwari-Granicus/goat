# Phase 0c — ACT calibration

**2026-08-12 · verifier 0.0.1 · Chromium 151 · axe-core 4.12.1 · 1,134 ACT cases**

## Result: GATE PASSES — with caveats that matter more than the number

| Measure | Result | Gate |
|---|---|---|
| **False-PASS on cases known to FAIL** | **0/106 = 0.00%** | **< 1% ✅** |
| Correctly FAILed | 86/106 = 81.1% | — |
| Abstained on a failure | 14/106 = 13.2% | safe; costs an escalation |
| False-FAIL on `passed` | 11/123 = 8.9% | cheap, but real reviewer friction |
| Correctly PASSed | 86/123 = 69.9% | — |
| **Coverage** — cases Gate 0 can compile | **319/1134 = 28.1%** | — |
| Unscoreable — navigation interrupted | 33/319 = 10.3% | **not in any denominator above** |

## How it got here — six runs

| Run | False-PASS | What changed |
|---|---|---|
| 1 | *(unscoreable)* | Raw axe scoring gave 99.1% false-FAIL — measuring the fixture skeleton |
| 2 | 27.1% all rules / 7.3% scoped | Noise floor derived from `inapplicable` cases; **G1 only, no Gate 0** |
| 3 | 7.58% | Gate 0 built; full gate stack for the first time |
| 4 | 1.52% | Corpus served over HTTP; async-trap fix |
| 5 | 0.00% | Two undecidable rules removed from scope |
| **6** | **0.00%** | Engine-rule discrimination audit; four silent templates retired |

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

## The 33 unscoreable cases

10.3% of in-scope cases produce no measurement: `page.goto` is interrupted because the fixture
navigates away during load — `meta refresh` and `meta viewport` cases, mostly. **Six of them are
labelled `failed`,** so the false-PASS denominator is 106 rather than 112.

This is a harness limit, not a gate defect, and it distorts in a direction worth naming: read
through calibration alone, `bc659a` looks like a 3-of-4 detection rate. Measured against axe
directly it is 4 of 4. The missing case was a navigation error, and a fix aimed at the engine
would have been aimed at the wrong layer.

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
node packages/a11y-verify/scripts/calibrate-full.mjs       # ~4 min — the headline numbers
node packages/a11y-verify/scripts/audit-engine-rules.mjs   # ~2 min — per-template discrimination
```

Both need `pnpm build` first: they import the built `dist/`, and the audit reads the template
registry out of `@wcag-bot/gate0` rather than parsing the source.

Per-case records land in `act-corpus/data/derived/calibration-full.json`. Any change to
`VERIFIER_VERSION` invalidates comparison with this run (ARCHITECTURE §8).
