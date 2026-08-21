# Screen-reader data gaps — the mining list

**Written 2026-08-16.** Companion to [`screen-reader-ground-truth.md`](./screen-reader-ground-truth.md),
which is the derivation this package was built from. That document says what we believe. **This one
says what we have not checked**, so it can be gone and got.

Everything here is about [`@wcag-bot/at-vocab`](../../packages/at-vocab/README.md). Nothing here is a
defect in the package — it abstains correctly on every one of these. They are the reasons it abstains.

## Where the package stands today

| | |
|---|---|
| Can it report a defect? | **Narrowly, since 2026-08-20.** NVDA state, landmark and `aria-haspopup` claims now pass all three gates. Everything keyed by a *role token*, and everything JAWS or VoiceOver, still weakens to `inconclusive` |
| Recorded utterances, NVDA | **3,799** — third-party, from the ARIA-AT corpus harvested 2026-08-20. Own captures: still zero |
| Recorded utterances, JAWS | **4,940** — same source. Own captures: still zero |
| Recorded utterances, VoiceOver | **3,693** from the same corpus, plus ~20 captured here on 2026-08-16 — the local twenty were taken on an `en_IN` machine, so every *word* from them is unusable |
| Consumers in the verifier | zero |
| Committed to git | **no** — `packages/at-vocab/` is still untracked |
| NVDA tables checked against NVDA's source | **yes, mechanically** — [`nvda-source-recheck-2026-08-20.md`](./nvda-source-recheck-2026-08-20.md). It found **8 defects**, every one over-confident |

**What changed on 2026-08-20, and what did not.** The three zeros above became four-figure numbers
because W3C's ARIA-AT project publishes what its testers and its automation recorded, and the
corpus was harvested into `packages/at-vocab/src/data/aria-at-recordings.snapshot.json`. Read that
as a change of *kind*: this package now holds observations, not only readings. Read it narrowly
too — these are **other people's recordings of APG patterns**, not our captures of ticket markup,
and none of them has yet been compared against a single table in this package. Until that
comparison runs, the corpus has refuted nothing and confirmed nothing. The plan for it is
[`2026-08-20-reader-confidence-mining.md`](../plans/2026-08-20-reader-confidence-mining.md).

**The base rate that should set expectations:** the one reader that was checked against reality
disagreed with the model on two counts (role position, and `pop up button` → `pop-up button`). That
reader had the *best* starting evidence of the three. Assume NVDA and JAWS hold errors of the same
kind.

---

## Tier 0 — free, on this Mac, today

Nothing is bought, nothing is installed. This is the whole tier that is unblocked.

| # | What is missing | How to get it | What it unlocks |
|---|---|---|---|
| 0.1 | **en-US VoiceOver words.** The 2026-08-16 capture ran on an `en_IN` machine, which speaks British strings — `Tick box`, `ticked`, `unticked`, `dialogue`. Proven three times over | VoiceOver Utility → Speech → Voices → set speech language to **US English**. One setting | Makes *every* word capture usable. Until this is done, no VoiceOver word can confirm or refute anything. **Do this first — it invalidates all other word mining** |
| 0.2 | **Safari/WebKit role words.** Some captures ran in Chromium-based browsers. VoiceOver reads Safari's AX tree, a different substrate (`PIN_VOICEOVER_SUBSTRATE`) | Open [`fixtures/voiceover-calibration.html`](../../packages/at-vocab/fixtures/voiceover-calibration.html) in **Safari**, walk it with VO, paste the caption panel verbatim | The WebKit-only words — `web dialog`, `banner`, `content information` — which are exactly the ones a Chromium capture cannot settle |
| 0.3 | **19 of the 27 fixture rows.** [`fixtures/RESULTS.md`](../../packages/at-vocab/fixtures/RESULTS.md) is still **blank**, though ~8 rows were answered on 2026-08-16 and recorded in `VO_OBSERVED_UTTERANCES` instead | Fill the table. Answered so far: T03, T06, T08, T12, T13, T14, T15, T27. Open: T01, T02, T04, T05, T07, T09, T10, T11, and **all of Block C (T16–T22)** | Block C is landmarks, and it drives the abstention logic — JAWS is silent about several landmarks at shipped verbosity while VoiceOver is predicted to announce them all |
| 0.4 | **The two VoiceOver order exceptions.** Base order is confirmed (name → state → **role last**, six samples). Two shapes deviate and are not modelled: a **link** inverts to state → role → name; a **field carrying a value** leads with the value | More link and valued-field samples from the fixture in Safari | Flips `ordering` from `calibrate` to settled. Then `projectFocusUtterance('voiceover', …)` returns a sentence instead of an unordered word set |
| 0.5 | **AppleScript capture.** Manual transcription is slow and error-prone | VoiceOver Utility → General → tick **"Allow VoiceOver to be controlled with AppleScript"**, then run [`fixtures/capture.applescript`](../../packages/at-vocab/fixtures/capture.applescript) (`content of last phrase`) | Turns 0.2–0.4 from typing into a script. A human must tick the box — it is a system accessibility setting |

**Why this tier is worth doing before any other:** VoiceOver is the reader QE runs. A VoiceOver
prediction going green is not a QE verdict, but a VoiceOver prediction that is *wrong* is a false FAIL
on correct markup, filed against the reader that decides the outcome.

---

## Tier 1 — fetch two artifacts, buy nothing

This is the tier that turns the whole package from "describes" into "can accuse". Both artifacts
already exist in the external screen-reader research workspace. Neither costs money.

| # | What is missing | Where it is | What it unlocks |
|---|---|---|---|
| ~~1.1~~ | ~~**The NVDA source checkout at `4c2ce75b`**~~ | **DONE 2026-08-20** — cloned from `github.com/nvaccess/nvda`; it did not need the research workspace at all, only the public repo at the pinned SHA | Delivered: state/landmark/haspopup claims are `verified` and can accuse. **8 defects found.** The re-read is mechanical and re-runnable — `scripts/extract-nvda-source.py` + `test/nvda-source.test.ts` |
| **1.1b** | **A pinned Chromium `ax_platform_node_win.cc`** — the gap 1.1 revealed | `chromium.googlesource.com`, one file, at a released tag rather than `main` | Role words and the four role-filter sets can accuse. NVDA's tables are keyed by its own `Role` enum, so every role-token claim crosses Chromium first. Read on `main` 2026-08-20 and it agreed — but `main` is not pinnable |
| 1.2 | **The extracted JAWS 2026 installer** (`J2026.2608.25.400`) | same | Same, for every `[JAWS-FILE]` and `[JAWS-BIN-STRING]` citation |
| 1.3 | **The macOS VoiceOver resource bundles** | the research Mac | Same, for `[VO-FILE]` |

The blocker strings are recorded in `src/pins.ts` — `RECHECK_PENDING.blockedOn` for JAWS and
VoiceOver, `RECHECK_CHROMIUM_BRIDGE_PENDING` for the role-token crossing — so flipping entries to
`verified` is a visible diff rather than a scattered edit.

**What 1.1 actually taught.** Re-reading by hand would have produced one more person's word for it,
which is what the reference already was. The re-read only became worth trusting when it was turned
into an extractor and a test, so the tables now fail the build if they drift. Apply that to 1.2 and
1.3: budget for the extractor, not for the reading.

**Re-reading is not re-deriving.** The job is to re-open the cited `path:line` and confirm the string
is what the table says. A citation that no longer resolves is a finding, not a formatting problem —
line-number citations are version-fragile by design.

---

## Tier 2 — needs a Windows host

| # | Question | Harness | Reader |
|---|---|---|---|
| 2.1 | Dialog auto-read ordering when an `aria-modal` dialog opens | NVDA's own spy synth driver + Robot remote server, which it uses for its system tests | NVDA |

This is the only NVDA item that a Windows box alone settles, and NVDA is free. Everything else NVDA
needs is Tier 1.

---

## Tier 3 — needs a Windows host **and** a JAWS licence

The roadmap already declined the licence at **$1,003/yr** for an evidence channel with zero recorded
observations. These stay open until that changes; they are listed so the cost of the decision is
visible, not to re-argue it.

| # | Question | Harness |
|---|---|---|
| 3.1 | Does an empty text field speak `blank` before its placeholder? | JAWS Inspect, or a script-layer tap over a fixture with an empty labelled input |
| 3.2 | Does `heading level N` precede or follow the heading text in virtual-cursor line reading? | the same tap over a fixture page of h1–h6 |
| 3.3 | Do assertive live regions flush the speech queue, and does `busy=true` cache? | the same tap over a live-region fixture |
| 3.4 | What is the separator between spoken items in the final synth stream? | audio or JAWS Inspect capture — it is **not in the extraction at all** |
| 3.5 | Does a script-layer tap even see the final stream? | validate tap coverage against one audio capture. `SayObjectTypeAndText` assembles part of the utterance engine-side, so the tap may see events and strings but not the result |

3.4 is why `renderForEvidence` for JAWS is documented as "a readable approximation and nothing may
assert against it."

---

## The questions that reading **cannot** answer

These are not research gaps. The shipped artifacts contradict *themselves*, so no amount of
re-reading settles them — only a reader in front of a page does. `JAWS_SHIP_CONFLICTS`:

| Setting | The contradiction | What it decides |
|---|---|---|
| `SayBlankForEmptyEdit` | the JCF ships `0`, while the script path codes an explicit `blank` (`cmsgBlank1`) for empty edits | whether an empty text field speaks `blank` before its placeholder |
| `FilterConsecutiveDuplicateLinks` | the JCF ships `0` while the Quick Settings help states it is **On** | whether repeated adjacent links are collapsed when reading |

Heading-marker placement belongs here too: the reference records it as *"not determinable from shipped
artifacts."*

---

## Inferences with no citation — `ADVISORY_CLAIMS`

Six claims that are reasoning from symbol names, not strings read out of a file. They live in
[`src/advisory.ts`](../../packages/at-vocab/src/advisory.ts), which the export-graph test keeps
**unreachable from `index.ts`** — so nothing can consume them by accident.

| Topic | The claim | Settled by |
|---|---|---|
| JAWS live-region queueing | assertive regions flush the queue rather than queueing next, as NVDA does | one capture round with a script-layer tap |
| JAWS `aria-busy` | `busy=true` caches and announces the final state when busy clears | the same round |
| JAWS utterance separator | not in the extraction | audio or JAWS Inspect |
| JAWS engine-side assembly | `SayObjectTypeAndText` assembles engine-side, so a tap sees events but not the stream | validate tap coverage against audio |
| Dialog open ordering | title → role → first focus, **for both readers** | empirical capture; the reference lists it as an open gap |
| **Every millisecond figure** | all timing numbers in the first-pass extraction were reconstructions | measurement. Until then: assert on speech settling, never elapsed time |

---

## Roles where a reader has no recorded word

Different from disagreement, and cheap to close — one lookup in the right table each.
`UNPROVABLE_ROLE_WORDS`, all five missing for **JAWS**:

`switch` · `toolbar` · `menu` · `menuitem` · `group`

`switch` is the one worth doing first: NVDA and VoiceOver both say `switch`, so "all three agree" is
currently *unprovable* rather than false. One JAWS table lookup would add it to the safe set.

---

## What is already settled — do not spend mining time here

**`AGREED_ROLE_WORDS`** — all three readers say the same word, so an assertion may contain it:

`link` · `button` · `radio button` · `slider` · `list` · `list item` · `table` · `cell` · `tab` · `separator`

**Agreed states:** `on`/`off` for switches, positive `checked`, `expanded`/`collapsed`, positive
`selected`, `required`.

**Known divergences — never assert these words.** The receipts are `VOICEOVER_ROLE_DIVERGENCES` and
`VOICEOVER_STATE_DIVERGENCES`:

| | NVDA / JAWS | VoiceOver |
|---|---|---|
| `checkbox` | `check box` | `checkbox` |
| `textbox` | `edit` | `text field` |
| `combobox` | `combo box` | `pop-up button` |
| `img` | `graphic` | `image` |
| `dialog` | `dialog` | `web dialog` |
| `aria-checked=false` | `not checked` | `unchecked` |
| `aria-checked=mixed` | `half checked` / `partially checked` | `mixed` |
| `aria-invalid=true` | `invalid entry` | `invalid data` |
| `disabled` | `unavailable` | `dimmed` |

`not checked` is the single most-asserted phrase in accessibility test suites, and it is wrong for the
reader QE runs.

---

## Already checked and found false — `REFUTED_CLAIMS`

Kept so they are not rediscovered. If mining turns one of these up again, the reference is right and
the new source is wrong.

- "NVDA announces a page-load summary" → that is **JAWS**. NVDA auto-reads the page instead.
- "NVDA always linearizes content" → "use screen layout" is **on** by default.
- "JAWS quick keys Q=blockquote, M=non-visited link, A=annotations" → those are NVDA bindings. JAWS: Q=main region, M=frame, A=radio button.
- "A single-mutation `role="alert"` insertion is always ignored" → alerts fire an alert event and **are** announced.
- "`content-visibility:auto` content is absent from the buffer until scrolled" → outdated since ~Chrome 90; only `hidden` is excluded.
- "JAWS heading sounds are default" → those wav files ship only in optional schemes; the default Classic scheme speaks `heading level N`.

**The reference itself has been confidently wrong twice.** Its first revision recorded that JAWS does
not auto-read a page on load; its second found the shipped user layer that overrides the base config.
Both revisions were confident. Treat a third round the same way.

---

## Rules for the mining itself

These are what make a capture usable afterwards. A capture that breaks one of them is thrown away.

1. **Pin the locale.** en-US, per `PIN_LOCALE`. This already cost one full capture round.
2. **Pin the substrate.** VoiceOver → Safari/WebKit. NVDA and JAWS → Chromium/IA2. A capture on the
   wrong browser settles the shared words and not the ones you needed.
3. **Pin the version.** A reader or browser upgrade is a re-derivation with a **version bump**, never
   an in-place edit. The pins are in `src/pins.ts`.
4. **Default profile, one setting at a time.** The pinned profiles are factory defaults. If you change
   a verbosity setting to see something, that capture describes a different profile.
5. **Paste verbatim** — odd capitalisation, commas, hyphens. `pop up button` vs `pop-up button` was a
   real finding. Those characters are the data.
6. **A mismatch is the valuable outcome**, not the embarrassing one. Wrong entry found here costs an
   edit; the same entry found in a PR costs a false FAIL on correct markup.

## Where an answer goes

So mining converts into commits rather than notes:

| Finding | Lands in |
|---|---|
| A confirmed or corrected word | the reader's table in `src/data/{nvda,jaws,voiceover}.ts` |
| A raw captured utterance | `VO_OBSERVED_UTTERANCES` (or a new equivalent per reader), with a note naming browser, locale and date |
| An answered open question | the entry's `confidence` moves `calibrate` → `source-derived`, and its row leaves `CALIBRATION_QUEUE` |
| A re-read citation | that entry's `recheck` moves `pending` → `verified` — the gate that lets it accuse |
| A word now agreed by all three | `AGREED_ROLE_WORDS`, and it leaves `UNPROVABLE_ROLE_WORDS` |
| A claim found false | `REFUTED_CLAIMS`, never deleted |

A citation re-read (`recheck`) and a question answered (`confidence`) are **separate gates**. Closing
one does not close the other, and both must pass before any rule can report a defect.
