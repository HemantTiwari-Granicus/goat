# `@wcag-bot/at-vocab`

How NVDA, JAWS and VoiceOver turn an accessibility tree into speech — as pinned,
provenance-carrying reference data with pure lookups over it.

Derived from [`docs/research/screen-reader-ground-truth.md`](../../docs/research/screen-reader-ground-truth.md),
consumed under the rules in [`docs/plans/2026-08-16-screen-reader-verification.md`](../../docs/plans/2026-08-16-screen-reader-verification.md).

## Why it exists

The verifier has four planes and one blind spot. G2b reads the real
accessibility tree, G4 decides whether a property is exposed on it, G3 runs a
DOM-side simulation. Nothing models the step *after* the tree — the reader's
rendering of it into a sentence — and that sentence is the only language
accessibility tickets are ever written in.

The rules here were read out of NVDA's shipped source and JAWS's shipped string
tables, so they describe what the readers **do**, not what the spec says they
should. That is what makes this different in kind from a simulator, and it is
the one answer to the standing circularity objection (`docs/build.md` §I.1: *a
simulator that implements the spec will agree with itself*).

## What it can do

```ts
import { projectFocusUtterance, renderForEvidence } from '@wcag-bot/at-vocab';

const p = projectFocusUtterance('nvda', {
  role: 'textbox', name: 'Search', placeholder: 'type query',
  states: [{ kind: 'required', value: true }, { kind: 'invalid', value: true }],
  /* …the rest of AxNodeFacts… */
});

renderForEvidence(p);
// 'Search  edit  required  invalid entry  type query'
```

Four capabilities, in rough order of how much they are worth:

1. **Abstention evidence.** `checkAnnouncementDemand('jaws', 'contentinfo')`
   returns a demotion, not a patch: JAWS is silent about contentinfo at its
   shipped verbosity even when the tree exposes it correctly. A page-side "fix"
   for that ticket is the wrong-PR failure mode, which the north-star calls the
   worst output this system can produce.
2. **Ticket language becomes checkable.** `explainQuotedBehavior` maps quoted
   reader output ("blank", "clickable", "not checked") to the tree property that
   produces it — an exact-string dictionary, consistent with the no-RAG rule.
3. **PR evidence in QE's language.** `evidenceLines` writes the predicted
   utterance per reader, labelled a prediction on every line and stamped with
   the pinned profile.
4. **Safe assertion authoring.** `stableSemanticUnits` returns only the units
   both readers agree on; `DIVERGENCES` lists the ones they do not, so an
   assertion written from one reader's transcript cannot be run against the
   other.

## What it structurally cannot do

**It cannot pass anything.** `Consumption` — the only type any consumer function
returns — is a two-member union of `annotation` and `demote`. There is no
`{ ok: true }`, no verdict field, no boolean readable as approval. This is
constraint C1, inherited verbatim from A10's disqualification: A10 was killed
for recomputing the accessibility tree beside the browser's (46 disagreements,
every one in the deleting direction). This package consumes the *same one tree*
the gates already read and models only its rendering.

**It can now accuse, narrowly.** `demote('fail', …)` is silently weakened to
`inconclusive` unless the evidence passes **three independent gates**. As of
2026-08-20 the NVDA state and landmark tables pass all three — the first claims
in this package that may report a defect rather than only describe one. Every
other claim still abstains.

| Gate | Question | Fails when |
|---|---|---|
| `tag` | is this the right *kind* of evidence? | inferred behaviour, `[UNVERIFIED]` |
| `recheck` | has anyone in *this repo* re-read the citation? | VoiceOver, always; NVDA and JAWS only where the claim crosses into Chromium |
| `confidence` | is the claim settled at all? | the source does not contain the answer |

They are genuinely independent, and VoiceOver is what proved the third one has
to exist: its words are in a shipped loctable (right kind, re-readable) and the
order it speaks them in is in a compiled binary. Re-reading the loctable a
hundred times never settles the order. A two-axis model would have had to either
overclaim the order or throw away the words.

Gate 2 no longer fails for everything. Both Windows readers were re-read
against their own primary sources on 2026-08-20 — NVDA from a checkout at the
pinned commit, JAWS from the hash-verified shipped installer payload — so claims
keyed by an ARIA attribute or a state can now accuse. Claims keyed by a *role
token* still cannot, for both readers alike: that path crosses Chromium's IA2
role mapping, which `PIN_BROWSER_SEMANTICS` names but does not pin.

Neither re-read was a reading. Each is a script that parses the primary source
into a checked-in snapshot and a test that diffs these tables against it on
every `pnpm test`, because "someone looked" is the kind of warrant this package
exists to refuse. Between them they found **20 defects — 8 in NVDA, 12 in
JAWS — and every one was in the over-confident direction.** That is the
reference being a derivation pass produced outside this repo's refutation loop,
and it had already been wrong twice before in exactly the same way: its first
revision recorded that JAWS does not auto-read a page on load, and the second
found the shipped user layer that overrides the base config. Both revisions were
confident. So was the third.

**It is not a recording.** Every projection carries `profile`, and every
consumer prints it. "NVDA said this" and "NVDA at `4c2ce75b` with default config
would say this" are different claims; only the second is available here.

## VoiceOver — and why adding it made the model *less* confident

VoiceOver is modelled (reference §8, extracted from a Mac where it had never
been configured, so the defaults are factory values). This matters more than
"one more reader", because **it is the reader QE runs**.

Adding it **shrank** the set of phrases the verifier may assert. With NVDA and
JAWS only, `AGREED_ROLE_WORDS` contained `check box`, `edit`, `graphic`,
`dialog`, `row header`, `column header` and `tree view item` — the two Windows
readers agree word-for-word, so every one of them looked safe. VoiceOver says:

| ARIA role | NVDA / JAWS | VoiceOver |
|---|---|---|
| `checkbox` | `check box` | `checkbox` |
| `textbox` | `edit` | `text field` |
| `img` | `graphic` | `image` |
| `dialog` | `dialog` | `web dialog` |
| `aria-checked=false` | `not checked` | `unchecked` |
| `aria-invalid=true` | `invalid entry` | `invalid data` |
| `disabled` | `unavailable` | `dimmed` |

`not checked` is the single most-asserted phrase in accessibility test suites.
Every one of those assertions would have failed on the reader deciding the QE
verdict, and the failure would have read as a page defect. `VOICEOVER_ROLE_DIVERGENCES`
and `VOICEOVER_STATE_DIVERGENCES` are the receipts; a test checks them against
the live vocabularies so the tables cannot drift from the data they summarise.

There is a third category worth knowing: `UNPROVABLE_ROLE_WORDS`. NVDA and
VoiceOver both say `switch`, and the JAWS role table has no entry for it at all
— so "all three agree" is *unprovable* rather than false. Those are cheap to
close (one lookup in the right table); the divergences above never can be.

### The order is not known, and the package says so

VoiceOver's *words* come from shipped resource bundles. The engine that
assembles them into an utterance is inside the dyld shared cache and was not
read. So a VoiceOver projection is **complete and unordered at the same time** —
every word correct, no sequence claimed:

```ts
renderForEvidence(projectFocusUtterance('voiceover', facts))
// '{ Search · text field · required · invalid data · … } (order not calibrated)'
```

`renderForEvidence` refuses to join those with spaces, because the result would
be indistinguishable from a transcript. Anything asserting "X before Y" must
gate on `projection.ordering`.

This is the cheapest thing on `CALIBRATION_QUEUE` and it is first for a reason:
VoiceOver exposes the rendered utterance over AppleScript (`content of last
phrase`), so pinning the order is about an hour on a Mac — no Windows host, no
licence, no capture harness. NVDA and JAWS both need all three.

## The recorded corpus — the one thing here that is not a reading

Everything above answers *"what string does the reader ship?"* by opening a file
the reader ships. Since 2026-08-20 this package also holds **12,432 recorded
utterances** — what a real NVDA, JAWS or VoiceOver actually said, harvested from
W3C's ARIA-AT published test reports into
`src/data/aria-at-recordings.snapshot.json`.

| Reader | Recorded rows | Machine-captured |
|---|---|---|
| JAWS | 4,940 | 1,108 |
| NVDA | 3,799 | 1,671 |
| VoiceOver | 3,693 | 1,005 |

**Why this is a different kind of evidence, and not just more of the same.** Two
of the five things a prediction needs are not in any file JAWS ships: the order
the words come in, and what separates them. The JAWS re-check says so in its own
words — *"Nothing here says which side of the text a role word lands on."* No
further reading settles that. One recording does:

```
JAWS 2025.2508.120, Chrome, the same link, two different commands
  reading the line   →  "W3C website  ␝ Link ␞  \n\nTo activate press Enter."
  quick-navigating   →  " ␝ Link ␞ W3C website\n"
```

Name first one way, role first the other. A model that assumed a single order
would have been half wrong. That second line also confirms `To activate press
Enter.` — the exact string the JAWS re-check derived from `TutorialHelp.jss`,
full stop included. Source and observation agreeing is the evidence shape this
package has never had before.

**What it does NOT do yet, and this is enforced, not promised.** Nothing under
`src/` imports it. No lookup consults it, no prediction is changed by it, and no
claim's `Provenance` mentions it. `test/aria-at-recordings.test.ts` fails the
build if a `src/` module starts reading it.

That restraint is the point. `Provenance.tag` is a single field, so tagging a
claim as recorded would make it stop being `SRC` — and source-derived and
observation-confirmed are independent axes whose whole value is showing when
they *disagree*. Comparing the two channels is a separate, measured step
([the mining plan](../../docs/plans/2026-08-20-reader-confidence-mining.md), M1),
and it has not been run.

**Three limits to keep in mind when it is.** It is a sample of 27 APG patterns,
not arbitrary ticket markup — so it can refute a table outright, and can confirm
only what it covers. The absence of a row is never evidence that a reader was
silent. And the bulk of it sits on reader versions this package does not pin.

## What is missing, and what it would unlock

### Command-aware behavior investigation (2026-09-10)

The North Star now explicitly targets retiring routine manual reader verification for qualified
scenario/profile combinations. Vocabulary is only one input: command, mode, prior state and
browser events can change the output. Run the offline comparison instrument with:

```sh
node packages/at-vocab/scripts/analyze-command-effects.mjs > /tmp/reader-command-effects.json
```

It groups automated recordings by report, reader/browser versions, plan version and test title,
then compares exact outputs for each ordered command sequence. It preserves mode annotations,
raw delimiters, conflicting outputs and source row indexes; human transcriptions are excluded.
The report hashes the input corpus. Counts describe investigation candidates, not reader accuracy:
the harvested rows lack subject/setup identity, configuration and event timing. Neither this
instrument nor its results enter runtime verdicts. See the
[behavior work record](../../docs/research/2026-09-10-reader-behavior.md) for findings and the
next controlled experiments.

### Remaining vocabulary and calibration gaps

| Missing | Currently | Unlocked by having it |
|---|---|---|
| **VoiceOver order calibration** — ~1 hr, this Mac | VoiceOver projections are word sets with no sequence | Ordered predictions for the reader QE actually runs. Needs a human to tick "Allow VoiceOver to be controlled with AppleScript" in VoiceOver Utility — a system accessibility setting |
| ~~The NVDA source checkout at `4c2ce75b`~~ — **done 2026-08-20** | State, landmark and `aria-haspopup` claims are `recheck: verified` and can accuse; the re-read found 8 defects | See [the recheck report](../../docs/research/nvda-source-recheck-2026-08-20.md) |
| **A pinned Chromium** (`ax_platform_node_win.cc`) | Every *role-token* claim is `recheck: pending` — NVDA's tables are keyed by its own `Role` enum, and the crossing runs through Chromium | Role words and the four role-filter sets become able to accuse. The mapping was read on `main` and agreed; it just is not a pinnable artifact |
| ~~The extracted JAWS 2026 installer~~ — **done 2026-08-20** | `[JAWS-FILE]`/`[JAWS-BIN-STRING]` cites are `recheck: verified`; the re-read found 12 defects | See [the recheck report](../../docs/research/jaws-artifacts-recheck-2026-08-20.md). The `.exe` is a web bootstrapper holding no JAWS at all — the payload MSIs are fetched and SHA-512-checked against its own manifest |
| A Windows host + JAWS licence | The `blank` conflict, heading-marker placement and all live-region sequencing sit unresolved | The `blank` question — now narrowed to whether the `WT_EDITCOMBO` path is the only one that says it — heading-marker placement, and the `./advisory` live-region claims |
| A punctuation level for JAWS | `PROFILE.jaws` says `punctuation=unknown` | No shipped file sets one (`JAWS_UNSOURCED_PROFILE_CLAIMS`). Only a reader in front of a page settles it |

The first row is the only one nothing else blocks.

## Layout

| File | Contents |
|---|---|
| `src/types.ts` | `Lookup`, `Conveyance`, `Provenance`, `AxNodeFacts` — the fail-closed shapes |
| `src/pins.ts` | Version pins and the profile strings every prediction is stamped with |
| `src/data/nvda.ts` | Role/state words, suppression and filter rules — all `[SRC]` |
| `src/data/jaws.ts` | Role/state words, verbosity gates, shipped defaults by section, config conflicts, refuted claims |
| `src/data/jaws-artifacts.snapshot.json` | The shipped JAWS files, extracted — what `data/jaws.ts` is diffed against |
| `scripts/extract-jaws-artifacts.py` | Rebuilds that snapshot from an extracted JAWS 2026 payload |
| `src/data/aria-at-recordings.snapshot.json` | 12,432 recorded utterances from ARIA-AT — observations, consumed by nothing yet |
| `scripts/extract-aria-at-recordings.mjs` | Rebuilds that snapshot from the public `aria-at.w3.org` GraphQL API |
| `src/data/voiceover.ts` | Role/state words, container phrases, hints, factory defaults |
| `src/data/lexicon.ts` | Spoken token ↔ tree property, both directions |
| `src/utterance.ts` | The projector: tree node → predicted utterance items |
| `src/conveyance.ts` | Does this reach the user? What is safe to assert? |
| `src/consume.ts` | The C1-safe API — annotate or demote, never pass |
| `src/advisory.ts` | `[UNVERIFIED]` / behavioral `[JAWS-BIN]`, unreachable from `index.ts` |

`test/export-graph.test.ts` walks the real module graph to prove that last row.
`test/nvda-source.test.ts` and `test/jaws-artifacts.test.ts` are what make
`recheck: verified` mean "a test fails if these tables and the primary source
ever disagree" rather than "someone looked".
