# Session report: six live Mosaic tickets, six classify calls, zero fixes — where the pipeline actually stops

Date: 2026-09-09. Operator-driven run against the real Mosaic Jira board, read-only on Jira,
nothing pushed and no PR opened or updated at any point.

**The headline.** Six open `MOS-*` accessibility tickets went through `wcag classify --live`.
One compiled to a key, and that one could not be compiled into a spec. **Zero reached the fix
seat.** Total model spend for the six: **$0.7585**. The binding constraint today was not the
fixer, not the oracle and not the budget — it was **stage 1**: what the catalogue can express,
and what the classifier is willing to accept.

This matters because every cost, capability and calibration number this repo argues about is
downstream of a ticket compiling. On this ticket supply, most do not.

---

## What was run

Provider `claude-code`, model `claude-sonnet-5`, one `classify --live` call per ticket
(`WCAG_BOT_PROVIDER=claude-code`, since the built-in default is still `cursor-agent`, which
`CLAUDE.md` bans). Ticket prose was pulled from `jira.granicus.com` and fenced as data.

| Ticket | SC | Outcome | Cost | Cause |
|---|---|---|---:|---|
| MOS-1909 | 4.1.2 + 1.3.1 | `abstain:no-key` | $0.2233 | bundles two defects; the `scope="col"` half has no key |
| MOS-1904 | 1.1.1 | `abstain:no-key` | $0.0989 | no key for "decorative element must be excluded from the AT tree" |
| MOS-1906 | 4.1.2 | `abstain:no-key` | $0.1098 | no key for "name exists but is announced twice" |
| MOS-1910 | 3.3.1 | `abstain:no-key` | $0.0823 | the catalogue has **no SC 3.3.x key at all** |
| MOS-1905 | 2.1.1 | `abstain:too-vague` | $0.1296 | key exists; the ticket never names the required `invoker` |
| MOS-1907 | 1.3.1 | **accepted** | $0.1145 | `pattern:generic-wrapper-has-no-aria-label` — but see B3 |

Evidence: `docs/history/evidence/2026-09-09-batch/<KEY>/classify-result.json`,
`docs/history/evidence/2026-09-09-mos-1909-live/`, `docs/history/evidence/2026-09-09-mos-1904-live/`.

---

## B1 — Catalogue coverage is the dominant bottleneck (4 of 6)

Four of six abstentions were `no-key`: the defect class is not statable in the fixed key space.
Measured coverage of the catalogue by success criterion, counted from
`packages/inference/src/catalogue.ts`:

```
10  4.1.2      3  2.4.3      1  2.4.7  2.4.2  2.4.1  2.2.1
 5  1.3.1      2  3.1.1         2.1.2  1.4.4  1.4.3  1.4.13  1.1.1
            2  2.1.1
```

**Zero keys for SC 3.3.x.** MOS-1910 is SC 3.3.1 and could never have compiled.

The four missing classes, in the classifier's own words from today's runs:

- `sc-1.1.1-decorative-judgment` — "a non-interactive decorative element should be excluded
  from the accessibility tree to avoid duplicate/redundant announcement" (MOS-1904). The
  classifier correctly identified and rejected the nearest key, `act:6cfa84`, which asserts the
  opposite direction.
- **Redundant announcement with a name already present** (MOS-1906): "The checkbox already has a
  non-empty accessible name, so `act:e086e5` (name is empty) does not state this defect and
  wouldn't have detected it before the fix."
- `act-d0f69e-table-header-cells` — `scope`/header-association on `<th>`. Already a listed
  `KNOWN_ENGINE_GAPS` item. It blocked MOS-1909 outright and silently halved MOS-1907.
- `sc-3.3.1-3.3.3-error-identification` — programmatic focus movement to an errored field
  (MOS-1910). The classifier named this class explicitly as one the catalogue "has no template for".

Three of these four are *announcement-shaped*: something is announced that should not be, or is
announced twice. The catalogue is built around **absence** (no name, no association, no focus) and
has almost nothing for **excess**. That is a shape gap, not a list of four unrelated holes, and it
is worth deciding on as one thing.

**Not a defect.** Every one of these is the system working: an honest abstention naming the
missing key. Per north-star rule 5, an admitted gap beats a fake pass. The bottleneck is that the
gap is wide on this particular ticket supply.

## B2 — Ticket prose quality, not bot capability (1 of 6)

MOS-1905 abstained `too-vague`, and the key it needed **exists**:

> "...per `pattern:dialog-focus-management`'s own known-limitation note is the key that owns
> 'Escape does not close it' tickets even when only that half is reported. The 'dialog'/'within'
> slots are namable ('the Drawer panel'/'the topmost Drawer'), but the required 'invoker' slot
> (the control that opens the Drawer) is never named anywhere in the ticket, so the key cannot be
> compiled. Needs the reporter to identify what triggers the Drawer's opening."

This is the cheapest bottleneck on the list to remove and it is **not ours**: one sentence from the
reporter naming the Drawer's trigger makes MOS-1905 compilable. The same shape is already on the
record — DMSMVR-4996 abstained in `2026-08-14-jira-tiers.md` for an unfilled `count`.

Worth raising with the Mosaic reporters as a ticket-writing note, since it converts abstentions
into runs at zero engineering cost. It also means **`too-vague` and `no-key` must never be reported
as one number** — one is a request to a human, the other is a request to this repo.

## B3 — `classify` accepts a key whose required params it did not fill (a real defect)

The one ticket that compiled, did not compile.

`classify --live` returned for MOS-1907:

```json
{ "key": "pattern:generic-wrapper-has-no-aria-label",
  "params": { "selector": "the <td> cells" },
  "abstained": false, "reason": null, "abstainKey": null }
```

That key's template at `packages/gate0/src/patterns.ts:295` declares **two** required params,
`selector` and `count`. Compiling the accepted prediction refuses:

```
REFUSED — key pattern:generic-wrapper-has-no-aria-label requires param 'count'
(How many wrappers must match — pins the spec to a known substrate) — it was not supplied.
Gate 0 will not default it: the gates fall back to the spec's target selector when a param
is absent, so the spec would compile and verify the wrong scope
```

Why `count` is mandatory is stated in the template's own comment (`patterns.ts:307`): *"Without it
the assertion passes when the selector matches nothing, which is indistinguishable from 'the
wrappers are gone.'"* — a missing `count` is a false-PASS vector.

**The system failed closed.** Gate 0 refused, nothing reached the oracle, no false PASS was
produced. The defect is narrower and is at the seam: **stage 1 records `accepted` for something
stage 2 cannot use.** A run that ends here reports an acceptance and produces nothing, and the
outcome a reader sees does not match what happened. This repo has refused this exact case before
(DMSMVR-4996, unfilled `count`), which raises the question of whether that refusal was ever
enforced in code or was only ever the model's own judgement in prompt text.

Same recurring shape as the ten already on the list in `CLAUDE.md`: **optional, with a
safe-looking default.** `reason: null` on an accepted prediction reads as "nothing was withheld",
and an absent value cannot make that claim.

*Being fixed on branch `fix/classify-required-params`.*

## B4 — A multi-property ticket can compile on half of itself, silently

MOS-1907 asks for two changes "together": remove `aria-label` from `<td>` cells, and add
`scope="col"` to `<th>` headers. The accepted key expresses only the first. The prediction records
**nothing** about the second — `reason` is `null`. A later green oracle would therefore read as
"MOS-1907 verified" when half the ticket was never checked.

Compare MOS-1909, which bundled two properties the same way and abstained `no-key` *because* it
bundled them. The two tickets got opposite treatment. There is a defensible difference — in
MOS-1909 both halves had candidate keys, so the choice was ambiguous, while in MOS-1907 only one
half was expressible — but the *downstream risk is identical and only one of the two records it*.

This is the `traps.md` shape "a green oracle is evidence about one instance, never about the class",
in a new dimension: **coverage of the ticket's own properties**, not coverage of the class. The
`siblings:` work added after the sv-mosaic#998 review asks the seat about other implementations;
nothing asks about the other *properties in the same ticket*.

Left open deliberately — it is a design question about what a partial acceptance owes the reader,
and it belongs to Shri, not to a patch.

## B5 — Params are prose; every compile needs a human measurement pass

The classifier emits `"selector": "the <td> cells"`. `wcag compile` needs a real CSS selector, plus
a `count` that can only be read off the rendered substrate. `eval/mosaic/README.md` is explicit
that this resolution is a separate step and is **never guessed**.

That is correct design — guessing a selector is how a spec silently retargets — but it is a
throughput bottleneck by construction: **no ticket goes from classify to drive without a human or
operator standing up Storybook and measuring.** Any "tickets per hour" claim has to include that
step, and today it is not automated, not timed, and not costed anywhere.

## B6 — The bot's own environment drifts, and its test suite notices before its docs do

`pnpm test` failed on entry today, in `packages/scm-adapter/test/publish.test.ts`: a probe test
asserting this repo "has gh installed but no configured remote". A real `origin`
(`https://github.com/shrishah05/goat.git`) now exists, so `publishDraft` gets past the remote check
and refuses at `branch-mismatch` instead. Environment drift, not a logic defect; fixed in `2ca10bd`
by widening the tolerated refusal kinds and correcting the stale comment.

The same now-false claim is still written in **six** places, and they are a trap for the next
reader: `CLAUDE.md:184` ("Open questions": *"No git remote. The project exists on one disk plus
`~/wcag-bot-backups/*.bundle`"*), `packages/scm-adapter/src/publish.ts:11`,
`packages/scm-adapter/README.md:7,51`, `docs/completeness.md:171`, `docs/demo.md:383`,
`docs/learning.md:290`. **Left for Shri to decide** — `CLAUDE.md` is instructions, not a file an
agent edits on its own initiative. Note the backup story changes if a remote is real: "one disk
plus a bundle" was an argued risk, and it may no longer be the risk it was.

---

## What this says about sequencing

The ladder in `ticket-calibration.md` assumes ticket supply converts into runs. Measured on this
supply, the conversion rate through stage 1 alone is **1 in 6, and that one did not survive stage 2**.

Two consequences worth arguing about before the next batch:

1. **Cost per *fix* is not cost per ticket.** At $0.08–$0.22 per classify, abstentions are cheap
   exactly as designed — six of them cost less than one dollar. But a batch that abstains five out
   of six produces no ledger rows, and **the ledger denominator stays zero for reasons that have
   nothing to do with the fixer's quality.**
2. **The cheapest capacity available is B2, and it is free.** Getting reporters to name the trigger,
   the count, or the single property per ticket converts `too-vague` into runs without touching this
   repo. The next cheapest is deciding B1's *announcement-shaped* gap as one design question rather
   than four tickets.

Nothing here is a claim about the fixer. **The fixer was not reached today**, so this session says
nothing about whether it would have succeeded — and that absence is itself the finding.
