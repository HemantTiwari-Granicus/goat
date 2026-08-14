# Session report — Ticket A: `wcag jira-pull --live`

Branch: `work/A-jira-live`.

## What I built

`HttpJiraTransport` now has a caller. Three files touched, nothing else:

1. **`packages/jira-adapter/src/bin/pull-cli.ts`**
   - Added `--live` to `parseArgs`/`ParsedArgs` (boolean, present-or-absent).
   - `runPullCli` now validates: `--key`/`--base-url` still always required;
     `--live` and `--fixtures` together is a usage error (exit 2); neither given is
     a usage error (exit 2); `--fixtures` alone is byte-for-byte the old behaviour
     (same `FileJiraTransport` construction, same code path).
   - When `--live` is given, constructs `new HttpJiraTransport({ baseUrl: args.baseUrl })`
     — reusing `--base-url`, no second URL flag added.
   - `HttpJiraTransport`/`FileJiraTransport`/`buildAuthHeader`/`jiraIssueToTicket`/
     `toJiraRawRef`/the `JiraTransport` interface are all untouched, per the ticket.
   - The existing `catch (err) { if (err instanceof JiraAdapterError) ... }` path
     already generalizes to `JiraAuthError` (it's a `JiraAdapterError` subclass), so
     a missing credential surfaces as `REFUSED — Missing Jira credentials...` /
     exit 1 with **no code changes needed** to that branch — `buildAuthHeader` throws
     before `HttpJiraTransport`'s `requestUrl` ever calls `fetchImpl`, so the refusal
     is provably pre-network, not just pre-response.
   - Added an optional third parameter, `deps: PullCliDeps = {}` (`{ fetch?: FetchLike }`),
     forwarded to `HttpJiraTransport`'s own `fetch` injection point only when `--live`
     is used. `bin/pull.ts` (the real process entrypoint) is unchanged and never passes
     it, so production behavior is identical to before; it exists solely so tests can
     inject `fetch` the same way `http-transport.test.ts` already does, without ever
     touching the real global.
   - Rewrote `USAGE` to document `--live`, the mutual-exclusion rule, and that the
     refusal path now includes "missing credential" — no more "No network:" claimed
     unconditionally.

2. **`packages/cli/src/commands.ts`**
   - Updated the `wcag jira-pull` help block (the `USAGE_TEXT`-equivalent for the
     top-level CLI) to show both invocation forms and state the `--live`
     requirements, replacing the old blanket "no network" line. `cmdJiraPull` itself
     needed no change — it already forwards raw argv untouched to `runPullCli`.

3. **`packages/jira-adapter/test/bin-pull.test.ts`**
   - Added a `fakeFetch` helper local to this file (same shape as
     `http-transport.test.ts`'s), so `--live` is testable without the injected
     `fetch` ever being the real global — verified by construction, not by hoping
     nothing calls out.
   - New/changed cases (11 tests total in this file, up from 6):
     - `exits 2 when neither --fixtures nor --live is given`
     - `exits 2 when both --live and --fixtures are given` — also asserts
       `calls` (the injected fetch) is empty, so a conflicting-flags bug that
       silently picked HTTP couldn't pass this test by accident.
     - `--live with no credential in the environment refuses (exit 1) and never
       calls fetch` — asserts exit code, `REFUSED` text, the env var name
       (`JIRA_TOKEN`) appears in the message, **and** `calls` is empty. This is
       the "vacuous refusal test" the ticket warned about: it cannot pass if the
       code silently returned `undefined` instead of throwing, because the exit
       code and `REFUSED` text wouldn't appear.
     - `calls the injected fetch at the expected URL` — asserts on the transport
       actually used (`GET https://jira.granicus.com/rest/api/2/issue/DMSMVR-4569`
       against the injected fetch), not on output shape alone — the exact
       instrument the ticket asked for, since shape alone can't distinguish a
       real HTTP call from a silent fixtures fallback.
     - `emits a {ticket, rawRef} fragment identical in shape to the --fixtures
       path for the same issue payload` — runs both transports against the same
       issue JSON and diffs the two output fragments with `toEqual`.

## Gate output (run in order, this session)

```
$ pnpm build            → exit 0, all 18 packages built clean
$ pnpm typecheck        → exit 0, all 18 packages clean
$ pnpm --filter @wcag-bot/jira-adapter test
  Test Files  9 passed (9)
  Tests  164 passed (164)     # was 159 before this change (bin-pull.test.ts: 6 → 11)
$ pnpm --filter @wcag-bot/cli test
  Test Files  1 passed (1)
  Tests  32 passed (32)        # unchanged — no existing CLI test touched
```

No pre-existing test was edited or weakened. `pnpm --filter @wcag-bot/jira-adapter build`
run alone (not via `pnpm -r`) fails on a pre-existing, unrelated issue: `mapping.ts`,
`pull.ts`, and `report.ts` import `@wcag-bot/runner`'s types, and pnpm's per-package
`build` script doesn't build workspace dependencies first — `pnpm build`/`pnpm -r build`
(the gate as specified) builds in dependency order and is clean. Flagging this as a
finding in case it surprises a future session that tries to build this one package in
isolation; I did not touch anything to "fix" it since it's out of this ticket's scope
and the specified gate command already avoids it.

## What I could not verify

- **Never tested against a real Jira server.** Everything is proven against an
  injected `fetch`, per the ticket's explicit "no network in the test suite" rule.
  The 2026-08-14 scratch-script result (`DMSMVR-4994` fetched live in 8.1s) is cited
  in the ticket as prior evidence for `HttpJiraTransport` itself; this session did
  not re-run that, since `HttpJiraTransport` was explicitly out of scope to touch or
  re-verify, and no network calls were permitted in this session's checks either.
  If you want end-to-end confidence with a real Jira instance, that's a manual
  follow-up: `JIRA_TOKEN=... node dist/bin/pull.js --live --key <ISSUE> --base-url
  https://jira.granicus.com`.
- **`--live=false` / `--live` given an explicit falsy value.** The flag parser
  treats any presence of `--live` (bare, `--live=true`, or even `--live=false`) as
  "live mode on" — same boolean-presence convention the rest of this file's flags
  never had to deal with, since none of the others are booleans. The ticket doesn't
  ask for a `--live=false` form and I didn't invent one; noting it so it isn't
  mistaken for tested behavior.
- **Basic-auth (`JIRA_EMAIL`+`JIRA_TOKEN`) path through the CLI specifically.**
  `http-transport.test.ts` already covers both auth shapes inside
  `HttpJiraTransport` directly; I did not duplicate a Basic-auth case at the
  `pull-cli.ts` level since `runPullCli` doesn't touch auth logic at all — it only
  decides which transport class to construct — so a second test there would just be
  re-proving `HttpJiraTransport`, which the ticket says not to touch or re-litigate.

## Findings in existing code

None. `buildAuthHeader`'s throw-before-fetch ordering, the generic
`JiraAdapterError` catch in `pull-cli.ts`, and the identical `{ticket, rawRef}`
output shape between the two transports (by design, per `jiraIssueToTicket`/
`toJiraRawRef` operating only on the parsed `JiraIssue`) all worked exactly as the
ticket described on first read — no surprises, no existing test needed to change.

## Fix round — adversarial review defects 1–3 (2026-08-14)

### Governing rule applied

An explicitly-passed flag with an empty or unexpected value is a usage error (exit 2).
Never silently drop, coerce, or default.

### Defect 1 — mutual exclusion uses presence, not truthiness

**Before:** `if (args.live && args.fixtures)` — `--fixtures=` (empty string) is falsy,
so `--live --fixtures= --key X --base-url Y` fell through to the live HTTP path.

**Fix:** Mutual exclusion checks `args.fixtures !== undefined` (presence). Empty
`--fixtures` or `--fixtures=` is itself exit 2.

### Defect 2 — `--live=false` enabled live mode

**Before:** `flags['live'] !== undefined ? { live: true }` discarded the value; any
`--live=<anything>` set live mode on.

**Fix:** `--live` is bare-only. `parseArgs` tracks `liveEqAssigned` when the flag uses
`=` syntax (`--live=true`, `--live=false`, etc.) and `runPullCli` exits 2 before any
transport selection. Bare `--live` still sets `live: true` via the existing `flags[name] =
'true'` branch.

### Defect 3 — help text contradicted code

**Before:** `commands.ts` said "Default is --fixtures"; `USAGE` in `pull-cli.ts` said
"fixtures (default)" while the code requires exactly one of `--fixtures`/`--live`.

**Fix:** Both now state that exactly one is required. No default claimed.

### Tests added (2)

- `exits 2 when --live and --fixtures= are both present` — asserts exit 2 and
  `calls.length === 0`.
- `exits 2 when --live=false is given` — asserts exit 2 and `calls.length === 0`
  with `JIRA_TOKEN` set.

No existing test was edited or weakened. All pre-existing tests still pass.

### Gate output (this fix round)

```
$ pnpm build            → exit 0, all 18 packages built clean
$ pnpm typecheck        → exit 0, all 18 packages clean
$ pnpm --filter @wcag-bot/jira-adapter test
  Test Files  9 passed (9)
  Tests  166 passed (166)     # was 164; bin-pull.test.ts: 11 → 13
$ pnpm --filter @wcag-bot/cli test
  Test Files  1 passed (1)
  Tests  32 passed (32)        # unchanged
```

### What I could not verify

- **Real Jira server** — still only proven via injected `fetch`; no network in tests.
- **`--live=true` explicitly** — covered by the same `liveEqAssigned` path as
  `--live=false`; not a separate test case, but the mechanism is identical.
- **`--live foo` (space-separated non-flag value)** — not named in the brief; falls
  through to "neither --fixtures nor --live" (exit 2) because `flags['live']` is not
  `'true'`. Not separately tested.
