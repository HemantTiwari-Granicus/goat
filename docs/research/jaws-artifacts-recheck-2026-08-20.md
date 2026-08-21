# JAWS artifact recheck — 2026-08-20

`packages/at-vocab/src/data/jaws.ts` was hand-transcribed from a research document produced
outside this repo's refutation loop. On 2026-08-20 every citation in it was re-read against the
files Freedom Scientific actually ships. This is the record of what changed and why.

**Twelve disagreements were found. Every one was in the over-confident direction** — the table
claimed a word JAWS does not say, a default no file sets, or silence where JAWS speaks. Not one
error was in the direction of claiming too little.

## How the artifacts were obtained

The installer Shri supplied (`J2026.2608.25.400-any.exe`, 15 MB) is **not JAWS**. It is a WiX Burn
*web bootstrapper*: 112 payloads of setup framework — `JAWSMBAHost.exe`, ICU, the VC runtime,
setup message catalogues — and no JAWS payload at all. The real packages are downloaded at
install time, and the bootstrapper's own manifest names them with URLs, sizes and hashes.

Two were fetched, with Shri's authorization:

| Package | Size | SHA-512 vs. the bootstrapper's manifest |
|---|---|---|
| `enu/x64/JAWSBase.msi` | 165 MB | matches |
| `enu/x64/JAWSLanguage.msi` | 9.5 MB | matches |

The hash check is the load-bearing step: it makes the extracted bytes traceable to the signed
installer rather than trusted because a download completed. `JAWSStart.msi` was also fetched and
turned out to hold only custom-action binaries — the shipped user layer is in `JAWSLanguage.msi`,
not there.

Both MSIs were unpacked and their `JAWS.cab` payloads mapped back to real install paths using the
MSI `File`/`Component`/`Directory` tables, which resolved 3,712 files with none unmapped.

`packages/at-vocab/scripts/extract-jaws-artifacts.py` parses the eight artifacts the tables depend
on into `src/data/jaws-artifacts.snapshot.json`, and `test/jaws-artifacts.test.ts` diffs the
tables against that snapshot on every `pnpm test`. The snapshot records a SHA-256 per artifact, so
"the same bytes" is checkable. **The payload is not in this repo and will not be** — it is
licensed vendor binaries — so the snapshot is the checked-in evidence and the script is how anyone
holding the same bytes reproduces it.

## What the engine tables actually look like

Two details cost real time and are worth recording, because both are places a naive reading
produces a confident wrong answer.

**`jfw.exe` carries two different control-type string tables.** One is WORD-length-prefixed, and
its position *N* corresponds to `WT_` code *N* from `Scripts/HJConst.JSH`. The other is
NUL-terminated and holds a *different* set: it omits `Button`, `Edit`, `Slider` and `Link `, and
adds `embedded object`, `Search edit` and `Split Pane`, which the first lacks. Which one the
speech path reads is **not determinable from artifacts**, so both are in the snapshot and every
claimed word is checked against the union.

**The length-prefixed table cannot be read by scanning for printable runs.** Records are separated
by zero padding and by a `0x4150` filler word, and a string long enough that its own length prefix
is a printable byte pair (`0x22` → `"`) will silently merge with its neighbour and shift every
index after it. A first pass did exactly this and produced an index mapping that was correct
through code 93 and quietly wrong after it. The mapping was then verified at **18 independent
anchors** spanning codes 0–88, all of which matched; past code 93 the correspondence genuinely
breaks — `WT_EMBEDDEDOBJECT` (94) and `WT_BLOCK` (101) have no entry, and the run ends at
`WT_MathContent` (117).

One consequence is worth keeping: **`WT_Switch` (118) has no control-type string.** `switch`
therefore stays in `UNPROVABLE_ROLE_WORDS` rather than graduating — "all three readers agree" is
still unprovable rather than false, and the table this index model covers does not answer it.

## The twelve

### 1. Landmark words were title-cased; JAWS ships them lowercase

`FsDomSrv.enu`'s string table is the source, and six of eight entries were wrong:

| ARIA role | was recorded | ships as | id |
|---|---|---|---|
| `main` | `Main` | `main region` | 101 |
| `navigation` | `Navigation` | `navigation region` | 102 |
| `banner` | `Banner` | `banner` | 104 |
| `complementary` | `Complementary information` | `complementary information` | 107 |
| `contentinfo` | `Content information` | `content information` | 108 |
| `search` | *(absent)* | `search region` | 103 |

`main` and `navigation` are the interesting pair: the shipped string already contains the word
`region`, so they are not a bare noun a caller appends to.

This is the defect class the module's own header warns about — it says capitalisation is copied
faithfully "because a prediction that tidied the casing would not match a ticket quoting real
output" — and the table had tidied it anyway. `Form` (id 117) is the one genuinely capitalised
entry, and it is also the one landmark where the casing is still a guess, because id 190 ships a
lowercase `form` for the buffer marker family.

### 2–4. Three words JAWS does not say

None of these strings occurs anywhere in `jfw.exe`, in either storage form:

- `busy` — claimed for `aria-busy`
- `multi select` — claimed for `aria-multiselectable` (`MultiSelect ListBox` is a *control type*,
  and is not it)
- `Sorted Other` — claimed for `aria-sort="other"`; the table has `Sorted Ascending` and
  `Sorted Descending` and stops

They are recorded as tombstones in `JAWS_REFUTED_BY_ARTIFACTS`, and the test asserts they stay
absent, so a future JAWS that ships one causes a failure rather than the deletion ossifying.

**Deleting them was the wrong first repair, in two ways**, and both are worth naming because they
are the repo's standing defect shape wearing a new hat. Removing the `busy` and `multiSelectable`
rows broke the cross-reader key parity `fail-closed` uses to catch a state going silently
unmodelled. Worse, removing `other` from `JAWS_SORT_WORDS` routed it into
`JAWS_SORT_WORDS.get(v) ?? words.positive` in `utterance.ts` — so `aria-sort="other"` began
predicting **`Sorted Ascending`**, a confident wrong direction, which is strictly worse than the
missing word it replaced. `StateWords.positive` is now nullable, meaning *modelled, and the reader
says nothing*, and the sort fallback returns `null`.

### 5. `POSITION` is not dropped at Advanced verbosity

`[OutputModes]` ships `POSITION=1|2|2` — at Advanced it becomes a *short* message, not silence.
The row that does drop is `ANNOUNCE_POSITION_AND_COUNT` (`1|2|0`). "JAWS stops saying position"
and "JAWS says it more briefly" are different claims and only the second is true.

### 6. `CONTROL_DESCRIPTION` is never spoken at any verbosity

It ships `0|0|0`, including at the Beginner default this package pins. Recording it as merely
"dropped at Advanced" implied it is available at the shipped profile — the reassuring direction.

This one costs money: adding a description is a common suggested remedy on tickets, and at the
pinned profile JAWS says none of it, so a fix that verifies green on the tree plane can still fail
QE's JAWS pass. `TOOL_TIP`, `DEBUG` and `FTUTOR` are the same shape and are now in
`JAWS_NEVER_SPOKEN_AT_ANY_VERBOSITY`.

### 7. Six shipped verbosity keys had no row at all

`[VirtualCursorVerbosity]` ships 27 keys; the table modelled 21. The missing six were `Feed`,
`FlashObject`, `Log`, `Note`, `DocumentRegion` and — the expensive one — **`DescribedBy=1|0|0`**.

`aria-describedby` is exposed on the tree, NVDA reads it, and **JAWS is silent about it at the
shipped Medium default**: the marker is High-verbosity only. "JAWS does not read the description"
is therefore usually a configuration report rather than a page defect, which is exactly the
distinction between abstaining and shipping a wrong PR. The test now asserts that every shipped
key is modelled, so this gap cannot reopen quietly.

`ApplicationRegion` and `DocumentRegion` were also collapsed into one row that described both;
they are separate shipped keys and are now separate rows.

All 21 rows that *were* modelled matched the shipped file exactly, and
`VirtualCursorVerbosityLevel=1` confirms the Medium pin.

### 8. The check box tutor hint is state-dependent

`TutorialHelp.jss` branches on `ControlIsChecked()`: unchecked says `To check press Spacebar.`,
checked says **`To clear checkmark press Spacebar.`**. Modelling one string predicted the wrong
sentence for half of all check boxes, and a ticket quoting the checked form would have read as a
page defect.

### 9. A disabled button gets no tutor hint at all

The dispatch returns before speaking one. The absence is the assertion: "JAWS said nothing after
the control name" on a disabled button is shipped behaviour, and a page-side fix for it is the
wrong-PR failure mode.

### 10. The button hint is a property of the cursor mode, not the button

The recorded value — `To activate press Enter.` — is **correct on the web**, and for a reason the
flat map could not express. The dispatch is: disabled → silence; else virtual cursor or forms mode
→ `msgEnterButton`; else `msgButton`, which is **`To activate press spacebar.`** Every page this
verifier looks at is in the virtual cursor or forms mode, so Enter is right — but a prediction
made for a native Windows button from that row would be wrong.

There is no `msgLink`: all five link subtypes dispatch to `msgEnterButton`, the same message as a
web button.

### 11. Half of `JAWS_HTML_DEFAULTS` is not in `[HTML]`

`Verbosity`, `SayBlankForEmptyEdit`, `GeneralizeBullets` and `ProgressBarUpdateInterval` are in
`[options]`; `VirtualCursorVerbosity` is its own section. The **values were all correct** — only
the section attribution was wrong. Keys now carry their shipped section.

`DocumentPresentationMode=0` was recorded as "Simple Layout". The value is right; the label is
not in the product — the file's own comment reads `standard layout = 0`.

### 12. Two profile settings are not in any shipped file

`Punctuation=Most` and `SpeechScheme=Classic` were recorded as `[HTML]` defaults. **Neither key
occurs in `Default.JCF` at all**, nor in the shipped `Eloquence.vpf` voice profile. `Punctuation=3`
appears only in *application-specific* JCFs (`msenv`, `Script Manager`, `Keyboard Manager`,
`mathServer`), none of which governs a web page. The related key that does ship is
`[options] JAWSPunctuationEnabled=1`, which says JAWS rather than the synthesiser controls
punctuation — not which level.

This mattered beyond one table: `PROFILE.jaws` is quoted beside every prediction this package
makes, and it asserted both. It now reads `punctuation=unknown` and names no speech scheme. The
README's cross-reader punctuation comparison rested on the same unsourced claim.

This is the third recheck gate doing its job: the citation was the right *kind* of evidence and
was genuinely re-read, and the source turned out not to contain the answer. The honest status is
`calibrate`, not a quieter default. See `JAWS_UNSOURCED_PROFILE_CLAIMS`.

## What the recheck confirmed

Confirmations are worth recording too, because a recheck that only ever finds fault is not being
run honestly.

- **All 36 role words exist verbatim** in the engine control-type tables.
- **The trailing-space claim is exactly right.** Trailing spaces occur on precisely four entries —
  `Link ` (47), `Send Mail Link ` (48), `FTP Link ` (49), `Image Map Link ` (50) — and on no other
  entry in the table, including the two link types outside that run (`news link`, `same page
  link`). The boundary is now measured rather than asserted.
- **JAWS does auto-read the page.** `Default.JCF` `[HTML]` ships `SayAllOnDocumentLoad=0` and the
  shipped user layer `SETTINGS/enu/PersonalizedSettings/virtual.jsi` ships
  `[Virtual Options] SayAllOnDocumentLoad=1`. The second research pass's correction holds and is
  now machine-checked. Note the sections differ, so this is an override across files, not a later
  line winning within one.
- All 21 previously-modelled verbosity rows, every `spoken` marker string, `JAWS_CURRENT_WORDS`
  (all six), `JAWS_SWITCH_WORDS` (`On`/`Off`), and the remaining state words.
- The virtual-cursor tutor gate really is restricted to buttons, check boxes, toggle buttons and
  links — with five link subtypes, not one.

## Still not settled

Re-reading does not make an artifact answer a question it does not contain.

- **Utterance order.** Nothing here says which side of the text a role word lands on.
  `heading level 1`…`6` are whole entries in the control-type table, so the words are settled and
  their position is not.
- **The `blank` conflict.** Re-reading narrowed it rather than resolving it: `cmsgBlank1`
  (`common.jsm:2607`, `"blank"`) is substituted in `IA2Browser.jss:739` for a blank **edit-combo
  value** under the PC cursor, not for a plain empty text field. So the shipped
  `SayBlankForEmptyEdit=0` and the script path may not be governing the same control — a third
  possibility the original two-way conflict did not allow for.
- **Which control-type table the speech path reads.**
- **The role-token bridge.** The *words* are re-read; getting from `role="checkbox"` to
  `WT_CHECKBOX` runs through the browser's IA2 mapping, which `PIN_BROWSER_SEMANTICS` names but
  does not pin. `JAWS_ROLE_PROVENANCE` therefore stays on `RECHECK_CHROMIUM_BRIDGE_PENDING` and
  role-token claims still cannot accuse — the same gate NVDA's role words sit behind, for the same
  reason. `fail-closed` asserts this for both readers.

Claims keyed by an ARIA attribute or by a state pass through the shipped artifacts untouched and
are fully verified.
