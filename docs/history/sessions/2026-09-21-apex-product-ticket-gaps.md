# Apex product ticket gap assessment — 2026-09-21

The live Apex ticket harness now accepts an explicit `APEX_URL` origin while
retaining its historical default, `https://dms-test.local.granicuscrm.com`.
It rejects credentials, paths, queries, fragments, and non-HTTP schemes before
opening a browser, without echoing rejected URL values. This lets the existing
authenticated flow target `https://test.local.granicuscrm.com/`. The existing
`assertLandedOnRequestedOrigin` check remains the protection against an OAuth
login redirect or unexpected final host; this change selects and validates the
requested origin before that check runs.

This fix is deliberately limited to live-ticket URL configuration. GOAT's
public `wcag drive` path still requires a project profile, a compiled
`AssertionSpec`, an accepted WCAG classification, and a Storybook story. The
repository ships only the `sv-mosaic` profile. A generic Apex product bug
therefore remains outside the driver: a page URL can be represented by the
runner, but there is no generic product behavior contract, Apex profile, or
non-WCAG fixer path.

Eligibility is also an operator-side intake gap. The current code does not
automatically select a ticket by board state, story points, blocker links,
review/QA state, or prior local worktrees and branches. Those checks were done
manually for this session against Jira and the preserved local-attempt inventory;
the driver only receives an already chosen ticket and its accepted inputs.

The cost route also remains bounded but not dollar-verifiable for Codex. The
provider accepts an explicit model and token cap, but Codex JSONL publishes
tokens rather than USD; `--max-budget-usd` is a reservation stop, not a
guaranteed spend ceiling. Luna is documented as the economical worker for
small, mechanically checkable changes, but this repository does not prove that
the installed Codex CLI accepts a `gpt-5.6-luna` model id or publish its price.
Use the direct Luna workflow for a generic Apex ticket until the generic GOAT
acceptance seam exists.

The focused config check is outside the Turbo routine suite because `eval/phase5`
is an uncached measurement harness with no package test script. Run it directly:
`node --test eval/phase5/test/live-ticket-config.test.mjs`.

## DMSMVR-5754 result

The user chose a direct Luna fix outside GOAT's accessibility pipeline after all
16 eligible Apex accessibility candidates had blocking links. DMSMVR-5754 was
Ready, unassigned, one story point, with no blocking links or prior development
status. The local branch is `DMSMVR-5754-url-validation` at
`/Users/Shared/apex-worktrees/DMSMVR-5754`, based on `origin/develop` `7f7ef33c8`.
Its two-file change is uncommitted and unpushed; Jira is unchanged.

Apex's shared URL validator previously accepted malformed hosts through native
`URL` parsing. The fix checks the HTTP(S) prefix and hostname while preserving
domain names, internationalized names, IPv4, IPv6, ports and paths. Root's
independent source review found a trailing DNS root-dot regression, which Luna
corrected. Review was intra-family. The focused validator suite passed 105 tests;
React typechecking and changed-file ESLint passed. ESLint retained its existing
React-version warning.

Authenticated browser checks on `https://test.local.granicuscrm.com` reproduced
both reported malformed-host examples in the Account Create form. A bad-protocol
control produced an error, proving that blur validation ran. With the candidate
temporarily applied to the mounted frontend source, malformed URLs produced
errors and valid controls passed. Properties and Leisure Events Create forms
also rejected the malformed comma-host example and accepted a valid URL.
The active checkout's original validator was then restored byte-for-byte and
its Git status was clean. No records were saved. The local Account grid had no
records, so Summary Edit and persisted submission were not exercised.

Browser attachment used the user's enabled Brave debugging session with
`CHROME_DEVTOOLS_AXI_BROWSER_URL=ws://127.0.0.1:9222/devtools/browser`.
The HTTP `/json/version` discovery route returned 404; Chrome auto-connect
looked in the wrong browser profile. Direct WebSocket attachment worked after
the user's approval. Existing test storage state had redirected to sign-in.
This is an operational workaround, not new GOAT authentication support.

The [verification record](../evidence/2026-09-21-apex-product/DMSMVR-5754/verification.json)
and [reviewable patch](../evidence/2026-09-21-apex-product/DMSMVR-5754/fix.patch)
retain the observations and change. Six GOAT URL-config tests and the repository
documentation checks passed. No end-to-end GOAT product-bug run, QE verdict, or
measured dollar cost is claimed.
