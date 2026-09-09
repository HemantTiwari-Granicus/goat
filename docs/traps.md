# Traps — the measured record

Extracted from `CLAUDE.md` on 2026-08-15 so the conventions file could shrink to something a
session actually reads. **Every measured claim was moved verbatim, not summarised.** Where a
claim has since been falsified it is struck through in place rather than deleted — a wrong
belief that was expensive to correct is worth as much as a right one.

**How this is ordered, and why.** The body below is chronological, by adversarial review round.
That is deliberate: the rounds are a narrative — each one found defects in code the previous
round had passed, and reordering them by subsystem would destroy the single most important thing
they say, which is *that this keeps happening*. Use the index to jump.

**Read this against [north-star.md](./north-star.md) §8.** Two framings below are demoted by the
charter and are kept only as history: the ACT corpus is an instrument-regression suite for the
rules plane and its numbers are **never** the safety number; and the catalogue/template machinery
is a fast path, not the roadmap. Nothing here overrides the charter.

## Index

- **Cross-cutting traps** — build-before-test, `.pathname`, CRLF, the empty-input class, and the
  rest of the list that cost real time to rediscover · [jump](#traps-that-cost-real-time-to-rediscover)
- **The first human review of a bot pull request** — 2026-09-07, sv-mosaic#998: three real findings
  over a green oracle, none of them visible to any gate · [jump](#the-first-human-review-of-a-bot-pull-request--2026-09-07)
- **Running the bot on that review** — 2026-09-08: three defects in this repo, found by trying to
  use it, none visible to any test · [jump](#running-the-bot-on-that-review--2026-09-08)
- **The rounds** — 1 through 15, each with what it found and how it was closed
- **Recurring shapes worth knowing before you read any of it:**
  - *A check that cannot fail.* Vacuous expectations, counters that see nothing, guards whose
    second conjunct is unreachable.
  - *"Optional, with a safe-looking default."* Ten fields have now defaulted to the reassuring
    side. See `CLAUDE.md`'s rules section for the current count and the tell.
  - *A second source of truth.* `ARIA_ROLES` disagreed with axe on 46 roles, every disagreement
    in the deleting direction.
  - *Detect without confirm.* A gate that flags breakage and cannot recognise a fix makes the
    loop re-fix correct code until the budget runs out.
  - *Green calibration means "no regression", never "verified"* — the corpus and adversarial
    review measure disjoint things.
  - *A green oracle is evidence about one instance, never about the class.* It loads one story and
    checks one property. Nothing else in the loop asks what else implements the contract.
  - *An escalation that carries no evidence is a refusal without a reason.* Twice now the sentence
    explaining a stop existed in memory and was discarded on the way out.

---

## Traps that cost real time to rediscover
- **The brief template told every cursor job to create a file the repo's own gate rejects.**
  `docs/cursor-playbook.md` §4 said the deliverable is `SESSION-REPORT-<id>.md`, at the repository
  root. `scripts/check-repo-shape.mjs:15` allows exactly `README.md` and `CLAUDE.md` at root and
  runs inside `pnpm test`. So a job that followed the template exactly turned its own gate red, for
  a reason unrelated to its work — and the brief also says *"if a test that already existed fails,
  that is a finding: report it, do not edit it to go green"*, which points the job at the wrong
  conclusion. Found 2026-08-21 when the B5 job noticed the contradiction, put its report in
  `docs/history/sessions/` instead, and said so. **The template is fixed; the lesson is that a
  brief can carry an instruction that a later gate made illegal, and nothing checks briefs against
  gates.** `scripts/check-brief.mjs` lints structure and grounding, not consistency with the repo's
  own rules.

- **13 of 40 ARIA-AT patterns have no `assertions.csv`** — pre-2021 schema, assertions inline in `tests.csv`
  with a `"2:"` priority prefix. A naive fetcher silently loses a third of the corpus *including both
  patterns carrying the unsatisfiable assertions*. Tests in `aria-at-data` fail loudly if this regresses.
- **Line-ending churn re-renders untouched code as authored, and a human reviewer cannot tell.**
  Measured 2026-08-21 on the STABLE-5 branches. MOS-1850 had stripped CRLF from ten files that
  carry it on `develop` and MOS-1913 from three, so every line in those files showed as changed:
  **859/718 where the real diff is 80/16**, and 792/467 where it is 334/9. The 08-21 review
  reported commented-out code in `Section.tsx` — one of MOS-1913's stripped files — and the block
  turned out to pre-exist on `develop`. The reviewer was reading a whole-file re-render, not a
  rewrite. A second, quieter form: MOS-1912, MOS-1917 and MOS-1929 *appended LF lines* into
  uniformly-CRLF files, leaving them mixed; a manual sweep the same day looked only for wholesale
  stripping and missed all four files. `node scripts/check-diff-hygiene.mjs --repo <path> --base
  <ref>` fails on both forms, and on a diff that whitespace inflates 2x or more.
- **"Match the neighbouring code" is not enough when the neighbour is stale.** MOS-1850 forwarded a
  checkbox's accessible name through MUI's `inputProps`, having correctly read a neighbour first —
  `RadioButton.tsx` uses it to forward `required`. That neighbour is the package's one remaining
  deprecated holdout; twelve other files already used `slotProps`. `@mui/material@7.3.8` resolves
  the pair as `slotProps.input ?? inputProps`, so the fix worked, the oracle's PASS was correct
  and the VoiceOver review was correct — **and any later caller passing `slotProps.input` for an
  unrelated reason would silently drop the accessible name, with no test failing.** Not a false
  pass; a latent one. The dependency's own type declarations knew, which is why the hygiene check
  asks them rather than asking a sibling component.
- **Playwright's ARIA snapshot is not the accessibility tree.** An `AriaNode` carries no accessible
  description, no range values (`valuenow`/`valuetext`/min/max), no posinset/setsize/editable, and no
  `aria-required`/`aria-current`/`aria-invalid` — verified in Playwright's own source. **78 of 395
  priority-1 assertions (19.7%) require CDP instead.** Routing them to the snapshot gate passes them
  *vacuously*. This was recorded as 56 until 2026-08-12; 22 were misrouted and could not fail. Pinned
  exactly in `corpus.test.ts`, with a structural test for the class — the old guard was
  `toBeGreaterThan(0)`, which a single correctly-routed assertion satisfies.
- **`page.accessibility.snapshot()` was removed in Playwright 1.57.** Raw CDP is the only path, and there is
  no Locator→CDP bridge — go `DOM.getDocument` → `DOM.querySelector` → `getPartialAXTree`.
- **axe `incomplete` is a gate, not a footnote.** Gradient/background-image contrast never *fails* — it
  lands in `incomplete`. A `violations.length === 0` check ships those green having never checked them.
- **axe has no baseline/diff**, and its `target` field is maintainer-acknowledged unstable. IBM Equal Access
  ships `getDiffResults`/`assertCompliance` — it owns the regression gate.
- **Missing alt text stays HUMAN** despite being the most common failure in the wild. Ground truth is in
  pixels; a wrong "decorative" call silently hides real content.
- **Markup declares; only the browser acts.** Three separate rounds diagnosed the calibration
  contamination by *reading* the `<meta refresh>` fixtures, and all three readings were wrong — the
  delays blamed in run 7 never navigate, the colon-separated forms never navigate, and the fixture round
  12 named as an infinite self-refresh navigates once, off-origin, at 5 ms. Each round's *fix* was sound
  anyway, which is exactly why nobody checked. **For anything timing-shaped, observe it in a browser
  before writing down a cause.** (`packages/a11y-verify/scripts/probe-meta-refresh.mjs` is the one-liner that settles it.)
- **An errored case must leave the denominator, not just the numerator.** Calibration counted an
  unscoreable case inside its expected bucket's denominator while it left the numerator, so a *harness*
  fault read as an *oracle* miss (`88/106`; the truth was `89/103`) — and on the safety gate the same
  arithmetic let an error silently shrink the set that could produce a false-PASS, flattering the
  headline. Exclude unscoreable cases from every bucket **and name them**; a denominator that moves must
  be visible on the line above the rate.
- **Run calibration twice and diff the two runs — never against a recorded number.** D11 was live for
  eleven rounds and invisible because every run was compared to this file instead of to another run. The
  report prints the abstained bucket by member so the case that moved names itself. **Six consecutive
  runs are byte-identical as of run 13** — a moved number is now unambiguously a finding.
- **A number that moves is a defect in the instrument until proven otherwise — never a law of the
  world.** Both halves of D11 were first written down as unfixable properties of the fixtures ("a 10 ms
  timer races the walk; determinism would mean relaxing the oracle") and both were ordinary discarded
  observations: an errored case left in a denominator, and a tab walk that confirmed an async refocus and
  then recorded nothing about it. The refocus *was* the trap's signature. If a verdict is unstable, look
  for what the code saw and threw away before concluding the world is unstable.
- **An early `return` that abstains must carry the mismatches already collected.** Three such returns in
  `evaluateExpectation`; one had the guard and two did not, so a definite role mismatch plus an
  unobservable state reported INCONCLUSIVE while holding real evidence. Round 7's "fix a class, not an
  instance", inside a single function.
- **A cached browser is not a cached engine.** `#browser ??= launch(engine)` reused the first browser for
  every later session while `engine`/`supportsCdp` kept reporting the engine the *caller asked for* —
  so open-chromium-then-firefox yields a session claiming `firefox`/`supportsCdp:false` running on
  Chromium. G2b routes on that field, and **every cross-engine claim in this file is measured through
  it**. Key the cache on `(engine, headless)`; headless belongs in the key because G6 and G7 decide on
  pixels.
- **A writer that reports success must say what it wrote.** `ApplyOutcome.written` was optional and read
  by nothing, so an applier returning `{ok:true}` having written nothing was byte-identical to one that
  wrote — step 8 logged " — written", step 9 verified the *unpatched* page, and the run blamed a
  transform that never reached disk. Required and checked non-empty now. Applies to
  `RevertOutcome.restored` for the same reason: the writer that puts things back is still a writer.
- **When one observation has two causes, measure — do not pick the friendlier one.** Step 10's guard
  seeing a passing "unpatched" page means *either* the fixer clobbered the baseline (a real oracle defect)
  *or* the substrate has one instance (D9, and the fix is fine). They are indistinguishable from the URLs,
  so the escalation names both and stays `VACUOUS-PASS` — promoting it to a missing-capability error would
  soften the dangerous reading into "inject a dependency". `deps.revertPatch` is what settles it, by
  taking the fix away and seeing whether the defect returns.
- **A race has two sides, and the one you notice is the one that fails safely.** Step 10 writes twice and
  read the substrate once, immediately, after each. The revert side was named in three documents as an
  open hardening because losing it produces a loud `VACUOUS-PASS`; the **re-apply** side — same race, no
  guard, and step 11 then diffing a page the patch never reached against a scan of that same page, so G5
  reports clean and the run **ships** — was written down nowhere. Fixing the noisy half without looking
  for the quiet one leaves the fail-open half in place. Both settle now
  (`deps.substrateSettleMs`).
- **A write landing is not the app serving it.** Every writer here reports the *disk*; the oracle reads a
  *served page*, and a dev server rebuilds on its own schedule. Poll the substrate until it agrees rather
  than reading it once — each attempt is a real verification, so it costs nothing when the app was already
  ready, and a spent budget converts "it may not have caught up" into "re-run N times over X ms", which is
  a sentence a triager can act on.


## The first human review of a bot pull request — 2026-09-07

**What happened.** `wcag drive`'s first live run produced sv-mosaic PR #998 for MOS-1914. A Mosaic
maintainer reviewed it on 2026-09-07 and requested changes, with three findings. All three are real.
The bot's own oracle was green (baseline FAIL, fix PASS) and so was the diff-hygiene gate.

**This is a new evidence channel, and it is not QE.** The reviewer sits *upstream* of the QE gate the
90% number counts, so this is not a false pass in the north-star sense — nothing the bot asserted was
untrue. It is worse in a different way: the bot asserted something *narrow* and nothing in the loop
could tell that it was narrow.

### Finding 1 — the oracle goes green on one instance of a class, and nothing asks about the rest

The ticket named the AdvancedSelection field. The fix wired `aria-describedby` onto that field's two
Add buttons and stopped. **Twenty other field types render the same instruction text and got
nothing** — text, number, dropdown, date, time, phone, checkbox, radio, chip, toggle, colour, upload,
group, address and the rest. The reviewer noticed in one sentence: *"the text field's input for
example, should also have the `aria-describedby` attribute"*.

The oracle loads **one** story URL and checks **one** asserted property. That is by design and it is
why it is trustworthy. But it means a green oracle is evidence about one instance and says nothing
about the class, and **no other part of the loop asks the class question** — not Gate 0, not the
classifier, not diff hygiene, not the refuter, which reads the diff rather than the repository.

*What changed.* `renderFixBrief` now carries a "Fix the class, not the one instance the ticket names"
section, and the REPORT block carries a required `siblings:` field: name the contract you changed,
then every other implementation of it and its state. `drive.ts` files a stated answer as a **claim**
and an absent one as an **admitted gap** in `couldNotVerify`, which routes the pair to a human. That
is deliberately the expensive direction — an unanswered question is not "there are no siblings", and
this is the same "optional, with a safe-looking default" shape as the other eleven.

*What did **not** change, and why.* This is authoring guidance, not a gate. Enumerating the
implementations of an arbitrary contract in an arbitrary repository is not something the verifier can
decide, and north-star rule 3 says verification never learns. A check that cannot fail would be worse
than the admitted gap.

### Finding 2 — the bot edited the consumer instead of the owner

To get the id from `FieldWrapper` (which renders the instruction text) into the field component
(which renders the control), the bot reached for `cloneElement` on its own `children`. The reviewer:
*"I don't think it's necessary to clone the field component here. The component is instantiated in
`Field.tsx`."* He was right — `Form/Field/Field.tsx` constructs **both** sides, so one prop passed
there replaces the clone entirely.

**The tell is mechanical and worth memorising: the fix needed to reach inside an element the file had
received as `children`.** That is the signal the edit is in the wrong file. A reviewer reads a clone
as the bot working around the architecture rather than using it, and they are not wrong.

### Finding 3 — a hand-rolled id where the host repo already had the primitive

The id was `` `${fieldDef.name}-instruction` ``, which collides the moment one page renders the same
form twice. The repo already calls React's `useId` in `Tooltip/useTooltip.ts:15` and
`CheckboxList/CheckboxList.tsx:14`, in the same `prefix-${id}` shape. The brief already said "match
the host repo's idiom"; that was not enough, because the seat read the component it was *editing* and
not the ones that had already solved the same sub-problem.

*What changed.* Two rules in the brief's "How to work here": edit the file that owns the element, and
reach for the framework's primitive before hand-rolling one.

### The number that matters

**One PR, one external reviewer, three real findings, zero of them visible to any gate.** Six of six
green-gated branches came back with real defects under adversarial refutation on 2026-08-15; this is
the same result from a channel that costs nothing and that the project had never sampled.



## Running the bot on that review — 2026-09-08

**What was attempted.** Feed the #998 review back through the real seam and let `wcag drive` fix
it. The bot has no PR-review intake — `packages/watcher` (B6) has no `src/` — so the reviewer's
words went in as the ticket body, fenced as untrusted data like any tracker prose, with the
baseline set to the PR head `36a8b889` rather than `develop`. Against `develop` the oracle would
have gone green on the AdvancedSelection work already merged into the branch.

**What happened.** Two runs. Neither reached a fix. Real model spend: **zero**. Three defects in
this repository, all found by trying to use it, and none of them visible to any test.

### 1. Two spec compilers, two answers, and the driver's path got the unsafe one

`wcag compile` — the documented CLI command, the one in `wcag --help` — emitted a component spec
with **no readiness setup**. `eval/mosaic/compile-spec.mjs` had emitted one for the same key all
along. Same key, same params, two specs, and only one of them safe to run.

Worse: `resolveSpec` applied `withReadinessSetup` **only on its `--key` path**. The `--spec` path
returned the file untouched — and `--spec` is the only path `wcag drive` uses, because
`MosaicOracleRunner.#runAcceptance` always writes the spec to a file and passes `specPath`. So the
production path received none of the protection the function exists to provide, and the function's
own doc comment describes exactly the race that then happened: the gate read the page before the
story module had mounted, and reported `.Mos-FieldControl matched no element`. The driver escalated
`baseline-inconclusive` over a target that was merely late.

*Fixed.* `withReadinessSetup` now lives in `@wcag-bot/assertion-spec` beside `withSpecId`, and
there is one implementation. `resolveSpec` applies it on **both** paths, because readiness is a
property of *running* a component spec rather than of the spec's content. That is not the
"silently retargets" shape the neighbouring `harnessUrl` check guards — a readiness step changes
neither what is asserted nor where, and the id is recomputed rather than left stale. `wcag compile`
applies it too, so the documented command stops emitting race-prone specs.

### 2. `baseline-inconclusive` escalated to a human carrying nothing

`MosaicOracleRunner.check()` records the oracle's transcript. `baseline()` did not. The escalation
arrived as three lines of text and an empty run directory, and the one sentence that explained it
existed only inside the function and was discarded on return. Working out why cost a hand-run of
the same oracle.

Same family as the abstention work in `abstention.ts`: **a refusal routes to a human carrying its
reason**, and this one carried none.

*Fixed,* and deliberately **not** into the round log. The baseline run grades the baseline against
itself — both arms are `baselineRef` — so its exit code is 4, `FIX-STILL-FAILS`, whenever the
defect reproduces. The round log is rendered into the next round's prompt, so replaying that would
tell a seat that its fix failed before it had written a line. It goes to `baseline-oracle.txt` in
the run directory instead. **The evidence a human needs and the evidence the next round needs are
different things.**

### 3. The write seat's failure renderer dropped the streams that held the answer

The second run reached the seat, and the seat exited 1. `drive.ts` reported
`claude fixer exited non-zero (code 1, signal null)`. Its `stdout` — carried on the result object,
at `types.ts:167` — held the sentence
`Failed to authenticate: OAuth session expired and could not be refreshed`. The host's headless
`claude` had an expired OAuth session. Diagnosing a one-line configuration problem took a hand-run
of the same call.

`provider.ts:686`, the refusal path for the *read-only* seat, has rendered both streams all along,
under its own comment saying they **are** the evidence.

**So: one contract, two implementations, one of them fixed and one not — and the unfixed one is the
production path.** That is the same defect class the #998 reviewer found in the Mosaic code, sitting
inside this bot's own source, found on the same day. Whatever else the class-coverage rule in
`renderFixBrief` is worth, it was not a hypothetical.

*Fixed.* Both streams travel with the refusal, bounded the same way `provider.ts` bounds them.

### Run 3, after the host was re-authenticated — the seat solved it and the clock threw it away

`wcag drive` exit 1: **`claude fixer timed out after 980000ms (SIGTERM)`**. The seat had already
succeeded. Its own oracle log, run 2 of its 4:

```
baseline: FAIL — tooltip[fail]: Label has an empty accessible description on focus
fix     : PASS — tooltip[pass]: 1 action(s) in .Mos-FieldControl expose a non-empty accessible description on keyboard focus
PASS — baseline FAILed and the fix arm PASSed
```

The timeout killed it before it emitted its REPORT block, so the driver has no story, no file list
and no `siblings:` answer, and **the run is recorded as a failure while the working tree holds a
passing fix.** The default comes from `defaultFixTimeoutMs(maxOracleRuns)` — derived from the
oracle cap alone. A class-wide fix over 31 files is not what that number was sized for, and the
budget caps were nowhere near: this stop was wall-clock, not money.

**Not changed here.** Raising the cap trades money for completion and that is a decision with a
price, not a defect to quietly patch.

*One thing that worked.* The seat's first oracle attempt invented its own args string and got
`--spec substrate.harnessUrl … does not match the URL computed from --port/--story/--args`. It read
the refusal and corrected itself on attempt 2. The check that exists to stop a silent retarget also
taught a seat something, at the cost of one run out of four.

**What the seat produced, graded.** All three review findings addressed: `cloneElement` gone,
`useId` in `Field.tsx`, and ~19 field types wired. Its id is
`` `${field.id ?? field.name}-instruction-${reactId}` `` — character-for-character what a separate
hand-written attempt reached independently, in the same file. Two attempts converging is the best
evidence available here that it is the answer the reviewer wanted.

Three defects in it, none of which any gate in this bot can see:

1. **`FormFieldMatrix` destructures `instructionTextId` and never uses it.** A pure no-op, and
   `'instructionTextId' is assigned a value but never used` fails the host repo's own
   `linter.test.ts` — which runs inside `pnpm test`. **The seat never ran the host's tests**,
   because the timeout killed it first.
2. **`NumberTable` repeats the description on every cell of the grid.**
3. **No custom-field guard.** `CustomFieldWrapper` renders no instruction text, so a custom field
   now carries `aria-describedby` pointing at an element that is never rendered — a dangling
   reference, which axe flags. Nothing in the loop asks the question, and the oracle loads a text
   field, so it cannot see it.

The third is worth naming precisely: **the class-coverage rule made the seat reach further, and
reaching further created a new instance of the same class it could not check.** Wiring more field
types is not the same as knowing which ones have somewhere for the id to point.

### What is still open from this run

- **The run never reached the fix seat.** `claude` needs an interactive re-login on the host. That
  is a machine state, not a defect, but it is why there is no verdict on whether the new
  class-coverage brief changes what the seat does.
- **`baseline-oracle.txt` has no automated test.** `MosaicOracleRunner` reaches the acceptance
  harness through a dynamic `import()` of `eval/mosaic/lib.mjs` with no injection seam, so there is
  no way to drive it from a unit test without building and serving two storybooks. Written down
  here rather than covered by a test that would only assert the call it cannot make.


## The rounds — measured findings, in order

**Three adversarial review rounds have found 37 defects,
25 of them false-PASSes**; a fourth pass (engine-rule discrimination) found 4 more, and a fifth
(confirm-direction, below) found the vacuous-expectation false-PASS. Every round so far has found more;
assume a sixth would too. Do not treat "tests green" as evidence a gate is sound — every one of those 25
was green when written.

**The confirm direction is now tested, not just the detect direction.** A false-PASS gate only ever asks
"does the oracle catch breakage?" — nothing measured whether it can recognise a *fix*, which is the
question the whole loop depends on. `test/real-tickets.test.ts` now drives four real Jira tickets
(DMSMVR-4200/4204/4213/4585) baseline-FAIL → fix → PASS, each with a vacuity guard proving the PASS was
caused by the fix. Measured on the corpus, **three templates detect but can never confirm** — `cae760`
flags 4 of 4 broken iframes and then false-FAILs all 3 correct ones, which in a loop means the bot
re-fixes correct code until the budget runs out.

**Build before testing across packages.** Tests import the *built* `dist/`, so a `src` edit in
`assertion-spec` or `aria-at-data` is invisible to `a11y-verify`'s tests until `pnpm build`. Two
apparent test failures in round 3 were stale builds, not defects — run `pnpm build && pnpm test`.

**Validated against the real backlog** — see [docs/backlog-triage.md](./backlog-triage.md). The oracle
reproduces four genuinely-reported defects (DMSMVR-4200/4204/4213/4585) from their own markup, and a
simulated fix flips the baseline FAIL to PASS. Two findings change the plan: **the fixes belong in
sv-mosaic, not Apex** (20 of 24 tickets say "confirm when Mosaic has implemented"), and the deck's
"63 open" does not reproduce against any Jira query.

**Phase 0c PASSES** — [docs/calibration.md](./calibration.md). **0 false-PASSes on 106 cases known to fail**,
against a <1% gate, across the full gate stack via Gate 0. Coverage is **28.1%** of the corpus and six
rules were removed from scope rather than fixed (`KNOWN_ENGINE_GAPS`). False-FAIL sits at 8.9%.
Re-run after adversarial rounds 6-8: **every number identical**, so 60+ defect fixes caused no regression.

**But the ACT corpus cannot see what those rounds found.** Measured over all 1,134 fixtures: **0** have
custom elements, slots, RTL, CSS transitions, `outline-offset`, a native `<dialog>`, a modern colour
syntax, or an accessible name needing YAML quoting; 9 have shadow DOM. Round 8's worst finding — the
snapshot parser rejecting any name Playwright had to quote, on the majority route — **moves zero ACT
cases**, because no fixture has a name like `"Sort by: Name"`. **Calibration and adversarial review
measure disjoint things.** A green calibration after a review round means "no regression", never
"verified".

**Phase 4 proved this again, on the fix side, and more expensively.** Eleven transforms passed **38 of
38 decidable ACT corpus cases**; adversarial review then found **ten critical defects, every one
reproduced by execution**. The corpus is simple static HTML — **no JSX, no nested tables, no `>`
inside an attribute value, no DPUB/Graphics roles, and none of the modern `:focus-visible` idiom** —
so it structurally could not contain any of them. Apex is React, so all of them were live:

- `<button onClick={() => go()}>` → `<button onClick={() = tabindex="-1"> go()}>`, a syntax error in a
  `.tsx` file. The tag regex truncated at the `>` inside the arrow, and `setAttribute` inserts before
  the tag's last character. **The docstring argued the truncation was safe because a truncated tag
  "fails the attribute lookup rather than matching the wrong element" — which is true of REMOVALS
  only.** A safety argument that holds for one direction is not a safety argument.
- A self-closing `<span aria-hidden="true" />` took a *visible* button out of the tab order, because
  `elementExtent` counted from depth 1 and ran to the parent's close tag.
- `:focus:not(:focus-visible){outline:none}` was deleted — the idiom that *preserves* the keyboard
  ring, on a page with no defect at all.

**And the structural lesson, which generalises past this repo: do not restate the oracle's data.**
`ARIA_ROLES` and the role→attribute table were hand-written and disagreed with axe on **46 roles,
every disagreement in the deleting direction** — `aria-expanded` was omitted from 43 roles axe allows
it on, so an ordinary disclosure `<li>` had its state stripped and the deletion reported as a fix.
Both now derive from `axe.commons.aria` at runtime. axe *is* the oracle grading these rules, so any
table maintained beside it is a second source of truth that can only drift, and drift in a removal
transform deletes live semantics from working widgets. **Import the oracle's data; never restate it.**

So: **run a transform against the real codebase's idiom before trusting it.** A green corpus run means
"no regression on what the corpus contains".

**Two traps from re-running it**, both of which looked like oracle regressions and were not:
- **Harness contamination reads as a gate defect.** A `<meta refresh>` armed by one case fires during a
  later case's `page.goto`; 4 of the 14 errors landed in the `failed` bucket and dropped correctly-FAILed
  from 92 to 88. Fixed for good in round 12 with **one browser context per case** — a refresh timer
  belongs to a document and a document to a page, so closing the page before the next case exists makes
  it structurally impossible. `about:blank` alone lost a race and the contamination recurred.
  (This bullet used to say *same-origin*. Measured in a browser: **the corpus contains zero same-origin
  refreshes**; all six that navigate are off-origin, and the two that outlive their own case are
  `content="30; URL='https://w3.org'"`. See docs/calibration.md run 12.)
- **Calibration caught an over-reach 217 unit tests did not.** The native-`<dialog>` fix (body sits in
  Chromium's modal focus cycle) inverted `no-keyboard-trap` on a whole-page scope, where body is exactly
  where focus goes on leaving the content. **Re-run calibration after every review round** — the unit
  suite cannot see this class.

**15 of 23 rules are clean in BOTH directions** — detect *and* confirm a fix, no false-FAILs (112 of 229
scored cases). That second direction is the one a false-PASS gate never asks about, and it is what the
fix loop depends on: `cae760` flags 4 of 4 broken iframes and then false-FAILs all 3 correct ones, which
in a loop means re-fixing correct code until the budget runs out.

**The engine-rule audit is done** — `scripts/audit-engine-rules.mjs`, standing guard in
`test/engine-rules.test.ts`. It found 4 templates delegating to axe rules that never fire, invisible to
five runs of a false-PASS gate because a rule that never fires *abstains*. **A silent template is a
coverage lie, not a safety problem — and only the false-PASS column was being watched.**

Two traps it left behind:
- **Rule existence is not rule enablement.** axe ships 9 rules disabled by default (`duplicate-id`,
  `target-size`, `color-contrast-enhanced`, …). `axe.getRules()` lists all 105 regardless. Check
  `_audit`'s `enabled` flag; the set is pinned in `engine-rules.test.ts`.
- **The axe on the import graph is not the axe that runs.** `@axe-core/playwright@4.12.1` bundles its
  own copy; the `axe-core@^4.13.0` dependency supplies types only. Interrogate the injected one.

~~**Blocked:** G5~~ — **built 2026-08-12**, [ADR 0002](./decisions/0002-fingerprint-identity-blocks-g5.md)
resolved. Nothing is blocked now.

**The write boundary is enforced** — `checkScope()` in `@wcag-bot/assertion-spec`, on the fixer's path.
It was declared in every spec since the beginning and read by nothing, which is not theoretical: a
transform stripped an `aria-label` from a section its ticket never mentioned and every gate stayed green,
because the oracle only inspects the subtree the assertions name. Deny beats allow; paths are normalised
before matching so a traversal segment cannot satisfy a glob by its prefix. **Wire any future runner's
diff through it rather than reimplementing.**

**Hard-won invariants** (each was a measured false-PASS, do not soften):
- Gates declare `mutatesPage`; `verify()` forces read-only gates first. Otherwise a mutating gate creates
  the state a later gate is asked to verify — the oracle manufacturing its own evidence.
- G6 resets (reload + replay `substrate.setup`) between assertions, or the verdict depends on the order
  the spec happened to list them in.
- **Any code path turning a selector into an accessible node must call `isRetargetedToDescendant`**
  (`ax/retarget.ts`). A roleless wrapper's snapshot is its child's; skipping the guard let three
  ARIA-AT priority-1 assertions pass against a plain `<div>`. A shared reader re-opened this after a
  gate had already fixed it — which is why the guard now lives in its own module.
- **Never substring-match an announcement.** `"checked"` matched `"…, not checked"`, so the gate for
  verifying what a screen reader says passed the exact opposite of the truth. Match whole
  comma-delimited segments (`announces()`).
- **A negative corpus assertion ("X is not conveyed") must abstain, not invert.** The expectation model
  only expresses equality; producing `{value:"0"}` for "value '0' is not conveyed" asserts the opposite.
- **G7 abstains on any paint mechanism it cannot model** — opacity, filter, mix-blend-mode,
  pseudo-element backgrounds, descendant text colour. Each previously reported 21.00:1 on text whose
  true ratio was ~1:1.
- **`minRatio` may only tighten the WCAG floor, never relax it**, or the spec author sets its own bar.
- **"I could not look" is never a pass.** Truncated tab walks, failure to focus into a region, budget
  exhaustion, shadow roots and iframes all return INCONCLUSIVE. Three separate false-PASSes came from
  treating one of these as a pass.
- **An expectation the gate cannot interpret must abstain, not pass.** `matchExpectation` collected
  mismatches and passed on zero — so an `expect` with no recognised key asserted nothing and returned
  PASS. `expect: { checked: true }` (a plausible misspelling of `state: { checked: true }`) passed
  against an *unchecked* element; `state: {}` did the same with a recognised key. **`parseSpec` rejects
  both, but `verify()` never calls it** — only Gate 0 does, so every hand-built spec skipped validation
  entirely. Guards belong in the gate, not in a validator that is not on the path.
- A focus *cycle* proves a trap; budget exhaustion does not. Only the cycle may decide.
- Focusability is established by attempting focus, never by a selector heuristic — `<input type="hidden">`
  matched the old query, silently failed to focus, and made a trapped dialog report as escapable.

~~**`verify()` does not validate its spec.**~~ **Stale — `verify()` calls `parseSpec` at `index.ts:65`.**
Verified 2026-08-12: `expect: {}` and `attributeAbsent: []` are both rejected before any gate runs. The
remaining exposure is narrower and real: a validator that counts *keys* passes an expectation with zero
*checkable properties*. `attributePresent: {}` slipped through the schema and reached PASS in G8 — the
same hole `evaluateExpectation` closed for `state: {}`, reopened by a gate written afterwards. **Count
checkable entries in the gate; never trust key presence, and never assume the validator covers you.**

**Open defects.** Fixed 2026-08-12, with tests: `expectedAssertionIds` is now **required** (it defaulted
to `[]` — fail-open, and three test call sites were silently skipping the check) · the AX gate no longer
reports "no element matched the selector" when the DOM matched and the element is merely absent from the
accessibility tree; the message names the real cause, and an expectation asserting *only* absence abstains
· `aria-at-data`'s CDP routing undercounted by **22** assertions — the floor is **78 of 395 (19.7%)**, not
56, because posinset/setsize/editable and `aria-required`/`aria-current`/`aria-invalid` have no `AriaNode`
field. It survived because the only guard was `toBeGreaterThan(0)`; now pinned exactly plus a structural
test that catches the class · Gate 0's default scope no longer forbids the target repo's own layout.

Already guarded, contrary to earlier notes: `namePattern: '.*'` (schema rejects empty-matching patterns)
and `allowedWritePaths: ['**']` (schema rejects catch-all globs).

**Round 6 (adversarial pass over round 5's own new code) found 11 more, 5 of them false-PASSes.** All were
live while 208 tests were green and the pipeline reported 7 solved. Fixed, with regression tests in
`test/adversarial-round6.test.ts`. The ones worth carrying forward as rules:

- **`aria-activedescendant` means nothing once focus leaves the composite.** Reading it off the root when
  focus had escaped reported a current item while focus sat on a sibling button, making the escape
  detector unreachable — both composite scenarios PASSed the exact DMSMVR-5192 defect.
- **A computed-style change is not a focus indicator.** `:focus-within { transform: translateZ(0) }`
  paints nothing and made every stop under it claim a ring. Decided by pixels now — and note the
  instrument: **comparing screenshots as PNG *bytes* does not work.** PNG is entropy-coded and layer
  promotion shifts antialiasing, so that case produced *92% differing bytes* while painting nothing.
  Decode and threshold, or the check is noise.
- **A piercing query cannot just re-run the selector at each shadow root.** `#host .thing` — the shape
  every real spec uses — never matches when re-rooted inside the shadow tree. G2b resolved 1 of 2 nodes
  and PASSed while claiming "every match satisfies"; it now abstains when its count disagrees with the
  locator's. G8 uses `locator.evaluateAll`, which pierces correctly, rather than reimplementing it.
- **A whole-file regex is not a scope.** The roving-tabindex refusal guard used a 400-character window
  and refused a composite that binds nothing, because an unrelated `getElementById` sat nearby.
- **A duplicate attribute is silently discarded by the parser**, so a transform that appends
  `tabindex`/`role` to an element that already has them reports a change it did not make — the DMSMVR-4196
  shape that shipped a false-PASS the first time.

**Round 7 (three agents over the surface rounds 1-6 never touched) found 27 more, 10 of them
false-PASSes.** Fixed, with regression tests in `test/adversarial-round6.test.ts` and
`adversarial-round7.test.ts`. The generalisable lessons:

- **Treat "optional, with a safe-looking default" as a defect smell.** Ten fields have now
  defaulted to the wrong side: `expectedAssertionIds: []`, `EMPTY_REGRESSION`, `.catch(() => -1)`,
  `mutatesPage?`, `applyPatch?`, `ApplyOutcome.written?` — and, on 2026-08-15, four more of the
  identical shape found in one day: `aggregateMetrics([])` returning `measured(0)` so an unmeasured
  run reported a confident zero; `couldNotVerify` able to default to `[]` so "I verified everything"
  and "I did not look" shared a representation; `severityRank`'s `indexOf` returning `-1` for an
  unknown severity, ranking it *below* `low` and failing open; and `nonBlank`'s `.trim()` letting
  eleven invisible codepoints through. **The tell is that the default is the reassuring answer.**
  A default that means "nothing was wrong" is a claim, and an absent value cannot make a claim.
- **Fix a class, not an instance.** Round 6 closed shadow-root blindness in G2b and G8. G7 and
  `retarget.ts` had the identical defect and were not revisited — G7 checked 1 of 2 nodes and PASSed,
  and the retarget guard let three ARIA-AT priority-1 assertions pass against an element whose real role
  is `generic`, on the *majority* evidence route. When a defect is found in one gate, sweep every gate.
- **Vary which NODE IN THE SUBTREE carries the thing.** G7's abstention list walked self-and-ancestors;
  the same mechanisms one level down produced a confident 21.00:1 on invisible text. Its WCAG floor was
  read off the selected element, so a 32px wrapper dropped the floor for 12px text inside it.
- **A coverage failure is reported under its own rule id.** axe reports an unenterable frame as
  `frame-tested`, so G1's per-rule-id filter passed every asserted rule while its violations sat
  unexamined inside the frame.
- **The validator and the consumer must agree on "empty".** `z.string().min(1)` accepted `' '` while
  `rules.ts` treats a whitespace selector as absent and falls back to an unscoped whole-page scan.
- **A zod `.default()` rewrites the object**, which breaks the `specId` content hash taken before
  validation. Use an exported constant.

**Round 9 (found while integrating Phase 3a) — a param name a scenario does not read must ABSTAIN, never
retarget.** `params` was a free-form bag and G6 read it as `need('x') ?? scope`, where `scope` falls back
to `spec.target.selector`. So an unrecognised name was silently ignored and the assertion silently
retargeted to the spec's target. `escape-closes` reads `target`; both `run.mjs` and Gate 0's
`pattern:dialog-focus-management` passed `dialog`. **Nine executed false-PASSes**, demonstrated by
stashing the fix and re-running: 21 of 27 round-9 tests fail, nine as `expected 'pass' to be
'inconclusive'`. This is the `matchExpectation` defect above — *an `expect` with no recognised key
asserted nothing and returned PASS* — fixed for `expect` keys and **never swept into `params`**.

- **The contract now lives in one shared table**, `BEHAVIOR_SCENARIO_PARAMS` in `assertion-spec`, because
  `gate0` emits the names and `a11y-verify` reads them and neither may import the other. Enforcement is
  **in the gate** — `parseSpec` deliberately does not reject, because that throws, and a caller error must
  abstain rather than crash. `need()` throws if the switch reads a key the table does not declare, so
  drift fails loudly in both directions; Gate 0 refuses to compile a template emitting a param no scenario
  reads.
- **Counting the `?? scope` fallback was the wrong diagnostic.** All **13** scenarios were exposed, not
  the 9 with a fallback: `tab-order-matches-dom`, `focus-visible-at-every-stop` and `no-keyboard-trap`
  took no fallback and still returned `pass` with `params: { nonesuch: … }`. The defect was accepting an
  unrecognised name at all. Only `focus-moves-into-region-on-open` was safe — the one scenario that
  correctly declares no `within`.
- **A containment fixture must not nest the thing under test inside the thing being hidden.** The first
  proof-of-concept put the dialog inside the section that Escape hid, and `display:none` on an ancestor
  removes the subtree from rendering — so the dialog really was dismissed and the *correct* param name
  returned `pass` too. `getComputedStyle(el).display` is not evidence of visibility; `display` does not
  cascade. The valid fixture is a dialog **portalled to `body`**, which is what MUI does anyway.
- **A false-FAIL fixed alongside:** the reverse-arrow walk was `key === 'ArrowDown' ? 'ArrowUp' :
  'ArrowDown'`, so a horizontal toolbar was walked back along the vertical axis and correct markup
  reported broken.
- **DMSMVR-4584's baseline FAIL existed only because of the retarget.** With the dialog actually opened in
  `substrate.setup` both assertions fail for the right reasons; without it they abstain. The ticket had
  never been reproducing.

**The bot ships as an MCP server and runs with no credential.** Two ordinary tools do the classification
— one returns the prompt and the catalogue, the host's model answers, the second validates server-side —
because MCP *sampling* is unimplemented in both Claude Code and Cursor and *elicitation* asks the **human**,
not the model. Configs are checked in at `.mcp.json` and `.cursor/mcp.json`.

- **MCP tool input schemas are descriptive, not prescriptive.** Nothing validates the model's call before
  it reaches the server, so `inference/validate.ts` is the *only* enforcement, and
  `wcag_submit_classification.key` deliberately declares **no enum** — pinned by a test. An enum of the
  valid keys cannot express "none of these apply", so it manufactures a confident wrong answer on exactly
  the tickets that should escalate.
- **A refusal is never returned as `isError`.** Hosts render that as a failed call, and a model's reaction
  to a failed call is to retry with different arguments — the enum trap one layer out.
- **`looksLikeSelector` refused ordinary prose containing ` + ` or ` > `.** `the + button on the Notes
  card` read as a sibling combinator and was refused *terminally, with no retry* — and DMSMVR-4569 **is**
  the "+" button ticket, while the prompt tells the model to use the ticket's own words. The Phase 3 model
  run missed it only because that answer happened to quote the `"+"`. **The asymmetry sets the rule:**
  refusing valid prose ends the classification, whereas letting a selector through only means the resolver
  fails to match and escalates at step 2 — so be reluctant to refuse. A combinator now counts only between
  two selector-shaped tokens.
- **A tool that silently drops an argument widens the write boundary.** `wcag_run_ticket` dropped `scope`,
  so `checkScope` fell back to Gate 0's broad default; found by reading step 8's output on a live run, not
  by a test.

**Round 9 also found four defects it did not fix. All four are now closed** — verified in source
2026-08-14, because this paragraph listed three of them as open long after `DEFECTS.md` recorded
D1–D14 closed, and a stale "still open" here costs every future session the time to re-check it.
**G4 evaluates 1 of N** → `contrast.ts` routes through `collapseNodes`, no `.first()` remains ·
**G2b's subset guard fails open** → `cdp-ax-tree.ts` takes the count in a `try`/`catch` and abstains
with the cause named. (`aria-at.ts` still spells it `.catch(() => -1)` and that one is *safe*: it
tests `matched < 0` explicitly and abstains. Same token, opposite meaning — check the handling, not
the idiom.) · `mutatesPage?: boolean` → `index.ts` throws unless every gate declares it as a boolean,
so `undefined` can no longer sort into the read-only group.

**Round 10 — G5's vacuous PASS and its missing wiring are both closed.** Regression suite in
`test/adversarial-round10.test.ts`: **14 of 17 fail on the pre-fix build, five of them executed
false-PASSes.**

- **A scope that covers the document has no "outside", so G5 must abstain.** `scanForRegression` marks the
  scope root *and every descendant*, so `body` — routine for a `page` substrate and schema-valid — emptied
  both sides of the diff and the gate reported *"no new violations outside body (0 pre-existing,
  unchanged)"*. The trigger is **structural** (`el.contains(document.body)`, or every element marked),
  never a count of findings: a clean page with a real outside and zero findings in it is a legitimate
  PASS, and a count-based rule would reject exactly that case.
- **`intendedScope ?? spec.target.selector` was the defect, not the symptom.** Omitting it now abstains —
  the guess is wrong in both directions (too broad passes everything, too narrow blames the fix for its
  own change). And `??` is *nullish*, so an explicit `null` meaning "nothing is exempt" was silently
  replaced by the target, and a real new violation inside the edit came back `pass`. **`null` is an
  answer; `undefined` is a missing answer.**
- **Two scans that partitioned the page differently are not comparable.** Diffing across different
  exemptions makes everything newly exempt read as "removed" and hides anything new inside it. The scan
  now records its own scope and the gate abstains on a mismatch. Executed false-PASS.
- **`Regression` carries `measured`, because "not measured" was byte-identical to "measured clean".**
  `EMPTY_REGRESSION` → `UNMEASURED_REGRESSION` (+ `CLEAN_REGRESSION`) so every use site must pick a side,
  and the PASS line now says which one it is.
- **`toRegression` is wired into `verify()` rather than deleted — dead code shaped exactly like the
  missing wiring reads as done.** Wiring it exposed a live bug: it read `assertion.nodes`, which only the
  node-granularity branch populates, so a *rule*-level regression produced zero violations.
- **Regression is required only when a patch is being verified**, keyed on `RunOptions.baseline` — the
  field that already meant "post-fix run". Unconditional escalation would have turned 7 SOLVED / 2 REFUSED
  / 1 FIX-REFUSED into 0 solved. **The trigger is only as honest as the caller**: `verify()` cannot detect
  that a patch was applied, so a runner that verifies a fix and forgets `baseline` still gets no
  escalation. That residual hole belongs to the runner.
- `computeVerdict` takes its regression expectation as a **required** parameter — optional-with-a-default
  is the `expectedAssertionIds` fail-open repeated.

**Round 10's two residuals are closed.** The rule-level `toRegression` path was verified **by execution**,
not by reading: a `g5-no-rule-grew` failure with node identity unavailable produces a non-empty, *measured*
`Regression` that reaches `computeVerdict` and flips the verdict, carrying the regression-driven reason
line. It is guarded twice over — reinstating the nodes-only shim turns 3 round-10 tests red, and severing
*only* the gate's `G5_VIOLATIONS` publish channel turns exactly 1 red, because that test pins the real
ruleId the synthetic fallback cannot fake. No route was found by which a failing G5 yields an empty
regression.

**"The trigger is only as honest as the caller" no longer stands — the caller now declares.**
`RunOptions.run: 'unpatched' | 'patched' | { patched: true, acceptUnmeasuredRegression: string }`.
`regressionRequired: boolean` is gone: its `false` collapsed *"there was nothing to check"* and
*"nobody said"* into one value.

- **An undeclared run that would PASS with an unmeasured regression abstains** — diagnosed *last*, so it
  never masks a more specific reason. Undeclared FAILs are untouched: silence must never suppress
  evidence.
- **A malformed declaration throws before any gate runs.** A botched claim must not be downgraded into
  silence — the round-9 `params: { nonesuch }` shape.
- The waiver is **printed in the verdict's reasons**, and waives *absence* only; measured-dirty evidence
  still FAILs. `'unpatched'` together with a `baseline` throws, being a contradiction.
- **Every caller had to say which run it was making, and that flushed out the honest answer in each
  case.** The runner's step 9 takes the waiver naming step 11 — `verify()` genuinely holds no before-scan
  there, and declaring `'patched'` would abstain every ticket for evidence that arrives two steps later.
  Calibration declares `'unpatched'`; without it all 123 `passed` cases read INCONCLUSIVE and **the
  confirm direction becomes unmeasurable**.

**G5 is BUILT** — ADR 0002 resolved. Both positional schemes were measured against its own
sibling-insertion attack: axe ancestry gives 3 keys for one unchanged element, xpath 2, and IBM Equal
Access 4.0.30's `BaselineManager` reduces every issue to `{ruleId, xpath}` — read from its source, so
option 3 imports the blocker. `ax/identity.ts` is content-addressed on rule + author-controlled
attributes + role; **position, ancestry and text are all excluded** (text because a fix changes it, and
a fix that adds a name must read as *fixed*). Two things the build forced: framework-generated ids
(React `useId`, MUI) are worse than no id and are filtered, and the diff is a **multiset** — set
difference reports zero when one broken button becomes two. G5 reports node-level only when every
finding is identifiable, per-rule counts otherwise, and `inconclusive` with no baseline.

**G6 now sees inside web components.** The walk resolved focus with `document.activeElement`, which
retargets to the host, so it abstained on every shadow root — blind on exactly the first adopter's
surface. It pierces now; an iframe still abstains, but **only when it is inside the region under test**
(one unrelated iframe used to make every behaviour assertion on the page INCONCLUSIVE).

**Cross-engine G6 is measured. Two claims that stood here were wrong, and both were corrected by
measurement on 2026-08-14** (`test/engine-tab-delivery.test.ts` is the standing guard; it measures all
three engines rather than asserting from one):
- **Firefox** — the recorded claim was that focus enters an iframe and never leaves. True, but it
  named the harmless half. **No iframe is required**: Firefox headless never moves focus off the
  document's *last* tab stop. The trap walk saw focus land on a node it had already visited, called it
  a closed cycle, and produced two confident wrong answers — `no-keyboard-trap` FAILED three plain
  buttons with no script on the page, and `focus-trapped-in-dialog` PASSED a region with no
  containment at all. The second is a **false PASS**, and calibration cannot see it because
  calibration runs on Chromium. Scope is not `body`: it is any scope containing the last tab stop,
  which for a component harness is the component itself. Both now abstain — see `tabStalled`.
- **WebKit** — the recorded claim, *"Tab reaches neither buttons nor most controls"*, is **false**.
  Measured: WebKit tabs through three plain buttons and wraps correctly, and every cell of the trap
  matrix matches Chromium exactly. What it excludes is **links**, which is Safari's documented
  default. The `iframe → BODY` walk that produced the original claim was a property of that fixture,
  not of the engine.
- **Keyboard behaviour is therefore NOT Chromium-only.** WebKit agrees with Chromium on all 9 cells
  of the trap matrix; Firefox agrees on 6 and honestly abstains on 3. The real limitation is
  narrower and worth stating precisely: an engine that will not act on Tab cannot be used to *confirm*
  keyboard access, but it can still *detect* a trap — all three engines catch all three real trap
  idioms (`preventDefault`, `preventDefault`+refocus, and `blur`→refocus).

**Still open (measured, not fixed):** the 7/10 ticket run is against reproduced markup, **not a live
Apex** — and that is still the honest headline: the bot has never fixed a real open ticket. The other
two entries here were stale and are struck 2026-08-14 after checking the source: G7's `display:none`
text was fixed (see above), and `allowedWritePaths` **is** enforced — the runner exists and
`run.ts` scope-checks every patch against it.

**Phase 1 is done — [docs/completeness.md](./completeness.md), and it redefines Phase 2.** Measured against 10
closed Apex tickets whose human fix is in git history: **only 2 of 10 compile to a spec at all.** The
predicted failure (a complete fix of an incomplete spec) is real but secondary — the dominant one is that
Gate 0 refuses 8 of 10 real tickets. Safe, correct, and a hard cap on autonomy at 20%.

The blocker underneath is a **vocabulary gap, not a template gap**: 7 of 13 properties real fixes
establish cannot be stated in the IR at all, and 4 of the 8 `BehaviorScenarioSchema` scenarios were needed
by no real ticket. **Phase 2 opens with a schema change** — writing templates first produces templates
that cannot say what they need to say.

Four more traps it found, each cheap to fix and expensive to rediscover:
- **`allowedWritePaths: ['src/**']` forbids 16 of 16 files** both compilable tickets need — Apex is
  `containers/react/src/…`, which does not start with `src/`. `maxFilesChanged: 5` is below what 4 of 10
  real fixes needed. Schema-validated, **enforced nowhere** — latent until the runner exists.
- **The ticket names one instance; the fix touches N.** 2 of 2 name tickets: 4569 named the Notes "+" and
  the human fixed 4 buttons; 4913 named Restore and the human fixed 10.
- **Spec breadth ≠ substrate coverage.** `97a4e1` asserts over all buttons, so it *would* catch all 4 — on
  a page substrate. A component harness (Storybook, the chosen adopter surface) renders one at a time and
  catches one. The verdict looks identical either way.
- **5 of 10 fixes had to update test selectors in lockstep.** Change an `aria-label` used as a Playwright
  hook and CI goes red — the PR is rejected regardless of the oracle's verdict.

**Humans do not hit 100% per ticket either.** 5 of 10 tickets are follow-ups to an earlier a11y fix:
`5055` reworked 51% of `4195`'s added lines, `5192` is a 100% partial revert of `5110`, and `4196` is a
shipped false-PASS (the first skip-link fix put `id="main-content"` on a wrapper div). Keep the 100% bar,
but state it as *stricter than human*, not parity. And note `5110`→`5192` is an a11y fix breaking another
a11y feature with both states axe-clean — **exactly what G5 exists to catch, and G5 is blocked.**

**The real Jira label is `Apex-Accessibility`** (43 total / 28 open / 15 closed), not `wcag` (148/60).
`docs/backlog-triage.md` never found it. Neither query alone finds the set — 3 of these 10 carry no
accessibility label at all and surfaced only through commit messages.

**Phase 2 ran the 10 tickets end to end — [eval/phase2/RESULTS.md](../eval/phase2/RESULTS.md). 7 solved,
3 refused, 0 false PASSes.** "Solved" = baseline FAILs → deterministic transform (no model) → PASS →
vacuity guard. The vocabulary gap is closed: 5 new behaviour scenarios, `mustExist`, and **G8** (a
DOM-attribute gate for properties about markup that keeps a node *out of* the AX tree). 208 tests green.

Four things that run taught, each of which cost a rewrite:

- **An additive codemod cannot repair wrong logic.** The APG roving-tabindex recipe fixes 5055 and 5110
  outright, but on 5192 the defect *is* an existing handler: injecting a second listener left focus
  escaping exactly as before while the transform **reported success**. It now refuses when the composite
  already binds `keydown`. Of the ten, three were repairs of existing logic and all three refused.
- **A transform must refuse rather than name plausibly.** 4569's first version singularised the card
  heading — right 3 times of 4, and "Add Approval" where the human wrote "Add Activity" (that card's "+"
  adds an Activity). **Every gate passed it.** `namePattern: '.+'` verifies a name exists, never that it
  describes the control. Now derived from what the button creates, and it escalates the whole ticket when
  that signal is missing.
- **The oracle could not reproduce a baseline for an absence** — every gate calls a missing element
  `inapplicable`, so "there is no skip link" escalated forever. `mustExist` is the opt-in; ordinary
  missing-selector abstention is untouched.
- **"Has no accessible name" is not statable via an AX gate** — a nameless roleless element is not a node
  in the tree. That is what G8 is for.

Phase order: 0a data → 0b oracle → **0c calibration** → **1 completeness** → **2 schema + fixer** — all
done — → **3 ticket→rule (NEXT)** → 4 codemods at scale → 5 loop → 6 direct merge.
**[docs/roadmap.md](./roadmap.md) is the handoff**: what to run, what to build next, and what is honestly
broken.


---

## Appendix — the package status table as it stood on 2026-08-13

Moved here verbatim when `CLAUDE.md` was slimmed. **The per-package test counts are
historical and already wrong** (the suite is 2408 as of 2026-08-15); they are kept because
the rows also carry durable facts that appear nowhere else — 40 patterns / 539 assertions /
395 P1 in `aria-at-data`, 1,134 ACT cases across 91 rules, and `codemod`'s guarantee that
**no file extension is skipped**: every emitted edit is re-parsed, and anything without a
parser refuses rather than passing through.


| Package | Status |
|---|---|
| `packages/aria-at-data` | **Done.** 40 patterns, 539 assertions, 395 P1, per-assertion gate routing. 17 tests green. |
| `packages/act-corpus` | **Vendored.** 1,134 ACT cases, 91 rules, fixability triage, 35-rule codemod backlog. |
| `packages/assertion-spec` | **Done.** IR + zod validation + tamper-evident hash + **enforced write boundary** (`checkScope`). 23 tests. |
| `packages/gate0` | **Done.** Deterministic key→spec compiler. 23 `act:` rule templates (13 delegating to axe) + **8 `pattern:` templates** (Phase 3a + `keyboard-focus-exposes-tooltip`), refuses what it cannot decide. 82 tests. |
| `packages/a11y-verify` | **Every gate built** — G1, G2a, G2b, G3, G4, **G5**, G6, G7, G8. 394 tests. |
| `packages/inference` | **Done.** 34-key catalogue (23 `act:` + 8 `pattern:` + **3 `abstain:`**), classifier prompt, server-side validator, deterministic baseline. No LLM SDK, no credential. 126 tests. |
| `packages/runner` | **Done.** `runTicket` — PHASE5 §0's twelve steps. Outcome is a discriminated union, one variant per escalation cause. 59 tests. |
| `packages/codemod` | **Done.** File-based transforms; a patch is data and only the runner writes. Every emitted edit is re-parsed: `.ts/.tsx/.js/.jsx/.mjs/.cjs` (TypeScript) · `.vue` (SFC **plus** its script blocks) · `.svelte` · `.scss`/`.css` (postcss) · `.html`/`.htm` (parse5, fatal-code policy + tag-name check). **No extension is skipped**; anything else refuses. 253 tests. |
| `packages/mcp-server` | **Done.** stdio MCP server, 5 tools, zero new deps (hand-rolled JSON-RPC). Host-as-classifier. 55 tests. |
| `packages/cli` | **Done.** `wcag` — the same operations from a terminal, over one implementation. 17 tests. |

