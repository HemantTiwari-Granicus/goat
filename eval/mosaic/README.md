# eval/mosaic — the scripted acceptance harness

Turns the manual acceptance loop proven on 2026-08-15 into a repeatable script. It measures a fix on
a **real** component: baseline arm FAIL → fix arm PASS, through the bot's own oracle against a live
Storybook — never a fixture this repo wrote for itself. The manual session this automates is
`SESSION-REPORT-overnight-2026-08-15.md` §1-2 — not present in every branch's working tree; fetch it
with `git show 1b7110e:SESSION-REPORT-overnight-2026-08-15.md` if it is missing from yours.

## Seams reused (nothing new was built)

- `@wcag-bot/gate0`'s `compileFromKey` — the same catalogue-key compiler the runner and MCP server
  use.
- `@wcag-bot/assertion-spec`'s `parseSpecStrict`/`withSpecId` — the same validation and tamper-proof
  hash every spec goes through.
- `@wcag-bot/a11y-verify`'s `PlaywrightSubstrate`, `createStandardGates`, `verify`, `substrateUrl`,
  `applySetup` — the same substrate/gate wiring `eval/phase5/live-ticket.mjs` and the runner use.
  `PlaywrightSubstrate.open()` already checks HTTP status and
  `assertLandedOnRequestedOrigin` before this script ever touches the page.

## Usage

```bash
node eval/mosaic/acceptance.mjs \
  --target-repo <abs path to the component-library repo> \
  --story <storybook id> \
  (--key <catalogue key> | --spec <path to a compiled spec JSON>) \
  --baseline-ref <git ref> \
  [--fix-ref <git ref>] \
  [--port <int, default 10021>] \
  [--args <storybook args string>]
```

- `--baseline-ref` is checked out into a **temporary** `git worktree` (`git worktree add --detach`),
  built, and served — the user's checkout is never touched.
- `--fix-ref`, if given, gets the same treatment. **Omit it** to build and serve the target repo's
  **current working tree in place** — the common case when you are iterating on an uncommitted fix.
  This path leaves the target repo **git-clean** (verified after each run) but does write gitignored
  build outputs (`node_modules/`, `dist/`) from `pnpm install` and `build:esm`.
- Every flag is a usage error if explicitly passed empty, or if a required one is absent. Nothing is
  inferred from the environment, the working directory, or repo state — `--port` defaulting to
  10021 is a stated default in the contract, not an inferred one.

### `--key` vs `--spec`

`--key` compiles a Gate 0 catalogue key with `params: {}` (this CLI has no `--param` flag). That
works for `act:` rule keys, which take none. Every `pattern:` key declares required params, so it
refuses and names the way out:

```bash
node eval/mosaic/compile-spec.mjs --key <pattern: key> --port <port> --story <story> \
  [--args <args>] --param <name>=<value> [--param <name>=<value> ...] --out <path>
```

then re-run `acceptance.mjs --spec <path>` in place of `--key`. `compile-spec.mjs` computes the
**exact same** iframe URL from `--port`/`--story`/`--args`, and `acceptance.mjs` refuses a `--spec`
whose `substrate.harnessUrl` does not match those flags exactly — a spec's substrate is content the
caller controls, and disagreeing with it is a caller error to report, not a caller intent to guess.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | baseline FAILed and the fix arm PASSed — the only success case |
| 2 | usage error (bad flags, or `--key` did not compile standalone) |
| 3 | baseline arm PASSed — vacuous, the defect never reproduced on `--baseline-ref` |
| 4 | baseline FAILed as expected, but the fix arm FAILs too |
| 5 | either arm abstained (oracle `INCONCLUSIVE`) or hit a harness error (worktree/build/storybook/timeout failure) — **never** counted as a PASS |
| 6 | teardown failed — Storybook, a temp worktree, or the port was not cleaned up; stderr names what leaked and how to remove it manually |

An abstain, an unresolved selector, or a story that never renders the target element is exit code 5,
never 0 — that is this repo's founding-defect class, and both arms' evidence strings print to stderr
either way so the cause is never silent. Exit code 6 means the oracle verdict may have been reached
but cleanup did not complete — check stderr for the manual-removal commands.

## Hygiene

Storybook is stopped and the port's freedom is verified on every path, including errors
(`try`/`finally` in `runArm`). Temporary worktrees are removed on every path. `SIGINT`/`SIGTERM`
(and uncaught errors as a last resort) run the same idempotent cleanup routine. A teardown failure
on any path is exit code 6, not 0. Both repos' git state is left untouched — verified in
[REPORT.md](../../REPORT.md) by running `git status --short` in both after the real smoke run.

## Tests

```bash
cd eval/mosaic && pnpm test   # vitest — arg validation, exit-code mapping, runArm over fakes; no browser, no git, no pnpm, no Storybook
```
