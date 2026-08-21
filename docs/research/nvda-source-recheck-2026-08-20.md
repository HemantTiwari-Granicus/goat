# NVDA source re-check — 2026-08-20

**What happened.** `nvaccess/nvda` was cloned at the pinned commit `4c2ce75b` and every `[SRC]`
citation in [`packages/at-vocab/src/data/nvda.ts`](../../packages/at-vocab/src/data/nvda.ts) was
re-opened against it. This closes Tier 1.1 of
[`screen-reader-data-gaps.md`](./screen-reader-data-gaps.md).

**Headline: every line-number citation resolved exactly. Eight of the tables built on them were
wrong, and all eight were wrong in the over-confident direction** — the package predicted a reader
saying less than it says, or saying something it does not say. Both shapes produce the same failure
in production: a correct page called defective, filed against a reader nobody in this repo can run.

The re-read was made mechanical rather than manual, because a manual re-read produces one more
person's word for it — and one person's word is exactly what was already there, twice over.

| | |
|---|---|
| Extractor | [`packages/at-vocab/scripts/extract-nvda-source.py`](../../packages/at-vocab/scripts/extract-nvda-source.py) — parses NVDA's `role.py`, `state.py`, `aria.py`, `processAndLabelStates.py`, `configSpec.py` with `ast`. Imports nothing from NVDA, so it runs on any machine |
| Snapshot | `packages/at-vocab/src/data/nvda-source.snapshot.json`, stamped with the commit SHA |
| Gate | [`packages/at-vocab/test/nvda-source.test.ts`](../../packages/at-vocab/test/nvda-source.test.ts) — 32 assertions, runs inside `pnpm test` |

Regenerating it against a different checkout is one line; the test's SHA assertion is what stops a
snapshot taken from the wrong commit passing quietly.

```bash
python3 packages/at-vocab/scripts/extract-nvda-source.py ~/at-sources/nvda > packages/at-vocab/src/data/nvda-source.snapshot.json
```

**Is the gate real?** Thirteen mutations were run against it — one re-introducing each defect
below, plus three attacking the snapshot itself. **All thirteen were caught.** The first pass caught
only 3 of 4: `NVDA_SELECTABLE_ROLES` was pinned by a substring check, which cannot notice a member
being *added*. The extractor now reduces NVDA's `if role in (...)` branches to data keyed by the
state each one guards, so those sets are compared as sets.

That near-miss is this repo's own lesson arriving on schedule: *a mutation proves a test is not
vacuous; it does not prove a property is exhaustively enforced.* It was true again here.

| Attack | Caught by |
|---|---|
| Each of the 8 defects re-introduced | the table it belongs to |
| A state word, landmark word or `aria-haspopup` word paraphrased | the label diffs |
| Snapshot regenerated from the **wrong commit** | the `PIN_NVDA` SHA assertion |
| Snapshot with an **emptied** table | the non-empty assertions (3 failures) |
| Upstream table emptied, then re-extracted | the extractor refuses to emit, rather than writing `[]` |

---

## The trap that caused most of it

NVDA's `aria.py` contains `ariaRolesToNVDARoles` — a dict from ARIA role tokens to NVDA roles. It
looks exactly like the mapping this package needs. **It is not used by Chrome or Firefox.** Grep
says it is read only by `virtualBuffers/MSHTML.py`, `NVDAObjects/IAccessible/MSHTML.py` and
`NVDAObjects/UIA/web.py` — the legacy Internet Explorer and UIA paths.

The path that actually runs on `chromium-ia2` — the substrate this package pins — is:

```
web role  ──Chromium──▶  MSAA/IA2 role  ──NVDA──▶  Role enum  ──▶  spoken label
            MSAARole()                   IAccessibleHandler        _roleLabels
            ComputeIA2Role()             + gecko_ia2.py fix-ups
```

The two tables disagree on real cases. `ariaRolesToNVDARoles` sends both `menuitemcheckbox` and
`menuitemradio` to plain `Role.MENUITEM` ("menu item"); the real path yields `CHECKMENUITEM`
("check menu item") and `RADIOMENUITEM` ("radio menu item").

That crossing is now written down as `NVDA_ROLE_TOKEN_TO_ENUM` instead of being assumed, which is
what made the eight defects visible at all. The old tables mixed role-token keys with NVDA-enum
facts and there was no place the mismatch could show.

---

## The eight defects

Severity is "what a wrong prediction costs", not how hard it was to spot.

### 1. A determinate progress bar's value was silenced — *high*

`NVDA_SILENT_VALUE_ROLES` contained `progressbar`. NVDA's `silentValuesForRoles`
(`role.py:555-562`) contains `Role.BUSY_INDICATOR`, which is a **different role**:
`roleAndStateSpecialCases.transformRoleStates` rewrites `PROGRESSBAR` to `BUSY_INDICATOR` only when
the bar is indeterminate.

So NVDA does read "42 percent" on a normal progress bar. The package predicted silence — meaning a
ticket saying "NVDA never announces the progress value" would have been explained away as NVDA's
design and closed, instead of being investigated as the page defect it probably is.

### 2. `multi-select` was predicted at a profile that never speaks it — *high*

`aria-multiselectable` sat in `NVDA_STATE_WORDS` as an ordinary spoken word. `reportMultiSelect`
ships **false** (`configSpec.py:139`), and `_processPositiveStates` discards `MULTISELECTABLE`
outright when it is off.

The word is real; the announcement is not, at the shipped profile. This is precisely the ticket
shape the package exists to abstain on — it is now in `NVDA_DEFAULT_SUPPRESSED` as
`verbosity-gated`.

### 3. The `not selected` rule was invented — *high*

The reference said NVDA speaks `selected` / `not selected` only while a multi-selection exists, and
`AxNodeFacts.multiSelectionActive` existed to carry that. NVDA's source has no such condition.
`_processNegativeStates` asks four different questions: is the node `SELECTABLE`, is it
`FOCUSABLE`, is this a focus event, and is the role one of seven.

The mistake was easy to make, because a config flag named `reportMultiSelect` really does exist —
it governs whether the words "multi-select" are spoken, not whether "not selected" is. Two
behaviours one word apart.

The missing half was worse than the wrong half: `_processPositiveStates` **drops positive
`selected`** on list items, options, tree items, menu items, rows and checkboxes when the node is
selectable, because focus already implies selection there. A focused, selected list item does not
say "selected". Nothing modelled that at all.

`multiSelectionActive` is replaced by `selectable` and `focusable`, which is what NVDA reads.

### 4. `menuitemradio` was predicted silent on focus — *medium*

`silentRolesOnFocus` (`role.py:539-552`) contains `Role.CHECKMENUITEM` and **not**
`Role.RADIOMENUITEM`. NVDA does say "radio menu item" on focus while staying silent for a checkable
one.

It looks like an upstream oversight. It is still what ships, so it is what the package must
predict.

### 5. `tab` could never say `not selected` — *medium*

`NVDA_SELECTABLE_ROLES` contained `tab`. `Role.TAB` is not in NVDA's tuple. Tablists are among the
most common sources of ARIA tickets, so this was well placed to cause a wrong PR.

The same set was **missing** `columnheader` and `rowheader`, both of which NVDA does list.

### 6. `clickable` suppression was a paraphrase, not a copy — *medium*

`NVDA_INHERENTLY_CLICKABLE` invented three members (`menubutton`, `switch`, `option`) and omitted
four (`slider`, `document`, `menuitemcheckbox`, `menuitemradio`).

`switch` mattered most: NVDA has no `Role.SWITCH` in `clickableRoles`, so a `role="switch"` with a
click handler **does** say "clickable". The package predicted the opposite. The set is now the
exact pre-image of `role.py:565-577`, and the test keeps it that way in both directions.

### 7. `generic` was given the wrong role's word — *medium*

`generic` mapped to the label `text`. Chromium sends `kGenericContainer` to `IA2_ROLE_SECTION`,
which NVDA calls **`section`**. `text` is `Role.STATICTEXT` — a different role, now keyed
separately. The old entry answered the wrong question with a plausible-sounding word, which is the
hardest kind of error to notice in review.

`generic` was also listed in `silentRolesOnFocus`, where `Role.SECTION` does not appear.

### 8. A web password field is not a `password edit` — *medium*

`password` mapped to `Role.PASSWORDEDIT` ("password edit"). `PASSWORDEDIT` is assigned only on the
Java Access Bridge path (`NVDAObjects/JAB/__init__.py:57`); nothing in the IA2 path produces it.
Chromium exposes `<input type="password">` as `ROLE_SYSTEM_TEXT` with `STATE_SYSTEM_PROTECTED`, so
NVDA sees an ordinary **`edit`** that it additionally treats as protected
(`NVDAObjects/__init__.py:1132`) — the *value* is obscured, not the role word.

---

## What was confirmed

Worth recording, because "we checked and it was right" is the outcome that stops a table being
re-litigated:

- **Every cited line range resolves exactly** — `role.py:208-536`, `539-552`, `555-562`,
  `aria.py:77-92`, `118-125`. One correction of form only: the reference cited
  `state.py:114-232` as a single span, papering over the gap between `_stateLabels` (114-217) and
  `_negativeStateLabels` (220-232). Both are now named.
- **Every state word is verbatim NVDA** — all 18, positive and negative, including the ones most
  likely to be paraphrased: `invalid entry`, `unavailable`, `has auto complete`, `same page`,
  `half checked`, `subMenu`.
- **All seven landmark words** match `aria.landmarkRoles` exactly.
- **All five `aria-haspopup` words** match, via `aria.py:118-125` → `_stateLabels`.
- **`NVDA_STATE_ORDER` is correct, and now provably so.** `processAndLabelStates` emits
  `sorted(positiveStates | negativeStates)`, which sorts by the `State` enum's bit value. The
  package's declared order matches that ordering member for member.
- **The `switch` fix-up** behaves as documented: `role="switch"` arrives as
  `IA2_ROLE_TOGGLE_BUTTON` and `gecko_ia2.py:192-201` rewrites it to `Role.SWITCH` with `CHECKED`
  becoming `ON` — hence `on`/`off`, not `checked`/`not checked`.
- **Twelve shipped config defaults** are now data rather than prose, so a claim of the form "NVDA
  does not announce X at the default profile" fails the build if the default flips upstream.

---

## What this does and does not unlock

`RECHECK_NVDA_VERIFIED` replaces `RECHECK_PENDING` for the NVDA half, so **`demote('fail')` is
reachable for the first time** — but only for claims that never leave NVDA's source:

| Claim keyed by | Status | May accuse? |
|---|---|---|
| A state (`aria-checked`, `aria-required`, …) | `verified` | **yes** |
| A landmark token, an `aria-haspopup` token | `verified` | **yes** |
| A **role token** | `pending` on Chromium | no — annotates and abstains |
| Anything JAWS or VoiceOver | `pending` | no |

The role-token gap is real and worth stating plainly. NVDA's tables are keyed by its own `Role`
enum; getting there from `role="menuitemradio"` runs through Chromium's mapping, and half that path
is in a repo this pin does not cover.

That mapping **was** read on 2026-08-20 —
`ui/accessibility/platform/ax_platform_node_win.cc`, saved at `~/at-sources/chromium/` — and it
confirmed every entry checked, including the four that NVDA's source could not settle alone
(`kGenericContainer` → `IA2_ROLE_SECTION`, `kMenuItemCheckBox` → `IA2_ROLE_CHECK_MENU_ITEM`,
`kMenuItemRadio` → `IA2_ROLE_RADIO_MENU_ITEM`, `kSwitch` → `IA2_ROLE_TOGGLE_BUTTON`).

It is still recorded as **pending**, because it was read from Chromium's `main` branch. An unpinned
moving branch is not an artifact this package may cite (constraint C8: a version bump is a
re-derivation, never an in-place edit). Reading it was worth doing; calling it verified would not
be.

**Closing it is now cheap** — pin a released Chrome version, fetch that one file at its tag, and
extend the extractor. That is the next item, and it is smaller than this one was.

---

## What this does not change

- **The ledger denominator is still zero.** No fix has been through QE. Nothing here is evidence
  about the 90% number.
- **`@wcag-bot/at-vocab` still has no consumers in the verifier**, so no gate, eval or headline
  moved. `pnpm test` is green (129 tests in this package, 43 tasks repo-wide); the four eval
  harnesses were not re-run because nothing they import changed.
- **QE runs VoiceOver, and none of this touches VoiceOver.** The reader whose verdict decides the
  outcome is the one still least verified. Tier 0 of
  [`screen-reader-data-gaps.md`](./screen-reader-data-gaps.md) — free, on the research Mac, today —
  remains the highest-value work in this area.

## The base rate, updated

The gaps document predicted this outcome and should get credit for it:

> Assume NVDA and JAWS hold errors of the same kind.

They did — eight of them, in the reader with the best starting evidence and the only fully open
source. **JAWS and VoiceOver have had no equivalent pass.** The honest reading is not "NVDA is now
clean"; it is that a first derivation of a screen reader's behaviour has an error rate around one
defect per two tables, and two of the three readers here are still at first-derivation quality.
