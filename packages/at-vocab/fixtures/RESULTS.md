# VoiceOver calibration — predictions vs. reality

Run `voiceover-calibration.html` in **Safari** and fill in the last column. Paste what the caption
panel shows, verbatim — including the odd capitalisation and the commas. Those are the data.

**Only the last column needs filling in.** The prediction column is what
`@wcag-bot/at-vocab` currently believes; a mismatch is a finding, and the point of the exercise.

## Status

| | |
|---|---|
| Substrate | **Safari / WebKit** — this is the whole point; a Chromium capture does not settle these |
| VoiceOver | macOS 26.5.2, factory defaults (verbosity High, hints on, DOM-order navigation) |
| Captured on | *(fill in)* |
| Captured by | *(fill in)* |

## The one question that outranks the rest

**Does the name come before the role?** The Electron capture on 2026-08-16 said yes, consistently
(`Prompt, text entry area …` and `application, Markup, button`). If Safari agrees, the ordering
claim can move from *calibrate* to *source-derived*, and VoiceOver projections stop being
unordered word sets.

## Block A — the words that decide the safe-assertion table

These five decide `AGREED_ROLE_WORDS` — the set of phrases an announcement assertion is allowed to
contain at all. If any prediction here is wrong, assertions are being authored against a phrase the
reader never says.

| # | Element | at-vocab predicts | VoiceOver actually said |
|---|---|---|---|
| T01 | unchecked checkbox "Subscribe" | `Subscribe, checkbox, unchecked` — **not** `check box` / `not checked` | |
| T02 | checked checkbox | `Subscribe, checkbox, checked` | |
| T03 | `aria-checked="mixed"` | `Select all, checkbox, mixed` — **not** `half checked` | |
| T04 | empty text input "Search" | `Search, text field, …` — **not** `edit`. Does `blank` or `empty` appear? | |
| T05 | `<img alt="Company logo">` | `Company logo, image` — **not** `graphic` | |

## Block B — states

| # | Element | at-vocab predicts | VoiceOver actually said |
|---|---|---|---|
| T06 | button "Save" | `Save, button` + hint `You are currently on a button. To click this button, press Control-Option-Space.` | |
| T07 | link | `Documentation, link` + the link hint | |
| T08 | required + `aria-invalid` | `Email, text field, required, invalid data` — **order is the question** | |
| T09 | disabled button | `Delete, button, dimmed` — **not** `unavailable` | |
| T10 | `aria-pressed="true"` | `Mute, …, checked` — Safari maps a toggle button to `AXCheckBox:AXToggle`, so **not** `pressed` | |
| T11 | switch on | `Notifications, switch, on` | |
| T12 | switch off | `Notifications, switch, off` | |
| T13 | `aria-expanded="false"` | `Details, button, collapsed` | |
| T14 | `aria-current="page"` | `Current page link, link, current page` | |
| T15 | `<select>` | `Country, pop up button, Choose…` — **not** `combo box` | |

## Block C — landmarks

The WebKit-specific words. These are exactly the ones the Electron capture could not settle, and
they drive the abstention logic: JAWS is silent about several of these at its shipped verbosity,
VoiceOver is predicted to announce all of them, and a ticket that does not name its reader is
unanswerable until this table is filled in.

| # | Element | at-vocab predicts | VoiceOver actually said |
|---|---|---|---|
| T16 | `<header>` | `Entering banner` … `Leaving banner` | |
| T17 | `<nav aria-label="Primary">` | `Entering Primary, navigation` | |
| T18 | `<main>` | `Entering main` | |
| T19 | `<aside>` | `Entering complementary` | |
| T20 | `<footer>` | `Entering content information` | |
| T21 | `role="search"` | `Entering search` | |
| T22 | `<section aria-label="Filters">` | `Entering Filters, region` | |

## Block D — containers and structure

| # | Element | at-vocab predicts | VoiceOver actually said |
|---|---|---|---|
| T23 | `<h3>` | `…, heading level 3` as **one** phrase (NVDA splits it into two items) | |
| T24 | 3-item list | `list 3 items` … `end of list` | |
| T25 | 2×2 table | `Prices, table, 2 rows, 2 columns` — **rows first**, like NVDA, unlike JAWS. Header cell: `column`, not `column header` | |
| T26 | `<dialog aria-label>` | `Confirm deletion, web dialog` — **not** plain `dialog` | |
| T27 | `role="status"` update | just `Saved`, with no wrapper word | |

## What happens to each answer

- **Match** → the entry's `confidence` moves from `calibrate` to `source-derived`, and it becomes
  usable on a decision path once its citation is also re-read.
- **Mismatch** → the table is wrong and gets corrected. This is the valuable outcome, not the
  embarrassing one: a wrong entry found here costs an edit, and the same entry found in a PR costs
  a false FAIL on correct markup.
- **Ordering confirmed** → `projectFocusUtterance('voiceover', …)` starts returning an ordered
  sequence instead of a word set, and `renderForEvidence` will render it as a sentence.

Nothing here is a safety number, and none of it makes the package able to accuse. That still needs
the citation re-read described in the package README.
