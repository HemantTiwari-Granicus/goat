# Generation 3 — the merge queue, framework parse verification, and the classify seam

Re-baselined 2026-08-14, after merging seven branches, fixing two defects found while verifying them, and closing three the repo had recorded as open.
Read [docs/history/generations/GENERATION-2.md](./GENERATION-2.md) first; this records only what moved since.

## The baseline

| Gate | Result |
|---|---|
| `pnpm build` · `pnpm typecheck` · `pnpm test` | EXIT 0 — **1536 tests** across 12 packages |
| `node eval/phase4/verify-transforms.mjs` | **38/38** decidable ACT failures |
| `node eval/phase2/run.mjs` | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** |
| `node eval/phase5/run.mjs` | **7 PR-READY / 3 escalated / 0 false PASSes** |
| `calibrate-full.mjs` | **0/106 false-PASS**, 92/106 FAILed, 0 unscoreable |

Calibration was run twice and diffed: **byte-identical**, hash `55902f01…` — unchanged from
generation 2. Nothing merged here touched the oracle, and the number says so rather than a claim.

## Merged

`work/portability-audit` · `work/S1-whitespace` · `work/S5-provider` · `work/I2-resolve` ·
`work/framework-parsers` · `work/html-parser` · `work/tooltip-key`.

The only merge conflict was a doc comment in `codemod/types.ts`. Guard ordering was checked by hand
after the whitespace merge: the whitespace scrub runs **before** the parse guard, so the guard
verifies the text that would actually be emitted, not the text the transform produced.

## 1. No editable extension is unverified any more

The guard maps extension → parser (`SourceParser`/`parserForPath`), all synchronous because
`buildPatch` is. Parsed: `.ts .tsx .js .jsx .mjs .cjs` · `.vue` · `.svelte` · `.scss` · `.css` ·
`.html` `.htm`. **`skip` no longer exists.** Everything else refuses.

Parsers are pinned exactly — `@vue/compiler-sfc` 3.5.41, `svelte` 5.56.9, `postcss` 8.5.26,
`postcss-scss` 4.0.9, `parse5` 8.0.1 — with a test that fails if any carries a range specifier. A
parser upgrade silently changes what "parses" means; same hazard class as an unpinned axe.

Three findings that only appeared because each parser was probed rather than trusted:

- **`.vue` needs two parses.** `@vue/compiler-sfc`'s `parse()` reports **zero** errors on a broken
  `<script setup lang="ts">` — the block is raw text. SFC-parse alone would have rebuilt the
  fail-open bug one layer down. Script blocks now re-parse through the TS path with
  `loc.start.line` offsets. **Svelte does not need this**: probed against six broken shapes
  (broken JS, broken TS, TS-only garbage, truncated markup expression, tag truncation, unclosed
  tag) and its parser throws on every one while accepting valid TS.
- **`.astro` is refused for a different reason than the plan assumed.** `@astrojs/compiler/sync`
  exists and *is* genuinely synchronous. The real blocker is that its `parse()` returns empty
  diagnostics for unclosed tags, broken frontmatter and truncated expressions — wiring it would be
  a check that can never fail. Refused, with the true reason in the source.
- **HTML needed a policy, then a second check.** parse5 is error-tolerant by spec, so "it parsed"
  is not a verdict. The fatal set was derived by measurement: codes produced by tag-truncation
  corruption minus codes the 1,134 ACT corpus fixtures already produce.

### The residual hole in the code policy, and why tag names are checked too

The code policy covers the historical bug shape — truncating a tag **with attributes** fires
`eof-in-tag`, `unexpected-character-in-attribute-name`, `unexpected-solidus-in-tag`. It
structurally cannot cover a tag with **no** attributes: deleting the `>` of `<label>` makes the
tokenizer swallow what follows into the tag name (`labelusername<input`) while emitting only
`non-void-html-element-start-tag-with-trailing-solidus`, which 3 clean corpus files also produce
and therefore cannot be marked fatal.

Measured over all 1,134 corpus fixtures, truncating each file's first open tag:

| | Caught | Missed | Clean files refused |
|---|---|---|---|
| Fatal codes only | 1,104 | 30 | 0 / 1,134 |
| Codes + tag-name check | **1,123** | 11 | **0 / 1,134** |

Of the 11 that remain, 10 are the probe deleting a `>` **inside an attribute value**
(`srcdoc="<a href='/'>"`, `onblur="setTimeout(() =>"`). That corrupts string content, not markup;
the document really is well-formed and parse5 is right not to flag it.

A tag name containing `<`, a quote, `=` or a space is not a tolerance judgement — the grammar
cannot produce it. `:` **is** allowed: excluding it produced exactly one false refusal, the corpus
EARL/RDF fixture whose elements are `rdf:RDF` and `earl:TestResult`.

## 2. The classify seam refused what the runner could already answer — DMSMVR-4996

`pattern:generic-wrapper-has-no-aria-label` declares `count` as `required`, and the catalogue tells
the model **not** to guess it, because no reporter writes "there are exactly two wrapper divs".
`validateAnswer` then refused for `missing-required-param`, so a correct classification became an
abstention and the ticket never ran.

The value was always obtainable one step later: `runner/src/resolve.ts` counts the resolved selector
on the **baseline** page and asserts it against the **patched** one — which is what keeps it from
being tautological.

**Why nothing caught it:** `grep validateAnswer eval/` returns nothing. Neither phase 2 nor phase 5
validates; they hand `{key, params}` straight to the runner. Phase 5 runs this exact key green every
time (`DMSMVR-4209 count = 2`) precisely because it takes the route that skips the check. **All four
standing gates are blind to every defect that lives in `validateAnswer`.**

Fixed with `probedFromSubstrate` on a catalogue param. It says **who supplies a value, never that it
is optional**: `required` still holds, Gate 0 still refuses to compile without it, so the
vacuous-pass floor is unchanged. The prompt now renders such a slot as "supplied by the page" and
exempts it from the abstain-on-empty rule. Structural tests pin the two sides together — every Gate 0
`count` param must be marked probed, and a probed slot must map to a param the runner can fill.

Same shape as gate parity, the unhardened classify path, and the unreachable
`focus-returns-to-invoker` capability: **a property that should belong to a component was applied at
call sites instead, and the eval set is shaped like the path that works.**

## 3. `pattern:keyboard-focus-exposes-tooltip` — the one missing key

DMSMVR-5139 was the only one of nine real open Jira tickets to produce `abstain:no-key`. The
namespace is now 34 keys (23 `act:` + 8 `pattern:` + 3 `abstain:`).

New G6 scenario `focus-exposes-description` asserts the **CDP accessible description** of the focused
node is non-empty. Two design points carry the weight:

- **Not the ARIA snapshot.** `AriaNode` carries no accessible description, so that route would pass
  the assertion vacuously. The scenario abstains outright on non-Chromium engines.
- **Not attribute presence.** Apex's `Link.tsx` spreads `aria-describedby` while rendering the
  Tooltip conditionally, so 16 of 16 landing-page links point at an id that does not exist. An
  attribute check calls all 16 PASS; the resolved description fails them. That fixture is in the
  suite and FAILs.

It **detects and verifies only** — the fix side is HUMAN (tooltip text is content authoring; wiring
an existing hover-only tooltip to focus is the DMSMVR-5192 existing-logic class). There is no
codemod, and the runner turns that into a typed `FIX-REFUSED`, pinned by a test.

## 4. D15's other half: the origin check was in a harness, not the library

`docs/defects.md` recorded D15 as **Fixed** — "the opener compares the landed origin against the requested
one and throws" — and then recorded the rest honestly: *"the same hole exists for any caller that
supplies its own `openSession`."* Tracing it showed the fix went into `eval/phase5/live-ticket.mjs`,
a harness script. **No such check existed anywhere in the library**, including the default opener.

D15 is the worst-shaped defect in the repo's history: a 13-hour-stale `storageState` redirected every
navigation to OAuth, that page returns **HTTP 200** so `response.ok()` passed, and the run measured a
login form for twelve steps. Step 4 ok, step 5 "FAIL reproduced", step 8 wrote a file, step 9
FIX-DID-NOT-VERIFY. Every line plausible; none of them about Apex.

`a11y-verify/src/substrate/landed.ts` is the shared helper, called from three places so none of them
is the only one: `PlaywrightSubstrate.open` (before `applySetup`), the **runner's step 4** right after
`openSession` returns, and the live harness, which now calls it instead of its own copy. The runner
call is what closes the class — `openSession` is injected, so a check living only inside an opener
protects only the callers who did not need protecting.

Judgement calls, each pinned by a test: `http`→`https` on the **same host** passes (HSTS is not a
swapped substrate) while an upgrade that also changes host does not; `file:` URLs compare as one
substrate, because the ACT corpus runs from them and a local file cannot be redirected to an identity
provider; an unparseable or opaque URL on either side is silent, since inventing a failure there
trades a false PASS for a false `SUBSTRATE-UNAVAILABLE`. **Stated limit:** an app serving its own login
at the same origin is invisible to this — it answers "was the substrate swapped", not "am I
authenticated".

Proven by execution both ways: the runner test reaches `PR-READY` on the pre-fix build with an
injected opener reporting `login.microsoftonline.com`, and escalates `SUBSTRATE-UNAVAILABLE` after,
with `specId` null. Calibration hash is unchanged across the substrate edit.

## 5. `runTicket` had a `finally` and no `catch` — round-16 finding 2

The file opens by stating its invariant: *"a step that cannot proceed returns a typed escalation
carrying the evidence it collected."* The one exit that returned **nothing at all** was the path
nobody wrote. A substrate that RESTARTS on write (`tsnd --respawn`, 6–8 s dead) instead of
hot-reloading made Playwright raise `TimeoutError`; it left `runTicket` raw, so the caller got a stack
trace instead of a `RunResult`.

The damaging half was quieter: the `finally` disposed the browser and said nothing about the patch, so
a run that exploded after step 8 left an unreviewed change in someone's working tree.

Now a typed **`RUNNER-FAULT`** that carries `errorName` (`TimeoutError` is diagnostic), names the
likely cause in its action text, and **cleans up after itself**: it reverts its own write and reports
`substrateLeft` as `'clean' | 'patched' | 'unknown'`, never omitted. `'unknown'` is reserved for the
revert itself throwing — the one case where guessing either way is worse than admitting it. The
readiness timeout the finding also named was already fixed separately (`substrateSettleMs`, default
10 s, not the hard-coded 5000 ms recorded at the time).

`test/runner-fault.test.ts`: 8 of its 9 tests fail on the pre-fix build. The 9th is the control that
must keep passing — a handler that swallows every run is indistinguishable from a broken one.

## 6. Three "still open" claims were stale, and one was contradicted by docs/defects.md

`CLAUDE.md` is the file the repo tells every new session to *"read fully — every line was paid for by
a measured defect"*, so a stale entry there costs real time. Checked against source, not assumed:

| Claim | Reality |
|---|---|
| G4 evaluates 1 of N (`.first()`) | Closed — `contrast.ts` routes through `collapseNodes`; no `.first()` |
| G2b's subset guard fails open | Closed — `cdp-ax-tree.ts` counts in `try`/`catch` and abstains |
| `mutatesPage` sorts `undefined` to the dangerous side | Closed — `index.ts` throws unless every gate declares it |
| nothing enforces `allowedWritePaths` (no runner) | Closed — the runner exists and scope-checks every patch |
| `PlaywrightSubstrate` cannot carry auth | Closed since D7 — `storageState`/`ignoreHTTPSErrors`/`viewport` |

One near-miss worth recording: `aria-at.ts` still spells the subset count `.catch(() => -1)`, the exact
token from D2. It is **safe** — it tests `matched < 0` and abstains with the cause named. Same idiom,
opposite meaning; the handling is what matters, not the spelling.

## One artifact was stale, and nobody had noticed

Regenerating `eval/phase5/results.json` moved one `specId`:
`pattern:dialog-focus-management` `ae4fd783…` → `4628745a…`. Per the standing rule that a moved
number is a finding, it was traced rather than committed.

**It is legitimate and it predates this work.** `3e0002a` — the focus-return-gap fix, merged into
`main` *before* generation 3 — added an `invoker` param and a third assertion to that template.
`specId` is a content hash, so the id had to move. But `results.json` was last committed at
`88553de`, long before that fix, so the checked-in artifact had been stale ever since and this is
simply the first run to regenerate it.

The lesson is about the guarantee, not the hash: an artifact is only "reproducible, treat any diff
as a finding" if something actually re-runs it when the thing it depends on changes. A gate fix that
alters a compiled spec must refresh the recorded artifacts in the same commit, or the next person to
run the eval inherits a diff that looks like a regression.

## What this generation does NOT establish

- **No live Apex run.** The 0/5 rung-B result from generation 2 stands unchallenged; nothing here
  was measured against the real app, and the Apex session credential is still deleted.
- **The `.html` parser has never run against a real Angular or ERB repo** — only against the ACT
  corpus and synthetic corruption.
- **The tooltip key has never classified a real ticket.** It is fixture-verified only; DMSMVR-5139
  itself has not been re-run through `wcag classify --live`.
- **`missing-whitespace-between-attributes` is fatal**, so `<div class="a"id="b">` refuses. The
  corpus never produces it; tightening or loosening that needs a new measurement.
- Deterministic codemods remain HTML/JSX-bound. A Vue repo gets detection, verification and
  model-authored fixes — but no ~1 s codemod fast path. That is a product story, not a defect.
