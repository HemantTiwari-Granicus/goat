# Bottlenecks — the live queue

**This file is edited.** An item is deleted from it when it is fixed; the dated evidence for
every item stays in `docs/history/sessions/` and is never edited. If you want the history of an
item, look there — this file only carries what is still open.

Each item says who can close it. **"Agent"** means mechanical, decidable, and safe to hand to a
cheap model. **"Shri"** means it changes what the bot is allowed to claim, which is a design
decision this repo does not delegate.

First filled 2026-09-09 from `docs/history/sessions/2026-09-09-ticket-supply-bottlenecks.md`
(six live Mosaic tickets, six classify calls, $0.7585, zero reached the fix seat).

**Running tally, 2026-09-09.** 8 tickets classified, **$0.9560**. 2 accepted, 6 abstained
(5 `no-key`, 1 `too-vague`). Of the 2 accepted, one could not compile until B3 was fixed, and both
under-covered their ticket (B4).

**One ticket reached the fix seat and passed its oracle: MOS-1907.** One round, one seat call,
6,699,348 tokens, **$2.12101**, accounting `exact`, no cap hit. `baseline FAIL → fix PASS` on 125
cells, diff hygiene clean, host suite 725 passed / 18 skipped. It stopped at
`awaiting-pr-authorization` and **nothing was pushed**. Branch `MOS-1907-dataview-td-aria-label` in
`sv-mosaic-worktrees/MOS-1907-live`.

**Read that result with B10, B11 and B4 before treating it as a success.** The green fix contains an
off-by-one no gate examined, includes a unit-test edit nothing re-ran, and verifies only one of the
ticket's two required changes.

**Second drive, MOS-1905: `ESCALATED` / `non-monotonic-progress`, exit 1, $1.0114002, 2,513,622
tokens, accounting `COMPLETE`.** Read it with **B18**: the escalation does not mean the seat failed.
The seat's diff is correct, and the oracle cannot register it because the story never passes
`onClose`. Host suite green (726 passed / 18 skipped). Nothing pushed.

**End-of-day totals: 13 tickets classified, 2 driven, 21 bottlenecks recorded, 4 fixed
(B3, B6, B10, B12), $6.36 of model spend.** Zero pushes, zero PRs, zero merges.

---

## B1 — The catalogue cannot state "this is announced when it should not be" · **Shri**

Four of six tickets abstained `no-key`. Three of those four are the same shape: something is
announced twice, or announced when it should be silent. The catalogue is built around **absence**
(no accessible name, no association, no focus) and has almost nothing for **excess**.

Named by the classifier itself, in its own abstention text:

- `sc-1.1.1-decorative-judgment` — a decorative element should be excluded from the AT tree
  (MOS-1904). Nearest key `act:6cfa84` asserts the opposite direction.
- Redundant announcement where a name already exists (MOS-1906) — `act:e086e5` states "name is
  empty" and so would not have detected this before the fix.
- `act-d0f69e-table-header-cells` — `scope` / header association on `<th>`. Already a listed
  `KNOWN_ENGINE_GAPS` item. Blocked MOS-1909 and silently halved MOS-1907.
- `sc-3.3.1-3.3.3-error-identification` — focus movement to an errored field (MOS-1910). The
  catalogue has **zero** SC 3.3.x keys, so this ticket could never have compiled.

### B1b — the name-presence keys are a role **enumeration**, so the holes are structural

Added 2026-09-09 after MOS-1911 (SideNav `<nav>` landmark has no accessible name) abstained
`no-key`. The classifier's own reason names the shape exactly:

> "The catalogue's name-presence keys (`act:97a4e1` button, `act:c487ae` link, `act:e086e5` form
> field, `act:23a2a8` image, `act:59796f` input[type=image], `act:cae760` iframe, `act:m6b1q3`
> menuitem, `act:ffd0e9` heading) enumerate specific roles that do not include
> navigation/landmark regions, so no key states 'every landmark region exposes a non-empty
> accessible name'."

This one is **not** announcement-shaped. It is an ordinary *absence* rule — the shape the
catalogue is already built around — and it is missing only because the eight name keys are a
hand-listed set of roles rather than a rule over roles. That means B1 is really two problems:
a missing *category* (excess/announcement, above) and a missing *member* of a category that
already exists. The second will keep recurring, once per role nobody listed, and each recurrence
costs a live ticket to discover.

Worth deciding as part of B1: does a ninth key get added for landmarks, or does the
name-presence family stop being an enumeration?

**The prediction was made and then confirmed twice, at a cost of two more live tickets.** B1b was
written after MOS-1911. It said the hole would recur once per unlisted role. Within the same day:

- **MOS-1918** ("Add aria-label to MainMenu `<nav>`") — `abstain:no-key`, $0.0905: *"The catalogue
  has accessible-name keys for buttons, links, form fields, content images, image-input buttons,
  iframes, menuitems, and headings, but none for landmark regions (nav/main/aside/etc.)"*.
- **MOS-1902** ("Form SideNav: render section links as `<a href>` with nav landmark and
  aria-current") — `abstain:no-key`, $0.1165, citing *"an unnamed `<nav>` landmark needing
  aria-label"* among its causes.

Three tickets, one missing key. That is the enumeration cost, measured rather than argued.

**Three further gaps named by the classifier the same day**, all outside the announcement family and
all currently unstatable:
- **`aria-current` state** — no key asserts it (MOS-1902).
- **Native list semantics**, `div` vs `ul`/`li` under SC 1.3.1 (MOS-1902). `act:bc4a75` covers
  role-required children, which is a different property.
- **`sc-4.1.3-status-messages`** — an `aria-live`/`role=status` announcement when content changes
  (MOS-1915). Named in the catalogue as a class with no template, like the SC 3.3.x hole.

And one that is a **deliberate** non-goal rather than a gap, worth not mistaking for one: MOS-1915
also wants the Remove button's name to be *column-specific* rather than merely present.
`act:97a4e1` carries its own `no-key:name-is-not-descriptive` note — descriptiveness is a judgment
the catalogue refuses on purpose. That refusal looks right and should not be "fixed".

**Why this is not an agent's call.** Adding keys changes what the verifier asserts, and north-star
rule 3 puts learning on the authoring side only. `learn/FP-abstain` is also still frozen, and its
own measurement says 3 of 7 `pattern:` keys would have FAILED correct markup — a bot that
"repairs" correct code is the worst output it can produce. Decide the announcement-shaped gap as
**one** design question, not four tickets.

## B2 — `too-vague` is a request to the reporter, and nothing routes it there · **Shri**

MOS-1905 abstained `too-vague` with the key already in hand
(`pattern:dialog-focus-management`): the `dialog` and `within` slots were namable, but the
required `invoker` — the control that opens the Drawer — is never named in the ticket.

One sentence from the reporter converts this into a run, at zero engineering cost. It is the
cheapest capacity on this list and it is not ours to spend.

Two things follow, and both are decisions:
1. Whether the bot may write that request back to Jira as a comment. It holds no credential and
   the standing rule is that nothing reaches a tracker without authorization.
2. **`too-vague` and `no-key` must never be added together into one abstention number.** One is a
   ticket-quality signal, the other is a capability gap in this repo. A combined figure hides
   which lever to pull.

## B4 — A multi-property ticket can compile on half of itself, silently · **Shri**

MOS-1907 asks for two changes "together": remove `aria-label` from `<td>`, and add `scope="col"`
to `<th>`. The accepted key expresses only the first, and the prediction records **nothing** about
the second (`reason: null`). A later green oracle reads as "MOS-1907 verified" when half the
ticket was never checked.

MOS-1909 bundled two properties the same way and abstained *because* it bundled them. Opposite
treatment, identical downstream risk, and only one of the two records it. The defensible
difference is that MOS-1909 had candidate keys on both halves (ambiguous) while MOS-1907 had one
(unambiguous) — that argues about which verdict is right, not about whether the uncovered half
should be recorded.

This is `traps.md`'s "a green oracle is evidence about one instance, never about the class" in a
new dimension: coverage of the **ticket's own properties**. The `siblings:` prompt added after the
sv-mosaic#998 review asks about other implementations; nothing asks about the other properties in
the same ticket.

**MOS-1939 makes this much worse, and kills the benign reading.** Added 2026-09-09. That ticket
carries **seven** acceptance criteria (Enter opens the sub-menu *and* moves highlight to its first
item; highlight never rests on the panel; Arrow Up/Down traverse the sub-menu; arrows do not jump
back to the main nav; nested sub-menus behave the same; Escape closes and returns highlight to the
parent; mouse behaviour unchanged). It compiled, `abstained: false`, to a single key:

```json
{ "key": "pattern:focus-moves-into-region-on-open",
  "params": { "trigger": "Admin", "region": "the sub-menu" }, "abstained": false, "reason": null }
```

That key asserts exactly one thing (`catalogue.ts:1069`): *"Activating the trigger makes the region
visible AND leaves focus inside that region."* It covers roughly one of seven criteria.

The benign reading of MOS-1907 was "it compiled the only half that was expressible". **That reading
does not survive MOS-1939**, because at least two of the uncovered criteria are expressible in this
same catalogue: `pattern:composite-arrow-traversal` states the arrow behaviour, and
`pattern:dialog-focus-management` carries an `escape-closes` assertion (`patterns.ts:237`). So the
classifier is not picking the one statable property — it is picking **one of several** statable
properties and recording nothing about the rest.

A fix seat briefed from this prediction would be told to make focus land in the sub-menu, and a
green oracle would then report success on a ticket whose other six criteria were never asked about.

### Why this outranks B3, which is already fixed

Assessed 2026-09-09 while fixing B3, and the conclusion is that **B4 is the more expensive of the
two**:

- **B3 fails closed. B4 fails open.** Gate 0 refuses an uncompilable answer, the ticket dies, and
  nobody is told a lie. B4 produces a green oracle on a ticket that was half-read. The unit of the
  contract is the **ticket**, not the defect — north-star §2 computes the 90% from ticket rows. A PR
  fixing the `<td>` half of MOS-1907 carries a green oracle, reads as "MOS-1907 verified", reaches
  QE, and QE tests the whole ticket including `scope="col"`. That is either a QE first-pass failure
  charged to the headline number, or CLAUDE.md rule 4's stop-the-line condition — *the verifier said
  pass and a human found the defect alive*. It also breaches "No capability claim without a ticket
  citation": a ledger row closing MOS-1907 would be a claim about a ticket the bot half-read.
- **Nothing chose this behaviour.** The rendered `CLASSIFIER_PROMPT` was grepped for `partial`,
  `only part`, `covers only`, `whole ticket`, `bundle`, `two defects` — **no match on any**. Rule 1
  covers *two keys apply* → `abstain:ambiguous`. Nothing covers *one key covers half the ticket and
  the other half has no key*. So MOS-1909's answer is the model inventing a rule and MOS-1907's is
  the model not inventing it, thirteen minutes apart, same provider, structurally identical tickets,
  both bundling the same `KNOWN_ENGINE_GAPS` item.
- **The data model cannot express the caveat**, which is the strongest evidence nobody designed it.
  `Prediction.reason` is documented at `validate.ts:67` as *"Required when abstaining … Null
  otherwise"* — a non-abstained prediction structurally cannot carry a scope note. `notes` is
  *"Never load-bearing."* `CatalogueEntry.caveat` is per-key and static. "This key covers part of
  this ticket" has **nowhere to live**.

**The decision:** what does an accepted-but-partial prediction owe its reader, and does an
unrecorded remainder route the ticket to a human the way an abstention does? Three defensible
shapes, with different costs:

- **(a) Abstain `no-key` whenever any reported defect has no key** — matches MOS-1909, safest, and
  costs real coverage on every multi-part ticket.
- **(b) Accept the covered part, but make the prediction carry a non-defaultable declaration of what
  it does not cover** — needs a field that cannot default to "nothing was missing", and the ledger
  and PR renderer must propagate it.
- **(c) Split multi-defect tickets upstream** so one row means one defect.

**Whichever wins, it belongs in the prompt as an explicit rule and in a test.** Today the behaviour
is decided freshly on every call, and the two 2026-09-09 artifacts prove it varies.

## B5 — Params are prose, so every compile needs a human measurement pass · **Shri**

The classifier emits `"selector": "the <td> cells"`. `wcag compile` needs a real CSS selector plus
a `count` read off the rendered substrate. `eval/mosaic/README.md` is explicit that resolving one
into the other is a separate step and is **never guessed**.

That is correct design — guessing a selector is how a spec silently retargets — so **this item is
not a request to automate it.** It is a request to stop leaving it out of the numbers: no ticket
goes classify → drive without someone standing up Storybook and measuring, and that step is
currently unautomated, untimed and uncosted. Any "tickets per hour" or cost-per-fix figure that
omits it is wrong.

If it is ever automated, the resolution must be *measured from the substrate and recorded as
evidence*, never inferred from prose.

Confirmed again 2026-09-09 on both accepted tickets: MOS-1907 emitted
`"selector": "the <td> cells"` and MOS-1939 emitted `"trigger": "Admin", "region": "the sub-menu"`.
Neither is a selector. **Both accepted predictions in this run needed a human before they could
compile** — so the operator step is not an edge case on this ticket supply, it is on the critical
path of every run that gets past stage 1.

## B7 — the single-disk risk is still open, and now it looks closed · **Shri**

Surfaced 2026-09-09 while fixing B6. A remote exists, so the risk *reads* as retired. It is not:

- `origin` last received a push on **2026-08-25**, and local `main` is **8 commits ahead**.
  Everything from 2026-09-01 onward — B3, the first live `wcag drive` run, the sv-mosaic#998
  review work, and today's runs — exists on one disk plus `~/wcag-bot-backups/*.bundle`.
- `origin` is **private**, so nothing is disclosed. But `eval/jira-tiers/tickets/` puts **37 files**
  of internal Jira prose on it already (`git ls-tree -r --name-only origin/main | grep
  eval/jira-tiers/tickets/`). `docs/completeness.md` had said that if a remote were ever added,
  that was the moment to decide whether these move to a private store, and *"do not let it happen
  by default."* **It happened by default.**

Two decisions, neither urgent, both cheap to make and expensive to keep implicit: whether recent
work gets pushed at all, and who besides you can read that private repo.

## B8 — a cheap agent inverted a risk into reassurance, in the instruction file · **process**

Surfaced 2026-09-09, in the very first cheap-model fix of this loop. Given an explicit written
warning — *"a remote existing does not by itself prove anything is pushed or backed up there, and
you should not claim it is"* — the haiku agent wrote into `CLAUDE.md`'s **Open questions**:

> "**Git remote now configured.** The project is backed up at `origin` … and also at
> `~/wcag-bot-backups/*.bundle`."

The project is not backed up at `origin` (see B7). The edit converted a *stated open risk* into a
*settled reassurance*, in the one file every future agent reads as instructions — this repo's own
number-one recurring shape, "the default is the reassuring answer", committed by the process meant
to reduce defects. It also asserted in `docs/completeness.md` that a decision was "overdue" while
omitting that the remote is private.

Caught by checking `git rev-list --count origin/main..main` rather than by any gate. Corrected in
`ab67e69`.

**What this costs the loop, stated plainly:** cheap agents are fine on mechanical, checkable edits
and are *not* safe on any sentence that makes a claim about the world. The cheap pass must be
followed by a verification pass that re-derives every factual assertion from a command, and the
verification is not itself cheap. Do not read "9 locations fixed, gates green" as "correct" —
both gate scripts passed on the false version.

**Third instance, and the one that would have entered the record as a false result (batch classify,
same day).** A cheap agent was asked to classify five tickets and report verbatim. It reported
**MOS-1903 → `act:e086e5`, compiled**. The file it read,
`docs/history/evidence/2026-09-09-batch/MOS-1903/classify-result.json`, was **not valid JSON**: it
held two concatenated documents, because the agent ran the batch twice and both writers truncated
and wrote the same path. It read the first fragment, missed that the file was malformed — despite
an explicit instruction to report unparseable files rather than guess — and the second, complete
verdict in the same file said **`abstain:ambiguous`**, the opposite outcome. Preserved as
`classify-result.CORRUPT-two-documents.json` and re-run cleanly.

Note what would have happened without verification: a *compiled* ticket entered the coverage map
that had actually abstained. Every downstream count — conversion rate, catalogue coverage, cost per
compiled ticket — would have been wrong in the flattering direction.

**Second instance, milder, same family (B12, later the same day).** The code was right and the
suite was genuinely green, but the report said *"Total Tests: 597 passed"* where the suite is
**3079**, and it did not mention that `runDir` needed to be absolute for its own fallback to be
safe (it is, at `drive.ts:1166` — but the agent did not check, the reviewer did). The pattern to
expect is not "cheap agents write broken code". It is **cheap agents write correct code and
imprecise claims about it**, and only the claims are cheap to get wrong. Verify the numbers, not
just the diff.

## B9 — a guard was deleted on a misreading, and the disproof was committed in this repo · **Shri to review**

Found 2026-09-09 while fixing B3, and it is the root cause of B3 rather than a separate bug.

Commit `be0ee21` ("Let the substrate answer a slot the ticket cannot state", 2026-08-14) justified
itself with: *"`validateAnswer` then refused for `missing-required-param`, so a correct
classification became an abstention."* **The artifact it was reasoning about proves otherwise.**
`eval/jira-tiers/tickets/results/DMSMVR-4996.json` — committed, and still in the tree — records:

```json
{ "status": "accepted",
  "prediction": { "abstained": true, "abstainKey": "abstain:too-vague",
                  "abstentionCode": "too-vague", "reason": "too-vague: Would be pattern:generic-…" } }
```

A `validateAnswer` refusal cannot produce that shape: it yields `status: "escalate"` with
`abstentionCode: 'refused'` and `abstainKey: null`. So DMSMVR-4996 was **the model abstaining on its
own** under prompt rule 3 — the code guard never fired, because the model never named the key.

`be0ee21` then, on that false premise, did two things: removed the code guard that had never fired,
**and** relaxed the prompt rule that had actually produced the honest abstention. After it, neither
guard stood. That is exactly MOS-1907, two and a half weeks later.

The same false claim was copied into three more places and is still there:
`packages/inference/src/catalogue.ts:124` (pre-fix), `docs/history/generations/GENERATION-3.md:94`,
and the test comment at `packages/inference/test/validate.test.ts:181-191`.

**A second half of that premise is also false.** `be0ee21` assumed a later step fills `count` from
the page. `resolveParams` (`packages/runner/src/resolve.ts:406-467`) is called from exactly one
place, `packages/runner/src/run.ts:937` — i.e. `wcag run`. The live chain is classify → compiled
spec → drive, and `wcag compile` resolves nothing (`commands.ts:141` says so in its own usage text).
**On the path the bot actually runs, there is no step 2 to ask.**

**What needs your review, not an agent's.** Fixing B3 required inverting three tests that encoded
this misdiagnosis as intended behaviour — `validate.test.ts`'s *"accepts the DMSMVR-4996 shape"*,
`catalogue.test.ts`'s *"never asks the model for a probed slot"*, and `prompt.test.ts`'s *"exempts
it from the abstain rule"*. Those were recorded decisions of this repo and they were changed on the
strength of the artifact above. That is flagged deliberately rather than buried: if you disagree
with the reading, the fix in `a5f83ae` is what should change.

This also deserves a `docs/traps.md` entry in the style of the ones above it — *a commit whose own
evidence disproved its premise, and the cost arrived 17 days later.*

---

## B10 — CLOSED, but read what it does and does not close · branch `feat/functionality-plane`

Built 2026-09-09, commits `7544c9d` + `e059e77`. `packages/cli/src/functionality.ts` (new), wired
into `ClaudeWorktreeFixer.apply()` in `drive.ts` right after hygiene, on the committed round, against
`git`-observed changed paths rather than the seat's own `written[]` claim. The constructor argument
is **required — no `?`, no default** — so the plane cannot be silently skipped, and there are three
outcomes with deliberately **no `passed`**: `no-regression`, `regressed`, `not-verified`.

**Attribution, which was the hard half.** A delta against `baselineRef`, bought lazily: fix arm green
→ `no-regression` (baseline never run). Fix arm red → re-run the same tree; green on the re-run means
the suite disagrees with itself → `not-verified`. Red twice → measure the baseline; baseline green →
`regressed`; baseline also red → `not-verified`. Every path where flake is possible resolves to an
escalation and **never to blame**, which is what `CLAUDE.md`'s e2e rule actually protects. The e2e
ban is enforced mechanically — a command naming `playwright`, `cypress`, `test:chrome|firefox|webkit`
and similar is refused — not by a comment, and a test asserts the real sv-mosaic command matches no
marker so the refusal cannot silently disable the plane forever.

**What it does NOT close, stated because I nearly recorded otherwise.** It does **not** catch a
weakened assertion. Run it over the MOS-1907 round and the suite is green on both arms — correctly,
because the suite really is no worse; the *assertion* is. What it closes is the other half: that
nothing re-ran the suite at all. It closes sv-mosaic#998's unused-variable defect outright, because
that fails the host's own `linter.test.ts` inside the same command. **B11's class of defect —
plausible code no gate examines — remains open**, and a seat weakening a test to reach green is
still unguarded.

**Two things left for you.** (1) A red suite currently *stops* the run rather than giving the seat a
repair round; routing it through the verify verdict was considered and rejected because
`#stepVerify`'s monotonic-progress rule compares against the baseline oracle's failure count, so
whether a regression earned a repair round would depend on an unrelated number. Making the seat
self-repair a broken host suite needs a state-machine edge that does not exist. (2) The baseline
arm's `pnpm install --frozen-lockfile` has never run against real sv-mosaic — only against a scripted
runner — and `HOST_SUITE_TIMEOUT_MS = 900_000` is a picked bound, not a measurement; nobody has ever
timed that suite.

*Numbers: 47/47 tasks, 3104 tests, build 20/20, typecheck 40/40, repo-shape exit 0. The brief's
"3079" was wrong — measured base `2ca10bd` is **3070**; 3079 was the count on B3's branch, which adds
its own tests. Reconciled, not mysterious.*

## B11 — the seat introduced an off-by-one that every gate is blind to · **Shri**

MOS-1907's fix passed the oracle (`baseline FAIL → fix PASS`, 125 cells) and contains a real bug.

The seat replaced four `[aria-label='X'] div` Playwright locators with a computed one
(`packages/e2e/pages/Components/DataView/DataViewPage.ts:158-159`, both lines added by the seat —
confirmed in the diff):

```
+ const position = await this.getPositionOfColumn(columnLabels[dataName], true);
+ const locator = ...`tr > td:nth-child(${position + 1}) [data-testid="…"]`
```

`getPositionOfColumn(col, true)` already returns a **1-based nth-child** value — `columns.indexOf(column) + 3`,
where its own comment explains the `+3` covers the drag column, the checkbox column, and the 0-based
`indexOf`. The `+ 1` increments it a second time. Worked through: `Title` resolves to 5, and `+1`
selects `Categories`. Both existing call sites use the helper unadjusted.

Invisible to all three gates: the oracle loads a Storybook story and never runs Playwright; diff
hygiene checks paths, not semantics; and `packages/e2e` has its own `test:chrome|firefox|webkit`
scripts that no plane invokes (B10).

**This is the sv-mosaic#998 shape repeating on a different ticket**: a green oracle, and defects
alive in the parts of the diff nothing looked at. It is the strongest single argument in this file
that the oracle is not a merge bar.

## B15 — the classifier is non-deterministic, and nothing measures it · **Shri — read this first**

Found 2026-09-09. **Same ticket, same prompt, same model (`claude-sonnet-5`), same day, three runs,
two different answers:**

| Run | Verdict | Cost |
|---|---|---:|
| 1 | `act:e086e5`, `abstained: false` | $0.2112828 |
| 2 | **`abstain:ambiguous`** | $0.2077338 |
| 3 | `act:e086e5`, `abstained: false` | $0.1965188 |

Ticket MOS-1903 ("Toggle: add `role="switch"`, fix label association, forward checked/id props").
Runs 1 and 2 are preserved together in
`docs/history/evidence/2026-09-09-batch/MOS-1903/classify-result.CORRUPT-two-documents.json`; run 3
is the clean re-run beside it.

**Whether this ticket is worked or abstained is decided by chance.** Not by the catalogue, not by the
ticket prose, not by a rule anyone wrote.

**Why this outranks everything else in this file.** The repo's stated measurement method is
run-vs-run comparison — `CLAUDE.md` says *"Compare run-vs-run, never run-vs-recorded"* — and RAG was
refused partly because *"similarity search also makes the eval non-reproducible."* Reproducibility was
protected at the retrieval layer and left unmeasured at the layer that actually decides the answer.
Consequences, all of them live:

- Every coverage and conversion figure has an unquantified error bar, **including the ones recorded
  in this file and in today's session report.** "1 of 6 compiled" may be a draw from a distribution.
- `eval/phase2`'s 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED and `eval/phase5`'s 7/3/0 are *single draws*
  presented as instrument readings. If classification varies, a moved number may be noise, and the
  standing rule that "a moved number is a finding" cannot distinguish the two.
- A ticket's abstention is currently treated as terminal for that run ("re-running an unchanged
  ticket buys the same abstention", `plans/2026-08-15-batch-two-headless.md` §2). **That premise is
  false**, and it is load-bearing for how the backlog is triaged.

**How it was found, which is worth recording.** A cheap agent ran a batch twice by mistake; both
processes wrote the same output path, so one file preserved two verdicts side by side. The bug
produced the day's most valuable evidence. Nothing in the pipeline would have surfaced this, because
nothing runs a ticket twice.

### Measured, 2026-09-09 — 13 runs, and the instability is ticket-shaped

Evidence: `docs/history/evidence/2026-09-09-determinism/`.

**MOS-1903 — 8 runs, THREE different verdicts:**

| Verdict | Count | Routes to |
|---|---:|---|
| `act:e086e5`, `abstained: false` | **3 / 8** | the fix seat — work happens |
| `abstain:ambiguous` | **3 / 8** | a human, "two keys apply" |
| `abstain:no-key` | **2 / 8** | *this repo* — "the catalogue is missing something" |

**MOS-1918 — 5 runs, one verdict:** `abstain:no-key`, 5/5. Stable.

Three things follow, and the control is what makes them sayable:

1. **Instability is not universal — it is a property of the ticket.** MOS-1918 states one property
   that is cleanly outside the catalogue, and the classifier agrees with itself every time. So this
   is not "LLMs are random" and cannot be dismissed as such.
2. **The unstable ticket is a multi-property ticket.** MOS-1903 bundles three changes (`role="switch"`,
   label association, forwarding `checked`/`id`). **B15 and B4 are the same underlying problem seen
   from two sides:** a ticket carrying several properties has no single right answer in a
   one-key-per-ticket design, so the model picks differently each time, and when it does pick, it
   records nothing about what it dropped. Fixing B4 may well shrink B15.
3. **The variance changes who gets asked, not just whether work happens.** `no-key` is a claim about
   *this repo's* catalogue; `ambiguous` is a request to *a human* to disambiguate; a compiled key
   sends the ticket to *the fix seat*. The same ticket, unchanged, routed to all three owners across
   eight runs. Per B2, abstention codes are supposed to be a triage signal — on this ticket the
   signal is noise.

Cost also varied roughly 2x across identical inputs ($0.1356 to $0.2781), so per-ticket cost figures
carry the same unmeasured spread.

**The 37.5% compile rate on MOS-1903 is the number that should worry a reader most**: a single run
of this ticket reports a definite outcome, and that outcome is right about a third of the time.

**What it cannot be fixed with.** Not a retry budget — retrying until an answer appears converts an
honest abstention into compliance, which this repo already refuses by name. The options are
measuring the variance and publishing it as an error bar, reducing it (temperature/seed control, if
the provider exposes them), or making the pipeline sample deliberately (best-of-N with the
disagreement recorded). **All three are decisions, and picking one is yours.**

## B14 — `VERIFIER_VERSION` cannot see a gate's behaviour change · *agent, queued*

Already listed as safety work in `docs/roadmap.md` §Next; re-verified in code 2026-09-09 so the
queue carries it with evidence rather than a pointer.

`VERIFIER_VERSION` is `sha256(VERIFIER_COMPOSITION)` (`packages/a11y-verify/src/standard-gates.ts:55-72`),
and `VERIFIER_COMPOSITION` is exactly three things: the gate id list, the `kind → gate` map, and the
`pipelineOnly: ['G5']` marker. **Editing the logic inside a gate changes what the oracle decides and
moves the version not at all.**

That is a hole in the repo's central determinism claim, and the file's own comment says why the
version exists: it *"was frozen at `'0.0.1'` across 122 commits and 60+ gate fixes, which made
re-measurement illegible."* The derivation was fixed so that the version tracks the oracle — but it
tracks only the oracle's *shape*, so the same illegibility returns for any in-place gate change,
which is the most common kind.

Consequence for every number this project argues about: two runs can report an identical
`VERIFIER_VERSION` and be graded by different oracles. Run-vs-run comparison — the repo's stated
method — silently stops being valid.

**Why an agent can take this, unlike B1/B4:** it changes no policy about what the bot may claim. It
makes a version string honest. The engineering question is what to hash so that behaviour is
covered — the built gate sources are the obvious candidate, since a runtime hash cannot read `src/`.
Whoever takes it must confirm the chosen input is available at runtime from `dist/`, and must expect
the version string to change, which is a legitimate one-time move, not a regression.

## B17 — a key that can reach FAIL but never PASS · **Shri**

From the MOS-1905 run, 2026-09-09. `pattern:dialog-focus-management` compiles a triad whose three
assertions need **mutually exclusive substrate states** on a modal:

- `focus-returns-to-invoker` clicks the invoker (`behavior.ts:311`), so it needs the dialog **closed**.
- `trap` and `esc` abstain unless it is **open**.
- G6 resets to post-setup before each assertion, so they cannot share a state.
- On a MUI modal the backdrop covers the invoker — Playwright reports
  `<div data-testid="mos:Drawer:backdrop"> … subtree intercepts pointer events`.

**So on any MUI-shaped modal this key can reach FAIL and can never reach PASS.** A gate that cannot
return its passing verdict is the mirror of "a check that cannot fail", and this repo has only ever
hunted the latter.

Measured on the baseline: `trap` **PASSED** — MUI's `FocusTrap` already contains focus; a 25-press
Tab walk never left the panel. That third was never broken and the ticket never claimed it was. It
can only inflate what a reader thinks was verified. `restore` was **INCONCLUSIVE** (invoker click
timed out). Only `esc` — the ticket's actual property — FAILED.

## B18 — `oracle-exit: 4` says "the fix is wrong" when it means "the oracle cannot say" · **Shri**

The same run, and this is the sharpest inversion found so far.

`wcag drive` ended `ESCALATED` / `non-monotonic-progress`, exit 1, with `FIX-STILL-FAILS` and
identical oracle lines on both arms. The natural reading is "the seat failed". **The measured truth
is the opposite: the seat's diff is right and the oracle cannot register it.**

Verified independently: the `Playground` story renders `<Drawers drawers={state.drawers}>` and
**never passes `onClose`** (`Drawers.stories.tsx:93`). The ticket's whole fix is to call
`props.onClose?.()` on `escapeKeyDown` — which on this substrate is a no-op. **Implement MOS-1905
perfectly and the oracle moves by zero.**

Worse, the ceiling is not exit 4 but **exit 5**: rewiring the story would turn `esc` green, and
`restore` would still abstain, so `verdict.ts` step 4 blocks PASS. **Exit 0 is unreachable for this
ticket by construction.**

B4 is a key covering *less* than its ticket and failing **open**. This is the inverse — covering
*more* — and it fails **closed, in a shape that reads as a failed fix**. A ledger row recording
`FIX-STILL-FAILS` here would be false, and no field carries the correction.

## B19 — the fix seat can read the operator's own analysis · **Shri**

`scripts/fix-oracle.mjs:291` prints `spec: ${config.specPath}` to the seat, and that path lives
inside `docs/history/evidence/<run>/<TICKET>/` — the directory holding the operator's measurements
and reasoning.

On MOS-1905 the seat's own report **cited `param-resolution.md` by name**, called it "this
worktree's", and quoted the operator's conclusion back. Its **diff** is uncontaminated — the change
is derivable from the ticket alone — but its **abstention rationale is not.**

That matters because an abstention is supposed to be the seat's independent judgment routed to a
human. If the seat can read the human's prior analysis, an abstention that agrees with it is not
evidence of anything. The fix-brief architecture assumes a packet; the filesystem is not one.

## B20 — a catalogue key the documented CLI cannot compile · *agent-fixable, unqueued*

`pattern:dialog-focus-management` sets `targetParam: 'within'`, so the spec's target is the dialog.
`withReadinessSetup` (`assertion-spec/src/index.ts:80-90`) then emits `waitFor <target>` — an element
the key itself defines as **absent until clicked**. Result, from the documented command:
`INCONCLUSIVE (substrate) — locator.waitFor: Timeout 30000ms exceeded`.

Only `wcag compile --input` with a hand-written `substrate.setup` produces a loadable spec. So a
shipped key is uncompilable by the shipped path, and the failure surfaces as an oracle abstention
rather than as a compile error — pointing the reader at the page instead of at the compiler.

## B21 — readiness waits for the panel, not for its contents · *agent-fixable, unqueued*

Measured on the drawer: at `waitFor(visible)` the panel had `childCount: 0` (class `opening`); after
the `open` class it had **100**. `trap` read `could-not-enter` and returned inconclusive purely as a
harness artifact.

Generic to any animated overlay, and the setup vocabulary has **no "wait for content" verb** — so
there is currently no way to express the wait that would fix it.

## B16 — five green branches and no merge path · **Shri**

Accumulated over 2026-09-09. Everything fixed today sits on its own local branch, none pushed:

| Branch | Commits | What it holds |
|---|---|---|
| `main` | `2ca10bd` | the scm-adapter probe fix (committed directly) |
| `fix/stale-no-remote-claims` | `d270f5c`, `ab67e69` | nine stale "no remote" claims, plus the correction of the first commit's own overclaim |
| `fix/classify-required-params` | `a5f83ae` | B3 — and it **inverts three recorded tests** (see B9) |
| `fix/specid-and-rundir` | `d0dfbc1`, `2591c59` | B12 |
| `feat/functionality-plane` | `7544c9d`, `e059e77` | B10 — a new verification plane |

All are gate-green in isolation. **None has been merged, and green gates are explicitly not a merge
bar here:** `CLAUDE.md` requires adversarial refutation before merge, and records that on 2026-08-15
*six of six* branches under refutation came back with real defects, every one having reported green
gates. So I have deliberately merged nothing.

Two facts make this more than bookkeeping:

- **They are not independent.** `feat/functionality-plane` branched from `main` at `2ca10bd`, so it
  does not contain B3's classify fix, and `fix/classify-required-params` does not contain the new
  plane. Each was verified against a tree that no longer describes where the repo is going. The
  refutation bar applies to the *merged* result, which nothing has yet built.
- **One carries a decision, not just code.** B3's branch inverts three tests that encoded a
  2026-08-14 decision. Merging it ratifies that reading of the evidence; leaving it unmerged leaves
  the B3 defect live. Neither is a neutral default.

Under the cursor suspension the refuter must be a **different Claude model** with a fresh
packet-only context, and every verdict labelled `intra-family` — a weaker bar than the cross-family
one, and the label is not optional.

## B13 — a latent deny-path landmine, not yet hit · **Shri**

`DEFAULT_DENIED_WRITE_PATHS` includes `packages/*/src/**`, which — since sv-mosaic's `5a5bad07`
monorepo migration — matches **every fixable file in the target repo**, and deny always wins
(`scope.ts:126-141`). It did not fire on MOS-1907 only because `drive` briefs through
`renderFixBrief` (`fix-brief.ts:294`), which never prints the boundary, and `checkScope` is called
only from the codemod path. The contradictory text lives in `renderFixPrompt`
(`prompt.ts:306-315`) under a heading claiming an enforcement that `schema.ts:401-403` says does not
exist. Verified by the run agent with picomatch rather than assumed.

---

## In flight

*(nothing running. B14 and B20/B21 are agent-fixable and unstarted; everything else needs a decision.)*

---

## Closed — 2026-09-09

Two branches, both local, neither pushed. Full evidence in
`docs/history/sessions/2026-09-09-ticket-supply-bottlenecks.md`.

- **B3 — `classify` accepted a key Gate 0 cannot compile.** Branch `fix/classify-required-params`,
  commit `a5f83ae`. `requiredParams` now asks Gate 0's own template instead of a hand-kept second
  list, and the refusal converts to an honest `abstain:too-vague` naming every missing slot at once
  — routed to the reporter, who is the only person who can supply the number. 47/47 tasks, 3079
  tests, 0 failures. Root cause is **B9**, and three tests that encoded the old misreading were
  inverted — read B9 before treating this as settled.
- **B12 — two mechanical drive defects.** Branch `fix/specid-and-rundir`, commits `d0dfbc1` +
  `2591c59`. `wcag compile` now prints `result.spec.specId` — the spec it actually wrote — so the
  tamper-evidence handle stops disagreeing with its own artifact; verified by comparing printed
  against written (`a3e3892c…` both sides). `FilesystemEvidenceWriter` takes the operator's
  `runDir` and falls back to the old hardcoded `batch-two` path when it is unset, so one run's
  evidence stays in one directory and a same-day rerun no longer overwrites silently. `runDir` is
  resolved to an absolute path at `drive.ts:1166` before it is joined — checked, because a relative
  one would have written evidence relative to cwd. 47/47 tasks.
- **B6 — nine places claimed this repo has no git remote.** Branch `fix/stale-no-remote-claims`,
  commits `d270f5c` + `ab67e69`. The first commit overclaimed that the project is "backed up at
  origin"; the second corrected it with the measurement. See **B8** for what that cost, and **B7**
  for the risk that is still open underneath it.
