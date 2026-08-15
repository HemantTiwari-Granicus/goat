# `@wcag-bot/jira-adapter`

Step 1 of the goal — "a WCAG ticket enters the sprint and triggers the bot" — and the refusal
write-back path (ROADMAP "Phase 5", docs/plans/phase5.md). Two transports, one interface:

- **`HttpJiraTransport`** — real Jira Server/DC REST API v2 (`jira.granicus.com`-shaped), over
  `fetch`. Nothing else in this package knows it is talking to a network.
- **`FileJiraTransport`** — issue fixtures on disk plus a deterministic journal file. This is what
  the demo and every test in this package drives; no network, ever.

Credentials are read from `process.env` inside `HttpJiraTransport`'s methods, at the moment a call
is made — never in a constructor, never cached, never logged, never written to disk.

## Trigger: `pullActionable`

```ts
import { pullActionable, FileJiraTransport, HttpJiraTransport } from '@wcag-bot/jira-adapter';

const result = await pullActionable(transport, {
  label: 'Apex-Accessibility',
  status: 'Ready for Bot', // see "Recommended JQL" below — NOT "In Progress"
  baseUrl: 'https://jira.granicus.com',
});
// result.tickets: { ticket: RunnerTicket, rawRef: { key, id, self } }[]
// result.jql: the JQL that was actually run
```

There is **no default JQL** — `config` must be either `{ jql, baseUrl }` (used verbatim) or
`{ label, status, baseUrl }` (built into `labels = "<label>" AND status = "<status>"`). This is not
a formality: ROADMAP's Phase 5 notes are explicit that a trigger on ordinary `status = "In Progress"`
collides with a human who already started work on the same ticket.

### Recommended JQL

```
project = DMSMVR AND labels = "Apex-Accessibility" AND status = "Ready for Bot"
```

Use a **dedicated status** (or a bot-owned assignee) that a human never sets by hand — never trigger
on a status humans also use to mean "I'm working on this". `CLAUDE.md` records the real label:
`Apex-Accessibility` (43 total / 28 open / 15 closed as measured), not `wcag` (148/60, wrong project
mix). Confirm both label and status exist in the target project before wiring a real trigger; this
package does not validate that they do (that would mean guessing what "close enough" looks like).

## Mapping: `jiraIssueToTicket`

Raw Jira issue → the runner's `RunnerTicket` (`packages/runner/src/types.ts`). Deliberately thin:

- `title`/`body` pass through untouched but for `\r\n` → `\n` normalisation — the classifier consumes
  the ticket's own prose (PHASE3), and rewriting Jira wiki markup here would corrupt it the same way
  the Phase 4 codemods corrupted JSX by restating structure they did not own.
- `url` is `${baseUrl}/browse/${key}` — `baseUrl` is a required option, no default host.
- `wcagSc` is extracted only when the ticket states a WCAG SC reference near the words "WCAG",
  "SC", or "success criterion" (`*WCAG criterion:* 4.1.2 …`, `*WCAG criterion:* SC 2.4.3 …`). A bare
  digit-triplet anywhere in a long description (a version number, a date) is not treated as an SC —
  omitted rather than guessed. Measured against all 11 real fixtures in `eval/phase1/tickets/`: 3 of
  11 state one (DMSMVR-4196, 4569, 4584); the other 8, including one ticket that carries no
  accessibility label at all (DMSMVR-3227), correctly produce no `wcagSc`.

## Write-back: `reportOutcome`

```ts
import { reportOutcome } from '@wcag-bot/jira-adapter';

// Every non-PR-READY outcome (13 escalation kinds, packages/runner/src/types.ts):
await reportOutcome(transport, ticket.key, result.outcome, {
  refusedTransition: 'Needs Human Review',
});
// -> transitions the ticket to "Needs Human Review" AND comments with the escalation's
//    kind/summary/action plus a sorted-key JSON evidence block, in Jira wiki markup.

// A PR-READY outcome:
await reportOutcome(transport, ticket.key, result.outcome, {
  refusedTransition: 'Needs Human Review', // still required; unused for this call
  solvedTransition: 'Ready for Review', // optional — omit it to comment only
  pr: { branch: 'ws/jira-adapter', url: 'https://github.com/…/pull/42' },
});
```

**THE RULE FROM THE HANDOFF:** refusals must transition the ticket back with a comment, or
everything the bot declines sits silently in "In Progress" and the board rots. `reportOutcome` is
the only place that rule is enforced — there is no path from a `RunResult` to Jira that skips it.

`config.refusedTransition` is always required (no default, even for a PR-READY call that will not
use it — matches "optional-with-a-default is a defect smell"); `config.pr` is required specifically
for a `PR-READY` outcome (the runner's `PrReady` carries no PR reference itself — whatever opened the
PR has to supply it) and is enforced both at compile time, via an overload, when the caller has
already narrowed to `PrReady`, and at runtime otherwise. `reportOutcome` returns exactly what was
transitioned and commented; if the transition succeeds and the following comment throws, the thrown
`JiraPartialWriteError` still carries the completed transition so a caller does not retry a write that
already landed.

## Standalone bin: `wcag-jira-pull`

No main-CLI edits — a small, separate entry point for the demo, reading `FileJiraTransport` fixtures
only (no network):

```bash
pnpm --filter @wcag-bot/jira-adapter build

node packages/jira-adapter/dist/bin/pull.js \
  --fixtures eval/phase1/tickets \
  --key DMSMVR-4569 \
  --base-url https://jira.granicus.com
# -> { "ticket": { "key": "DMSMVR-4569", "url": "...", "title": "...", "body": "...", "wcagSc": "4.1.2" },
#      "rawRef": { "key": "DMSMVR-4569", "id": "1476350", "self": "..." } }

node packages/jira-adapter/dist/bin/pull.js \
  --fixtures eval/phase1/tickets --key DMSMVR-4569 \
  --base-url https://jira.granicus.com --out /tmp/fragment.json
```

The emitted `ticket` field is the `{ticket}` part of a `RunTicketInput` — embed it directly:

```js
const { ticket } = JSON.parse(await readFile('/tmp/fragment.json', 'utf8'));
const input = { ticket, substrate, intendedScope, classification, /* … */ };
```

Exit codes match the main CLI's convention (`packages/cli/README.md`): `0` ok, `1` refusal (no
fixture for that key, or a malformed one), `2` usage.

## End-to-end demo against `FileJiraTransport`

```ts
import { FileJiraTransport, pullActionable, reportOutcome } from '@wcag-bot/jira-adapter';
import { runTicket } from '@wcag-bot/runner';

const transport = new FileJiraTransport({
  issuesDir: 'eval/phase1/tickets',
  journalPath: '/tmp/jira-journal.json', // only needed for the write-back call below
});

const { tickets } = await pullActionable(transport, {
  label: 'Apex-Accessibility',
  status: 'Ready for Bot',
  baseUrl: 'https://jira.granicus.com',
});

for (const { ticket } of tickets) {
  const result = await runTicket({ ticket, /* substrate, intendedScope, classification, … */ }, deps);
  await reportOutcome(transport, ticket.key, result.outcome, {
    refusedTransition: 'Needs Human Review',
    solvedTransition: 'Ready for Review',
    pr: { branch: `wcag-bot/${ticket.key}` }, // only read for a PR-READY outcome
  });
}

// Everything reportOutcome did is now readable back out of the journal:
console.log(await readFile('/tmp/jira-journal.json', 'utf8'));
```

## `HttpJiraTransport` — auth

```bash
export JIRA_TOKEN=...            # Bearer PAT
# or
export JIRA_EMAIL=you@example.com JIRA_TOKEN=...   # Basic (email:token)
```

Read fresh on every call. Calling any method with neither set throws `JiraAuthError` before a
request is attempted — never a request with an empty/garbage `Authorization` header.

## Errors

Everything this package refuses to do throws a subclass of `JiraAdapterError`
(`JiraAuthError`, `JiraConfigError`, `JiraRequestError`, `JiraTransitionNotFoundError`,
`JiraNotFoundError`, `JiraMappingError`, `JiraPartialWriteError`) rather than returning a value that
looks successful. None of them ever include a credential value in `.message`.
