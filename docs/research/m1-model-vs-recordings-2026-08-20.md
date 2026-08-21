# M1 — the model against 12,432 recorded utterances (2026-08-20)

**What happened.** Every role word, landmark word and state word in
[`@wcag-bot/at-vocab`](../../packages/at-vocab/README.md) was checked against what NVDA, JAWS and
VoiceOver were actually *heard* to say, using the ARIA-AT recorded corpus harvested the same day.
This is the first time this package's claims have met an independent channel. Everything before it
was one reading of a shipped file checked against another reading of the same file.

**Headline: 251 claims checked, 17 candidate disagreements, 3 adjudicated as real defects.**
All three are JAWS role words. All three are in the over-confident direction, which now makes the
running total **23 of 23** defects found in this package pointing the same way.

| | |
|---|---|
| Instrument | [`packages/at-vocab/scripts/differential-vs-recordings.mjs`](../../packages/at-vocab/scripts/differential-vs-recordings.mjs) — run by hand, outside turbo, uncached |
| Corpus | `packages/at-vocab/src/data/aria-at-recordings.snapshot.json` — 12,432 rows, 27 APG patterns |
| Fixes | `JAWS_WEB_OBSERVED_ROLE_WORDS`, `JAWS_SLIDER_ORIENTATION_WORDS` in `src/data/jaws.ts` |
| Instruments after | `pnpm build` 19/19 · `pnpm test` 43/43 (at-vocab 293) · `pnpm typecheck` 35/35 |

The four eval harnesses were not re-run. Nothing outside `packages/at-vocab/` imports it — checked,
not assumed — so they cannot have moved.

---

## The three defects

### 1. `role="group"` — JAWS says `group`, not `group box`

`JAWS_ROLE_WORDS` predicted `group box`. In 4,940 recorded JAWS utterances that string never
occurs. `group` occurs constantly, in both channels: **8 machine-captured** control-type tokens and
**415 independent human transcriptions** that carry no delimiters at all, so the two cannot have
copied each other.

```
JAWS 2022.2206.9, human, Radio Group Example
  "Pizza Crust <group> <> \n Regular crust <radio button> <not checked> \n 1 of 3"
```

Radio groups are among the most common ARIA ticket subjects, so this was well placed to produce a
wrong prediction on a real ticket.

### 2. `role="slider"` — JAWS names the orientation and never says a bare `Slider`

`JAWS_ROLE_WORDS` predicted `Slider`. JAWS says **`left right slider`** (24 machine-captured, 29
independently transcribed) or **`up down slider`** (11 machine-captured). Bare `Slider` never
appears as a control type.

**This one was nearly missed, and how it was nearly missed is the methodological lesson below.**

### 3. `role="spinbutton"` — JAWS says `edit spin box`, not `spin control`

`spin control` never appears. `edit spin box` appears 16 times machine-captured and twice
independently transcribed, in the Quantity Spin Button pattern.

---

## The cause is one cause, and it is not a bad extraction

Every one of the six strings — the three predicted and the three JAWS actually says — **is present
in `jaws-artifacts.snapshot.json`**, in `jfw.exe`'s own control-type tables:

| Role | We predicted | Where that string lives | JAWS says | Where that lives |
|---|---|---|---|---|
| `group` | `group box` | length-prefixed [21] | `group` | **NUL-terminated [18]** |
| `slider` | `Slider` | length-prefixed [11] | `left right slider` | both tables [39] / [34] |
| `spinbutton` | `spin control` | both tables [12] / [9] | `edit spin box` | both tables [62] / [56] |

So the extraction read the artifact correctly. The error was **choosing which index a web role maps
to**, where the artifact holds several plausible candidates and says nothing about which the web
path uses. That is precisely the crossing `JAWS_ROLE_PROVENANCE` already marks as
`RECHECK_CHROMIUM_BRIDGE_PENDING`.

**Two consequences worth recording.**

**The abstention was load-bearing, and this is the first time that has been measured.** Role-token
claims have never been allowed to accuse, for exactly this reason. Three of them turn out to have
been wrong. Had they been allowed to accuse, they would have produced false FAILs on correct
markup — against a reader nobody in this repo can run. The fail-closed design did not merely cost
coverage here; it prevented the specific failure it was built for.

**`group` answers an open question.** The JAWS re-check listed *"Which control-type table the speech
path reads"* as unsettled, because `jfw.exe` ships two and nothing says which. `group box` occurs
**only** in the length-prefixed table and `group` **only** in the NUL-terminated one. For this role,
the web path demonstrably reads the NUL-terminated table.

---

## What the fix does, and what it deliberately does not

`JAWS_ROLE_WORDS` is **unchanged**. It mirrors the shipped artifact faithfully and
`test/jaws-artifacts.test.ts` exists to keep it that way. A new table,
`JAWS_WEB_OBSERVED_ROLE_WORDS`, carries what was heard, and the projector prefers it. Heard beats
read; both stay visible.

The new entries carry a new provenance tag, **`AT-RECORDED`**, and `confidence: 'calibrate'`. So
they **still cannot accuse**. The recordings are JAWS 2025.2506–2508 on Chrome and `PIN_JAWS` is
J2026.2608.25.400 — a word confirmed at one version is not a word confirmed at another, and that
applies to evidence agreeing with us exactly as much as to evidence that does not. The fix makes
the *prediction* right. It grants no new power.

**`slider` is deliberately absent from the flat map.** A single entry would have to pick an
orientation, which is the same over-confident move the finding was about: predicting `left right
slider` for a vertical slider is still predicting a word JAWS does not say. `AxNodeFacts` gained a
required, nullable `orientation`, and a slider whose orientation is unresolved **abstains** — there
is no safe bare word to fall back to.

That abstention is written as `!== 'horizontal' && !== 'vertical'` rather than `=== null`. The test
tree is not typechecked, so an `undefined` from a caller that never set the field is reachable, and
`=== null` would have let it fall straight through to the word this finding removed.

---

## The consequence that reaches furthest: `AGREED_ROLE_WORDS` shrank again

`slider` was in `AGREED_ROLE_WORDS` — the set of words the verifier is *allowed to assert*, because
all three readers were believed to say them. Two of them do. JAWS does not.

An assertion carrying the word `slider` would have failed on JAWS against a perfectly correct page.
It is now removed, and the split is recorded in `DIVERGENCES`.

This is the second time this table has shrunk on new evidence and the second time the lesson was
the same: **a new source of evidence shrinks the safe-assertion set, it does not grow it.** Adding
VoiceOver did it in 2026-08-16 (`check box` → `checkbox`, `not checked` → `unchecked`). A recorded
corpus did it again today.

---

## The method, and the mistake it made first

**The first pass reported 52 contradictions. Almost all of them were artifacts of my own
segmentation, and the number was meaningless.** It is recorded here because the corrected number
only means something next to it.

Three successive rules, each fixing the previous one's failure:

| Pass | Rule | What it got wrong |
|---|---|---|
| 1 | claimed word appears as a **unit** (newline-delimited segment) | VoiceOver and typed rows run several units onto one line. `expanded` was called absent while sitting inside `about expanded button` 54 times. **52 candidates, mostly noise** |
| 2 | claimed word appears as a **bounded phrase** anywhere | Fixed the false alarms — but confirmed JAWS's `Slider` 188 times, because every occurrence was *inside* `left right slider`. The claimed word was being found inside the very string that refutes it. **16 candidates, one real defect hidden** |
| 3 | phrase matching, **plus** exact-token matching where JAWS delimits its own control types | The delimiters are the reader's boundaries, not a transcriber's line breaks, so this is the one place "it says a longer thing containing X" is decidable. **17 candidates, `Slider` caught** |

**A candidate is not a defect, and the instrument never claims otherwise.** The corpus covers 27
APG patterns. It contains no listbox, no menubar, no combobox, no tree and no tri-state checkbox, so
`List box`, `check menu item` and `half checked` are unattested for reasons that say nothing about
whether they are right. Fourteen of the seventeen are that. One — NVDA's `not selected` — is
better than neutral: NVDA's silence there is what our own `NVDA_SELECTABLE_ROLES` predicts, so the
corpus confirms a table rather than challenging it.

Every candidate is adjudicated in a table inside the instrument, and an unadjudicated one is
reported loudly. A re-harvest that changes the picture cannot pass quietly.

---

## What this does not settle

- **Words only.** This compared vocabulary, not whole utterances. Comparing sentences needs the
  accessibility tree of each ARIA-AT test page, which this repo does not have.
- **Order and separators are still open**, which is the gap the whole exercise was aimed at. The
  corpus plainly contains the evidence — JAWS puts the name first when reading a line and the role
  first when quick-navigating — but turning that into a rule needs command-class attribution that
  was not built here.
- **Coverage is 27 patterns**, not arbitrary ticket markup. The corpus can refute; it can confirm
  only what it covers; and the absence of a row is never evidence that a reader was silent.
- **VoiceOver gained nothing beyond confirmations**, and it is still the reader QE runs. Its 3,693
  rows confirmed `unchecked`, `dimmed` and `pop up button`, and refuted nothing.
- **The ledger denominator is still zero.** No fix has been through QE. Nothing here is evidence
  about the 90% number.

## The base rate, updated again

The gaps document predicted the direction and has now been right three times running:

| Pass | Defects | Over-confident |
|---|---|---|
| NVDA source re-read | 8 | 8 |
| JAWS artifact re-read | 12 | 12 |
| **M1, against recordings** | **3** | **3** |

**23 of 23.** The honest reading is not that the tables are nearly clean now. It is that every
channel opened so far has found errors all pointing the same way, and the two channels that would
find more — utterance *order*, and markup outside the APG patterns — have not been opened.
