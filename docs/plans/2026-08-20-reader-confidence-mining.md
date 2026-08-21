# Getting to full confidence on NVDA and JAWS — what is missing, and how to mine it

**Status:** proposal for adjudication · **Date:** 2026-08-20 · sequencing is Shri's call (§7)

**The question this answers.** What do we actually need before the verifier can say "NVDA would say
this" or "JAWS would say this" and be right every time — and how do we get it out of the two
readers' own artifacts?

**The short answer, stated first because it changes the plan.** Reading more source cannot get us
there. Two of the five things a prediction needs are not in any file JAWS ships, and one of them is
not in any file NVDA ships either. Those parts are only settled by *observing a reader*. So the
plan has to have an observation channel — and the finding of this session is that **three
observation channels are already free, already public, and reachable from this Mac today.** The
largest one holds **12,432 verbatim reader utterances**, and nobody in this project had looked at it.
It is now harvested and committed — see §4's M0.

---

## 1. What a confident prediction is made of

Any single prediction — "focus this element, NVDA says `Save  button`" — is five separate claims
stacked. A prediction is only as good as its weakest one.

| # | The claim | Example of getting it wrong |
|---|---|---|
| **W** — words | which exact string the reader has for this role/state | `pop up button` vs `pop-up button` |
| **O** — order | the sequence those strings are assembled in | `Link  W3C website` vs `W3C website  Link` |
| **S** — separation | what joins two units, and where one utterance ends | NVDA uses a double space; JAWS's separator is unknown |
| **G** — gating | whether the reader speaks it at all at the shipped profile | JAWS is silent about `aria-describedby` at the shipped Medium verbosity |
| **B** — bridge | how the web role token becomes the platform role the reader sees | `role="menuitemradio"` → `IA2_ROLE_RADIO_MENU_ITEM` → `radio menu item` |

Here is where each one stands after the two re-reads on 2026-08-20
([NVDA](../research/nvda-source-recheck-2026-08-20.md),
[JAWS](../research/jaws-artifacts-recheck-2026-08-20.md)):

| | W words | O order | S separation | G gating | B bridge |
|---|---|---|---|---|---|
| **NVDA** | settled, machine-checked | **in source, not yet extracted** | in source, not yet extracted | settled, machine-checked | **not pinned** |
| **JAWS** | settled, machine-checked | **not in any shipped file** | **not in any shipped file** | settled, machine-checked | **not pinned** |
| **VoiceOver** | read from loctables, never re-read | **inside a compiled binary** | unknown | factory defaults decoded | different substrate, unpinned |

Read the bold cells and the whole strategy falls out.

- **NVDA's O and S are in Python we already have on disk.** They are in
  `source/speech/speech.py` and `nvdaHelper/vbufBase/storage.cpp`. Today
  [`src/utterance.ts`](../../packages/at-vocab/src/utterance.ts) *re-implements* them by hand —
  585 lines of somebody's reading of that code. The measured error rate for exactly that activity
  in this repo is about **one defect per two tables**. So this is not a gap in what we can know;
  it is a gap in how we came to know it. Extraction fixes it.
- **JAWS's O and S are engine-side.** They live in `FsDomSrv.dll` and `jfw.exe`, not in the `.jss`
  scripts or the `.jcf` config. The JAWS re-read says so in its own words: *"Nothing here says
  which side of the text a role word lands on."* No number of further readings changes that.
  **Only watching JAWS speak settles it.**
- **B is unpinned for both**, which is why every role-token claim still abstains. It is the
  cheapest item on this whole list and it is nearly done.

**So "100% confidence" is not a thing to buy.** What is buyable, and what this plan targets, is a
checkable definition:

> Every phrase the verifier is allowed to assert is (a) derived from the reader's own shipped
> source or artifacts, **and** (b) confirmed by at least one independent recorded utterance at a
> pinned reader version, **and** (c) has zero unresolved source-vs-recording conflicts.

That is a condition a test can enforce. "We are confident" is not.

---

## 2. The finding: three observation channels are already free

This project has recorded **zero** live NVDA utterances and **zero** live JAWS utterances
([data-gaps](../research/screen-reader-data-gaps.md)). That number is wrong, and it has been wrong
for as long as the package has existed. Not because captures were made, but because other people
made them and published them.

### 2.1 Channel A — the ARIA-AT recorded-output corpus · **free, today, no AT, no Windows, no licence**

`aria-at.w3.org` runs a **public GraphQL API with no authentication**. Its published test reports
carry a field the schema describes as *"the tester will capture the output of the AT, and that
output will be used as the basis for the assertions."* That field is the verbatim utterance.

**Harvested and committed on 2026-08-20** — M0 below is done, and these are the
snapshot's own numbers, not the probe's:

| | |
|---|---|
| Finalized reports | **252** |
| Unique recorded rows | **12,432** |
| Total observations (identical rows counted separately) | **13,671** |
| Machine-captured rows | **3,784** |
| Distinct APG test plans covered | **27** |
| Endpoint | `POST https://aria-at.w3.org/api/graphql`, no auth |

Split by reader and browser:

| Reader | Browser | Recorded rows |
|---|---|---|
| JAWS | Chrome | **4,573** |
| NVDA | Chrome | **3,509** |
| VoiceOver for macOS | Safari | **3,440** |
| JAWS | Firefox | 367 |
| NVDA | Firefox | 290 |
| VoiceOver for macOS | Chrome | 253 |

**The first probe undercounted by 43%, and the reason is worth keeping.** It read
each report's single primary result set. A finalized report actually holds one
run *per tester*, and every one of those testers recorded their own utterance.
Reading at run granularity is both more data and better data: two testers
recording the same output is an agreement signal that the collapsed view throws
away. `n` on each row is that count.

Every row carries the reader version, the browser, the APG pattern, the test title and the exact
key command. Two real rows, pulled this session:

```
NVDA 2025.2, Chrome, "Navigate forwards into a grid", command: t (browse mode on)
 → " Transactions January 1 through January 6\n table\n clickable\n with 7 rows and 5 columns\n row 1\n column 1\n Date"

JAWS 2025.2508.120, Chrome, link test, two different commands
 → "W3C website  \x1d Link \x1e  \n\nTo activate press Enter."
 → " \x1d Link \x1e W3C website\n"
```

Look at what those two JAWS rows do. **They settle the JAWS ordering question that no shipped file
can answer** — and they settle it as *two* answers, one per command: reading the line puts the name
first, quick-navigating to it puts the role first. A model that assumed one order would have been
half wrong, and reading `jfw.exe` forever would never have shown it.

They also **independently confirm a source-derived claim**: `To activate press Enter.` is exactly
the string the JAWS re-read derived from `TutorialHelp.jss`'s dispatch, including the full stop.
That is a source claim and an observation agreeing — which is precisely the two-channel evidence
§1's definition asks for.

Two further points that raise this channel's value:

- **66–74% of the rows are multi-line**, and the line breaks are the reader's own unit boundaries.
  That is direct evidence for **S**, the separation claim, which is otherwise blank for JAWS.
- **The recent JAWS rows are machine-captured, not typed.** The `\x1d … \x1e` delimiters are the
  automation harness's control-type markers. So the newest and most relevant rows are the highest
  fidelity ones, not the lowest.

**What this channel cannot do**, and it must be written into the data model, not just noted here:

1. Older rows are **human transcriptions**. A tester typed what they heard. Treat a lone old row as
   weaker than a machine-captured one.
2. **Version skew.** The bulk sits on JAWS 2021.2111.13 (1,364) and NVDA 2020.4 (1,356) — neither is
   our pin. The usable-at-our-pin subset is smaller: JAWS 2025.2508.120 has 752, NVDA 2025.2 has 220.
   Still not zero, which is what we have now.
3. **Their profile, not ours.** ARIA-AT specifies its own reader settings. Any row used as evidence
   must carry that profile string, exactly as `PROFILE` already does for predictions.
4. **It is a sample.** A recording can **refute** a table outright. It can **confirm** only the
   shapes it covers — 27 APG patterns, not arbitrary markup. Absence of a row is never evidence of
   silence.

**Firewall check, because it is the obvious objection.** CLAUDE.md rule 3 says verification never
learns. This corpus is not this bot's experience — it is external, pinned, third-party reference
material, the same category as `aria-at-data` and `at-vocab` themselves. Importing it into
verification does not breach the firewall. Importing *our own* past run outputs would, and this
plan proposes nothing of the kind.

### 2.2 Channel B — NVDA's own system tests · **free, today, read-only, on this Mac**

The NVDA checkout at `~/at-sources/nvda` (pinned commit `4c2ce75b`) contains
`tests/system/robot/chromeTests.py`: 3,235 lines of *NV Access's own* end-to-end assertions. Each
one is an HTML fixture, a key command, and the exact speech string NVDA must produce. They run in
NVDA's CI on real NVDA plus real Chrome on `windows-2025` runners, and the build fails when NVDA
stops producing them.

Measured this session by parsing the file with Python's `ast`:

| | |
|---|---|
| `prepareChrome` calls with a literal HTML fixture | **38** |
| Speech assertion calls | **208** |
| Assertions whose expected string is a plain literal | **127** |

The remaining 81 build their expected string with `SPEECH_SEP.join([...])`, which is also
mechanically extractable — and `SPEECH_SEP = "  "` is itself the answer to **S** for NVDA, stated
by the vendor in their own test file.

This is the highest-authority NVDA oracle obtainable without a Windows machine. It is not a model
of NVDA and it is not one person's reading of NVDA. It is NVDA's maintainers asserting what NVDA
says, and testing it.

### 2.3 Channel C — `FreedomScientific/standards-support` · free, today

There is no public JAWS source repository — checked; `FreedomScientific/VFO-standard-scripts` does
not exist. But the Freedom Scientific GitHub org publishes
[`standards-support`](https://github.com/FreedomScientific/standards-support): vendor-authored
documentation of JAWS's ARIA/HTML/CSS support, with **427 open issues**. Those issues are the
public JAWS web-standards bug tracker. They contain user-quoted verbatim JAWS output and vendor
replies stating intended behaviour.

Value and limit, stated honestly: this is a source of **vendor claims and public bug reports**, not
of controlled recordings. It belongs in the model as its own weak provenance tag, useful mainly for
deciding *which* JAWS questions are worth spending a capture on.

---

## 3. What is still worth mining out of the source itself

Channels A–C are observation. The static mining is not finished either, and three items are
clearly worth doing.

### 3.1 NVDA: extend the extractor from tables to control flow

[`scripts/extract-nvda-source.py`](../../packages/at-vocab/scripts/extract-nvda-source.py) already
parses NVDA's `role.py`, `state.py`, `aria.py`, `processAndLabelStates.py` and `configSpec.py` into
a checked-in snapshot that the test suite diffs on every `pnpm test`. That is the right shape. It
just stops at tables.

The next layer is `speech.py`'s `getPropertiesSpeech` — the canonical property order, currently
transcribed by hand into `NVDA_STATE_ORDER` and `utterance.ts`. It is a linear sequence of appends
in a single function, which `ast` can walk. Same for the buffer constants in `gecko_ia2.cpp` and
the line-segmentation rules in `storage.cpp` (`maxLineLength = 100`, the block-role set,
`EMPTY_TEXT_NODE`).

**Why this matters more than it looks.** After this, NVDA's **O** and **S** stop being a
re-derivation with a measured one-defect-per-two-tables error rate, and become a diff that fails
the build. That is the same move that found 8 defects in the tables — applied to the layer that has
never had it.

### 3.2 JAWS: parse the shipped scripts properly, instead of spot-reading them

JAWS ships its `.jss` and `.jsm` script sources as plain text inside `JAWSBase.msi`. The re-read
quoted individual lines from them — `IA2Browser.jss:739`, `TutorialHelp.jss`'s check-box branch,
`common.jsm:2607` — and found real behaviour each time, including a defect the flat table could not
express (the tutor hint depends on cursor mode, not on the control).

Spot-reading found those. A **parser plus a call graph** over `SayMessage`, `SayControlType` and
`SayObjectTypeAndText` would find the rest, and would recover the script-layer ordering as data.

Its ceiling must be stated up front: the script layer is not the whole utterance. `advisory.ts`
already records the suspicion that `SayObjectTypeAndText` assembles engine-side. So this closes the
script-layer part of JAWS's **O** and leaves the engine-side part for Channel A.

### 3.3 Pin Chromium and close **B** — the cheapest item on the board

The mapping was already read on 2026-08-20 and agreed with every entry checked. It is recorded as
pending only because it was read from `main`, and an unpinned moving branch is not a citable
artifact under constraint C8. Fetch that one file at a released Chrome tag, extend the extractor,
pin the version next to `PIN_BROWSER_SEMANTICS`.

That single change flips **every role-token claim for both NVDA and JAWS** out of abstention and
into accusation range. It is the highest ratio of unlock to effort anywhere in this document.

---

## 4. The plan

Ordered so the free, high-yield, no-decision-needed work comes first, and every phase that costs
money or a machine comes after the evidence that justifies it.

| Phase | What | Cost | Needs a decision? |
|---|---|---|---|
| ~~**M0**~~ | ~~Harvest the ARIA-AT corpus, pinned, with an extractor and a snapshot~~ **LANDED 2026-08-20** | — | done |
| ~~**M1**~~ | ~~Differential: the model versus the recorded utterances~~ **LANDED 2026-08-20** — 251 claims checked, 3 defects, [report](../research/m1-model-vs-recordings-2026-08-20.md) | — | done |
| **M2** | Extract NVDA's own 38 fixtures + 208 assertions as a second oracle | ~1 day | no |
| **M3** | Extend the NVDA extractor to order and segmentation | 1–2 days | no |
| **M4** | Pin Chromium, close **B** | ~half a day | trivial — pick a Chrome version |
| **M5** | Parse the shipped JAWS scripts into a dispatch graph | 2–3 days | no |
| **M6** | Capture our own fixtures against real NVDA on a Windows CI runner | 2–3 days | **yes** — amends ADR 0004 |
| **M7** | A bounded JAWS capture campaign | 3–5 days | **yes** — see §5 |

### M0 — harvest the corpus · **LANDED 2026-08-20**

[`scripts/extract-aria-at-recordings.mjs`](../../packages/at-vocab/scripts/extract-aria-at-recordings.mjs)
queries the public endpoint and writes `src/data/aria-at-recordings.snapshot.json` (5.6 MB in the
tree, ~100 KB in git). Each row keeps reader, reader version, browser, browser version, APG pattern,
test title, command, verbatim output, an observation count, and whether it was machine-captured or
human-transcribed. Report-level provenance — tester conflicts and vendor review status — sits in a
separate `reports` block so it is answerable without duplicating it onto 12,000 rows.

Two provenance facts the harvest surfaced, both worth having:

- **23 of the 252 reports are vendor-APPROVED** — reviewed and signed off by NV Access, Freedom
  Scientific or Apple. That is the strongest evidence tier available without running the reader.
- **All 252 have zero tester conflicts.** Conflicts must be resolved before a report is finalized,
  so this is expected — but it is now recorded rather than assumed, and a future harvest that
  brings in a contested report will show it.

**No new provenance tag was added, and that is deliberate.** The original sketch called for an
`[AT-RECORDED]` tag on `Provenance`. That would have been wrong: `Provenance.tag` is one field, so
tagging a claim `AT-RECORDED` would make it *stop* being `SRC`. Source-derived and
observation-confirmed are independent axes, and the entire value of having two channels is being
able to see when they disagree. The corpus therefore lands as a **standalone snapshot with no
`Provenance` involvement at all**. Wiring the two together is M1's job, and it needs M1's numbers
first.

Fail-closed design, since this is the repo's ten-times-paid defect class:

- A row missing its AT version, browser version, command, output, or capture mode is **dropped at
  extraction**, never defaulted. Every drop is counted by reason in a `dropped` block — on this
  harvest all six counters are zero, which is itself a checkable claim rather than a silence.
- Human-transcribed and machine-captured are separate values with no third state. A null
  `initiatedByAutomation` is dropped rather than filed as the better of the two.
- Emptiness uses the same invisible-codepoint alphabet as
  `packages/job-report/src/schema.ts`, because `.trim()` alone lets eleven codepoints through here
  too. Control characters are **not** stripped from storage: the U+001D/U+001E pair delimits
  control types in JAWS automation captures and is load-bearing data.
- The extractor **refuses to emit** if any reader ends with zero rows, for the same reason
  `extract-nvda-source.py` refuses rather than writing `[]`.
- The snapshot is committed; the network fetch is never in the test path.

*Exit, met:* [`test/aria-at-recordings.test.ts`](../../packages/at-vocab/test/aria-at-recordings.test.ts)
— 14 tests, inside `pnpm test`, offline. It re-asserts every drop rule against the committed bytes
rather than trusting them to have held at harvest time, checks a row digest for tamper-evidence,
and pins that **nothing under `src/` imports the corpus yet**.

**Is the gate real?** Twelve mutations were run against it and **all twelve were caught**:

| Attack | Caught by |
|---|---|
| Rows emptied · rows truncated by half | non-empty, floor pins, perReader agreement (5 failures each) |
| One output blanked · one output silently edited | the invisible-codepoint check, the row digest |
| Commands removed · AT version emptied · `n` set to 0 | the per-row drop-rule assertions |
| Capture mode set to an unknown value | the two-valued capture assertion |
| A fourth reader added | the modelled-reader set |
| A report id cited that does not resolve | the provenance cross-check |
| A drop reason deleted from `dropped` | the named-reasons assertion |
| A `src/` module importing the corpus | the M0 no-consumer pin |

*Instruments:* `pnpm build` 19/19, `pnpm test` 43/43 (at-vocab 292), `pnpm typecheck` 35/35. The
four eval harnesses were not re-run, on the same reasoning the NVDA re-check used: nothing they
import changed, because nothing imports the corpus at all.

### M1 — the differential (free, no decision) · **this is the phase that produces the number**

For every corpus row whose shape the model can express, run `projectFocusUtterance` at the pinned
profile and compare against what was recorded. Classify each into one of five buckets:

| Bucket | Meaning | What happens |
|---|---|---|
| **agree** | model and recording match | the claim gets its second, independent channel |
| **disagree — words** | a `[SRC]` word contradicted by a recording | **stop the line.** Both cannot be right |
| **disagree — order** | words right, sequence wrong | correct `utterance.ts`; the recording wins on **O** |
| **not modelled** | the recording covers a shape we do not express | a coverage gap, sized and listed |
| **out of profile** | recorded at a version or setting we do not pin | excluded, and counted, never quietly dropped |

**Expect this to hurt, and treat that as the phase working.** The base rate is on record and it has
been right every time it was tested: the NVDA re-read found 8 defects, the JAWS re-read found 12,
and **all 20 were in the over-confident direction**. This is the first time the model meets an
independent channel rather than another reading of the same files. A disagreement found here costs
an edit. The same disagreement found in a PR costs a false FAIL on correct markup, filed against a
reader nobody here can run.

*Exit:* a committed `MODEL_VS_RECORDED` table with exact counts per bucket per reader, and a
session report. The disagreement count is a finding, not a test to relax.

### M2 — NVDA's vendor tests as a second oracle (free, no decision)

`ast`-extract the 38 fixtures and 208 assertions into a second corpus under tag
**`[NVDA-VENDOR-TEST]`**, resolving the `SPEECH_SEP.join([...])` forms. Run the same differential.

This is a stronger oracle than Channel A for NVDA — vendor-authored, CI-enforced, at our exact
pinned commit — and it is the natural regression suite for M3.

### M3 — extract NVDA's order and segmentation (free, no decision)

Extend `extract-nvda-source.py` to `getPropertiesSpeech`, `gecko_ia2.cpp` and `storage.cpp` per
§3.1. Gate it with M2's corpus: the extracted order must reproduce the vendor's own expected
strings. Two independent channels checking one claim, which is the whole design.

### M4 — close the Chromium bridge (free, trivial decision)

Per §3.3. Flip `RECHECK_CHROMIUM_BRIDGE_PENDING` to verified for a named Chrome release. Role-token
claims for both Windows readers become able to accuse.

### M5 — the JAWS script dispatch graph (free, no decision)

Per §3.2. Ships with an explicit statement of its ceiling: it closes the script layer and does not
touch engine-side assembly.

### M6 — capture real NVDA, at zero licence cost (needs an ADR amendment)

NVDA is free software, and **its entire capture harness is already in the checkout we have**:
`tests/system/libraries/SystemTestSpy/speechSpySynthDriver.py` is a synthesiser driver whose only
job is to record what NVDA would have said, and `ChromeLib` drives real Chrome beside it. NVDA's
own CI runs this on GitHub-hosted `windows-2025` runners — the workflow is in the checkout.

So: point that harness at *our* fixtures on a Windows runner and we get machine-captured NVDA
utterances for arbitrary markup, for the price of CI minutes.

This crosses [ADR 0004](../decisions/0004-platform-support.md), which declined native Windows. Note
what is and is not being proposed: **nothing in this repo runs on Windows.** A Windows runner
executes NVDA and writes a JSON snapshot; the snapshot is committed and everything here still runs
on macOS and Linux. That is a narrower ask than the one ADR 0004 declined, and it should be written
as an amendment naming exactly that boundary.

### M7 — a bounded JAWS capture campaign (needs Shri's decision)

The roadmap declined the JAWS licence at **$1,003/yr** for an evidence channel with zero recorded
observations. Two things have changed, and both belong in front of that decision again.

**First, the zero is gone.** Channel A has 2,792 recorded JAWS utterances on Chrome. The decision
is no longer "buy a channel that has produced nothing"; it is "extend a channel that has already
produced thousands of rows, into shapes real tickets use".

**Second, a year is not what is needed.** Freedom Scientific offers a **90-day full trial**, which
costs nothing and is long enough for a bounded calibration campaign — capture, snapshot, done. The
artifact that survives is the committed snapshot, not a running subscription.

**One thing to be clear about, because it would otherwise look like the cheap route.** JAWS also
runs in a 40-minute demo mode without a licence. **Its EULA excludes exactly this use** — the terms
state the 40-minute mode is not intended for extended product testing. So it is not a channel this
project should use, and it is named here only so nobody rediscovers it and assumes it is free.

Capture surface, if this goes ahead: JAWS's built-in speech history renders recent utterances as
text, so no undocumented vendor API is needed — which also removes the second half of B7's original
objection ("an undocumented vendor API that can vanish in a point release").

---

## 5. What the phases unlock, in gate terms

The three gates in [`consume.ts`](../../packages/at-vocab/src/consume.ts) decide whether a claim may
report a defect or must abstain. Here is where each reader lands.

| After | NVDA | JAWS | VoiceOver |
|---|---|---|---|
| today | states, landmarks, `aria-haspopup` may accuse | nothing may accuse | nothing may accuse |
| M1 | every accusing claim has a second, independent channel | disagreements become visible for the first time | ~1,707 rows arrive for the reader QE runs |
| M2+M3 | order and segmentation stop being hand-written | — | — |
| M4 | **role tokens may accuse** | **role tokens may accuse** | — |
| M5 | — | script-layer order becomes data | — |
| M6 | arbitrary markup capturable | — | — |
| M7 | — | engine-side order and separator settled | — |

**One design change this needs, and it is the important one.** Right now a claim that is
source-derived and re-read can accuse. After M1 there will be claims that are source-derived,
re-read, **and contradicted by a recording**. Those must fail closed to `inconclusive` and raise a
finding — never quietly keep the source answer because it has more citations. A source-vs-recording
conflict is a **stop-the-line incident** under standing rule 4, for the same reason a false pass is:
it means one of our two channels is lying and we do not yet know which.

---

## 6. What will still be unknown when all of this is done

Written now, so the finish line is not quietly moved later.

- **Coverage is a sample, not a proof.** After M1 we will know the model is right about the shapes
  the corpus covers. Arbitrary ticket markup is not covered. Only M6 changes that, and only for NVDA.
- **A recording proves speech, never silence.** No row for `contentinfo` does not mean JAWS was
  silent. The abstention claims stay source-derived.
- **VoiceOver's word order stays in a compiled binary.** Channel A gives 1,707 rows of evidence
  about it, which is a large improvement on none — but the mechanism stays unknown, so `ordering`
  stays gated. The AppleScript route in
  [`screen-reader-data-gaps.md`](../research/screen-reader-data-gaps.md) Tier 0 is still the cheapest
  item on the whole board and is unchanged by this plan.
- **The ledger denominator is still zero.** Nothing in here is evidence about the 90% number. Five
  verified sv-mosaic fixes are still built, unreviewed and un-QE'd, and that is still the
  measurement that decides everything else.
- **`@wcag-bot/at-vocab` still has no consumers in the verifier.** Every phase above raises the
  quality of a package nothing calls yet. Whether that is the right thing to spend the next week on,
  against the unreviewed fixes, is a sequencing call and it is Shri's.

---

## 7. The recommendation

**Do M0 and M1 first, together, before anything else in this document.**

They cost about a day and a half, need no purchase, no Windows machine and no decision. They
convert this project's single largest standing gap — *zero live recordings* — into thousands of
rows, for all three readers including the one QE runs. And they are the first honest test the model
has ever faced: everything before this was one reading checked against another reading of the same
files.

If M1 comes back clean, the model is stronger than its own base rate predicts and that is worth
knowing. If it comes back with twenty disagreements, that is twenty false FAILs that will not now
be filed against real markup.

Either way, it is the cheapest measurement available and it should happen before anyone spends a
dollar or boots a Windows box.
