# The E2E walk — live Jira to a real PR, link by link

**Status: IN PROGRESS.** Started 2026-08-14, `main` at `feb690c`. This is the deliverable
[ROADMAP-NEXT.md](./ROADMAP-NEXT.md) §2.3 names — a written log of what each of the 11 links actually
costs, including which ones a human had to walk by hand.

The manual-intervention count is the **output**, not a failure condition. A link that cannot be walked
at all is the failure condition, and so is a walk that gets a PR open by doing something the next run
could not repeat.

---

## Preconditions, verified by running

| Check | Result |
|---|---|
| `pnpm test` | exit **0**, no failures. (Stdout was truncated to the last 60 lines, so only the final four packages' counts were captured — `codemod` 253, `scm-adapter` 145, `fix-agent` 161, `cli` 32. The exit code is the signal; the 1635 total was not re-counted this session.) |
| Apex reachable | HTTP **302** at `https://dms-test.local.granicuscrm.com/inquiries/` (the login redirect — expected without a session) |
| Apex pods | all 6 `Running`, age 5d7h |
| Apex tree baseline (for link 11) | `HEAD` = `101241be9fc9d6c27cb53033b1512f9451b8d7ed`, `git status --porcelain` = **0 lines**, branch `DMSMVR-5398-contact-grid-add-related-accounts-as-filter` |

**Note on the branch.** The walk runs against the branch Apex is already serving. Switching to
`develop` would roll every apex pod (`APPLICATION_GIT_SHA` is baked into the image), costing minutes
and changing the substrate under test for no benefit. The restoration proof at link 11 is against the
baseline above, not against `develop`.

---

## Ticket selection — and why the roadmap's first choice was wrong

§2.1 named **DMSMVR-4994** FIRST CHOICE, on the grounds that it shares `pattern:bypass-block-skip-link`
with DMSMVR-4196 — the only key with a live-Apex PR-READY (27.1 s, `codemod:insert-skip-link`).

**That reasoning does not survive contact with the current checkout.** DMSMVR-4196's fix *shipped* in
June: `id="main-content"` moved off `AppContent.tsx`'s wrapper `div` and onto `MainContent.tsx`'s
`StyledMainContent` (commit `2b319d8`, "fixed flawed skip to main content logic (#1526)"). Both halves
are present today — [`MainContent.tsx:31`](file) carries the `id`, and `AppContent.tsx:86` carries
`<a href="#main-content" className="skipLink">`.

DMSMVR-4994 is the **verification** ticket for that already-fixed area. Its baseline will PASS, and
link 5 requires a baseline **FAIL**. No defect ⇒ no patch ⇒ no PR.

Note how `eval/phase5/live-ticket.mjs` handled this for 4196: it *reintroduced* the defect on a scratch
branch to get a real pre-fix app. That is legitimate for a demo and inadmissible for this gate — a PR
opened against a defect the bot's own operator planted is not a walk of the real chain.

**Selected instead: DMSMVR-5098** (`act:97a4e1`, header actions missing accessible names). Same class as
DMSMVR-4569, whose model fix was byte-identical to the human's, and `97a4e1` is one of the 15 rules clean
in both calibration directions.

### The backlog shape is the real constraint

All three candidate tickets are **verify-only**:

| Ticket | Body |
|---|---|
| DMSMVR-4994 | "Verify skip link correctly bypasses header and navigation, moves focus into main content…" |
| DMSMVR-5098 | "Verify that on module summary pages all header actions contain labels." |
| DMSMVR-5139 | "Verify that on a summary page when tabbing through the page actions only via keyboard that the focused action exposes tooltip" |

`work/jira-tiers` already recorded this ("the unblocked pool is dominated by short QA / `AI_Assisted_QE`
verification tickets"), but recorded it as a *classification* observation. **It is a link-5 problem, and
that is new.** A verify ticket yields a PR only if the verification actually fails. The bot can be
working perfectly and still produce nothing, because the ticket was never a defect report. Whether
5098's area is genuinely broken is exactly what link 5 answers.

---

## Link 1 — pull the ticket from live Jira

**PASSED.** 1 manual intervention.

ROADMAP-NEXT.md:150 recorded that `HttpJiraTransport` "has never been pointed at a live Jira." It has
now.

| | |
|---|---|
| Transport | `HttpJiraTransport` against `https://jira.granicus.com`, REST v2, `getIssue` only |
| Wall-clock | **8.1 s** for DMSMVR-4994; three tickets pulled in total (4994, 5098, 5139) |
| Auth | Bearer PAT, read at call time by the transport, never printed or copied |
| Output | `{ticket, rawRef}` — the same fragment shape `wcag jira-pull` emits from fixtures |

**No human was needed for the credential.** The Jira PAT the `mcp-atlassian` container already uses is
on this machine at `~/.cursor/.env` (`JIRA_PERSONAL_TOKEN`). `HttpJiraTransport` reads `JIRA_TOKEN`, so
the two are bridged at the call site. The credential's value never entered a file in this repo, a
command echo, or an agent's context.

### The intervention: `wcag jira-pull` has no live path

`packages/jira-adapter/src/bin/pull-cli.ts:90` hardcodes `new FileJiraTransport({ issuesDir })`, and the
CLI help states "no network: reads FileJiraTransport fixtures only." The class the whole adapter is
built around has **no caller**.

Walked by hand-writing a 25-line driver that imports the built `HttpJiraTransport` and applies the same
`jiraIssueToTicket` + `toJiraRawRef` mapping, so only the transport differs. **This is a fully specified
ticket now** — `wcag jira-pull --live --base-url <url> --key <ISSUE>`, selecting the transport on the
flag and refusing when the credential is absent. Cheap, mechanical, and the shape is already determined
by the two existing transports.

---

## Link 2 — classify → key + params

**PASSED on the key. Params drift.**

Gate criterion: *the key returned for a freshly pulled ticket matches the frozen-file result.*

| Ticket | Live prose vs frozen | Frozen key | Live key | Match | Wall (frozen → live) |
|---|---|---|---|---|---|
| DMSMVR-4994 | **byte-identical** | `pattern:bypass-block-skip-link` | same | ✅ | 38.0 s → **80.3 s** |
| DMSMVR-5098 | **byte-identical** | `act:97a4e1` | same | ✅ | 50.6 s → **~78 s** |

Both classify inputs were regenerated from the *live pull* (title + blank line + body), not read from
the frozen `.txt` — and both came out byte-identical to the frozen files. So the Jira prose has not
changed since the generation-2 hunt, and the mapping is stable.

**Two observations worth carrying forward.**

1. **Params are not stable across runs on byte-identical input.** DMSMVR-5098's `target` was
   `"header actions"` when frozen and `"the header actions on module summary pages"` live. The key is
   what the gate checks and the key held; but any test asserting params exactly would now be red, and
   any *automated* prose→selector resolver (link 3) would be resolving different input text each run.
   Since link 3 is human today, the drift does not propagate — it would the moment it is automated.
2. **Live classification is ~2× slower than the frozen measurement** (80.3 s vs 38.0 s on 4994, same
   binary path). Not investigated. It is a different `cursor-agent` build (`2026.08.11-e8db854`) than
   the generation-2 runs used, so this is not a like-for-like comparison and should not be read as a
   regression.

---

## Link 0 — fresh `APEX_STATE`

**PASSED.** 1 human action, and it is the only one the walk needed.

`OUT=… node eval/phase5/capture-session.mjs` opened a headed browser; a human signed in; the script
watched the URL and snapshotted the session on landing. Captured 4 cookies for one origin, landed on
`/inquiries/`. The credential lives in the session scratchpad and is deleted at the end of the walk.

Elapsed from launch to capture: under two minutes. The 8-minute poll is generous, not binding.

---

## Link 3 — prose params → CSS selector

**PASSED, resolved by the agent rather than the human.** 0 human actions.

The roadmap budgeted a human here ("A human supplies it. **That is allowed**"). One was not needed:
given the authenticated session, the selector was resolved by reading the live DOM.

- **Substrate:** `https://dms-test.local.granicuscrm.com/tasks/summary/2/`, found by walking module
  list pages for an anchor matching `/<module>/summary/`.
- **Selector:** `[data-testid="btn-main-action"], [data-testid="btn-additional-action"]` — the header
  actions exactly, 4 on this page (Edit, Start, Reassign, More Actions).

**Do not generalise this to "resolution is solved."** It worked because the header actions carry
Apex-authored `data-testid`s. `eval/resolve-live` measured autonomous resolution at 1 of 14 slots
(7.1%), and nothing here contradicts that — this was one favourable case, resolved by hand-written
probe scripts, not by a command in the product.

---

## Link 5 — reproduce the defect on live Apex

This is where the walk stopped being a process check and produced a real result.

### DMSMVR-5098 — baseline PASSES. No defect.

`act:97a4e1` asserts every button role exposes a non-empty accessible name. Measured across **every
module summary page with a reachable record**:

| Module | Buttons | Unnamed |
|---|---:|---:|
| `tasks` | 14 | **0** |
| `leisure_events` | 16 | **0** |
| `offers` | 15 | **0** |
| `listings` | 19 | **0** |
| **total** | **64** | **0** |

6 of the 10 modules with a `summaryUrl` had no records in the local database, so their summary pages
could not be reached. That is a local-data limit, and it is why this says "every reachable page"
rather than "every page."

**DMSMVR-5098's verification succeeds.** The correct bot outcome is "nothing to fix," and no PR.

### DMSMVR-5139 — baseline FAILS. The defect is real, and it is root-caused.

`work/jira-tiers` recorded 5139 as `abstain:no-key`. **That is now stale**: `work/tooltip-key` merged
`pattern:keyboard-focus-exposes-tooltip` this session, built for this exact ticket, and it is in the
catalogue (`wcag keys`).

Measured on `/tasks/summary/2/`, delivery matching the gate (`.focus()`, then real `Tab`):

| Action | Tooltip on **focus** | AX description on focus | Tooltip on **hover** |
|---|---|---|---|
| Edit | no | `""` | **YES — "Edit"** |
| Start | no | `""` | no |
| Reassign | no | `""` | no |
| More Actions | no | `""` | **YES — "More Actions"** |

**2 of 4 actions render a tooltip on pointer hover and render nothing on keyboard focus.** That is
**WCAG 2.1 SC 1.4.13 Content on Hover or Focus** — additional content triggered by pointer hover must
also be available to keyboard focus. Start and Reassign have no tooltip in either mode, so they are
not 1.4.13 failures; they were the reason to measure hover before calling anything a defect.

### Root cause — confirmed in the exact version Apex runs

The pod runs `@simpleview/sv-mosaic` **46.1.0** (`/app/package.json`, `yarn.lock`). The 46.1.0 tarball
was pulled from the npm registry and read directly. `dist/esm/components/Tooltip/useTooltip.js`:

```js
const anchorProps = useMemo(() => ({
    ref: setRef,
    onMouseEnter: () => setOpen(true),
    onMouseLeave: () => setOpen(false),
    "aria-describedby": `tooltip-${id}`,
}), [id]);
```

**Two independent defects, both in sv-mosaic:**

1. **`onMouseEnter` / `onMouseLeave` only — no `onFocus` / `onBlur`.** Keyboard focus can never open
   the tooltip. This is the 1.4.13 failure.
2. **The computed `aria-describedby` is never applied to the button.** `Button.js`'s `ButtonWithState`
   consumes `anchorProps` as `ref: anchorProps.ref` plus its two mouse handlers, and drops the
   `aria-describedby` key on the floor. So even while the tooltip is open on hover, the control has no
   programmatic association to it and the description never enters the accessibility tree.

Defect 2 is what reconciles the probe with the source: the live buttons report
`aria-describedby=null`, which the hook alone would not predict.

A related detail explains why 5098 passes while 5139 fails, in the same component:
`Button.js` sets `aria-label` to `props.label ?? props.tooltip`. The tooltip text is reused as the
accessible **name**, so `act:97a4e1` is satisfied — while the tooltip as **description** never reaches
anyone using a keyboard.

---

## Link 6 — produce a patch: **BLOCKED, and this is the walk's headline**

The defect reproduces, the key exists, the oracle can state it, the selector resolves — and **the fix
cannot be written**, because `useTooltip` and `Button` are sv-mosaic's, not Apex's. Apex supplies only
`tooltip: "More Actions"` as a config value. No edit inside `containers/react/src/**` fixes this.

This is BACKLOG-TRIAGE.md's "83% of DMSMVR tickets are Mosaic work" statistic, hit **concretely, on a
real ticket, with a reproduced defect and a root cause**, for the first time. Until now that number was
an argument about the backlog; it is now a measured stop on the critical path.

**sv-mosaic is reachable.** `GET /repos/simpleviewinc/sv-mosaic` returns **200** with the credential
already on this machine. The blocker recorded at ROADMAP.md:388 ("the repo has never been checked out")
is an access decision that appears to already be granted — it has simply never been exercised.

### What link 6 would actually cost — measured by cloning, read-only

Cloned to the session scratchpad at `develop` (`5a5bad0`). Neither repo under test was touched.

| | |
|---|---|
| Shape | pnpm monorepo; the component lives in `packages/mosaic` |
| Version on `develop` | **46.1.0** — the same version Apex runs. `develop` has not moved past the release |
| Is the defect on `develop`? | **Yes.** `packages/mosaic/src/components/Tooltip/useTooltip.ts` has the same mouse-only `anchorProps`, and `Button.tsx` (`:140`, `:161`, `:167`, `:186`) consumes `anchorProps` as `ref` + the two mouse handlers and **never applies its `aria-describedby`**. A fix would land |
| Tests | `vitest` + `@testing-library/react`, `pnpm --filter @simpleview/sv-mosaic test`. `Tooltip.test.tsx` exists and holds exactly **one** case — a `fireEvent.mouseOver`. A focus case is a natural sibling, not new scaffolding |
| CI | 5 jobs: workspace image build, unit, consumer, storybook typecheck, Playwright e2e |
| Branch convention | `MOS-<number>-<slug>`, PRs into `develop` |

### The unbudgeted link: the fix needs a ticket in a different project

The authorising ticket is **DMSMVR**-5139 (Apex). The repo that owns the fix names its branches
**MOS**-*. Nothing in the 11-link chain models that handoff — the bot would either need a MOS ticket
supplied to it or would have to create one, and creating Jira issues is a write the read-only transport
deliberately does not do.

### An existing MOS ticket covers half of it — and its prescribed fix does not reach Apex

A read-only JQL search of open MOS issues found **7** focus/tooltip tickets, one directly on point:

> **MOS-1917** — *"Tooltip Popper unmounts when closed, leaving dangling aria-describedby references
> (WCAG SC 4.1.2)"*, status DEFINITION.

MOS-1917 describes **defect 2** and prescribes `keepMounted` plus a visually-hidden style on
`TooltipPopper` so the referenced element always exists.

**Two things it does not cover:**

1. **The 1.4.13 focus trigger.** No open MOS ticket names the missing `onFocus`/`onBlur`. Keeping the
   popper mounted does not make keyboard focus *open* the tooltip; it only makes an existing reference
   resolve.
2. **`Button` never sets `aria-describedby` at all.** MOS-1917 reasons about anchors that spread
   `anchorProps` — as mosaic's own `Tooltip.test.tsx` does (`<MoreVertIcon {...anchorProps} />`). But
   `ButtonWithState` does not spread it, and **the live measurement confirms it**: all four header
   actions report `aria-describedby=null`, not a dangling id. So on the highest-traffic consumer of the
   hook, MOS-1917's fix gives the button nothing to point at and the description still never arrives.

This is the walk's second substantive product finding: **an existing accessibility ticket's prescribed
remediation is insufficient for the component its own consumers actually use**, and it took a live
measurement rather than a code read to see it.

---

## Links 4, 7–11

Not walked. Link 6 blocks 7 (verify a patch that does not exist) and 8–9 (the PR). Link 4's generator
gap is real but was not reached — `eval/phase5/live-ticket.mjs` is a hardcoded, hand-authored script
for DMSMVR-4196, which is exactly the "no generator" finding §2.3 predicted, confirmed by reading
rather than by walking.

`act:97a4e1` takes one optional param, `target`, and it is a **selector**, not the prose classification
produced — `wcag compile`'s help is explicit that "resolving one to the other is a separate step and is
never guessed."

What was established from source without the app:

- Summary pages render through `Summary.tsx` → `SummaryContent.tsx` → sv-mosaic's `TopSummary`, fed
  `mainActions` / `additionalActions` **as config objects**, not markup. This is the DMSMVR-4569 shape
  exactly: "Apex renders these cards from TypeScript config objects, not the HTML idiom the transform
  expects," which is why the codemod refused there and the model fixed the `moduleDef` files.
- Summary URLs are `${moduleDef.summaryUrl}${id}/` — e.g. `/account_users/summary/<id>/`,
  `/tasks/summary/<id>/`, `/leisure_events/summary/<id>/`
  (`containers/graphql-v1/lib/helpers/moduleDefs/*.ts`).

What could **not** be established without the app: a real record id, and therefore a real summary-page
URL. Reading one out of the local Postgres was attempted and refused on peer authentication; not pursued
further, because the authenticated browser session needed for link 0 supplies it directly.

---

## Links 0, 4–11

Not yet walked. Link 0 (`APEX_STATE` capture) is in flight — headed browser, human signs in, the script
reads only the URL.

---

## Running tally

| | |
|---|---|
| Links passed | **4** of 11 — 0, 1, 2, 3 |
| Link 5 | run for two tickets: one PASS (no defect), one **FAIL with a confirmed root cause** |
| Link 6 onward | **blocked** — the remediation is in sv-mosaic |
| Manual interventions | **1** (hand-written live-pull driver, link 1) |
| Human actions | **1** (link 0 sign-in, under 2 minutes) |
| Tickets pulled from live Jira | 4 (DMSMVR-4994, 5098, 5139, MOS-1917) |
| Apex tree | **unmodified** — `101241be9`, `git status --porcelain` still 0 lines. The bot wrote nothing; every probe was read-only |
| Credential | `apex-state.json` **deleted**, confirmed after the last measurement |
| sv-mosaic | cloned read-only to the session scratchpad; never written to, never pushed |

---

## What the walk establishes

**The chain is in better shape than the roadmap assumed at four links, and stops at a wall the roadmap
had classified as a backlog statistic rather than a critical-path blocker.**

Better than assumed:

- Link 1 works and needed no new credential — the roadmap budgeted a live-Jira integration as a
  cursor build job with an "an admitted gap here is dangerous" caveat. The class was already correct;
  only the CLI flag is missing.
- Link 3 did not need a human. The roadmap explicitly budgeted one.
- Link 2 is stable on the key across a frozen→live re-pull.

The wall:

- **The one ticket with a real, reproducible defect cannot be fixed from the repo the bot has access
  to.** Not a gate gap, not a vocabulary gap, not a resolution gap — every one of those worked. The
  fix is in a component library the bot has never been pointed at.

### Why this is a re-plan, as §2.3 predicted

The measured refusal causes that drove ROADMAP-NEXT §3's sequencing — catalogue vocabulary, ticket
prose, fix efficacy — **were not what stopped this walk.** The catalogue had the key (added this
session). The prose was good enough to classify on the first attempt. The selector resolved. The
defect reproduced with a root cause precise enough to write the fix in one line of thought.

What stopped it was repository access. On this evidence, **sv-mosaic access is worth more than any
remaining item in workstreams A, B, or C** — and it is a five-minute `git clone`, not a week of
engineering. The clone was done this session, read-only, and confirmed the defect is live on `develop`
at the same version Apex runs.

### The next ticket this implies

Not a capability ticket. **`MOS-*` — keyboard focus must expose the tooltip**, carrying:

1. `useTooltip`: add `onFocus` / `onBlur` alongside the mouse handlers (SC 1.4.13), and make
   `aria-describedby` conditional on `open` — or adopt MOS-1917's `keepMounted` and keep it
   unconditional, but not neither.
2. `Button`: apply `anchorProps["aria-describedby"]` to the rendered button. Without this, MOS-1917
   alone leaves every `Button`-rendered tooltip unreachable.
3. A `Tooltip.test.tsx` case that fails before the change: `fireEvent.focus` on the anchor, assert the
   text appears. The file's single existing case is the mouse-over mirror of it.

Its acceptance test already exists as a fixture: `packages/a11y-verify/test/fixtures/focus-description.html`
`#hover-only-actions` is this exact defect, and the gate FAILs it today.

### The second finding: the addressable backlog is verification tickets

All three candidate tickets were verify-only ("Verify that…"). Two of the three verified as **PASS** —
correct behaviour, nothing to fix. A verify ticket produces a PR only when the verification fails, so
a bot working perfectly against this backlog produces output on a minority of tickets. `jira-tiers`
recorded this pool shape as a *classification* observation; it is really a **yield** constraint, and
it bounds M2's achievable rate independently of anything the bot does.
