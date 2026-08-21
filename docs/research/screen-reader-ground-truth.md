# Screen Reader Ground Truth — NVDA, JAWS & VoiceOver Web Verbalization

> **Landed in this repo 2026-08-16, verbatim** (only this note was added), from the external
> screen-reader research workspace. This supersedes the NVDA+JAWS-only revision landed earlier the
> same day: it adds **VoiceOver** (§8, extracted from the local Mac), a **simulator spec** (§11),
> and it **corrects two shipped-JAWS defaults** the earlier revision got wrong (auto-Say-All and
> layout mode — see §12's last two rows). The primary sources it cites — the NVDA source checkout
> (`nvda/`), the extracted JAWS 2026 installer (`extracted_jaws_base/`), and the macOS VoiceOver
> resources — live in that workspace and on the research Mac, not in this repo. How the verifier
> consumes this document, and what it is forbidden to do with it, is
> [docs/plans/2026-08-16-screen-reader-verification.md](../plans/2026-08-16-screen-reader-verification.md).

**Purpose.** This is the consolidated, verified reference for the WCAG bot's screen-reader layer: how NVDA, JAWS, and VoiceOver (Safari) turn a webapp's DOM into spoken utterances, precisely enough to *predict* the utterance for an element and write automation assertions against it.

**How this differs from the five Gemini docs in this folder.** Those docs (`screen_reader_*`, `nvda_*`, `jaws_aria_parsing_deep_dive.md`) were a first-pass extraction. Every load-bearing claim here was re-derived from primary sources available in this workspace:

- **NVDA** — the actual source checkout at `nvda/` (master `4c2ce75b`, 2026-08-15). Claims cite `path:line`.
- **JAWS 2026** — the extracted installer at `extracted_jaws_base/jaws_base/` (scripts are plain text; binary claims come from string-mining the DLLs/EXEs; defaults from the shipped `.jcf`/`.jsi`/Quick-Settings help).
- **VoiceOver** — the installed screen reader on this Mac (macOS 26.5.2): phrase tables from `/System/Library/PrivateFrameworks/ScreenReader.framework/.../Resources/SCR*.loctable` + WebCore `Localizable.strings` + HIServices `RoleDescriptions.loctable`; factory defaults decoded from `ScreenReaderConfiguration.archived-scrconfig` (VoiceOver has never been configured on this machine, so these are true factory values); Safari-side mapping from the WebKit open source (cross-checked against the shipped WebCore strings).
- The Gemini docs were audited against the first two; §12 lists their **confirmed errors** so nobody builds on them.

Provenance tags used throughout: **[SRC]** verified in NVDA source · **[JAWS-FILE]** read from extracted JAWS scripts/config · **[JAWS-BIN]** symbol/string present in JAWS binaries (existence proven, behavior inferred) · **[VO-FILE]** extracted from local VoiceOver/system resources · **[WEBKIT-SRC]** verified in WebKit source · **[UNVERIFIED]** plausible, needs empirical capture.

**Version pin.** NVDA master post-2025.x (`4c2ce75b`) · JAWS 2026 (J2026.2608.25.400) · macOS 26.5.2 (25F84) VoiceOver + Safari/WebKit · Chrome/Firefox via IAccessible2. All spoken strings are the untranslated **en-US** source strings; other locales differ (gettext / language pack / loctables).

---

## 1. Architecture: how web content becomes speech

Neither screen reader reads the DOM. The browser compiles DOM+ARIA+layout into an accessibility tree, exposes it over COM (IAccessible2/MSAA; UIA as fallback), and the screen reader builds its own document representation from that, then generates speech from *its* representation. The bot must therefore model **three transformations**, not one:

```
DOM + ARIA + CSS
  │  (browser: Blink AXObjectCacheImpl / Gecko DocAccessible — name computation,
  │   role mapping, aria-hidden pruning, live-region attributes happen HERE)
  ▼
IAccessible2 tree  (COM objects in the browser process; object attributes carry
  │                 xml-roles, level, current, roledescription, placeholder, live, …)
  ▼
Screen-reader document model
  │   NVDA: "virtual buffer" — flat text + control-field tree, built in-process by
  │         injected nvdaHelperRemote.dll (vbufBackends/gecko_ia2/gecko_ia2.cpp,
  │         shared by BOTH Firefox and Chromium)          [SRC]
  │   JAWS: FSDOM — IFSDomNode tree built by injected FsDomNodeChrome(64).dll /
  │         FsDomNodeFirefoxMP(64).dll via jhook, linearized to document lines by
  │         CFSDomDocBuilder::RenderDocumentLines() in FsDomSrv(64).dll  [JAWS-BIN]
  ▼
Utterance generation
  │   NVDA: speech/speech.py — property ordering, container entry/exit, caches
  │   JAWS: compiled scripts (Default/IA2Browser/Chrome .jsb) + message files (.jsm)
  ▼
Synthesizer
```

Consequences for automation:

1. **The pipeline is asynchronous.** DOM mutation → AX serialization → WinEvent → buffer re-render → speech is a multi-stage chain. Assertions must wait for *speech*, not for DOM state (see §10).
2. **Both SRs read the browser's computed accessible name** — `aria-label`/`aria-labelledby`/`<label>`/content precedence is resolved by the *browser* per accname spec; the SR only learns the result plus provenance (IA2 attr `explicit-name:true`). [SRC `gecko_ia2.cpp:760-762`]
3. **Utterances are stateful.** The same line spoken twice can produce different output (container entry/exit, table row/col caches, tree level caches — §4.6). Assertions must model reader position history, not just the target element.
4. **Injected keys must be OS-level.** In browse mode the SR's keyboard hook consumes navigation keys; Playwright/CDP synthetic events (`Input.dispatchKeyEvent`) bypass the OS queue, so the SR never sees them while the page does — the classic desync. Use `SendInput`-level injection (e.g. guidepup) for NVDA/JAWS runs.

### 1.1 What the browser resolves before the SR ever sees it

| Web input | What reaches the SR (IA2) |
|---|---|
| `aria-label` / `aria-labelledby` / `<label>` / `alt` / content | Single computed `accName` + object attr `explicit-name:true` when the name did not come from subtree content |
| `aria-describedby` / `aria-description` / `title` / `<caption>` / `summary` | Computed `accDescription` + (Chrome) `description-from` attr disambiguating the origin |
| `role="…"` | IA2/MSAA role + raw token list in object attr `xml-roles` |
| `aria-hidden="true"` | Subtree absent / `hidden:true` attr — NVDA renders nothing [SRC `gecko_ia2.cpp:331-334,838-840`] |
| `display:none` | Node absent from AX tree entirely |
| `visibility:hidden` | Node present with INVISIBLE state; excluded from buffer text |
| `aria-live`, `aria-atomic`, `aria-relevant`, `aria-busy` | Propagated to descendants as `container-live`, `container-atomic`, `container-relevant`, `container-busy` object attrs |
| `aria-level`, `aria-posinset`, `aria-setsize` | Object attrs `level` / IA2 groupPosition |
| Everything else ARIA | Object attributes with the same name (`current`, `haspopup`, `sort`, `roledescription`, `placeholder`, `keyshortcuts`…) or state bits |

---

## 2. NVDA: document model (what's *in* the buffer)

The C++ backend walks the IA2 tree and stores, per node, everything speech later needs. Key rendering rules that decide **what text exists at all** [all SRC, `nvdaHelper/vbufBackends/gecko_ia2/gecko_ia2.cpp`]:

- **Name-as-content roles** (`:786-796`): links, buttons, toggle buttons, menu items, headings, tabs, graphics, and unlabeled checkboxes/radios take their *name* as their buffer text. If the name is explicit (aria-label/labelledby) on such a role, **children are not rendered at all** — the label replaces the subtree (`:848-857`, `1291-1301`). An `aria-label` on a link therefore *overrides* its visible text in browse mode.
- **`alwaysReportName`** (`:798-806`): explicit names on non-content roles (e.g. `<input aria-label>`, named `<section>`) get spoken in browse mode even though the name isn't buffer text. Landmarks/regions always get this (`virtualBuffers/__init__.py:439-440`).
- **role="presentation" on a focusable element ⇒ node hidden** (`:709-711`) — counterintuitive but real.
- **Interactive lists/trees render only the selected item** (`:835-847`, `1207-1230`); combo boxes render their value (`:1232-1256`).
- **Graphics**: labeled → name; `alt=""` → not rendered (invisible to browse mode); unlabeled but clickable → name derived from URL/filename (`:1257-1275`).
- **Empty-but-interactive nodes render a single space** so the cursor can land on them (`EMPTY_TEXT_NODE`, `:121-122`, `1303-1328`). Indeterminate progress bars likewise (`:1276-1283`).
- **Tables** carry `table-rowcount/columncount`, per-cell `table-rownumber/columnnumber`, spans, and header-cell references; ARIA `rowindex/colindex/rowcount/colcount` become parallel `-presentational` attrs which **take precedence in speech** (`:936-1015`; `speech.py:2436-2437`). `layout-guess` marks layout tables (`:943-945`), which are ignored unless "include layout tables" is on.
- **Block vs inline** (`:690-707`): from IA2 `display`/`formatting` attrs and role. Blocks start new buffer lines; inline elements share lines ("screen layout", default on — multiple links can share one spoken line).
- Lines are additionally wrapped at `maxLineLength` = 100 chars (`config/configSpec.py:216`).

Buffer→speech-facing attribute normalization (Python, `virtualBuffers/gecko_ia2.py:104-229`) maps raw attrs to the keys the speech code consumes: `role`, `states`, `level`, `landmark`, `roleText` (= aria-roledescription), `current`, `placeholder`, `detailsRoles`, `errorMessage`, sorted/haspopup/switch fix-ups, and same-page-link detection (link URL vs `documentURL` → state `same page`).

### 2.1 Line segmentation — what one down-arrow covers [SRC `nvdaHelper/vbufBase/storage.cpp:1066-1207`]

The unit a simulator must reproduce first: `getLineOffsets(offset, maxLineLength=100, useScreenLayout=True)`.

1. Find the leaf text node at the cursor; find the nearest ancestor with `isBlock=true` — the scan never crosses it.
2. Scan forward and backward collecting text. **Hard breaks**: a literal `\n`/`\r` in the buffer text (Gecko/Blink render `<br>` as `\n` in the parent's IA2 text). The scan also stops at any block node's edge.
3. **Word-wrap**: break-candidates are whitespace→non-whitespace transitions *and every field-node boundary*; when a line exceeds 100 chars it snaps back to the nearest candidate in the window, else breaks mid-word at exactly 100.
4. `useScreenLayout=False` additionally stops the scan at **every control field node** → one field (link, button…) per line.

What is a block (`gecko_ia2.cpp:690-707`): multiline state → block; else IA2 `display` attr — block unless `inline`/`inline-block`/`inline-flex` (note: an HTML `<button>` is inline-block ⇒ **not** a block); else `formatting:block`; else role ∈ {table, cell, section, document, internal frame, unknown, separator}. Empty rendered cells forced inline.

Text existence rules: whitespace-only IA2 text in non-editable nodes is **dropped entirely** (inter-element whitespace vanishes); empty-but-interactive nodes render one space; a line containing only whitespace speaks `blank`.

**Worked examples (screen layout on = default):**
- `<p>Start <a>one</a> mid <a>two</a> end.</p>` (<100 chars) → **one** down-arrow utterance: `Start  link  one  mid  link  two  end.` With screen layout off → 5 lines (`Start `, `one` (+`link`), ` mid `, `two`, ` end.`).
- `<div>Hello <button>OK</button></div>` → one line: `Hello  OK  button`.
- `<p>alpha<br>beta</p>` → two lines (`alpha`, `beta`); `<br><br>` → a `blank` line between.

---

## 3. NVDA: the utterance-construction algorithm

Everything below is from `nvda/source/speech/speech.py` unless noted. **[SRC]**

### 3.0 The three speaking contexts

| Context | Reason | Entry point | Key differences |
|---|---|---|---|
| Tab / focus change (focus mode, or widget focus in browse mode) | `FOCUS` | `speakObject` → `getObjectSpeech` | Object properties spoken; content-first for most widgets; **no container-exit speech** |
| Line reading (↓/↑, say-all) | `CARET` / `SAYALL` | `speakTextInfo` | Container exits *and* entries spoken; formatting diffs spoken |
| Quick-nav jump (h/k/b/…) | `QUICKNAV` | `speakTextInfo` | Like FOCUS: **no exit speech**; content-first |

### 3.1 Canonical property order (`getPropertiesSpeech`, `:2007-2206`)

When object properties are spoken, the order is **always**:

```
1. name
2. role            (may be suppressed — see below)
3. states          (positive then negative, each list ordered by enum value)
4. value           (or line text / "selected …" / placeholder for text widgets)
5. description
6. keyboard shortcut
7. row/column headers + "row N" / "column N"   (only what CHANGED vs last cell)
8. "with X rows and Y columns"                 (table dims, on table entry)
9. aria-current text        ("current page" …)
10. "has details" / "has comment" / "has foot note"
11. placeholder             (when value empty)
12. "N of M"                (aria-posinset/setsize or computed)
13. "level N"               (prepended instead for tree/list items when level changed)
14. error message text      (aria-errormessage, only when aria-invalid)
```

Role suppression: for reasons FOCUS/CARET/SAYALL/QUICKNAV the role word is dropped when the object has a name/value **and** the role is in `silentRolesOnFocus` = pane, root pane, frame, unknown, application, **table cell, list item, menu item**, check menu item, tree view item, static text, border (`controlTypes/role.py:539-552`). This is why arrowing through a list does not say "list item" on every item.

Value suppression: `silentValuesForRoles` = checkbox, radio button, link, menu item, application, busy indicator (`role.py:555-562`).

### 3.2 Focus mode: what a Tab announces

`speakObject` order = §3.1 with these substitutions (`:849-1021`):

- For controls with navigable text (edit fields), **value is replaced by the first line / selection**, spoken with reason CARET; pre-selected text announced as `selected <text>`; empty field falls back to speaking the placeholder.
- Newly-entered ancestor containers are announced *first* via `FOCUSENTERED` (e.g. the grouping's name + `grouping`, a dialog's title + `dialog`), with value/shortcut/position suppressed for the container announcement.
- `positionInfo` ("N of M") comes from IA2 groupPosition = aria-posinset/setsize, else computed for lists.
- Multi-selection nuance: `selected` is *dropped* when the item is the only selected one; `not selected` is spoken on unselected items only while a multi-selection exists (`:801-818`).

**Worked example** — Tab to `<input aria-label="Search" required aria-invalid="true">` (empty, placeholder "type query"):
`Search  edit  required  invalid entry  type query`

**Worked example** — Tab to a checked checkbox labeled "Subscribe":
`Subscribe  check box  checked` (unchecked: `… not checked`).

Note: in browse mode, Tab speaks the **buffer rendition** of the focused node (reason FOCUS through `speakTextInfo`, `browseMode.py:2236`) — ordering follows §3.4, giving content-first phrasing like `Subscribe  check box  not checked` too, but landmark/format context comes from the buffer, not the object.

### 3.3 Browse-mode line reading: container entry/exit

`speakTextInfo` (`:1532-1948`) diffs the **control-field stack** of the new position against the previous one (cached per document):

1. **Exits first** — for each container left: `out of <role>` → `out of list`, `out of table`, `out of block quote`, `out of frame`, `out of article`, `out of grouping` (`:2563-2582`). **Landmark exits are silent** (no roleText → no exit speech, `:2403-2407`). Exits are **entirely skipped for FOCUS and QUICKNAV** reasons (`:1653-1671`) — you never hear "out of list" when tabbing or quick-navving.
2. **Still-inside single-line fields re-announce** on every new line while inside (`link`, `heading level 2`) (`:1681-1697`, `2397-2400`).
3. **Entries** — for each container entered, per-role phrasing (§3.4).
4. **Formatting diffs** vs the previous format run (§3.5).
5. Line content, with inline control fields announced at their position.
6. If nothing meaningful: `blank`.

Entry phrasings [SRC `:2420-2508`]:

| Entered | Spoken (template) | Example |
|---|---|---|
| List (read-only) | `<name?> list with N items` | `list  with 4 items` |
| Table | `<name?> table with N rows and M columns` (+ `level N`) | `Results  table  with 3 rows and 4 columns` |
| Landmark | `<aria-label?> <landmark-word> landmark` | `main landmark`, `Site  navigation landmark` |
| Region (named `<section>`) | `<name> region` | `Filters  region` |
| Named grouping / fieldset | `<name> grouping` | `Shipping address  grouping` |
| Block quote | `block quote` | |
| Article | `article` | |
| Figure | `figure` | |
| Frame/iframe | `frame` | |
| Table cell | headers + `row N` / `column N` (only changed axis) + states | `Price  column 2` |

`clickable` is announced once for the outermost clickable layout container (`:1699-1711`).

`with N items` counting rule [SRC `storage.cpp:225-258`]: N = the list node's **direct children that rendered non-empty** (`_childcontrolcount` — purely structural, roles irrelevant; an `<li>` that rendered nothing is not counted; nested lists' items are not flattened in). Only **read-only** lists get the count — an interactive listbox never does (`speech.py:2420-2433`).

### 3.4 Per-field ordering inside a line (`getControlFieldSpeech`, `:2284-2610`)

General entry order for a control field:

```
[content first — FOCUS/QUICKNAV on most widgets]
name          (skipped when the aria-labelledby target is a descendant — no double speak)
states|role   (LINKS say states first: "visited link", not "link visited")
role|states
"with N items"
aria-current text
"has details"/"has comment"
value         (placeholder substitutes when empty)
description
"level N"
keyboard shortcut
[content — all other cases]
error message
```

- `speakContentFirst` (`:2249-2278`) is true for FOCUS/QUICKNAV on non-container widgets *except* editable text, combo box, list, tree, landmark/region, tables, and EDITABLE-state fields. Hence quick-nav `k` → `Products  link` (content, then role) but an edit is `Label  edit  …` (role before content).
- Role word: replaced entirely by **aria-roledescription** when present (`roleText`, `:2360-2363`). Landmarks speak `<word> landmark` (`:2360-2367`).
- `name` is only used at all when reason is FOCUS/QUICKNAV **or** the field has `alwaysReportName` (aria-label on non-content roles; landmarks/regions) (`:2305-2308`).
- description on FOCUS/QUICKNAV requires config `reportObjectDescriptions` (default on) and is skipped when the description text equals the content (`:2320-2351`); aria-description (as opposed to describedby) is additionally spoken on CARET/SAYALL (annotation config, default on).
- error message requires state `invalid entry` (`:2315-2317`).

**Worked examples (default config, en-US):**

| Action | Utterance |
|---|---|
| ↓ onto a line starting a 4-item list | `list  with 4 items  bullet  <first item text>  link` |
| ↓ next item (still in list) | `bullet  <item text>  link` |
| ↓ past the list onto a paragraph | `out of list  <paragraph text>` |
| Quick-nav `k` to visited link "Docs" | `Docs  visited  link` (exit speech suppressed) |
| Quick-nav `h` to `<h2 aria-label="Intro">` | `Intro  heading  level 2` |
| ↓ into `<table>` first cell | `table  with 2 rows and 3 columns  row 1  column 1  <cell text>` |
| → to next cell same row (table nav ctrl+alt+→) | `<colheader?>  column 2  <cell text>` (row unchanged → row not repeated) |
| ↓ onto `<blockquote>` first line | `block quote  <text>` |
| Entering `<main>` | `main landmark  <line content>` (no exit later) |
| Tab to toggle button "Mute" (pressed) | `Mute  toggle button  pressed` |
| Switch `<input role="switch">` on | `<name>  switch  on` (off: `… off`) |

### 3.5 Formatting-driven speech (`getFormatFieldSpeech`, `:2616-3114`)

Only *changes* vs the previous format run are spoken. Web-relevant, with defaults:

| Feature | Config key (default) | Spoken |
|---|---|---|
| Links (as formatting, UIA/format path) | `reportLinks` (on) | `link`, `out of link` |
| Headings | `reportHeadings` (on) | `heading level N` |
| Spelling/grammar errors | `reportSpellingErrors2` (on, speech) | `spelling error`, `grammar error`, `out of spelling error` |
| Marked text `<mark>` | `reportHighlight` (on) | `marked` / `not marked`, `highlighted in <color>` |
| Emphasis `<strong>/<em>` | `reportEmphasis` (**off**) | `strong`, `emphasised` |
| Bold/italic/underline | `fontAttributeReporting` (**off**) | `bold`/`no bold`, `italic`/`no italic`, `underlined`/`not underlined` |
| Revisions (ins/del) | `reportRevisions` (on) | `inserted`/`deleted` … |
| Comments | `reportComments` (on) | `has comment`, `out of comment` |
| Line numbers | `reportLineNumber` (**off**) | `line N` |
| Color/font/size/alignment/indent/style | all **off** | various |

### 3.6 Statefulness — the caches a predictor must model

- **Control-field stack per document** (`SpeakTextInfoState`, `:1487-1514`): drives entry/exit speech. Compare by node uniqueID.
- **Format-run cache**: only diffs spoken.
- **Table caches** (`SpeechState.oldTableID/oldRowNumber/oldColumnNumber/…`, `:117-137`): row/column numbers and headers only spoken when changed; crossing into a different table resets.
- **Tree/list level cache** (`oldTreeLevel`): `level N` prepended only when level changes.
- **Utterance assembly**: text items joined with `CHUNK_SEPARATOR` = two spaces (`:174-177`); the sequence is symbol-processed per punctuation level, then sent to the synth. Canonical assertions should compare the *item list*, not a flat string (this is what NVDA's own tests do — §10).

### 3.7 Table speech: composition details [SRC]

- Multiple header cells per axis are resolved to text and **joined with `\n`** (`virtualBuffers/__init__.py:416-437`), which speech converts to a space — stacked column headers speak as `Header1 Header2`. Self-referencing header cells are skipped (Chrome workaround).
- Per-cell entry order: `rowHeaderText` (if row changed) → `row N` → `through {endRow}` (rowspan) → `columnHeaderText` (if column changed) → `column N` → `through {endCol}` → `through row R column C` (both spans) → states → aria-current → has-details (`speech.py:2477-2508`, `2081-2148`).
- **Linear down-arrow through a table triggers the same cell announcements** as table commands — the cell branch fires for any reason; the shared row/col cache dedupes. Moving down a column: row header + `row N` spoken, column info suppressed as unchanged.
- Ctrl+Alt+arrows (`documentBase.py:414-441`) force `reportTables=True` even if the user disabled it. Errors: `Not in a table cell`, `Edge of table`.
- Table entry resets the cell cache; `with N rows and M columns` composed from `with %s rows` / `with %s columns` singles when only one axis is known.

### 3.8 Text normalization — what the synth finally receives [SRC `characterProcessing.py`, `locale/en/symbols.dic`]

Every text item passes `processText`: speech-dictionary pass → symbol processing at `symbolLevel` (default **SOME** = 100) → `\0\r\n` → space → strip. Web-relevant default transformations (en):

| Input | Spoken | | Input | Spoken |
|---|---|---|---|---|
| `/` | `slash` | | `-` `–` `—` | kept as char, no word (level "most") |
| `@` | `at` | | `"…"` | quotes deleted (→ space) |
| `%` | `percent` | | `(` `)` | kept, no word |
| `&` | `and` | | `:` | kept, no word |
| `*` | `star` | | sentence-final `.` `!` `?` | kept, no word |
| `•` | `bullet` | | `file.txt` | `file dot txt` (mid-word dot spoken) |
| `+` `=` `<` `>` | `plus` `equals` `less` `greater` | | `3.14` | unchanged (decimal-point rule) |
| `\|` | deleted | | `don't` | unchanged (in-word apostrophe) |

Repeated chars (4+): at levels above the symbol's own, spoken as `N <char>` (`****` → `4 star`); dashes kept verbatim. 2+ trailing spaces stripped. **Internal single spaces are never collapsed** — but whitespace-only nodes were already dropped at buffer level (§2.1).

---

## 4. NVDA: role & state vocabulary [SRC]

### 4.1 Roles → spoken word (`controlTypes/role.py:208-536`, web-relevant subset)

| Role | Spoken | Role | Spoken |
|---|---|---|---|
| LINK | `link` | LIST | `list` |
| BUTTON | `button` | LISTITEM | `list item` |
| TOGGLEBUTTON | `toggle button` | TABLE | `table` |
| MENUBUTTON | `menu button` | TABLECELL | `cell` |
| SPLITBUTTON | `split button` | TABLEROW / COLUMN | `row` / `column` |
| HEADING / 1–6 | `heading`, `heading 1`…`heading 6` | ROW/COLUMN HEADER | `row header` / `column header` |
| EDITABLETEXT | `edit` | GRAPHIC | `graphic` |
| PASSWORDEDIT | `password edit` | DIALOG | `dialog` |
| COMBOBOX | `combo box` | ALERT | `alert` |
| CHECKBOX | `check box` | APPLICATION | `application` |
| RADIOBUTTON | `radio button` | DOCUMENT | `document` |
| SWITCH | `switch` | LANDMARK | `landmark` |
| SLIDER | `slider` | REGION | `region` |
| SPINBUTTON | `spin button` | ARTICLE | `article` |
| PROGRESSBAR | `progress bar` | FIGURE | `figure` |
| BUSY_INDICATOR | `busy indicator` | MARKED_CONTENT | `highlighted` |
| STATICTEXT | `text` | BLOCKQUOTE | `block quote` |
| GROUPING | `grouping` | PARAGRAPH | `paragraph` |
| CAPTION | `caption` | FRAME / INTERNALFRAME | `frame` |
| MENUBAR / POPUPMENU | `menu bar` / `menu` | SEPARATOR | `separator` |
| MENUITEM / CHECK / RADIO | `menu item` / `check menu item` / `radio menu item` | FORM | `form` |
| TREEVIEW / TREEVIEWITEM | `tree view` / `tree view item` | TAB / TABCONTROL | `tab` / `tab control` |
| EMBEDDEDOBJECT | `embedded object` | PROPERTYPAGE | `property page` |
| DELETED/INSERTED_CONTENT | `deleted` / `inserted` | COMMENT / SUGGESTION | `comment` / `suggestion` |
| FOOTNOTE / ENDNOTE | `foot note` / `end note` | STATUSBAR | `status bar` |
| TOOLBAR | `tool bar` | MATH | `math` |

### 4.2 States → spoken word (`controlTypes/state.py:114-232`)

Positive: `unavailable`, `focused`, `selected`, `busy`, `pressed`, `checked`, `half checked`, `half pressed`, `read only`, `expanded`, `collapsed`, `invisible`, `visited`, `linked`, `subMenu` (haspopup=menu/true), `protected`, `required`, `invalid entry`, `modal`, `has auto complete`, `multi line`, `clickable`, `sorted` / `sorted ascending` / `sorted descending`, `has long description`, `has comment`, `on`, `opens dialog`, `opens grid`, `opens list`, `opens tree`, `same page`, `multi-select`, `editable`, `draggable`, `dragging`, `drop target`.

Negative (`_negativeStateLabels`): `not selected` · `not pressed` · `not checked` · `off` (switch) · fallback `not <state>`.

### 4.3 When states are filtered (`controlTypes/processAndLabelStates.py`)

- Always dropped: SELECTABLE, FOCUSABLE, CHECKABLE; EDITABLE on edit fields; VISITED only meaningful on links.
- `not checked`: only for checkbox / radio / check-menu-item / CHECKABLE, and not when half-checked.
- `not pressed`: toggle buttons only. `off`: switches only.
- `not selected`: only focusable+selectable items of lists/trees/tables/checkbox on FOCUS (see §3.2 multi-select nuance).
- CLICKABLE suppressed on inherently-clickable roles (link, button, checkbox…) — so plain text with a click handler says `clickable`, a link never does.
- READONLY kept only on edit fields/checkboxes (docs are implicitly read-only).
- HASPOPUP dropped on combo boxes (implied).
- Indeterminate progress bar: role becomes `busy indicator`.

### 4.4 ARIA → NVDA mapping quick table

| ARIA | NVDA behavior (all [SRC]) |
|---|---|
| `aria-label` / `labelledby` | Browser-computed name; replaces content for links/buttons/headings; `alwaysReportName` for inputs/landmarks; descendant labelledby target → name suppressed at field start (no double-speak) |
| `aria-describedby` | description; spoken on focus/quick-nav only (config on by default); suppressed if identical to content |
| `aria-description` | description with annotation semantics — also spoken during browse reading |
| `aria-placeholder` / `placeholder` | spoken when field value/content empty |
| `aria-current="page/step/location/date/time/true"` | `current page` / `current step` / `current location` / `current date` / `current time` / `current`; unknown values → `current` |
| `aria-details` | `has details`, or `has <role>` when target role known (`has comment`, `has foot note`); quick-nav `a` finds annotated nodes |
| `aria-errormessage` + `aria-invalid` | `invalid entry` + error target's text appended last |
| `aria-expanded` | `expanded` / `collapsed` |
| `aria-pressed` | `pressed` / `not pressed` / `half pressed` |
| `aria-checked` | `checked` / `not checked` / `half checked` |
| `aria-haspopup` | `subMenu` (true/menu) / `opens dialog` / `opens grid` / `opens list` / `opens tree` |
| `aria-sort` | `sorted ascending` / `sorted descending` / `sorted` |
| `aria-required` | `required` |
| `aria-roledescription` | **replaces** the role word entirely (speech); braille variant separate |
| `aria-level` | `level N` (headings: folded into `heading N` role phrase) |
| `aria-posinset/setsize` | `N of M` |
| `aria-valuenow/valuetext` | value slot (sliders/spin buttons); valuetext preferred |
| `aria-modal` | modal dialog treatment (browse confined) |
| `aria-hidden` | subtree not rendered at all |
| `role="presentation"` | flattened; **hidden if focusable** |
| `role="switch"` | `switch` + `on`/`off` (never "checked") |
| `aria-live` | see §6 |
| landmark roles | `banner/complementary/content info/main/navigation/search/form` + `landmark` |

(Full role map `aria.py:11-69`; landmarks `aria.py:77-92`; haspopup `aria.py:118-125`.)

---

## 5. NVDA: browse mode mechanics [SRC `browseMode.py`]

### 5.1 Quick-nav keys (Shift+key = previous)

| Key | Element | "none" message |
|---|---|---|
| h / 1–6 | heading (level) | `no next heading` / `No next heading at level N` |
| k | link | `no next link` |
| v / u | visited / unvisited link | `no next visited link` / `no next unvisited link` |
| b | button | `no next button` |
| f | form field | `no next form field` |
| e | edit field | `no next edit field` |
| c | combo box | `no next combo box` |
| x | check box (incl. switches) | `no next check box` |
| r | radio button | `no next radio button` |
| l / i | list / list item | `no next list` / `no next list item` |
| t | table | `no next table` |
| g | graphic | `no next graphic` |
| q | block quote | `no next block quote` |
| d | landmark (incl. *named* regions) | `no next landmark` |
| m | frame | `no next frame` |
| s | separator | `no next separator` |
| o | embedded object | `no next embedded object` |
| n | text outside link block | `no more text after a block of links` |
| a | annotation (aria-details) | `no next annotation` |
| w | spelling error | `no next error` |
| p | paragraph | — |

Quick-nav speaks the target with reason QUICKNAV (content-first, no exits); container-type targets (table/list/edit/frame/landmark) read only their first **line**. NVDA does **not** wrap — it reports the "no next…" message at the end. Unsupported type: `Not supported in this document`.

Containers: `,` = move past end of container, `shift+,` = to start; outside one: `Not in a container`; end of document: `Bottom`.

### 5.2 Mode switching

- Sounds by default (`focusMode.wav` / `browseMode.wav`), spoken `Focus mode` / `Browse mode` only if `passThroughAudioIndication` off.
- **Auto-switch to focus mode on focus** (default `autoPassThroughOnFocusChange=true`): editable text, combo box, list/list item, slider, tab control, menus, trees, spin button, table row/cell/headers, radio/tab/menu items, toolbar contents; `role="application"` content; read-only exceptions apply. **Quick-nav never auto-switches.** Escape returns to browse; NVDA+Space manual toggle; Enter/Space on a control activates it from browse mode.
- Buffer refresh: NVDA+F5. While loading (>1s): `Loading document...`; after in-place reload: `Refreshed`.

### 5.2.1 Page lifecycle — exact sequences [SRC `browseMode.py:1850-1908`, `virtualBuffers/__init__.py:556-624`]

- **Fresh page load (default config)**: mode sound → **document title + states** (e.g. `busy` while loading — name and states only, *no* `document` role word) → say-all starts reading from the top (§5.4). NVDA does **not** announce a "page has N regions/headings/links" summary — that's JAWS.
- **Say-all disabled**: title + `document` + states, then the caret line (or `selected <text>` if a selection exists).
- **Same-page anchor jump** (activating `#fragment` link): browser fires scrollingStart → NVDA speaks the **target line** as a normal CARET line utterance — no special "jump" message; silence if the caret is already there (`browseMode.py:2287-2331`).
- **Back/forward**: buffer is recreated — same as fresh load (`Refreshed` is only for live-buffer reloads); caret position is remembered per document identifier and restored.

### 5.3 Default config that changes utterances (`config/configSpec.py`)

On by default: report links, link type, headings, lists, tables + headers + cell coordinates, landmarks, block quotes, groupings, frames, figures, graphics, clickable, comments, revisions, highlight, spelling errors, keyboard shortcuts, position info, object descriptions, details, aria-description, dynamic content changes.
Off by default: articles, layout tables, font attributes, emphasis, color, line numbers/indent/spacing, multi-select state, tooltips.
Typing echo: characters on, words off. Screen layout: **on** (inline elements share lines).

### 5.4 Say-all (continuous reading) [SRC `speech/sayAll.py`]

- Chunk unit resolves to **the same line unit as down-arrow** for web (virtual buffers implement no sentence unit; default flag "sentence where possible" falls back to lines).
- Reason is SAYALL → container entry/exit announcements are **identical to arrowing** (`out of list`, `list with N items`, aria-description annotations included). Names only for landmarks/labeled fields (`alwaysReportName`), as with CARET.
- Speech is released at phrase boundaries (`.!?` + space rule) via `SpeechWithoutPauses`; up to 10 silent lines buffer before a forced flush — so utterance *timing* differs from arrowing but content per line does not.
- Stops on: end of document, any speech-cancelling key (shift alone pauses/resumes), focus change. Skim reading (arrow while say-all continues) is off by default.

---

## 6. Live regions & dynamic content

### 6.1 NVDA [SRC]

Pipeline (in-process `ia2LiveRegions.cpp`, then RPC → Python `reportLiveRegion`):

```
mutation → WinEvent (SHOW / TEXT_INSERTED / TEXT_UPDATED / NAMECHANGE / LIVEREGIONCHANGED 0x8019)
  → dropped if the event's tab is not the active tab (isInBackgroundTab)
  → container-live must be polite|assertive|rude, else dropped
  → container-busy:true → dropped (until busy clears)
  → container-relevant filter: default additions+text; "additions" ignores name changes; "text" ignores SHOW
  → aria-atomic ascent: outermost atomic:true ancestor is re-read whole (getTextFromIAccessible)
  → speech priority: assertive → Spri.NEXT (queued next), polite → Spri.NORMAL
```

- The spoken text is exactly the inserted/changed text (or the whole atomic container).
- `role="alert"`: separate path (`event_alert` → Dialog treatment): spoken immediately at `Spri.NOW` — name+role then focusable/text content. NVDA says `alert` as the role.
- `role="status"`: implicit polite live region; role word `status bar` generally not spoken for updates, just the text.
- Config gate: `presentation.reportDynamicContentChanges` (default on; toggle NVDA+5).
- Practical authoring rule for predictable announcements: the `aria-live` container must exist **before** the update; then mutate its children/text. (For `role="alert"` insertion, Chromium fires an alert event that NVDA does announce — the "must pre-exist" rule from the Gemini docs is overstated for alerts, accurate for plain aria-live.)

### 6.2 JAWS [JAWS-FILE / JAWS-BIN]

Same WinEvent input (0x8019 — `Object_LiveRegionChanged` is in `FsDomNodeChrome_dll`'s event vocabulary), handled by `CFSDomDocMgr::LiveUpdate` in FsDomSrv, surfaced to scripts as `SpeakLiveRegionEvent` (`Chrome_jss` — which also filters live updates during Say All). Enabled by default: `AnnounceLiveRegionUpdates=1` (`enu_Chrome_jcf`). Behavioral differences from NVDA per the corpus: assertive **flushes** the queue rather than queueing next; busy=true caches and announces the final state when cleared — behavior-level details still to verify empirically before asserting exact JAWS live-region output.

### 6.3 NVDA: focus-mode dynamic announcements [SRC]

All "echo" behaviors share one mechanism: `reason=CHANGE` speaks **only the delta** vs the object's property cache, primed by the initial FOCUS speech (`speech.py:768-785`).

| Event | What is spoken |
|---|---|
| Slider/spinbutton value change (focused) | just the new value string (e.g. `42`) — `event_valueChange` |
| Combobox expand/collapse | `expanded` / `collapsed` (state delta; also fires when a focus *ancestor* changes) |
| Closed-combobox arrow selection | new value text only |
| `aria-activedescendant` move | full focus presentation of the option; LISTITEM role suppressed → typically `OptionText  2 of 5`; `selected` suppressed when it's the only selected item |
| Autosuggestions appear/disappear | **sound only** (`suggestionsOpened/Closed.wav`, config default on); no speech |
| Activating a checkbox/toggle in browse mode | delta vs pre-activation cache → `checked` / `not checked` / `pressed` / `not pressed` / `on` / `off` (`browseMode.py:735-755`, `2275-2278`) |
| Progress bar update | default **beeps** (pitch = `110·2^(pct/25)` Hz, every 1%); speech mode says `N percent` every 10% |
| Typed characters | echoed per char (default on for edit controls); password fields echo `star`; word echo off by default |
| Text selection | `<text> selected` / `<text> unselected` / `<text> selected instead`; ≥512 chars summarized as `N characters`; focus onto pre-selected field: `selected <text>` (prefix order) |

Rapid tabbing: queued focus speech is cancellable — stale utterances are dropped on the next focus (`speech.py:825-829`). A predictor should emit only the final control's utterance for fast tab sequences.

### 6.4 NVDA: dialogs & alerts [SRC]

- **Focus into a dialog** (`role=dialog` / aria-modal): each newly-entered ancestor speaks first via FOCUSENTERED — for the dialog: **name + `dialog` + states + description** (no value/shortcut/position/content). For ARIA dialogs the description is only a real accDescription (`aria-describedby`); the native all-inner-text collection is disabled (`ia2Web.py:528-535`). Then the focused control's full FOCUS utterance follows. `modal` state itself is never voiced.
- **`role=alert` appearing** (`event_alert`, `NVDAObjects/IAccessible/__init__.py:2027-2068`): skipped if empty or if focus is inside it; otherwise spoken at **Spri.NOW (interrupts current speech)**: `[name]  alert  <inner text>` (alert gets the Dialog overlay, so its description = collected message text), then focusable/heading/list/text descendants each spoken with FOCUS.
- **`role=status`**: plain live-region path (§6.1) — text only, NORMAL priority.

---

## 7. JAWS: document model & verbalization

Everything in this section was extracted from the JAWS 2026 installer artifacts in this workspace: script/message/config files read directly **[JAWS-FILE]**, and string tables pulled from the binaries (`JKiosk_exe` = the engine's resource tables, `FsDomSrv_enu` = localized buffer markers) **[JAWS-BIN]**. File shorthand: **B** = `extracted_jaws_base/jaws_base/`, **L** = `jaws_scripts/<extracted>/` (enu language pack).

### 7.1 Architecture [JAWS-FILE / JAWS-BIN]

- Injection: `jhook(64).dll` global hooks; per-window DOM drivers routed by `B/FsDomSrv_ini` — `[Chrome] DLLName=FSDomNodeChrome, WindowClass=Chrome_RenderWidgetHostHWND` (**IA2**, confirmed by the IA2 event/attribute vocabulary inside `FsDomNodeChrome_dll`: `xml-roles`, `roledescription`, `details-roles`, `container-live`, `explicit-name`, `layout-guess`…). A parallel `[Chrome UIA] DLLName=FSDomNodeUIABrowser` rule exists for UIA-only content, and forms-mode text editing uses `FSDomNodeIAText` (IAccessibleText). Edge (Chromium) reuses the Chrome scripts (`msedge_jss: use "chrome.jsb"`); Firefox → `FsDomNodeFirefoxMP`.
  - **Prediction basis: JAWS-on-Chrome reads the same Chromium IA2 tree NVDA reads.** Differences in output come from the JAWS side, not the browser side.
- The driver walks IA2 (`CreateChildrenByWalkingIAccessibleText`, `CIA2BrowserBase` — same U+FFFC hypertext model as NVDA) into an `IFSDomNode` tree; `CFSDomDocBuilder::RenderDocumentLines()` (FsDomSrv) linearizes it into the **virtual buffer, which is an XML document**: nodes carry `fsType` (internal element type), `fsText`, `fsPrompt`, `fsID`, plus speech-facing attrs `fs:typedesc` (role word incl. roledescription override), `fs:statedesc`, `fs:currentvalue/minvalue/maxvalue`, `fs:tblrccnt` (row/col counts), `fs:rowheader`, `fs:nameislbl`, `fs:clbl` (clickable), prompt-search orders (`text,alt,title,label`) matching the JCF label-preference settings. Scripts query it by XPath (`B/FSXmlDomFunctions_jss`).
- Layout: **Simple Layout is the shipped default** (`DocumentPresentationMode=0`, confirmed by Quick Settings help "Simple Layout… default" — the Gemini docs had this backwards). Screen Layout (non-default) packs e.g. a whole table row onto one line with `|` separators. Text metrics: `MaxLineLength=150`, `TextBlockLength=25` (`[HTML]`, `L/enu_Default_JCF`). Compare NVDA's 100-char screen-layout lines — **line segmentation differs between the two readers by design**.
- **Role words are say-time markup, not buffer text** (unlike container markers, which are rendered text): the buffer's text runs carry `fs:typedesc`/`fs:statedesc` attributes that the engine injects while speaking (`jfw.exe` consumers `SetAttributeControlTypeAndStateFromRun`, `ShouldFilterTypeInfoForRunsOfSameControl` — the latter dedupes the type word across multiple runs of one control). This is why Speech & Sounds Schemes can swap a role word for a sound without touching the text.
- Page analysis for quick keys: `FSDomPageAnalyzer` pre-buckets headings/landmarks/forms/tables/lists (`IFSNavHeadings`, `GetNextHeadingOfLevel`).
- Per-site variables to pin OFF/default in automation: Flexible Web (SQLite db `L/enu_FlexibleWebDb`, XPath rules that hide/rearrange content) and Personalized Web Settings.
- Structural heuristics that alter output vs the raw tree (real symbols in FsDomSrv): `EliminateBlankLineBetweenConsecutiveHeadings`, `IsSpanWithoutMeaningfulChildren`/`TroublesomeSpanTags` (strip wrapper spans), `ShouldHideLegend` (suppress redundant `<legend>`), `RestoreTabOrderOfHiddenLinks`.
- Script inheritance for Chrome: `Default.jss` (+`Virtual.jss`) ← `IA2Browser.jss` (the shared browser layer: focus events, forms mode, tables, edit verbalization) ← `Chrome.jss` (thin overlay: browser UI, ARIA actions dialog, comments). Spoken phrases live in message files: `B/common_jsm`, `B/Default_JSM`, `B/ie_jsm` (still the live web-navigation message file), `B/IA2Browser_jsm`, `B/TutorialHelp_jsm`.

### 7.2 Focus utterance pipeline (Tab / forms mode) [JAWS-FILE `IA2Browser_jss`]

`FocusChangedEventEx` → `DoSayObjectTypeAndTextFromLevel`:

1. **Newly-entered ancestor containers, outermost → innermost** (regions/groups via `IndicateControlType`; unnamed regions skipped; grids announce name+size; each ancestor's description after it).
2. Page change announcement if the document itself changed.
3. **The focused element**, in this order:

```
1. Name
2. Role         (aria-roledescription wins over the engine role word)
3. State(s)     ("checked", "Pressed", "Required", "invalid entry", "collapsed", …)
4. Value        ("blank" for empty edits; then "placeholder" + placeholder text)
5. Description  (aria-describedby — Chrome: on at Beginner/Intermediate, OFF at Advanced)
6. Position     ("X of Y" — off at Advanced)
7. Tutor hint   ("To activate press Enter." — see §7.7)
8. Access key
```

Multiline edits speak `Contains text` instead of content. Table-cell focus interleaves headers/coords per §7.6. On the focus path, **name always precedes role** — JAWS never does NVDA's content-first inversion. Empty-edit `blank` (`cmsgBlank1`) is coded in the script path but gated by `SayBlankForEmptyEdit`, which ships **0** — verify empirically which wins.

### 7.2.1 Role-word placement in virtual-cursor line reading [JAWS-BIN/-FILE, mixed confidence]

When arrowing over lines (not focusing), where does the role word sit relative to element text?

- **Links: role word is a PREFIX — `Link <text>`** (strong inference). The engine string table carries trailing spaces on exactly the four link-type strings and no other role: `'Link '`, `'Send Mail Link '`, `'FTP Link '`, `'Image Map Link '` — built for `"Link " + text` concatenation. Corroborated by the composite `graphic link`, `Unlabeled%d` for unlabeled graphic links, and sound schemes that play `link1.wav` *at the link's position* in the stream.
- **Form controls encountered by the reading cursor** (buttons, sliders, radio buttons): `SayLine` reroutes them to `SayObjectTypeAndText` → **name → type → state** (direct evidence, `IA2Browser_jss:764-771`).
- **General rule for everything else**: type and state come **after** the text — defaults `SayWindowTypeFirst=0`, `SayStateFirst=0` (`enu_Default_JCF:1189-1195`), and the script helper `GetXMLDomNodeTypeAndText` returns `text + type + state` for non-edits but `state + type + text` for **edits** (`Default_JSS:24457-24461`).
- **Headings**: marker `heading level N` placement relative to the heading text is **not determinable from artifacts** — weak inference (and consistent with sound-scheme mechanics): after the text. The heading *text* is spoken in the per-level heading voice; the marker in the normal voice (`enu_Classic_smf`). Must be pinned in the one-time empirical calibration.
- Checkbox/radio state words `checked`/`not checked`/`partially checked` follow the control per the focus order; legacy IE-era `VMsg` strings show `"Checkbox "`/`"radio button "` as prefixes but nothing shipped references them — treat as historical noise.

### 7.3 Role vocabulary [JAWS-BIN engine ControlType table, indexed by `wt_` codes in `B/HJConst_JSH`]

| Element | Spoken | Element | Spoken |
|---|---|---|---|
| link | `Link` | list | `list` |
| same-page link | `same page link` | list item | `list item` |
| mailto link | `Send Mail Link` | list box | `List box` |
| graphic link | `graphic link` | table | `table` |
| button | `Button` | cell | `cell` |
| toggle button | `Toggle button` | row / column | `row` / `column` |
| split button | `split button` | row/column header | `row header` / `column header` |
| menu button | `button menu` | h1–h6 | `heading level 1` … `heading level 6` |
| edit | `Edit` | graphic | `Graphic` |
| password edit | `password edit` | frame | `frame` |
| read-only edit | `read only edit` | document | `document` |
| multiline edit | `multiline edit` | dialog | `dialog` |
| search edit | `Search edit` | tab | `Tab` |
| file upload | `file upload edit` | tree view / item | `Tree view` / `tree view item` |
| combo box | `Combo box` | slider | `Slider` |
| edit combo | `edit combo` | spin control | `spin control` |
| check box | `check box` | edit spin box | `edit spin box` |
| radio button | `radio button` | progress bar | `Progress bar` |
| group box | `group box` | separator | `separator` |
| unnamed graphic link | `Unlabeled<N>` | image map | `image map` |

Landmark words (engine resources): `Main`, `Navigation`, `Form`, `Banner`, `Complementary information`, `Content information`, `region`, `article` (+ DPUB: `chapter`, `abstract`, `table of contents`, `appendix`, `glossary`, …). Nested tables: `Nested Table with %s and %s, nesting level %d`. Position template `%1 of %2`; tree level ` level %d `.

### 7.4 State vocabulary [JAWS-BIN engine ControlState table, bit order = `CTRL_` flags in `HJConst_JSH`]

`checked` · `not checked` · `partially checked` · `Unavailable` (disabled) · `sub menu` · `Pressed` · `Not pressed` · `selected` · `multi line` · `expanded` · `collapsed` · `visited` · `Read Only` · `Required` · `invalid entry` · `Has Popup` · `Off` · `Current` / `Current Page` / `Current Step` / `Current Location` / `Current Time` / `Current Date` · `Sorted Ascending` / `Sorted Descending` · `Supports AutoComplete` · `Draggable` / `Grabbed` / `Droppable` · `Modal` · `Horizontal` / `Vertical` · `Editable`.

(aria-current → the `Current …` family; aria-haspopup → `Has Popup`; aria-invalid → `invalid entry`; aria-pressed → `Pressed`/`Not pressed`.)

### 7.5 Virtual-buffer container markers [JAWS-BIN `FsDomSrv_enu`] and their verbosity gates [JAWS-FILE `enu_Default_JCF`]

These are rendered **into the buffer** as line prefixes/standalone lines (the virtual cursor reads them as text):

| Structure | Start marker | End marker |
|---|---|---|
| List | `list of N items` (nested: `list of N items nesting level …`) | `list end` |
| Definition list | `definition list …` | `list end` |
| Table | `table with N columns and M rows` (+ `Summary: …`) | `table end` (nested: `table end nesting level N`) |
| Grid | `grid with N columns and M rows` | `grid end` |
| Tree grid | `tree grid with N columns and M rows` | `tree grid end` |
| Block quote | `block quote` (`block quote cited from <src>`) | `block quote end` |
| Frame | `frame` | `frame end` |
| Form | `form` | `form end` |
| Landmarks | `main region` / `navigation region` / `search region` / `banner` / `complementary information` / `content information` / `article` / `region` (named: name prefixed) | `<name/word> end` (e.g. `main region end`) |
| Group / fieldset | `group start <name>` | `group end <name>` |
| Tab panel | `tab panel start <name>` | `tab panel end` |
| Toolbar | `toolbar` (` with N controls`) | `toolbar end` |
| Figure / feed / log / note | `figure` / `feed` / `log` / `note` | `figure end` / `feed end` / `log end` / `note end` |
| Editable (contenteditable) | `Editable Section Start` | `Editable Section End` |

**⚠ JAWS says "N columns and M rows" (columns first); NVDA says "N rows and M columns" (rows first).** And JAWS marks ends (`list end`) where NVDA marks exits (`out of list`).

**Which markers actually appear depends on Virtual Cursor Verbosity** (`[VirtualCursorVerbosity]`, default level = **Medium**; flags High|Medium|Low):

- Always (H|M|L): table/grid, editable section.
- High+Medium (default **on**): list, blockquote, figure, feed, log, note, group, tab panel, toolbar, **named region, main, navigation, article**.
- High only (default **OFF** at Medium): **banner, complementary, content info, search, form landmarks**, frames, `clickable`, describedby prompt.
- Never: application/document region markers, element descriptions.

So out of the box, JAWS is *silent* about banner/contentinfo/complementary/search landmarks that NVDA announces — a systematic difference the bot must encode per-profile.

### 7.6 Virtual cursor navigation behavior

- **Page-load sequence** [`Default_JSS:6997-7042`, direct]: (window title spoken engine-side) → if landing on a form field: only `Press enter for Forms Mode` / `Forms Mode` → else **summary**: `Page has %1` composed from count fragments → `Page has 2frames, 3 Regions, 12 headings and 45 links` (note: no space before "frames" — fragment join quirk; `no links` when none; gated by "Announce Count of Links, Headings, etc" — default on) → **then auto Say All starts**: the shipped user layer `enu_virtual.jsi` sets `SayAllOnDocumentLoad=1` (overrides the base JCF's 0 — so JAWS *does* auto-read by default, like NVDA). Back/forward navigation: only `SayLine()`. While loading: `Loading page. Please wait.` / `Document loading...` (if Say All attempted early). `SkipPastRepeatedText=1` starts reading below repeated header/nav text.
- **Quick keys** [authoritative in-product help text `ie_jsm @msgBrowserVirtualHotKeyHelp1_L`]: `A` radio button · `B` button · `C` combo box · `D` different element · `E` edit · `F` form field · `G` graphic · `H` heading, `1–6` heading at level · `I` list item · `J` jump to line · `K` place marker · `L` list · `M` frame · `N` skip past links · `O` article · `P` paragraph · `Q` **main region** · `R` region · `S` same element · `T` table · `U` unvisited link · `V` visited link · `W` word-list word · `X` checkbox · `Y` glance highlight · `Z` division · `;` onMouseOver · `'` tab · `/` onclick element · `\` mailto link · `` ` `` slider · `-` separator · `=` flowTo. Shift+key = prior; `Ctrl+Insert+key` = element-list dialog; `Insert+F7/F6/F5` = links/headings/form-fields lists.
- **Wrapping**: default `[HTML] WrapNavigation=1` → at page end JAWS **wraps** and says `wrapping to top` / `wrapping to bottom` (status voice), then speaks the landing element. The "no more" messages only appear with wrap disabled — exact set [`ie_jsm`/`common_jsm`]: `No more <type> found.` / `No prior <type> found.` / `There are no <type> on this page.` (headings additionally `no next heading at level%1 in this section`).
- **Landing speech**: the landed line with its markers, e.g. `<text> heading level 2`; tables via quick-nav announce `table with N columns and M rows` then the first line.
- Document edges (arrowing): `top of file` / `Bottom of file` [`Default_JSM msg37/38`].
- **Tables** [`IA2Browser_jsm`/`Default_JSS`/QSM defaults — direct]: entering (PC cursor/forms side): `<caption> Table with N columns and M rows` (+ `, Summary: <s>`); leaving: `Leaving table`. Defaults: headers **before** cell content (`HeaderAndContentOrder`), coordinates **after** cell content (default on), header set = **Only Marked Headers**, **only the changed header** spoken while navigating. Table-nav commands (Ctrl+Alt+arrows): changed-axis header → cell content → `Row %1 of %2` / `Column %1 of %2` (jumps: `Column %2, Row %1` with both headers as `<colheader> <rowheader>`). Focus landing in a cell: changed row header → changed column header → cell → `column %1 row %2` (coords on this path only inside ARIA grids). Plain arrowing across a row boundary plays `Ascend.wav`/`descend.wav` + `Row %1`. Whether headers interleave during plain line-arrowing *within* a row: **not determinable from artifacts** — calibrate empirically. Sort change: `Sorted %1`. `Ctrl+Windows+J` jump to cell (`Couldn't jump to cell (%1,%2)`); outside: `Not in a table`.
- **Lists (focus/tab context)** [`common_jsm` + `IA2Browser_jss SelectionContextChangedEvent`, enabled in Chrome]: `list with %1 items` on entering via focus, `exit list` on leaving (buffer markers of §7.5 are the browse-reading equivalent).
- **Forms mode**: default is **sounds** (`boink2.wav` enter / `boink1.wav` exit, `[FormsMode] IndicateFormsModeWithSounds=1`); the phrases `forms mode on` / `forms Mode off` are spoken only when sounds are disabled. Auto forms mode ON by default (`AutoFormsMode=1`). Virtual cursor toggle: `use virtual PC cursor on/off` (per-tab in Chrome). Hint on relevant fields: `Press enter for Forms Mode`.
- New tab/window: `New tab page` / `New window` / `New browser window` then the focused element. Same-page link activation: `Moved to line %1` / `No move Occurred.` Link activation itself is silent (Enter simulates a mouse click; the new page's load sequence speaks).

### 7.6.1 Widgets, dynamics, alerts & dialogs [JAWS-FILE, direct unless noted]

- **Slider value change (focused, arrows)**: new value only (`ValueChangedEvent` → `Say(sObjValue)`); the full name+role announcement happens on landing/focus. Spin buttons same, with double-speak suppression.
- **Progress bars**: default **spoken percentages** every 5000 ms (`ProgressBarUpdateInterval`); focusable bars announce name + type + `%1 percent`. (Contrast NVDA: beeps by default.)
- **Closed combobox arrow selection**: new value + `%1 of %2`.
- **Treeview/expandable items**: JAWS speaks `opened`/`closed` on line reading and deliberately drops `expanded`/`collapsed` when both would apply.
- **Autocomplete/suggestions**: "secondary focus" mechanism — suggestion text + `%1 of %2` as you type; Chrome address bar speaks completed text + `selected`. (aria-activedescendant rides this mechanism — inferred.)
- **Position `%1 of %2`**: engine `PositionInGroup` from posinset/setsize — list items and radio buttons get it by default; radio state change re-announces the whole control.
- **Alerts (`role=alert`)**: alert **text only**, interrupting current speech — there is **no** `Alert!` prefix in the live path (`Alert!` exists only in the INSERT-based history replay `AnnounceLastAlert`).
- **Web dialogs (aria-modal)**: virtual cursor **auto-restricts** to the dialog and **auto-reads it with Say All**; ancestor walk speaks the dialog name, then the focused control. INSERT+T on demand: dialog name + `dialog`. Manual restriction toggle: `Dialog Restriction.` / `Unrestricted`.
- **`role=status`**: plain live-region text (no role word); minimum 200 ms between live updates (`SpeechQueueTimerThreshold=200`).
- **List item markers**: bullets are spoken by default with *distinct names* — `•` → `bullet`, `◦` → `white bullet`, `‣` → `triangular bullet` (`default_sbl` symbols file; `GeneralizeBullets=0` ships = distinguish types).

### 7.6.2 Say All (continuous reading) [JAWS-FILE, direct]

- Auto-starts after the page-load summary (§7.6 page-load sequence). Mode: **line at a time, without pauses** (`SayAllMode=0`, `LinePauses=0`).
- Composition = the active scheme (`Classic`) → link/heading indications ARE in the stream, container markers are buffer text so they're read. (The optional `Text With Sounds` / `Text Only` schemes exist precisely to strip them.)
- During Say All: caps not indicated, spelling/grammar errors ignored, quick-nav keys stay active — a heading jump mid-Say-All **suppresses the landing announcement and keeps reading**; left/right Shift skim back/forward.
- Stops on any key (`TypingInterrupt=1`); no spoken stop message.

### 7.7 Tutor hints & attribute indications

**Tutor hints** [`TutorialHelp_jsm/jss`] — spoken last (OT_TUTOR), **enabled at every verbosity level** (`TUTOR=1|1|1`), but in virtual cursor suppressed for everything except **buttons, check boxes, toggle buttons, links**:

- Links & buttons (virtual cursor or forms mode): `To activate press Enter.`
- Buttons (native ctx): `To activate press spacebar.` · toggle: `To toggle the state press spacebar.`
- Checkbox: `To check press Spacebar.` / `To clear checkmark press Spacebar.`
- Radio: `To change the selection press Up or Down Arrow.` · combo: `To change the selection use the Arrow keys.`
- Edit/password: `Type in text.` · read-only: `Use your reading keys to read the text.`
- Spin: `To set the value use the Arrow keys.` · listbox: `To move to an item press the Arrow keys.` · tree: `To move through or expand items use the Arrow keys.`

**HTML-attribute indications** [`enu_Classic_smf`, active scheme "Classic"; gated by `IndicateElementAttributes=1`]: `onclick` → `clickable` (but the *buffer* "Clickable Elements" indication is High-verbosity-only) · `aria-describedby` → `Use JawsKey+Alt+R to read descriptive text` · `aria-errormessage` → `Has Error` · `aria-details` → `Has Details` · `required` → `required` · `aria-sort` → `Sorted Ascending/Descending/Other` · `onmouseover` → `on mouse over` · `longdesc` → `Press Alt+Enter for Long Description` · `draggable/grabbed/droppable` spoken as-is · `aria-controls` → off by default · `flowto/flowfrom` → off by default.

### 7.8 Verbosity system — what to pin for automation [JAWS-FILE `enu_Default_JCF`, `enu_Chrome_jcf`]

- **Master verbosity** `[options] Verbosity=0` = **Beginner is the default** (0=Beginner most speech, 1=Intermediate, 2=Advanced least).
- `[OutputModes]` matrix (Beginner|Intermediate|Advanced; 1=long message, 2=short, 0=off): `SpeechLevel=1|2|2` (Beginner gets `_L` long message variants, others `_S` short — every message exists in both forms); dropped at Advanced: position/count, control group name, JAWS messages, (Chrome) control description; constant at all levels: control name/type, item state, tutor, access keys.
- **Virtual Cursor Verbosity** separate: High/Medium/Low, default **Medium** (§7.5 gates).
- Chrome-specific defaults [`enu_Chrome_jcf`]: `AnnounceLiveRegionUpdates=1`, list-context announcements enabled (`selectionContextFlags=0x100`), `VTUseVirtualPCCursor=1`, control description `1|1|0`.
- Other `[HTML]` defaults that shape output: `HeadingIndication=2` (say "heading and level") · `IdentifyLinkType=1` (say `same page link`/`Send Mail Link`; 0 = plain `link` for all) · `IdentifySamePageLinks=1` · graphics: labeled only (`IncludeGraphics=1`), all graphic links (`IncludeGraphicLinks=2`) · label preference `text,alt,title,label` (`FormFieldPromptOptions=0`, `LinkText=1`) · `WrapNavigation=1` · Speech scheme `Classic` (alternative schemes can replace role words with sounds — e.g. heading tones `enu_h1a.wav`–`h6b.wav` — never active by default).
- **Auto Say All on page load: ON as shipped.** Config layering matters: the base `enu_Default_JCF` has `SayAllOnDocumentLoad=0`, but the shipped **user layer** `enu_virtual.jsi` sets `SayAllOnDocumentLoad=1` and wins. (An earlier revision of this doc claimed JAWS doesn't auto-read — corrected.)
- **Punctuation default: `Most`** (CHM voice-adjustment help + Quick Settings help + `JAWSPunctuationEnabled=1`; per-symbol context masks in the shipped `default_sbl`). Contrast NVDA's default **Some** — the readers render symbols differently out of the box (JAWS at Most speaks dashes/parens that NVDA at Some passes silently).
- Assorted shipped defaults for the pinned profile: `DocumentPresentationMode=0` (Simple Layout) · `SayBlankForEmptyEdit=0` (conflicts with the scripted `blank` path — calibrate) · `IndicateSelected=2`, `SaySelectedFirst=1` (selection state first) · `GeneralizeBullets=0` (distinct bullet names) · `MSAAAlerts=3` (all alerts) · `VirtualDocumentLinkActivationMethod=0` (Enter = mouse click) · `SkipPastRepeatedText=1` · Web Verbosity default Medium · `FilterConsecutiveDuplicateLinks`: JCF ships 0 while Quick Settings help claims On — a genuine ship conflict, calibrate.

**Recommended pinned profile for the bot:** default everything (Verbosity=Beginner, VC verbosity=Medium, Classic scheme, wrap on, Flexible Web untouched) — it's what ships, and this document describes exactly that profile.

### 7.9 ARIA specifics in the scripts

- `aria-details`/comments: Chrome script `announceComment`/`GetDetailsIDs`; details indication `Has Details`; describedby read-back key `JawsKey+Alt+R` (`SayDescribedByText`).
- ARIA actions dialog: `Insert+Windows+A` (`DisplayARIAActions`, `Chrome_jss`).
- `role="application"`: `IsInsideARIAApplication()` disables virtual navigation (auto PC-cursor).
- Live regions: `SpeakLiveRegionEvent` (`Chrome_jss`) — filtered during Say All; `AnnounceLiveRegionUpdates=1` default (see §6.2).
- Reserved web-app keys honored via `data-at-shortcutkeys`.

---

## 8. VoiceOver (Safari/macOS)

Extracted from this Mac (macOS 26.5.2 / Darwin 25.5): VoiceOver phrase tables (`SCR*.loctable`), WebCore's shipped `Localizable.strings`, HIServices' `RoleDescriptions.loctable`, factory defaults from `ScreenReaderConfiguration.archived-scrconfig`, and the WebKit source for Safari's mapping layer. All obtained read-only; VoiceOver was never launched. **[VO-FILE]** unless marked **[WEBKIT-SRC]**.

### 8.1 Architecture — no virtual buffer

VoiceOver reads Safari's **live NSAccessibility (AX) tree**; there is no buffer/linearization step like NVDA/JAWS. The VO cursor walks elements (factory default: **DOM order**, not visual grouping), with caret browsing for text and an **interaction (drill) model** for containers: `Start/Stop Interacting` (VO+Shift+Down/Up), spoken `In` / `Out of`. Web tables are **flattened by default** (`WebTablesRequireInteraction=0`), containers auto-drill (`AutoDrillContainersEnabled=1`). VO cursor ⟷ keyboard focus sync is on both ways.

**The role word comes from a three-layer system** — critical for prediction:
1. **WebKit-supplied** AXRoleDescription for web-specific roles (from shipped WebCore strings, §8.2 col 1);
2. fallback: the **system table** keyed `AXRole:AXSubrole` (HIServices);
3. **VoiceOver-internal overrides** (e.g. web area → `web content`, web list → `list box`).
`aria-roledescription` replaces the role word verbatim [WEBKIT-SRC `AXCoreObject::roleDescription()`].

**Safari-side mapping** [WEBKIT-SRC]: ARIA/HTML role → `AXRole` + `AXSubrole` (`createPlatformRoleMap()`, `subrolePlatformString()`). Notable: **all landmarks, dialogs, articles, figures, list items, paragraphs → `AXGroup`** differentiated only by subrole (`AXLandmarkMain`, `AXApplicationDialog`, `AXDocumentArticle`…); toggle button → `AXCheckBox:AXToggle`; switch → `AXCheckBox:AXSwitch`; tab → `AXRadioButton:AXTabButton`; meter → `AXLevelIndicator`; treegrid → `AXTable`; heading level rides in `AXValue`.

**Name computation** [WEBKIT-SRC `accessibilityText()`/`title()`/`descriptionAttributeValue()`]: aria-labelledby > aria-label > `alt` become **AXDescription** (and suppress AXTitle); visible text/value becomes **AXTitle**; `title` attr → **AXHelp** (only promoted to description when no visible text); `aria-describedby`/`aria-description` → *extended description* (spoken per verbosity as custom content, not AXHelp).

### 8.2 Role vocabulary (spoken words)

WebKit layer: `link` · `heading` · `banner` · `navigation` · `main` · `complementary` · `content information` · `region` · `search` · `form` · `article` · `web dialog` · `web alert dialog` · `alert` · `application status` · `log` · `marquee` · `timer` · `note` · `document` · `math` · `tooltip` · `tab panel` · `feed` · `figure` · `highlighted` (`<mark>`) · `description list` · `term` / `description` · `definition` · `details` / `summary` · `output` · `file upload button` · `email field` / `telephone number field` / `URL field` / `number field` / `date field` / `time field` / `week and year field` / `month and year field` / `date and time field` · `color well` · `image map` · `list marker` · `separator` (`<hr>`).

System fallback: `button` · `toggle button` · `switch` · `checkbox` · `radio button` · `radio group` · `tab` · `text field` · `search text field` · `secure text field` · `text entry area` · `pop up button` · `combo box` · `menu button` · `list` / `content list` / `description list` · `table` · `cell` · `row` · `column` · `outline` / `outline row` (tree) · `image` · `group` · `slider` · `stepper` · `progress indicator` · `level indicator` · `busy indicator` · `tab group` · `toolbar` · `menu` / `menu item` · `dialog` · `sheet` · `popover` · `text` · `disclosure triangle` · `splitter` · `scroll area` / `scroll bar`.

VO overrides: page = `web content` (iframe: `frame`); web `<select multiple>`/listbox = `list box`.

### 8.3 State vocabulary (`SCRGeneral.loctable` master table)

`checked` / `unchecked` / `mixed` · `dimmed` (disabled) · `selected` / `unselected` · `expanded` / `collapsed` · `required` · `placeholder` · `editable` · `invalid data` / `invalid spelling` / `invalid grammar` (aria-invalid) · `current page` / `current step` / `current date` / `current time` / `current location` / `current item` (aria-current) · `has popup` + typed `menu pop up` / `list box pop up` / `dialog pop up` / `grid pop up` / `tree pop up` · `visited` · `misspelled` · `secure` · `busy` · `blank` · `empty` · `clickable` · `on` / `off` · `indeterminate` · `sort up` / `sort down` · `heading level %d` · `level %ld` · `Details` (aria-details) · `Error Message` (aria-errormessage) · `has data detector`.

### 8.4 Container / context / position phrases

- Entering/leaving: `Entering <name> <role>` / `Entering <name> <role> landmark` / `Leaving <name>` / `Leaving <name> landmark`; context prefix `In <container>,`; `end of <x>` · `end of list` · `end of table` · `entered list` / `exited list`.
- Lists: bookend `<role> <name> <N> items` (`1 item`/pluralized; long lists `, more than N`); `list item` · `list item %ld` · `list level %d` · nested `level %ld`, `sublist(s)` · `inner list` / `outer list` · `block quote level %ld`.
- Tables: `N rows, N columns` (**rows first**, like NVDA, unlike JAWS) · `row %lu of %lu` · `row %lu, column %lu` · `column %lu of %lu` · `spans %lu columns/rows` · `empty cell` / `blank` · header nav: `No header available` / `Out of headers`.
- Interaction: `In` / `Out of` · `Cannot go right any more` (etc. per direction).
- Frames: `frame %ld`.

### 8.5 Page load & summary

- Load announcement: **`<Title> loaded.`** (+ "Web area loaded" sound cue). Factory default **auto-speaks the page** after load (`AutomaticallySpeakWebPage=1` — like NVDA/JAWS say-all; the alternative setting is "Speak web page summary").
- Page summary phrase set: `Page has` + pluralized counts (`%lu headings`, `%lu links`, `%lu visited links`, `%lu non-visited links`, `%lu form controls`, `%lu text fields`, `%lu buttons`, `%lu images`, `%lu tables`, `%lu landmarks`, `%lu live regions`, `%lu articles`, `%lu frames`), joined with `, `.
- Link-open feedback: `Opened link in new tab` / `…new window` / `…new background tab` / `…preview page`. History: `Loading previous location…`.
- Access keys: `Access key available: '%@'`; autofill: `<field> with autofill menu`.

### 8.6 Interaction hints (= JAWS tutor messages; ON by default, 0.5 s delay)

Assembled as `You are currently on a <role>. ` (+ `, inside of web content.` variants) + per-role body; `@VOCommand(...)` resolves to the current binding (default modifier `Control-Option`):

- Link: `To click this link, press Control-Option-Space.` · Button: `To click this button, press …`
- Checkbox: `To select or deselect this checkbox, press …` · Switch: `To toggle this switch, press …` · Radio: `To select this option, press …`
- Pop-up button: `To display a list of options, press …` · Combo box: `Type text or, to display a list of choices, press …`
- Text field: `To enter text in this field, type.` · Secure field: `This is a secure text field. Text typed into this field will not be displayed and will not be spoken by VoiceOver.`
- Group/web area/table/list/slider: drill-in instructions (`To interact with items in this group, press VO-Shift-Down Arrow.` etc.); slider while interacting: `To change the value, press Control-Option and then Left Arrow or Right Arrow.`
- Generic: `This item is dimmed.` · `This item has no action available.` · `This item has a help tag.`

### 8.7 Rotor, Quick Nav & boundary behavior

- **Web rotor** (VO+U): factory-enabled lists = Links, Headings, Form Controls, Tables, Landmarks, Frames (Buttons/Images/Text Fields/Lists/Live Regions etc. present but disabled).
- **Single-key Quick Nav map** (factory bindings): `h` heading · `l` link · `b` button · `t` table · `x` list · `g` graphic · `f` text field · `c` checkbox · `r` radio group · `n` landmark · `j` control · `d` different item · `v` visited link · `m` same heading level · `1–6` heading levels (Shift+key = previous). Toggle announcements: `Single-key Quick Nav on/off`, `Arrow-key Quick Nav on/off`.
- **Boundary messages** (per element type): `<Type> not found` · `First <type>` · `Last <type>` (e.g. `Heading not found`, `First heading`, `Last heading`; `Form element not found` for controls). Wrap cues are **sounds** (legend names: `Wrapped to first item`, `Wrapped to last item`, `Limit reached`, `Boundary reached`).
- VoiceOver lifecycle: `VoiceOver on` / `VoiceOver off`.

### 8.8 Live regions & notifications [WEBKIT-SRC + VO-FILE]

- WebKit defaults per role: alert/alertdialog → assertive; log/status → polite; timer/marquee → off; `aria-relevant` default `additions text`. Posted as `NSAccessibilityLiveRegionCreated/ChangedNotification`; page loads post `NSAccessibilityLoadCompleteNotification` from the UI process (so VO can't miss them); value/checked/invalid/current/expanded changes each have dedicated notifications; `ariaNotify`-style announcements post at high priority.
- VO factory `WebObserveLiveRegions=1`; spoken content = the changed text itself (no wrapper phrase exists in any loctable — inferred). Per-item toggle feedback: `Live region on for current item` / `off …`.

### 8.9 Factory defaults to pin (decoded from the archived config)

Verbosity **High** · Punctuation **Some** (same as NVDA, unlike JAWS's Most) · Typing echo **Characters and Words** · Hints ON, 0.5 s · Web navigation **DOM order** · Auto-speak new pages **ON** · Live regions **ON** · Web tables flattened (no interaction required) · Caret browsing ON · Table headers spoken ON · `link` attribute spoken ON · Text attributes NOT spoken · Keyboard commander OFF.

### 8.10 Capture & calibration — the local oracle

VoiceOver ships a full AppleScript surface (`VoiceOver.sdef`, `NSAppleScriptEnabled=true`): app properties include **`last phrase`** (with `content` text, `save`, `copy to pasteboard`), `vo cursor` (move by direction/into/out of, `text under cursor`, `perform action`), and **`perform command "<English command name>"`** (~530 names, e.g. `"find next heading"`). Gated by the Utility checkbox "Allow VoiceOver to be controlled with AppleScript".

```applescript
tell application "VoiceOver"
    perform command "find next heading"
    set phrase to content of last phrase   -- exact rendered utterance
end tell
```

This makes VoiceOver the **easiest oracle of the three**: predictions from §8.2–8.7 can be validated end-to-end on this machine (guidepup's VoiceOver driver automates the same surface). The one thing the static extraction cannot give is the **assembly order** of name/value/role/state per verbosity (the composition engine is in the dyld-cached binary) — pin it with a one-hour `last phrase` calibration run, then freeze.

---

## 9. NVDA vs JAWS vs VoiceOver: automation-relevant matrix

| Dimension | NVDA | JAWS | VoiceOver |
|---|---|---|---|
| Web API | IA2 (both engines), shared C++ backend `gecko_ia2.cpp`; UIA only when injection impossible (`AllowUiaInChromium`) | IA2 via per-browser FSDom drivers (`FsDomNodeChrome`); UIA/IAText drivers for special cases. **Same Chromium IA2 tree as NVDA** | macOS NSAccessibility (AX) tree from Safari/WebKit |
| Document model | Flat virtual buffer: text + control-field tree, offset-addressed; 100-char lines | FSDOM → XML virtual buffer with rendered document lines; 150-char lines | **No buffer** — VO cursor walks the live AX tree (DOM order default); interact/drill model for containers |
| Verbalization source | Central Python (`speech.py`) — deterministic, source-readable | Engine string tables + scripts + `.jsm` message files — user-customizable (Schemes, Flexible Web) | `.loctable` phrase tables + composition engine in binary (order needs local calibration) |
| Utterance order (focus) | content-first for most widgets; states **before** role for links (`visited link`) | always name → role → states → value → description → position → tutor hint | words extracted; assembly order **calibrate via `last phrase`** (§8.10) |
| Headings | `heading` + `level 2` (role + separate level item) | single phrase `heading level 2` | `heading level 2` phrase (level rides in AXValue) |
| Lists | `list  with 4 items` … `out of list` | buffer: `list of 4 items` … `list end`; focus context: `list with 4 items` … `exit list` | bookends `<role> <name> N items` … `end of list`; `In list,` context prefix |
| Tables | `table with **3 rows and 4 columns**` (rows first); cell coords **before** content | `table with **4 columns and 3 rows**` (columns first); coords **after** content | `N rows, N columns` (**rows first**, like NVDA); flattened by default; `row R of N`, `spans N columns` |
| Landmarks by default | All announced (`banner landmark`, `main landmark`…); exits silent | Only main/navigation/article/named regions at default Medium verbosity; banner/contentinfo/complementary/search/form **silent**; ends marked (`main region end`) | all landmark words spoken (`banner`…`content information`) via `Entering <name> <role> landmark` / `Leaving …` |
| Page load | Title+states, no summary; **auto-reads page** (say-all default on) | Summary `Page has Nframes, N Regions, N headings and N links`, **then auto-reads too** (user-layer `SayAllOnDocumentLoad=1`) | `<Title> loaded.` + **auto-speaks page** (factory); summary mode optional (`Page has …` counts incl. visited/non-visited links) |
| Punctuation default | **Some** (dashes/parens silent) | **Most** (dashes/parens spoken) | **Some** (same as NVDA) |
| Progress bars | Beeps (default), pitch-encoded | Spoken percentages every 5 s | `progress indicator` / `busy`; value `N percent.` |
| Role word placement (line reading) | After content for widgets is content-first only on focus/quick-nav; entries precede content when arrowing (`link  <text>`) | Links: `Link ` **prefix**; form controls: name→type→state; headings: after text (weak — calibrate) | element-at-a-time (no line packing); role word position per assembly order — calibrate |
| Wrapping on quick-nav | No wrap; `no next <type>` | Wraps by default with `wrapping to top` / `wrapping to bottom` | no wrap by default; `First/Last <type>`, `<Type> not found`; wrap cues are sounds |
| Quick keys (differences) | `d` landmark, `q` blockquote, `a` annotation, `w` spelling error, `v`/`u` visited/unvisited | `R` region, `Q` main region, `A` radio button, `W` word-list word, `;` onMouseOver, `/` onclick, `Z` division; `V`/`U` same | single-key QuickNav: `h` heading, `l` link, `x` list, `n` landmark, `f` text field, `r` radio group, `d` different item, `m` same level |
| Interaction hints | None | Tutor hints on links/buttons/checkboxes even in virtual cursor (`To activate press Enter.`) | ON by default after 0.5 s (`To click this link, press Control-Option-Space.`) |
| Mode change indication | Sounds (focusMode/browseMode.wav) | Sounds (boink2/boink1.wav); phrases only if sounds off | n/a (interact model: `In` / `Out of`) |
| Empty edit | speaks placeholder / `blank` | `blank`, then `placeholder <text>` | `blank` / `empty` state words |
| Config surface | Document formatting + presentation settings (defaults §5.3) | Verbosity (default **Beginner**) × Virtual Cursor Verbosity (default **Medium**) × OutputModes matrix × Schemes × Flexible Web (§7.8) | Verbosity High + web navigation prefs; factory defaults §8.9 |
| Determinism for a bot | High — pin config, predict from source rules | High *for the pinned default profile* — strings are fixed in engine tables/`.jsm`; behavior-level timing still needs empirical validation | Strings extracted; assembly order calibratable **locally on this Mac** via AppleScript `last phrase` — best oracle of the three |

---

## 10. Capturing utterances in automation

Ranked by fidelity for the WCAG bot's verification layer:

### NVDA (all [SRC])

1. **Spy synth driver + Robot remote server — what NVDA's own system tests use.** `tests/system/libraries/SystemTestSpy/speechSpySynthDriver.py` is a null synth receiving the final post-processed `SpeechSequence`; `speechSpyGlobalPlugin.py` exposes remote keywords over `RobotRemoteServer`: `get_last_speech`, `get_speech_at_index_until_now`, `get_next_speech_index`, `wait_for_specific_speech`, `wait_for_speech_to_finish`. Sequences are joined `\n`-per-utterance, items two-space separated. **Adopt this wholesale** — it also solves the "speech settled" problem (`wait_for_speech_to_finish`). Chrome harness exists too: `tests/system/libraries/ChromeLib.py`.
2. **Extension points** (add-on/globalPlugin): `speech.extensions.filter_speechSequence` / `pre_speechQueued` tap every utterance in-process.
3. **Log parsing**: `nvda.exe --log-level=debug -f <logfile>` — every sequence logged as `Speaking [...]`. (The Gemini doc's `-c/-s/--log-file` flags are wrong; `-s` is secure mode, which *disables* logging.)
4. **Speech Viewer** — human debugging only.
5. **Controller client** (`nvdaControllerClient.dll`) — *injects* speech/queries NVDA; cannot capture NVDA's own output. Use only for liveness checks (`nvdaController_testIfRunning`).
6. **guidepup** (`@guidepup/guidepup`) — drives NVDA with OS-level keys and exposes `lastSpokenPhrase()`; the right actuation layer to pair with 1–3. `@guidepup/virtual-screen-reader` is a DOM-side *simulation* — useful as a fast pre-check, but it is not NVDA and must not be the ground truth.

### JAWS

No supported speech-capture API in the extraction. Options, best first:

1. **JAWS Inspect** (commercial, speech-text export) — purpose-built for exactly this.
2. **Script-layer tap** — confirmed feasible from the extraction: the script layer is plain-text and user-extensible (`.jss` compile to `.jsb`), all script-side phrases live in editable `.jsm` files, and scripts can override event handlers (`FocusChangedEventEx`, `SayObjectTypeAndText`, `SpeakLiveRegionEvent`). A custom overlay script can mirror everything it speaks to a file. Caveat: some assembly happens engine-side (the `SayObjectTypeAndText` builtin), so a tap sees events/strings, not the final synth stream — validate coverage against audio once.
3. Braille viewer scraping · audio + STT (last resorts).

When predicting JAWS strings, remember the `_L`/`_S` message pairs: **Beginner verbosity (the default) speaks the long `_L` variants**; Intermediate/Advanced speak `_S`. Assertions must target the pinned profile's variant (§7.8).

### VoiceOver (all [VO-FILE], runs on this Mac)

1. **AppleScript `last phrase`** — the built-in oracle: enable "Allow VoiceOver to be controlled with AppleScript" in VoiceOver Utility, then `perform command "<English name>"` (~530 commands: `"find next heading"`, `"read current item"` …) / `move vo cursor`, and read `content of last phrase` for the exact rendered utterance. `save` can archive phrases to files. See §8.10 recipe.
2. **guidepup** drives the same surface (its VoiceOver driver automates enabling + key injection + `lastSpokenPhrase()`), and runs on macOS CI hosts.
3. Safari needs no special flags — the AX tree always exists for AT clients; keep the page in the foreground.

### Browser/launch requirements

- Headed session (SRs need HWNDs + WinEvents; headless has no accessible window).
- `--force-renderer-accessibility` for Chromium so the AX tree exists without the `WM_GETOBJECT` handshake; disable background throttling flags for live-region tests in background scenarios (though NVDA drops background-tab live events regardless).
- Firefox: `accessibility.force_disabled=0`.
- Send **OS-level** input, never CDP synthetic keys (§1).
- Await speech settle (spy keyword) between actions; never fixed sleeps.

---

## 11. Simulator spec — implementing tests that mimic the readers

This section turns §§2–7 into an implementable design. The test harness has two halves: a **predictor** (per reader: tree + action → expected utterance items) and an **assertion layer** (compare against captured or simulated output). Everything below is directly traceable to the cited rules above.

### 11.1 Input model

The predictor consumes a captured accessibility tree of the page (per node):

```
role, xmlRoles[]                     // ARIA role tokens + native mapping
name, nameIsExplicit                 // accname result + provenance (aria-label/labelledby vs content)
description, descriptionFrom         // describedby vs aria-description vs title
states{checked, pressed, expanded, selected, required, invalid, readonly,
       disabled, visited, current, haspopup, sorted, multiline, on/off…}
value, valueText                     // sliders/spins/edits
level, posInSet, setSize
placeholder, roleDescription, keyShortcuts, errorMessageText
table{rowCount, colCount, cellRow, cellCol, spans, headerCellRefs, isLayoutGuess}
liveProps{live, atomic, relevant, busy}
display                              // CSS display → block/inline (NVDA line model)
textRuns[], childOrder               // rendered text + embed positions
hidden (aria-hidden / display:none / visibility)
```

This matches what both readers actually receive over IA2 (§1.1). `nameIsExplicit` and `display` are load-bearing and easy to forget — the first flips NVDA's content-replacement rule (§2), the second drives line segmentation (§2.1).

### 11.2 Reader state (all readers)

```
cursor            // (node, offset) — virtual caret
containerStack[]  // open containers at cursor (list/table/landmark/blockquote/…)
tableCache        // {tableId, row, col, rowSpan, colSpan} — last spoken cell
levelCache        // last spoken tree/list level
mode              // browse/virtual ⟷ focus/forms
propertyCache{}   // per-object last-spoken props (drives CHANGE deltas)
```

### 11.3 NVDA predictor (per action)

```
buildBuffer(tree):                        # §2, §2.1
  drop hidden subtrees; replace content of explicit-named content-roles with the name
  drop whitespace-only text; give empty interactive nodes " "
  mark isBlock per display/role rules; lines = hard breaks + block edges + 100-char word wrap

downArrow():                              # §3.3, §3.4
  newStack = containers(cursorLine)
  say  [exits: "out of X" for stack-newStack, deepest first, skip landmarks]
  say  [entries per §3.3 table: "list  with N items", "table with R rows and C columns",
        "<word> landmark", "block quote", …]
  say  [line content with inline fields: entry order name→(states|role)→(role|states)→…;
        links: states before role; cells: headers/coords per tableCache diff]
  update caches; if line is whitespace: say "blank"

quickNav(key):                            # §5.1
  target = next(type) else say "no next <type>"; NO exits; content-first for most
  say target line (containers: first line only)

tab():                                    # §3.2
  say [FOCUSENTERED for each newly entered ancestor: name + role (dialog/grouping/list)]
  say [name, role*, states, value|lineText|"selected …"|placeholder,
       description, shortcut, "N of M", "level N", errorMessage]   * role-suppression list §3.1

activate(el):                             # §6.3
  say delta only: "checked"/"not checked"/"pressed"/…

liveUpdate(region, text):                 # §6.1
  if not activeTab or live=off or busy: silence
  else say text (atomic: whole container), priority by politeness

normalize(items):                         # §3.8
  symbols at level SOME; \n→space; join items with two spaces for display
```

### 11.4 JAWS predictor (per action) — pinned default profile (§7.8)

```
buildBuffer(tree):                        # §7.1, §7.5
  Simple Layout lines (150-char); render container markers as text lines
  ("list of N items"/"list end", "table with C columns and R rows"/"table end",
   landmark markers per Medium-verbosity gate — banner/contentinfo/search/form SILENT)

downArrow():
  say line text with say-time markup:
    links: "Link " PREFIX before link text          (§7.2.1 — strong)
    form controls on line: name → type → state      (§7.2.1 — direct)
    headings: text + "heading level N"              (weak — CALIBRATE)
  row-boundary crossing in tables: sound + "Row N"; coords AFTER content (§7.6)

quickNav(key):                            # §7.6
  next(type) else WRAP + "wrapping to top/bottom" then landing line
  (message set only if WrapNavigation=0: "No more <type> found.")

tab()/focus():                            # §7.2
  say [ancestor containers outer→inner (unnamed regions skipped)]
  say [name, role (roledescription wins), states, value|"blank"?, "placeholder"+text,
       description, "N of M", tutor hint ("To activate press Enter."), access key]
  drop description/position at Advanced verbosity; _L vs _S message variants by verbosity

pageLoad():                               # §7.6 sequence
  title → "Page has Nframes, N Regions, N headings and N links" → SayAll from top

liveUpdate():                             # §6.2
  min 200ms spacing; suppressed during SayAll; text only

normalize(items):                         # §7.8
  punctuation MOST; distinct bullet names; join per scheme voices
```

### 11.5 VoiceOver predictor (per action) — factory defaults (§8.9)

```
model(tree):                              # §8.1 — no buffer
  walk the AX tree in DOM order; role word via 3-layer lookup
  (WebKit string → AXRole:AXSubrole table → VO override); aria-roledescription verbatim
  name/desc per §8.1 (aria-label suppresses visible text into AXDescription)

nextElement():  (VO+Right / auto-read)
  say [container transitions: "Entering <name> <role> [landmark]" / "Leaving <name>",
       "In <container>," prefix where applicable]
  say [element: words from §8.2/8.3; assembly order CALIBRATE (§8.10);
       tables: "row R of N" etc.; lists: "<role> <name> N items" bookends]
  after 0.5s: hint ("You are currently on a link. To click this link, press …")

quickNav(key):                            # §8.7 single-key map
  next(type) else "<Type> not found" / "First <type>" / "Last <type>" (no wrap; sound cues)

pageLoad():                               # §8.5
  "<Title> loaded." → auto-speak page from top (factory)

liveUpdate(region, text):                 # §8.8
  role defaults: alert=assertive, status/log=polite; say text (no wrapper phrase)

normalize(): punctuation SOME; typing echo chars+words
```

### 11.6 Assertion strategy

1. **Compare item sequences, not flat strings** — NVDA's own harness does this; JAWS items map to output-type calls (OT_CONTROL_NAME, OT_TUTOR…), each independently gated by verbosity.
2. **Model position history** — the same target yields different speech depending on the previous cursor position (exits, table caches, level caches). Fixtures must declare a starting position and action sequence, not just a target element.
3. **Tag every expectation** with its confidence from this doc: `[SRC]`/`[JAWS-FILE]` rules can fail the build; `weak/calibrate` rules warn until the one-time empirical calibration (below) promotes them.
4. **Calibration list** (run once against real readers, then freeze): JAWS heading-marker side (§7.2.1) · JAWS header interleaving in plain arrowing (§7.6) · JAWS `SayBlankForEmptyEdit` conflict (§7.8) · JAWS live-region queue behavior (§6.2) · NVDA/JAWS dialog auto-read ordering (§6.4, §7.6.1) · `FilterConsecutiveDuplicateLinks` ship conflict · **VoiceOver assembly order** (§8.10 — runnable on this Mac today via AppleScript; NVDA/JAWS need a one-time Windows run).

### 11.7 Worked fixtures (predictions from this doc, default profiles)

**F1 — `<input aria-label="Search" required aria-invalid="true" placeholder="type query">`, Tab onto it:**
- NVDA: `Search  edit  required  invalid entry  type query`
- JAWS: `Search` `Edit` `Required` `invalid entry` `placeholder` `type query` `Type in text.`
- VoiceOver: words `Search` `text field` `required` `invalid data` + hint `To enter text in this field, type.` (order: calibrate)

**F2 — `<ul>` of 3 links, arrow down through it:**
- NVDA: `list  with 3 items  bullet  <text1>  link` → `bullet  <text2>  link` → … → `out of list  <next content>`
- JAWS: `list of 3 items` → `bullet  Link <text1>` → … → `list end` (Link-prefix strong; bullet names distinct)
- VoiceOver: `Entering list` / `list 3 items` bookend → per item `<text1> link` (+hint after 0.5 s) → `end of list`

**F3 — `<table>` 2×2 with column headers, enter + arrow:**
- NVDA: `table  with 2 rows and 2 columns  row 1  column 1  <A1>` → (ctrl+alt+→) `<ColB header>  column 2  <B1>`
- JAWS: `table with 2 columns and 2 rows` → cell reading: `<ColB header>  <B1>  column 2 row 1` (headers before content, coords after; grid-gated on focus path)
- VoiceOver: `table 2 rows, 2 columns` (flattened by default) → cell: `<B1> <ColB header> row 1 of 2` phrasing set (order: calibrate)

**F4 — polite live region text change to "Saved":**
- NVDA: `Saved` (queued, NORMAL priority) · JAWS: `Saved` (≥200 ms after previous update) · VoiceOver: `Saved` (polite; no wrapper phrase)

**F5 — `<main>` landmark entry while arrowing:**
- NVDA: `main landmark  <line>`; leaving: silence · JAWS: `main region` line, later `main region end` (banner/search equivalents: silent at default verbosity) · VoiceOver: `Entering main landmark` … `Leaving main` (all landmark types spoken, incl. banner)

---

## 12. Corrections: confirmed errors in the Gemini docs

Do **not** rely on these claims from the five extraction docs (each verified false against source/binaries):

| Claim in Gemini docs | Reality |
|---|---|
| NVDA has `chromium_ia2.cpp` / Python `Chromium_ia2` class | One shared backend `gecko_ia2.cpp` for Gecko *and* Blink; Chromium Python class is `ChromeVBuf` (`NVDAObjects/IAccessible/chromium.py`) |
| `VBuf_createBufferBinding()`, `VBufStorage_findControlFieldNodeByAttributes()` | Real exports: `VBuf_createBuffer`, `VBuf_findNodeByAttributes` |
| NVDA is "always linearized (simple layout)" | "Use screen layout" is default **on** (NVDA+V) |
| NVDA page-load summary "Has 4 landmarks, 12 headings, 35 links" | JAWS behavior, not NVDA |
| NVDA speech log via `nvda.exe -c <cfg> -s --log-file <path>` | Wrong flags; use `--log-level=debug -f <file>`; `-s` = secure mode |
| JAWS quick keys: Q=blockquote, M=non-visited link, ";"=landmark, A=annotations, W=structural | JAWS: Q=main region, M=frame, R=region/landmark, A=radio button; those were NVDA bindings mixed in |
| `IA2_EVENT_TEXT_INSERTED=0x113`, `REMOVED=0x114` | 0x11E / 0x11F |
| `fsaria.dll` "dedicated ARIA engine" | No such file in JAWS 2026 |
| `WindowHasNativeUIASupport=0x4000000` | INI documents `0x20000` |
| `aria-haspopup` via `IA2_STATE_SUPPORTS_AUTOCOMPLETION` | It's the `haspopup` object attribute |
| `content-visibility:auto` content absent from buffer until scrolled | Outdated (~Chrome 90+): only `content-visibility:hidden` is excluded |
| Single-mutation `role="alert"` insertion always ignored | Alerts fire an alert event and are announced; pre-existing-container rule applies to plain `aria-live` |
| `kAXModeBasic = 0` | Default AXMode is *empty*; kAXModeBasic is a nonzero bundle |
| JAWS `TL_*`/`AA_*`/`CS_*` hex flag values; "INSERT+F11 details"; `OPT_AUTOFORMSMODE_THRESHOLD`; all ms timing numbers | Reconstructions/inventions — concepts partly real, specifics unverified |
| JAWS heading sounds (`enu_h1a.wav`…) presented as default behavior | The files ship only inside optional Speech & Sounds Schemes (e.g. TextWithSounds); the default `Classic` scheme speaks `heading level N` |
| JAWS "Screen Layout is the default" | `DocumentPresentationMode=0` = **Simple Layout** is the shipped default (Quick Settings help confirms); Screen Layout is the non-default mode |

Also treat with caution (unverifiable): all "reverse-engineered" JAWS C++ function bodies (names are real binary strings; signatures/bodies are speculation), "JAWS integrates MathCAT", "binds directly to Chromium internals".

---

## 13. Open gaps (work queue for the bot)

1. **Empirical calibration runs** — the string inventories are source-verified for all three readers; what remains is *sequencing/timing* confirmation (§11.6 calibration list). **VoiceOver can be calibrated on this Mac today** (AppleScript `last phrase`, §8.10). NVDA (spy synth + guidepup) and JAWS (script tap / JAWS Inspect) need a one-time Windows run.
2. **JAWS capture harness** — prototype the custom-script tap (§10) or JAWS Inspect.
3. **Config profiles** — canonical `nvda.ini` (§5.3), JAWS settings snapshot (§7.8), and VoiceOver defaults (§8.9 — factory already extracted) checked into the bot repo; assertions are only valid against pinned profiles.
4. **Table navigation speech contract** (ctrl+alt+arrows) — both readers' header re-announcement rules are modeled (§3.6, §7.6) but need golden tests.
5. **Focus-mode dynamics** — combobox expansion/suggestion counts, slider value echo, aria-activedescendant, typing echo — model + verify.
6. **Dialog open speech** (aria-modal: title + role + first focus) — verify ordering empirically for both readers.
7. **WCAG mapping** — link each assertion template to success criteria (4.1.2 Name/Role/Value, 4.1.3 Status Messages, 1.3.1 Info & Relationships, 2.4.1/2.4.6 headings & labels).
8. **Localization & versioning** — en-US pinned; re-verify on NVDA/JAWS/browser upgrades (line-number cites are version-fragile by design; JAWS strings can drift per release).
