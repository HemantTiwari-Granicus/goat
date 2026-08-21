# at-vocab citation re-read — worksheet for the research Mac

> Generated 2026-08-20 from `packages/at-vocab` at `0.1.0`.
> **This file is self-contained.** The goat repo is not on the machine this is for, and does not need to be.

## What this is for

`@wcag-bot/at-vocab` currently **cannot accuse**. Every rule it holds is downgraded from
`fail` to `inconclusive`, because one of three gates is stuck open: `recheck` — "has anyone
in *this repo* re-opened the cited source and confirmed the string?" The answer today is no,
for every single entry. The blocker is recorded in one place, `src/pins.ts`:

```
the NVDA source checkout at 4c2ce75b, the extracted JAWS 2026 installer, and the macOS VoiceOver resource bundles, which live in the external screen-reader research workspace and on the research Mac, not in this repo
```

Those sources are on the machine you are reading this on. Filling in this worksheet is what
flips `recheck` from `pending` to `verified`, which is the single change that turns this
package from *describing* screen readers into *being allowed to fail a ticket*.

## The rules of this job

1. **Re-reading is not re-deriving.** Open the cited path, find the string, confirm it matches
   the table. Do not reconstruct the table from scratch, and do not "improve" it.
2. **A citation that no longer resolves is a finding, not a formatting problem.** Line-number
   citations are version-fragile on purpose. Write down *what* it resolved to instead.
3. **Check the pin before anything else** (Part 0). If the checkout moved, every line number
   below is suspect and that is the first thing to report.
4. **Blank means not done.** Do not tick a row you did not personally open the source for. An
   admitted gap beats a fake pass — that is rule 5 of the project charter, and it is the whole
   reason this worksheet exists.

## How to fill it in

Each table has a final **✓ / correction** column. Put one of:

| write | means |
|---|---|
| `ok` | opened the source, the string is exactly this |
| `was: <string>` | the source says something else — this is the valuable case |
| `gone` | the cited path or line range does not resolve any more |
| *(blank)* | not checked. Leave blank rather than guessing. |

---

## Part 0 — pins (do this first, it gates everything else)

| what | this package assumes | actual on this machine |
|---|---|---|
| NVDA checkout | `nvda@4c2ce75b` | |
| JAWS build | `jaws@J2026.2608.25.400` | |
| VoiceOver / macOS | `voiceover@macOS-26.5.2-25F84` | |
| VoiceOver substrate | `safari-webkit-nsaccessibility` | |
| browser semantics | `chromium-ia2` | |
| locale | `en-US` | |

**If the macOS version has moved since 26.5.2 (25F84), say so loudly.** The VoiceOver strings
below were read out of that exact system; a system update silently re-cuts them.

**Locale warning, carried over from the last capture:**

```
{
  "packagePin": "en-US",
  "captureMachine": "en_IN (British English strings)",
  "provenWordDifferences": [
    {
      "enUS": "checkbox",
      "observed": "Tick box"
    },
    {
      "enUS": "checked",
      "observed": "ticked"
    },
    {
      "enUS": "unchecked",
      "observed": "unticked"
    },
    {
      "enUS": "dialog",
      "observed": "dialogue"
    }
  ],
  "invalidates": "word-level comparison against the en-US tables in this file",
  "preserves": "slot ORDER, which the composition engine applies before locale lookup",
  "fix": "set VoiceOver speech language to US English (VoiceOver Utility → Speech → Voices) before capturing words"
}
```

---

## Part A — NVDA

**Source root:** the NVDA source checkout, `nvda/`, at commit `nvda@4c2ce75b`.
All paths below are relative to `source/` inside that checkout.

### A1 · `controlTypes/role.py:208-536`

**`NVDA_ROLE_WORDS`** — 62 rows

| AX role token | spoken word | ✓ / correction |
|---|---|---|
| `link` | `link` | |
| `button` | `button` | |
| `togglebutton` | `toggle button` | |
| `menubutton` | `menu button` | |
| `splitbutton` | `split button` | |
| `heading` | `heading` | |
| `textbox` | `edit` | |
| `searchbox` | `edit` | |
| `password` | `password edit` | |
| `combobox` | `combo box` | |
| `checkbox` | `check box` | |
| `radio` | `radio button` | |
| `switch` | `switch` | |
| `slider` | `slider` | |
| `spinbutton` | `spin button` | |
| `progressbar` | `progress bar` | |
| `status` | `status bar` | |
| `generic` | `text` | |
| `paragraph` | `paragraph` | |
| `group` | `grouping` | |
| `caption` | `caption` | |
| `menubar` | `menu bar` | |
| `menu` | `menu` | |
| `menuitem` | `menu item` | |
| `menuitemcheckbox` | `check menu item` | |
| `menuitemradio` | `radio menu item` | |
| `tree` | `tree view` | |
| `treeitem` | `tree view item` | |
| `list` | `list` | |
| `listitem` | `list item` | |
| `listbox` | `list` | |
| `option` | `list item` | |
| `table` | `table` | |
| `grid` | `table` | |
| `cell` | `cell` | |
| `gridcell` | `cell` | |
| `row` | `row` | |
| `rowheader` | `row header` | |
| `columnheader` | `column header` | |
| `img` | `graphic` | |
| `graphic` | `graphic` | |
| `dialog` | `dialog` | |
| `alertdialog` | `dialog` | |
| `alert` | `alert` | |
| `application` | `application` | |
| `document` | `document` | |
| `landmark` | `landmark` | |
| `region` | `region` | |
| `article` | `article` | |
| `figure` | `figure` | |
| `mark` | `highlighted` | |
| `blockquote` | `block quote` | |
| `separator` | `separator` | |
| `form` | `form` | |
| `tab` | `tab` | |
| `tablist` | `tab control` | |
| `toolbar` | `tool bar` | |
| `math` | `math` | |
| `comment` | `comment` | |
| `insertion` | `inserted` | |
| `deletion` | `deleted` | |
| `note` | `note` | |

> Keys are AX-tree role tokens, **not** NVDA enum names — NVDA's own enum names are in the
> source. Match on the spoken string, and flag any key whose mapping to an NVDA enum looks wrong.

### A2 · `aria.py:77-92`

**`NVDA_LANDMARK_WORDS`** — 7 rows

| landmark role | spoken word | ✓ / correction |
|---|---|---|
| `banner` | `banner` | |
| `complementary` | `complementary` | |
| `contentinfo` | `content info` | |
| `main` | `main` | |
| `navigation` | `navigation` | |
| `search` | `search` | |
| `form` | `form` | |

### A3 · `controlTypes/state.py:114-232`

**`NVDA_STATE_WORDS`** — 18 rows

| state | positive | negative | mixed | ✓ / correction |
|---|---|---|---|---|
| `checked` | `checked` | `not checked` | `half checked` | |
| `pressed` | `pressed` | `not pressed` | `half pressed` | |
| `selected` | `selected` | `not selected` | — | |
| `expanded` | `expanded` | `collapsed` | — | |
| `required` | `required` | — | — | |
| `invalid` | `invalid entry` | — | — | |
| `disabled` | `unavailable` | — | — | |
| `readonly` | `read only` | — | — | |
| `visited` | `visited` | — | — | |
| `modal` | `modal` | — | — | |
| `busy` | `busy` | — | — | |
| `multiline` | `multi line` | — | — | |
| `autocomplete` | `has auto complete` | — | — | |
| `samePage` | `same page` | — | — | |
| `multiSelectable` | `multi-select` | — | — | |
| `clickable` | `clickable` | — | — | |
| `haspopup` | `subMenu` | — | — | |
| `sort` | `sorted` | — | — | |

Plus the switch special case — **`NVDA_SWITCH_WORDS`**: positive `on` · negative `off` · mixed —  → ✓ / correction: ______

### A4 · `controlTypes/role.py:539-552`

**`NVDA_SILENT_ROLES_ON_FOCUS`** — 16 members. Confirm the set is exactly this, with nothing missing:

`pane` · `rootpane` · `frame` · `unknown` · `application` · `cell` · `gridcell` · `listitem` · `option` · `menuitem` · `menuitemcheckbox` · `menuitemradio` · `treeitem` · `statictext` · `generic` · `border`

| verdict | |
|---|---|
| set matches exactly? | |
| members present in source but missing here | |
| members here but absent from source | |

### A5 · `controlTypes/role.py:555-562`

**`NVDA_SILENT_VALUE_ROLES`** — 6 members. Confirm the set is exactly this, with nothing missing:

`checkbox` · `radio` · `link` · `menuitem` · `application` · `progressbar`

| verdict | |
|---|---|
| set matches exactly? | |
| members present in source but missing here | |
| members here but absent from source | |

### A6 · `controlTypes/processAndLabelStates.py`

Four sets come out of this one file. It carries **no line numbers** in the citation, which is
itself worth fixing — please record the line range you found each set at.

**`NVDA_INHERENTLY_CLICKABLE`** — 10 members. Confirm the set is exactly this, with nothing missing:

`link` · `button` · `togglebutton` · `menubutton` · `checkbox` · `radio` · `switch` · `menuitem` · `option` · `tab`

| verdict | |
|---|---|
| set matches exactly? | |
| members present in source but missing here | |
| members here but absent from source | |

**`NVDA_READONLY_KEPT_ON`** — 4 members. Confirm the set is exactly this, with nothing missing:

`textbox` · `searchbox` · `password` · `checkbox`

| verdict | |
|---|---|
| set matches exactly? | |
| members present in source but missing here | |
| members here but absent from source | |

**`NVDA_NOT_CHECKED_ROLES`** — 4 members. Confirm the set is exactly this, with nothing missing:

`checkbox` · `radio` · `menuitemcheckbox` · `menuitemradio`

| verdict | |
|---|---|
| set matches exactly? | |
| members present in source but missing here | |
| members here but absent from source | |

**`NVDA_SELECTABLE_ROLES`** — 8 members. Confirm the set is exactly this, with nothing missing:

`option` · `listitem` · `treeitem` · `row` · `cell` · `gridcell` · `tab` · `checkbox`

| verdict | |
|---|---|
| set matches exactly? | |
| members present in source but missing here | |
| members here but absent from source | |

### A7 · `config/configSpec.py`

**`NVDA_DEFAULT_SUPPRESSED`** — 6 rows

| key | state | spoken | ✓ / correction |
|---|---|---|---|
| `emphasis` | `verbosity-gated` | — | |
| `font-attributes` | `verbosity-gated` | — | |
| `article` | `verbosity-gated` | — | |
| `layout-table` | `suppressed` | — | |
| `landmark-exit` | `suppressed` | — | |
| `tooltip` | `verbosity-gated` | — | |

Again **no line numbers** — record them.

### A8 · no citation declared — please find one

These two tables ship with no `path:line` at all. They cannot be flipped to `verified` until
someone names the source. Confirm the strings *and* tell us where they live.

**`NVDA_HASPOPUP_WORDS`** — 6 rows

| aria-haspopup value | spoken word | ✓ / correction |
|---|---|---|
| `true` | `subMenu` | |
| `menu` | `subMenu` | |
| `dialog` | `opens dialog` | |
| `grid` | `opens grid` | |
| `listbox` | `opens list` | |
| `tree` | `opens tree` | |

**`NVDA_CURRENT_WORDS`** — 6 rows

| aria-current value | spoken word | ✓ / correction |
|---|---|---|
| `page` | `current page` | |
| `step` | `current step` | |
| `location` | `current location` | |
| `date` | `current date` | |
| `time` | `current time` | |
| `true` | `current` | |

---

## Part B — JAWS

**Source root:** the extracted JAWS 2026 installer, `extracted_jaws_base/jaws_base/`.

Two provenance kinds are mixed here and they are **not** equally strong:

- `[JAWS-FILE]` — a plain-text shipped script or config. Re-reading settles it.
- `[JAWS-BIN-STRING]` — a string mined out of a DLL/EXE. Re-reading proves *the string exists*.
  It does **not** prove JAWS speaks it in this situation. Tick these `ok` only for existence;
  behaviour stays unproven and that is expected.

### B1 · `[JAWS-BIN-STRING]` engine ControlType table, indexed by `wt_` codes in `B/HJConst_JSH`

**`JAWS_ROLE_WORDS`** — 36 rows

| AX role token | spoken word | ✓ / correction |
|---|---|---|
| `link` | `Link` | |
| `button` | `Button` | |
| `togglebutton` | `Toggle button` | |
| `splitbutton` | `split button` | |
| `menubutton` | `button menu` | |
| `textbox` | `Edit` | |
| `searchbox` | `Search edit` | |
| `password` | `password edit` | |
| `combobox` | `Combo box` | |
| `checkbox` | `check box` | |
| `radio` | `radio button` | |
| `group` | `group box` | |
| `list` | `list` | |
| `listbox` | `List box` | |
| `listitem` | `list item` | |
| `option` | `list item` | |
| `table` | `table` | |
| `grid` | `table` | |
| `cell` | `cell` | |
| `gridcell` | `cell` | |
| `row` | `row` | |
| `rowheader` | `row header` | |
| `columnheader` | `column header` | |
| `img` | `Graphic` | |
| `graphic` | `Graphic` | |
| `frame` | `frame` | |
| `document` | `document` | |
| `dialog` | `dialog` | |
| `alertdialog` | `dialog` | |
| `tab` | `Tab` | |
| `tree` | `Tree view` | |
| `treeitem` | `tree view item` | |
| `slider` | `Slider` | |
| `spinbutton` | `spin control` | |
| `progressbar` | `Progress bar` | |
| `separator` | `separator` | |

### B2 · `[JAWS-BIN-STRING]` engine resources / `FsDomSrv_enu`

**`JAWS_LANDMARK_WORDS`** — 8 rows

| landmark role | spoken word | ✓ / correction |
|---|---|---|
| `main` | `Main` | |
| `navigation` | `Navigation` | |
| `form` | `Form` | |
| `banner` | `Banner` | |
| `complementary` | `Complementary information` | |
| `contentinfo` | `Content information` | |
| `region` | `region` | |
| `article` | `article` | |

### B3 · `[JAWS-BIN-STRING]` engine ControlState table, bit order = `CTRL_` flags in `HJConst_JSH`

**`JAWS_STATE_WORDS`** — 18 rows

| state | positive | negative | mixed | ✓ / correction |
|---|---|---|---|---|
| `checked` | `checked` | `not checked` | `partially checked` | |
| `pressed` | `Pressed` | `Not pressed` | — | |
| `selected` | `selected` | — | — | |
| `expanded` | `expanded` | `collapsed` | — | |
| `required` | `Required` | — | — | |
| `invalid` | `invalid entry` | — | — | |
| `disabled` | `Unavailable` | — | — | |
| `readonly` | `Read Only` | — | — | |
| `visited` | `visited` | — | — | |
| `modal` | `Modal` | — | — | |
| `busy` | `busy` | — | — | |
| `multiline` | `multi line` | — | — | |
| `autocomplete` | `Supports AutoComplete` | — | — | |
| `samePage` | `same page link` | — | — | |
| `multiSelectable` | `multi select` | — | — | |
| `clickable` | `clickable` | — | — | |
| `haspopup` | `Has Popup` | — | — | |
| `sort` | `Sorted Ascending` | — | — | |

Plus **`JAWS_SWITCH_WORDS`**: positive `On` · negative `Off` · mixed —  → ✓ / correction: ______

Note the capitalisation (`On`/`Off`, not `on`/`off`). That is a claim. Check it.

### B4 · `[JAWS-FILE]` `L/TutorialHelp_jsm`, `L/TutorialHelp_jss`

**`JAWS_TUTOR_HINTS`** — 4 rows

| role | tutor message | ✓ / correction |
|---|---|---|
| `link` | `To activate press Enter.` | |
| `button` | `To activate press Enter.` | |
| `togglebutton` | `To toggle the state press spacebar.` | |
| `checkbox` | `To check press Spacebar.` | |

### B5 · `[JAWS-FILE]` `L/enu_Default_JCF [VirtualCursorVerbosity]`

**`JAWS_STRUCTURE_CONVEYANCE`** — 22 rows

| key | state | spoken | ✓ / correction |
|---|---|---|---|
| `table` | `conveyed` | `table with N columns and M rows` | |
| `grid` | `conveyed` | `grid with N columns and M rows` | |
| `editable-section` | `conveyed` | `Editable Section Start` | |
| `list` | `conveyed` | `list of N items` | |
| `blockquote` | `conveyed` | `block quote` | |
| `figure` | `conveyed` | `figure` | |
| `group` | `conveyed` | `group start <name>` | |
| `tabpanel` | `conveyed` | `tab panel start <name>` | |
| `toolbar` | `conveyed` | `toolbar` | |
| `region` | `conveyed` | `<name> region` | |
| `main` | `conveyed` | `main region` | |
| `navigation` | `conveyed` | `navigation region` | |
| `article` | `conveyed` | `article` | |
| `banner` | `verbosity-gated` | — | |
| `complementary` | `verbosity-gated` | — | |
| `contentinfo` | `verbosity-gated` | — | |
| `search` | `verbosity-gated` | — | |
| `form` | `verbosity-gated` | — | |
| `frame` | `verbosity-gated` | — | |
| `clickable` | `verbosity-gated` | — | |
| `application` | `suppressed` | — | |
| `element-description` | `suppressed` | — | |

**`JAWS_DROPPED_AT_ADVANCED`** — things that stop being spoken at Advanced verbosity:

- `position`  → ✓ / correction: ______
- `control group name`  → ✓ / correction: ______
- `JAWS messages`  → ✓ / correction: ______
- `control description`  → ✓ / correction: ______

### B6 · shipped HTML defaults — citation unclear, please pin it

**`JAWS_HTML_DEFAULTS`** — 14 rows

| setting | shipped default | ✓ / correction |
|---|---|---|
| `Verbosity` | `0 (Beginner — the most speech; long `_L` message variants)` | |
| `VirtualCursorVerbosity` | `Medium` | |
| `DocumentPresentationMode` | `0 (Simple Layout — NOT Screen Layout)` | |
| `HeadingIndication` | `2 (say "heading" and level)` | |
| `IdentifyLinkType` | `1 (say `same page link` / `Send Mail Link`)` | |
| `IdentifySamePageLinks` | `1` | |
| `SayAllOnDocumentLoad` | `1 via the shipped user layer enu_virtual.jsi, which overrides the base JCF’s 0 — JAWS DOES auto-read the page, like NVDA and VoiceOver` | |
| `WrapNavigation` | `1 (wraps with `wrapping to top`; NVDA says `no next <type>`)` | |
| `MaxLineLength` | `150 (NVDA uses 100 — line segmentation differs by design)` | |
| `Punctuation` | `Most (NVDA and VoiceOver both ship Some — symbols differ out of the box)` | |
| `GeneralizeBullets` | `0 (distinct bullet names: `bullet`, `white bullet`, `triangular bullet`)` | |
| `ProgressBarUpdateInterval` | `5000 ms, spoken percentages (NVDA beeps instead)` | |
| `AnnounceLiveRegionUpdates` | `1` | |
| `SpeechScheme` | `Classic` | |

The reference says these come from the shipped `.jcf`/`.jsi` files and Quick-Settings help, but
the code does not name which file per row. **Name the file per row.** Two of these were wrong in
an earlier revision (auto-Say-All and layout mode), so this table has a track record.

### B7 · no citation declared — please find one

**`JAWS_CURRENT_WORDS`** — 6 rows

| aria-current value | spoken word | ✓ / correction |
|---|---|---|
| `page` | `Current Page` | |
| `step` | `Current Step` | |
| `location` | `Current Location` | |
| `date` | `Current Date` | |
| `time` | `Current Time` | |
| `true` | `Current` | |

**`JAWS_SORT_WORDS`** — 3 rows

| aria-sort value | spoken word | ✓ / correction |
|---|---|---|
| `ascending` | `Sorted Ascending` | |
| `descending` | `Sorted Descending` | |
| `other` | `Sorted Other` | |

**`JAWS_LINK_PREFIX`** = `Link ` (note the trailing space) → ✓ / correction: ______

### B8 · do NOT attempt — these need Windows + a JAWS licence

Listed so nobody burns time on them. They are `confidence: calibrate`, which means **no amount
of re-reading settles them** — the shipped artifacts genuinely disagree with each other:

- {"setting":"SayBlankForEmptyEdit","conflict":"the JCF ships 0, while the script path codes an explicit `blank` (cmsgBlank1) for empty edits","affects":"whether an empty text field speaks `blank` before its placeholder"}
- {"setting":"FilterConsecutiveDuplicateLinks","conflict":"the JCF ships 0 while the Quick Settings help states it is On","affects":"whether repeated adjacent links are collapsed when reading"}

---

## Part C — VoiceOver resource bundles

**Source root:** the running macOS system on this Mac. Paths, from the reference:

```
/System/Library/PrivateFrameworks/ScreenReader.framework/.../Resources/SCR*.loctable
WebCore Localizable.strings
HIServices RoleDescriptions.loctable
ScreenReaderConfiguration.archived-scrconfig
```

All strings below are the **en-US** source strings. If this Mac is set to any other English
locale you will read different words (`Tick box`, `ticked`, `dialogue`) — see Part 0.

### C1 · `[WEBKIT-SRC]` WebCore `Localizable.strings` + HIServices `RoleDescriptions.loctable`

**`VO_ROLE_WORDS`** — 59 rows

| AX role token | spoken word | ✓ / correction |
|---|---|---|
| `link` | `link` | |
| `button` | `button` | |
| `togglebutton` | `toggle button` | |
| `menubutton` | `menu button` | |
| `heading` | `heading` | |
| `textbox` | `text field` | |
| `searchbox` | `search text field` | |
| `password` | `secure text field` | |
| `textarea` | `text entry area` | |
| `combobox` | `pop-up button` | |
| `checkbox` | `checkbox` | |
| `radio` | `radio button` | |
| `radiogroup` | `radio group` | |
| `switch` | `switch` | |
| `slider` | `slider` | |
| `spinbutton` | `stepper` | |
| `progressbar` | `progress indicator` | |
| `meter` | `level indicator` | |
| `list` | `list` | |
| `listbox` | `list box` | |
| `listitem` | `list item` | |
| `option` | `list item` | |
| `table` | `table` | |
| `grid` | `table` | |
| `cell` | `cell` | |
| `gridcell` | `cell` | |
| `row` | `row` | |
| `rowheader` | `row` | |
| `columnheader` | `column` | |
| `tree` | `outline` | |
| `treeitem` | `outline row` | |
| `img` | `image` | |
| `graphic` | `image` | |
| `group` | `group` | |
| `toolbar` | `toolbar` | |
| `tablist` | `tab group` | |
| `tab` | `tab` | |
| `tabpanel` | `tab panel` | |
| `menu` | `menu` | |
| `menuitem` | `menu item` | |
| `separator` | `separator` | |
| `article` | `article` | |
| `figure` | `figure` | |
| `mark` | `highlighted` | |
| `document` | `document` | |
| `math` | `math` | |
| `tooltip` | `tooltip` | |
| `feed` | `feed` | |
| `note` | `note` | |
| `status` | `application status` | |
| `log` | `log` | |
| `timer` | `timer` | |
| `marquee` | `marquee` | |
| `alert` | `alert` | |
| `dialog` | `web dialog` | |
| `alertdialog` | `web alert dialog` | |
| `definition` | `definition` | |
| `term` | `term` | |
| `separator-hr` | `separator` | |

**`VO_LANDMARK_WORDS`** — 8 rows

| landmark role | spoken word | ✓ / correction |
|---|---|---|
| `banner` | `banner` | |
| `navigation` | `navigation` | |
| `main` | `main` | |
| `complementary` | `complementary` | |
| `contentinfo` | `content information` | |
| `region` | `region` | |
| `search` | `search` | |
| `form` | `form` | |

### C2 · `[VO-FILE]` `SCRGeneral.loctable` state table

**`VO_STATE_WORDS`** — 18 rows

| state | positive | negative | mixed | ✓ / correction |
|---|---|---|---|---|
| `checked` | `checked` | `unchecked` | `mixed` | |
| `pressed` | `checked` | `unchecked` | `mixed` | |
| `selected` | `selected` | `unselected` | — | |
| `expanded` | `expanded` | `collapsed` | — | |
| `required` | `required` | — | — | |
| `invalid` | `invalid data` | — | — | |
| `disabled` | `dimmed` | — | — | |
| `readonly` | `editable` | — | — | |
| `visited` | `visited` | — | — | |
| `modal` | `web dialog` | — | — | |
| `busy` | `busy` | — | — | |
| `multiline` | `text entry area` | — | — | |
| `autocomplete` | `has popup` | — | — | |
| `samePage` | `link` | — | — | |
| `multiSelectable` | `selected` | — | — | |
| `clickable` | `clickable` | — | — | |
| `haspopup` | `has popup` | — | — | |
| `sort` | `sort up` | — | — | |

Plus **`VO_SWITCH_WORDS`**: positive `on` · negative `off` · mixed —  → ✓ / correction: ______

### C3 · `[VO-FILE]` `SCRHelp.loctable` interaction hints

**`VO_HINTS`** — 8 rows

| role | hint sentence | ✓ / correction |
|---|---|---|
| `link` | `You are currently on a link. To click this link, press Control-Option-Space.` | |
| `button` | `You are currently on a button. To click this button, press Control-Option-Space.` | |
| `checkbox` | `You are currently on a checkbox. To select or deselect this checkbox, press Control-Option-Space.` | |
| `switch` | `You are currently on a switch. To toggle this switch, press Control-Option-Space.` | |
| `radio` | `You are currently on a radio button. To select this option, press Control-Option-Space.` | |
| `textbox` | `You are currently on a text field. To enter text in this field, type.` | |
| `password` | `This is a secure text field. Text typed into this field will not be displayed and will not be spoken by VoiceOver.` | |
| `combobox` | `You are currently on a combo box. Type text or, to display a list of choices, press Control-Option-Space.` | |

### C4 · `[VO-FILE]` `SCRGeneral.loctable` container / context phrases

```json
{
  "enter": "Entering <name> <role>",
  "enterLandmark": "Entering <name> <role> landmark",
  "leave": "Leaving <name>",
  "leaveLandmark": "Leaving <name> landmark",
  "contextPrefix": "In <container>,",
  "endOfList": "end of list",
  "endOfTable": "end of table",
  "listBookend": "<role> <name> <N> items",
  "tableDimensions": "<N> rows, <M> columns",
  "rowPosition": "row <R> of <N>"
}
```

```json
{
  "notFound": "<Type> not found",
  "first": "First <type>",
  "last": "Last <type>"
}
```

**`VO_PAGE_LOAD_PHRASE`** = `<Title> loaded.` → ✓ / correction: ______

### C5 · `[VO-FILE]` `ScreenReaderConfiguration.archived-scrconfig` factory defaults

**`VO_STRUCTURE_CONVEYANCE`** — 15 rows

| key | state | spoken | ✓ / correction |
|---|---|---|---|
| `banner` | `conveyed` | `Entering banner landmark` | |
| `navigation` | `conveyed` | `Entering navigation landmark` | |
| `main` | `conveyed` | `Entering main landmark` | |
| `complementary` | `conveyed` | `Entering complementary landmark` | |
| `contentinfo` | `conveyed` | `Entering content information landmark` | |
| `search` | `conveyed` | `Entering search landmark` | |
| `form` | `conveyed` | `Entering form landmark` | |
| `region` | `conveyed` | `Entering <name> region` | |
| `list` | `conveyed` | `list <name> N items … end of list` | |
| `table` | `conveyed` | `table N rows, M columns` | |
| `article` | `conveyed` | `article` | |
| `figure` | `conveyed` | `figure` | |
| `group` | `conveyed` | `group` | |
| `blockquote` | `conveyed` | `block quote level N` | |
| `text-attributes` | `verbosity-gated` | — | |

**`VO_FACTORY_DEFAULTS`** — 12 rows

| setting | factory default | ✓ / correction |
|---|---|---|
| `Verbosity` | `High` | |
| `Punctuation` | `Some (same as NVDA; JAWS ships Most)` | |
| `Typing echo` | `Characters and Words` | |
| `Hints` | `ON, 0.5 s delay` | |
| `Web navigation` | `DOM order (not grouped/visual)` | |
| `Auto-speak new pages` | `ON — like NVDA and JAWS say-all` | |
| `Live regions` | `ON` | |
| `Web tables` | `flattened — no interaction required to read cells` | |
| `Caret browsing` | `ON` | |
| `Table headers` | `spoken` | |
| `Text attributes` | `NOT spoken` | |
| `Keyboard commander` | `OFF` | |

> These are claimed to be **true factory values** because VoiceOver had never been configured on
> the capture machine. If VoiceOver has been configured on this Mac since, say so — the claim
> dies and these have to be read from a clean account instead.

### C6 · no citation declared — please find one

**`VO_CURRENT_WORDS`** — 6 rows

| aria-current value | spoken word | ✓ / correction |
|---|---|---|
| `page` | `current page` | |
| `step` | `current step` | |
| `location` | `current location` | |
| `date` | `current date` | |
| `time` | `current time` | |
| `true` | `current item` | |

**`VO_HASPOPUP_WORDS`** — 6 rows

| aria-haspopup value | spoken word | ✓ / correction |
|---|---|---|
| `menu` | `menu pop up` | |
| `listbox` | `list box pop up` | |
| `dialog` | `dialog pop up` | |
| `grid` | `grid pop up` | |
| `tree` | `tree pop up` | |
| `true` | `has popup` | |

---

## Part D — the three live VoiceOver runs

These are **not** re-reads. They need VoiceOver actually running, and they are the cheapest
real wins on the whole list, because VoiceOver is the reader QE runs.

Carry these two files over with this worksheet:

- `voiceover-calibration.html` — the fixture page
- `capture.applescript` — steps the VO cursor and records the verbatim utterance to TSV

A third file, `RESULTS.md`, is the fill-in sheet for the captures — it already exists and
already lists the predictions. Bring it too.

### D1 · the en-US words

- **Question:** the en-US words — the 2026-08-16 capture ran on an en_IN machine, which speaks British strings (`Tick box`, `ticked`, `dialogue`), so no word from it can confirm or refute this package's en-US tables
- **Harness:** set VoiceOver speech language to US English (VoiceOver Utility → Speech → Voices), then re-run the fixture
- **Blocked on:** one VoiceOver setting — cheapest item on this list, and it invalidates every word capture until done

### D2 · the Safari/WebKit role words

- **Question:** whether the Safari/WebKit role words match — the captures so far ran in Chromium-based browsers
- **Harness:** open packages/at-vocab/fixtures/voiceover-calibration.html in Safari and re-run
- **Blocked on:** nothing — Safari is installed; the earlier runs simply used a different browser

### D3 · the text-field slot order

- **Question:** the full slot order for text fields, where value/selection can precede the name
- **Harness:** AppleScript `content of last phrase` over a fixture page (reference §8.10)
- **Blocked on:** enabling "Allow VoiceOver to be controlled with AppleScript" in VoiceOver Utility — a system accessibility setting, so a human must turn it on

**Do D1 first.** Until the speech language is US English, every word captured is a British
string and cannot confirm or refute anything in Part C.

Two of the three need a human at the keyboard — they are system accessibility settings that no
script is allowed to change.

---

## Part E — do not attempt (needs a Windows host)

- **JAWS** — does an empty text field speak `blank`? (script path and shipped config disagree)
  - harness: JAWS Inspect, or a script-layer tap mirroring spoken output to a file · blocked on: a Windows host with a JAWS licence
- **JAWS** — does `heading level N` precede or follow the heading text in line reading?
  - harness: the same tap over a fixture page of h1–h6 · blocked on: a Windows host with a JAWS licence
- **JAWS** — do assertive live regions flush the speech queue, and does busy=true cache?
  - harness: the same tap over a live-region fixture · blocked on: a Windows host with a JAWS licence
- **NVDA** — dialog auto-read ordering on aria-modal open
  - harness: the spy synth driver + Robot remote server NVDA uses for its own system tests · blocked on: a Windows host

---

## What comes back

Just this file, filled in, plus `captured.tsv` and `RESULTS.md` from Part D. Nothing else needs
to travel. On the goat side those become:

| what you wrote | where it lands |
|---|---|
| a confirmed word | that entry's `recheck` flips `pending` → `verified` in `src/pins.ts` |
| a corrected word | the table in `src/data/{nvda,jaws,voiceover}.ts`, **and** a note in the traps log |
| a `gone` citation | a finding — the pin moved, and the affected rules stay unaccusing |
| an unchecked row | stays `pending`. Which is fine. It is the honest state. |

**One thing to expect:** a correction is a *better* outcome than a confirmation. A word that was
wrong here has been generating false predictions against QE's own reader. Finding one is the
point, not a setback.
