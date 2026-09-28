# Release check

`pnpm release:check` runs the composed release gate. It creates a fresh
`.release/<run-id>/` directory containing raw logs, each instrument result, and
`release-summary.json`; it does not rewrite the tracked instrument reports.

The gate runs a forced, bounded-concurrency build and source typecheck, strict
TypeScript test checking, uncached workspace tests, documentation and repository
shape checks, the package-boundary guard, release-contract/provider guards, and
five machine-validated measurement lanes. The four standing instruments write their existing human-readable result
format plus `wcag-bot.release-instrument/v1` rows. The repository-contained
browser-regressions lane does not replace the external historical host/browser
lanes, which require an explicit Mosaic checkout. Every release
row has a stable identity, outcome, required/measured flags, false-PASS flag,
and a recomputed denominator. Missing, duplicate, malformed, unmeasured, stale,
or false-PASS rows fail the gate.

```bash
pnpm release:check -- --mosaic-repo /absolute/path/to/sv-mosaic
pnpm release:check:ci
pnpm release:check:test
```

A full local release requires `--mosaic-repo`: it runs both the exact historical
host-test replay and browser replay against that supplied checkout. The command
does not discover a Mosaic checkout itself. `--ci` runs only repository-owned
lanes and records the external historical replay as `unexecuted`; its summary has
`releaseScope: "contained"` only when every required contained lane was selected.
For example, `--ci --lane core` is a partial diagnostic scope, and no CI form is
a full-release claim.

Selecting fewer lanes is a diagnostic run. Its summary has
`releaseScope: "partial"`, even outside CI. A summary can say `"full"` only
after the core lane, every contained instrument, and both supplied historical
replays have all passed.

Use `--out-dir DIR` to select a result directory that does not already exist and
`--lane NAME` for a diagnostic lane. Valid lane names are `core`,
`browser`, `browser-regressions`, `phase2`, `phase4`, `phase5`, `calibrate-full`,
and `historical`. The `historical` lane is external and requires
`--mosaic-repo`; it is never satisfied by the contained lanes. A reused output
directory is refused so old evidence cannot satisfy a fresh invocation.

The host acceptance configuration is supplied by the operator. The public entry
points consume it as follows:

| Entry point | Operator inputs | Repository identity |
|---|---|---|
| `wcag run` | Frozen manifest in the input, `WCAG_ACCEPTANCE_PROFILE_PATH`, and `WCAG_ACCEPTANCE_TRUST_PATH` | Installed GOAT path is fixed by the CLI |
| MCP | `WCAG_ACCEPTANCE_PROFILE_PATH`, `WCAG_ACCEPTANCE_MANIFEST_PATH`, and `WCAG_ACCEPTANCE_TRUST_PATH`; optional `WCAG_ACCEPTANCE_GOAT_REPO` | Host-configured path only |
| `wcag drive --profile <id>` | `WCAG_DRIVE_SPEC_PATH`, `WCAG_DRIVE_ACCEPTED_PATH`, and `WCAG_ACCEPTANCE_TRUST_PATH` | Profile is selected by the required host profile id |

Raw tool or fixer output cannot select trusted profiles or pins. Missing context
prevents `READY` and yields `PARTIAL` unless observed failures require `BLOCKED`;
profile, manifest, verifier, candidate, or policy mismatches use stable refusal
codes.

Before a core build, the wrapper removes only `dist/` directories declared by
package and eval TypeScript configs, then forces Turbo with concurrency two.
This prevents a deleted source file from surviving in an incremental compiler
output used by a package-boundary check.

When a lane times out, the wrapper records the cause and signals only process
groups discovered through that lane's descendant tree. It never kills by process
name. The workspace test task receives the bounded Vitest worker and offline
provider variables through Turbo's explicit test allowlist.

For managed Firefox, the Playwright substrate creates separate temporary
`MOZ_APP_DATA` and `MOZ_LOCAL_APP_DATA` directories for each browser launch.
This keeps the pinned Firefox build away from the user's protected Firefox
app-data directory on macOS 27. The directories are removed when the managed
browser closes; a failed close of a still-connected browser retains them for
a later disposal retry. Chromium and WebKit use their existing launch options.

The strict test checker reports its TypeScript test-file coverage. It deliberately
reports JavaScript eval/test files as excluded; this command does not claim
semantic TypeScript checking for JavaScript harnesses. Browser and host replay
also do not establish native screen-reader speech or cursor behavior; those
require separately captured reader evidence.
