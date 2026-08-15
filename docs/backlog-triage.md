# Real backlog triage — Jira, pulled 2026-08-11

Read-only pull from `jira.granicus.com` via the `mcp-atlassian` credentials in `~/.cursor/.env`.
This answers the question flagged in PLAN §7 as the biggest unknown: **what fraction of real tickets can
Gate 0 compile into a failing assertion?**

## What is actually there

`labels = wcag` → **148 tickets, 60 open**, across 12 projects:

| Project | Open |
|---|---|
| DMSMVR (Apex) | **24** |
| FS | 19 |
| A7D | 6 |
| RSOVC | 5 |
| PGOME, GXA | 2 each |
| WCAG, GTR | 1 each |

**The deck's numbers do not reproduce.** It claimed 90 tickets / 63 open across DMSMVR + MOS + GUB. The
`wcag` label yields no MOS or GUB tickets at all, and surfaces eight projects the deck never mentions —
FS alone has 19 open. Either the deck used a different query or the backlog has moved. Any sizing built
on "63 open" should be re-derived before it drives a plan.

Broader labels (`wcag, WCAG, accessibility, a11y`) return **1,048**; free-text `WCAG` returns 4,641. The
addressable backlog is a labelling decision, not a fact — worth settling explicitly.

## Finding 1 — the fixes are not in the app repo

**20 of 24 DMSMVR tickets (83%)** reference Mosaic, most carrying the literal line:

> *APEX - confirm changes when Mosaic has implemented.*

DMSMVR-4585 is explicit: *"Needs MOS-1905 implemented first"*, then bump the `@simpleview/sv-mosaic`
dependency and wire `onClose`.

So Apex is mostly the **confirmation** site; the remediation belongs in the **sv-mosaic design system**.

This is PLAN §5.3 ("component-level, never instance-level") arriving as a fact rather than a preference —
the backlog is already organised that way. It changes the first-adopter answer:

- **Point the bot at sv-mosaic**, where one component fix closes N app tickets across every consuming app.
- Apex becomes the verification target, not the fix target — which is exactly the "confirm" half.

It also raises a dependency the architecture does not model: a fix in one repo that unblocks tickets in
another. Today's orchestrator has no concept of that.

## Finding 2 — ticket quality is far better than assumed

I had assumed prose like *"the page isn't accessible"*. The reality is much stronger: **59 of 60 have a
description**, most cite the specific WCAG Understanding page, many include the offending markup, and
some name the file and the exact change (DMSMVR-4576 names `components/Header/Header.tsx` and the CSS to
remove).

Gate 0's compilation job is therefore substantially easier than budgeted for.

## Compilability of the 24 DMSMVR tickets

| Class | Count | Notes |
|---|---|---|
| **Component-scoped, compilable** | **17 (71%)** | Loop-eligible |
| Page-scoped | 3 (12%) | Outside the loop by design (ARCHITECTURE §1) |
| Not compilable | 4 (17%) | A spike, an epic, one "global" with no target, one vague |

Compilable, mapped to the gates that decide them:

| Ticket | Summary | Assertion kind | Gate |
|---|---|---|---|
| DMSMVR-4200 | Ribbon buttons have no labels | `ax-node` name | G2a |
| DMSMVR-4202 | Checkboxes missing form labels | `ax-node` name | G2a |
| DMSMVR-4211 | Checkboxes missing state | `ax-node` state | G2a/G2b |
| DMSMVR-4204 | Toggle coded as checkbox | `ax-node` role | G2a |
| DMSMVR-4581 | Anchor links exposed as buttons | `ax-node` role | G2a |
| DMSMVR-4582 | Duplicate label (redundant `aria-label`) | ACT `2ee8b8` | **codemod** |
| DMSMVR-4571 | Decorative spans not hidden | ACT `46ca7f` | **codemod** |
| DMSMVR-4207 | Redundant `title` text | ACT `46ca7f`-adjacent | **codemod** |
| DMSMVR-4574 | Duplicate labels (label wraps checkbox) | `ax-node` name | G2a |
| DMSMVR-4572 | Column names read twice | `ax-node` name | G2a |
| DMSMVR-4986 | Dialog role + title on open | `ax-node` role+name | G2a |
| DMSMVR-4213 | Instructions not programmatically associated | `ax-node` **description** | **G2b only** |
| DMSMVR-4203 | `<nav>` missing accessible name + focus to invalid field | `ax-node` + `behavior` | G2a + G6 |
| DMSMVR-4570 | Toolbar not keyboard operable | `behavior` single-tabbable | G6 |
| DMSMVR-4212 | Anchor links do not move focus | `behavior` | G6 |
| DMSMVR-4197 | Focus does not move into opened pane | `behavior` | G6 |
| DMSMVR-4585 | Escape does not close drawer | `behavior` escape-closes | G6 |

Page-scoped, correctly outside the loop: **4578** (region landmarks), **4576** (400% zoom reflow, SC
1.4.10), **4206** (submit-button position / focus order).

Not compilable: **5350** (spike), **4575** (epic), **4577** (global contrast — no specific target),
**4573** (vague; defers to an attached document).

## Three predictions the real data confirms

1. **DMSMVR-4577 "Global Color Contrast" is not Tier A**, despite the deck labelling it so. It has no
   specific target and app-wide blast radius — exactly the objection raised in PLAN.
2. **Contrast abstention is right.** The ticket itself says *"WAVE does not identify contrast issues in
   text with CSS transparency, gradients, or filters."* G7 abstains on precisely those, rather than
   emitting a number it cannot justify.
3. **CDP is not optional.** DMSMVR-4213 is an `aria-describedby` association — invisible to Playwright's
   ARIA snapshot, decidable only by G2b.

## One ticket the bot makes obsolete

**DMSMVR-5350** is a spike to *"install and run Guidepup screen-reader tests"* — driving real VoiceOver,
with an explicit open question about *"blockers (esp. Linux CI)"*. That is the problem this design
removes rather than solves. The spike's own fallback option — *"adopt / defer / axe-first
recommendation"* — is a weaker version of the same conclusion.

## What to change

1. **Re-derive the backlog size.** "63 open" does not reproduce; the label taxonomy needs settling first.
2. **Make sv-mosaic the first adopter**, not Apex. The tickets say so themselves.
3. **Model cross-repo dependencies** — "fix in mosaic unblocks N app tickets" is not something the
   orchestrator can currently express.
