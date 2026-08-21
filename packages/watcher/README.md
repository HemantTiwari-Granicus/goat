# `@wcag-bot/watcher`

The comment + state watcher — batch-two item **B6**, and the last bot build standing between a
reviewed fix and a first QE verdict.

**What it is.** Every other part of the pipeline runs inside a session. A verdict does not.
[`docs/ticket-calibration.md`](../../docs/ticket-calibration.md) §3b says why in one sentence:
*"no interactive session can sit at a QE gate that fires days after merge."* This package runs on
a timer instead. It reads the two surfaces a human verdict arrives on, decides which of the
driver's documented transitions fired, and calls it.

**What it is not.** It does not fix, it does not publish, and it does not judge. It reads a
surface and reports which gate moved.

---

## The three surfaces

| Surface | What it reads | Phase |
|---|---|---|
| `pr` | `gh pr view --json` — review states, the merge fact, thread comments | B/C |
| `ticket` | a Jira issue's workflow status and comments, through an injected read-only port | B/C |
| `notes` | comment-shaped note files in a directory | A |

The notes channel is §3a's Phase-A parity clause: *"the clone has no real PR thread, so Phase-A
rework requests arrive as comment-shaped notes from Shri and run the identical loop."* Identical is
literal — a note becomes the same `Observation` a GitHub review does, so the decision logic, the
caps, the journal and the stop-the-line path are the same code on both phases.

## What it reads, and what it refuses to read

It reads **structure** — a review state, a merge, a workflow transition — and **a line a human
typed on purpose**. It does not read prose.

```
wcag-bot: defect-alive
```

A line of that shape, alone on its line, is a directive. The verbs are `defect-alive`, `no-action`,
`rework`, `approve`, `merged`, `qe-pass`, `qe-fail`, and `reject <failure-mode-label>`.

Two of them have no field on any tracker to read them from, which is why the vocabulary exists at
all. `defect-alive` is the stop-the-line trigger of [north-star](../../docs/north-star.md) rule 4:
GitHub and Jira both record *that* someone commented, never that what they said was "the defect the
verifier passed is still there". `no-action` is "this comment is chatter" — without it every
"thanks, will do" would park the ticket.

**A comment with neither is unreadable, and unreadable parks the ticket.** Guessing from prose is
confidently wrong in both directions at once: it misses the defect report it did not phrase-match
and it re-opens a run over a compliment.

## The four properties that make it safe to leave running

1. **An approval never explains an unread comment.** A reviewer who clicks Approve while typing
   "the button still doesn't announce" gets a park, not a merge. Rework and rejection signals *do*
   explain the prose beside them, because they already route the whole thread into the fix loop.
   That asymmetry is the point.
2. **Polling twice never counts twice.** The journal is content-addressed and two-phase: intent is
   written before the driver call and closed after it. The thing being counted is a rework round
   against a cap of 2, and a timer with no memory would spend a ticket's whole §3a allowance inside
   a minute.
3. **A halt is never swallowed.** `stop-the-line` re-throws instead of returning, and every later
   poll refuses from the persisted latch — including `inspect`. `stopline.ts` names the failure this
   avoids: *"a headless loop that logs-and-continues past a false pass converts the campaign's
   strongest safety property into a dashboard entry."*
4. **An outage is not a quiet ticket.** Every source refuses rather than returning an empty
   snapshot. "No new comments" is only worth having as an observation if an outage cannot produce
   it.
5. **One gate never eats the other's signal.** A read whose signal does not route from the ticket's
   current state is *deferred* — neither acted on nor marked seen — so a QE verdict already visible
   while the PR is open still fires on the first poll after the merge.

## Governance

- **No credential, ever** ([north-star](../../docs/north-star.md) §9). The GitHub source starts
  `gh`, which finds its own authentication in the operator's environment. The Jira source takes a
  reader port supplied by the wiring. There is no token field anywhere in this package.
- **Read-only by shape.** `WatchSource` has one method and it reads. Replying on a PR or a ticket is
  publication, needs a `HumanAuthorization`, and lives on the driver's `PublicationPort`.
- **It opens nothing.** There is no path from here to `openPullRequest`.

## Using it

The dry run, safe against a live PR:

```bash
node packages/watcher/dist/bin/watch.js inspect --ticket MOS-1850 --repo org/sv-mosaic --pr 41
```

It prints the decision it *would* apply and writes nothing. Applying is `TicketWatcher.poll()`,
reached from the driver wiring (B3), not from a shell.

```ts
const watcher = new TicketWatcher(
  { ticketKey: 'MOS-1850', botIdentities: ['wcag-bot'] },
  {
    gateway: driverGateway(driver, campaign, checkpointState(checkpoints, 'MOS-1850')),
    sources: [createGitHubSource({ repo: 'org/sv-mosaic', prNumber: 41, cwd: repoPath })],
    store: createFileJournalStore('.wcag/watch'),
    now: () => new Date(),
  },
);
await watcher.poll();
```

`driverGateway` is also the compile-time proof that this package and the driver agree: every method
forwards to a `TicketDriver` method of the same name and signature, so a rename on either side stops
`pnpm typecheck` rather than surprising a timer at three in the morning.

## Tests

`pnpm --filter @wcag-bot/watcher test` — 80 tests. `test/end-to-end.test.ts` drives a **real**
`TicketDriver` through a real rework round, the §3a cap, both gates in order, and a campaign halt.
The headless-driver report's note on the six human-driven transitions was *"no watcher, PR thread,
or Jira workflow calls these methods."* That file is the sentence that stops being true.
