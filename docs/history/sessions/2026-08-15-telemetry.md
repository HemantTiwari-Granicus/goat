# 2026-08-15 — C1 per-stage token/cost telemetry

## Scope delivered

- Added typed token/cost telemetry contracts in `packages/runner/src/types.ts`.
- Added aggregation + `effectiveTokens` implementation in `packages/runner/src/telemetry.ts`.
- Wired run-level telemetry output into `runTicket` (`packages/runner/src/run.ts`) as `RunResult.telemetry`.
- Extended the model invocation seam (`packages/fix-agent/src/types.ts`) with provider telemetry payloads.
- Updated `packages/fix-agent/src/cursor.ts` to parse `cursor-agent` JSON output and capture usage from the CLI output shape.
- Propagated provider telemetry through `packages/fix-agent/src/provider.ts` and fallback attempt trails in `packages/fix-agent/src/fallback.ts`.
- Added tests:
  - `packages/runner/test/telemetry.test.ts`
  - provider telemetry assertions in `packages/fix-agent/test/provider.test.ts`
  - JSON usage extraction case in `packages/fix-agent/test/cursor-spawn.test.ts`
- Added ADR: `decisions/0005-effective-tokens.md`.

## Measured answer: does `cursor-agent` report usage, and in what shape?

Yes, when `--print --output-format json` or `--print --output-format stream-json` is used.
No usage block is present in text output mode.

### Command

```bash
cursor-agent --help
```

### Output (verbatim)

```text
Usage: agent [options] [command] [prompt...]

Start the Cursor Agent

Arguments:
  prompt                       Initial prompt for the agent

Options:
  -v, --version                Output the version number
  --api-key <key>              API key for authentication (can also use
                               CURSOR_API_KEY env var)
  -H, --header <header>        Add custom header to agent requests (format:
                               'Name: Value', can be used multiple times)
  -e, --endpoint <url>         Target API endpoint URL (can also use
                               CURSOR_API_ENDPOINT env var) (default:
                               "https://api2.cursor.sh", env:
                               CURSOR_API_ENDPOINT)
  -p, --print                  Print responses to console (for scripts or
                               non-interactive use). Has access to all tools,
                               including write and shell. (default: false)
  --output-format <format>     Output format (only works with --print): text |
                               json | stream-json (default: "text")
  --stream-partial-output      Stream partial output as individual text deltas
                               (only works with --print and stream-json format)
                               (default: false)
  --mode <mode>                Start in the given execution mode. plan:
                               read-only/planning (analyze, propose plans, no
                               edits). ask: Q&A style for explanations and
                               questions (read-only). (choices: "plan", "ask")
  --plan                       Start in plan mode (shorthand for --mode=plan).
                               (default: false)
  --resume [chatId]            Select a session to resume (default: false)
  --continue                   Continue previous session (default: false)
  --model <model>              Model to use (e.g., gpt-5, sonnet-4-thinking).
                               Parameterized models accept quoted bracket
                               overrides, e.g.
                               'claude-opus-4-8[context=1m,effort=high,fast=false]'
  --list-models                List available models and exit (default: false)
  -f, --force                  Force allow commands unless explicitly denied
                               (default: false)
  --yolo                       Alias for --force (Run Everything) (default:
                               false)
  --auto-review                Use Auto-review (Smart Auto): a server classifier
                               auto-runs safe tool calls and prompts for the
                               rest (default: false)
  --sandbox <mode>             Explicitly enable or disable sandbox mode
                               (overrides config) (choices: "enabled",
                               "disabled")
  --approve-mcps               Automatically approve all MCP servers (default:
                               false)
  --trust                      Trust the current workspace without prompting
                               (default: false)
  --workspace <path-or-name>   Workspace directory or saved workspace name to
                               use (defaults to current working directory)
  --add-dir <path>             Add an additional workspace root directory (can
                               be specified multiple times)
  --plugin-dir <path>          Load a local plugin directory (can be specified
                               multiple times)
  -w, --worktree [name]        Start in an isolated git worktree at
                               ~/.cursor/worktrees/<reponame>/<name>. If
                               omitted, a name is generated.
  --worktree-base <branch>     Branch or ref to base the new worktree on
                               (default: current HEAD)
  --skip-worktree-setup        Skip running worktree setup scripts from
                               .cursor/worktrees.json (default: false)
  -h, --help                   Display help for command

Commands:
  install-shell-integration    Install shell integration to ~/.zshrc
  uninstall-shell-integration  Remove shell integration from ~/.zshrc
  login                        Authenticate with Cursor. Set NO_OPEN_BROWSER to
                               disable browser opening.
  logout                       Sign out and clear stored authentication
  mcp                          Manage MCP servers
  plugin                       Manage plugins and plugin marketplaces
  worker [options]             Start a private cloud worker that connects to
                               Cursor to run agents in your environment
  status|whoami [options]      View authentication status
  models                       List available models for this account
  bedrock                      Configure AWS Bedrock usage for CLI
  about [options]              Display version, system, and account information
  update                       Update Cursor Agent to the latest version
  create-chat                  Create a new empty chat and return its ID
  generate-rule|rule           Generate a new Cursor rule with interactive
                               prompts
  agent [prompt...]            Start the Cursor Agent
  ls                           Resume a chat session
  resume                       Resume the latest chat session
  help [command]               Display help for command
```

### JSON output probe

```bash
cursor-agent --print --output-format json --mode ask --trust "reply with the single word ok"
```

```text
{"type":"result","subtype":"success","is_error":false,"duration_ms":3993,"duration_api_ms":3993,"result":"ok","session_id":"062c4ca4-9f98-4b96-9603-0e17ac30a1a9","request_id":"e68cf55d-5766-442a-bb5b-1a68a0019e26","usage":{"inputTokens":2,"outputTokens":4,"cacheReadTokens":0,"cacheWriteTokens":68191}}
```

### Text output probe

```bash
cursor-agent --print --output-format text --mode ask --trust "reply with the single word ok"
```

```text
ok
```

### Stream JSON probe

```bash
cursor-agent --print --output-format stream-json --mode ask --trust "reply with the single word ok"
```

```text
{"type":"system","subtype":"init","apiKeySource":"login","cwd":"/Users/shrinivas.shah/Wcag bot/.worktrees/cost-telemetry","session_id":"3d9db684-eb8b-4800-9163-10995a2e2e3d","model":"Sonnet 5 300K High","permissionMode":"default"}
{"type":"user","message":{"role":"user","content":[{"type":"text","text":"reply with the single word ok"}]},"session_id":"3d9db684-eb8b-4800-9163-10995a2e2e3d"}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"ok"}]},"session_id":"3d9db684-eb8b-4800-9163-10995a2e2e3d"}
{"type":"result","subtype":"success","duration_ms":4149,"duration_api_ms":4149,"is_error":false,"result":"ok","session_id":"3d9db684-eb8b-4800-9163-10995a2e2e3d","request_id":"e103acdc-9019-453d-8504-19d7f9b0eff8","usage":{"inputTokens":2,"outputTokens":4,"cacheReadTokens":68128,"cacheWriteTokens":63}}
```

## Field mapping to `ARCHITECTURE.md` §8

| §8 SQL column | Implemented field |
|---|---|
| `run.tokens_in` | `RunTelemetrySummary.tokensIn` |
| `run.tokens_out` | `RunTelemetrySummary.tokensOut` |
| `run.cost_usd` | `RunTelemetrySummary.costUsd` |
| `iteration.n` | `RunIterationTelemetry.n` |
| `iteration.model` | `RunIterationTelemetry.model` |
| `iteration.tokens` | `RunIterationTelemetry.tokens` |
| `iteration.cost_usd` | `RunIterationTelemetry.costUsd` |

Additional fields added to keep unknowns queryable and non-silent:

- `RunTelemetrySummary.unmeasuredSegments`
- Typed metric states (`status: measured | unavailable`) instead of bare numbers
- Partial measured subtotal (`measuredValue`) + `reasons` for unavailable metrics
- `RunIterationTelemetry.rawTokens` as primitive counters

### Naming deviations from §8 and why

- Snake case → camel case (`tokens_in` → `tokensIn`, `cost_usd` → `costUsd`) to match existing TypeScript conventions in this codebase.
- Added `tokens` at run level (`RunTelemetrySummary.tokens`) as the aggregated `effectiveTokens` counterpart to per-iteration `tokens`.
- Added `rawTokens` because `effectiveTokens` is explicitly derived and frozen by ADR 0005; raw counters remain first-class.

## Pre-existing telemetry check

Before edits, I confirmed there was no run/iteration token or cost accounting in runner/fix-agent source (`tokens_in`, `tokens_out`, `cost_usd`, and usage fields were absent from those seams). The only `tokens` hits in package sources were unrelated lexical/string usages.

## Gate outputs (verbatim)

### `pnpm build`

```text
$ pnpm -r build
Scope: 21 of 22 workspace projects
eval/review-ledger build$ tsc -p tsconfig.json
packages/aria-at-data build$ tsc -p tsconfig.json
packages/assertion-spec build$ tsc -p tsconfig.json
packages/aria-at-data build: Done
eval/review-ledger build: Done
packages/assertion-spec build: Done
packages/gate0 build$ tsc -p tsconfig.json
packages/gate0 build: Done
packages/inference build$ tsc -p tsconfig.json
packages/a11y-verify build$ tsc -p tsconfig.json
packages/inference build: Done
packages/a11y-verify build: Done
packages/mcp-server build$ tsc -p tsconfig.json
packages/runner build$ tsc -p tsconfig.json
packages/mcp-server build: Done
packages/runner build: Done
packages/jira-adapter build$ tsc -p tsconfig.json
packages/codemod build$ tsc -p tsconfig.json
packages/scm-adapter build$ tsc -p tsconfig.json
packages/jira-adapter build: Done
packages/scm-adapter build: Done
packages/codemod build: Done
packages/fix-agent build$ tsc -p tsconfig.json
packages/fix-agent build: Done
packages/cli build$ tsc -p tsconfig.json
packages/cli build: Done
```

### `pnpm typecheck`

```text
$ pnpm -r typecheck
Scope: 21 of 22 workspace projects
packages/aria-at-data typecheck$ tsc -p tsconfig.json --noEmit
eval/review-ledger typecheck$ tsc -p tsconfig.json --noEmit
packages/assertion-spec typecheck$ tsc -p tsconfig.json --noEmit
packages/aria-at-data typecheck: Done
eval/review-ledger typecheck: Done
packages/assertion-spec typecheck: Done
packages/gate0 typecheck$ tsc -p tsconfig.json --noEmit
packages/gate0 typecheck: Done
packages/a11y-verify typecheck$ tsc -p tsconfig.json --noEmit
packages/inference typecheck$ tsc -p tsconfig.json --noEmit
packages/inference typecheck: Done
packages/a11y-verify typecheck: Done
packages/mcp-server typecheck$ tsc -p tsconfig.json --noEmit
packages/runner typecheck$ tsc -p tsconfig.json --noEmit
packages/mcp-server typecheck: Done
packages/runner typecheck: Done
packages/codemod typecheck$ tsc -p tsconfig.json --noEmit
packages/jira-adapter typecheck$ tsc -p tsconfig.json --noEmit
packages/scm-adapter typecheck$ tsc -p tsconfig.json --noEmit
packages/jira-adapter typecheck: Done
packages/scm-adapter typecheck: Done
packages/codemod typecheck: Done
packages/fix-agent typecheck$ tsc -p tsconfig.json --noEmit
eval/e2e typecheck$ tsc -p tsconfig.json --noEmit
packages/fix-agent typecheck: Done
eval/e2e typecheck: Done
eval/fix-agent typecheck$ tsc -p tsconfig.json --noEmit
packages/cli typecheck$ tsc -p tsconfig.json --noEmit
packages/cli typecheck: Done
eval/fix-agent typecheck: Done
```

### `pnpm --filter @wcag-bot/runner test`

```text
$ vitest run

 RUN  v3.2.7 /Users/shrinivas.shah/Wcag bot/.worktrees/cost-telemetry/packages/runner

 ✓ test/resolution-metrics.test.ts (7 tests) 2ms
 ✓ test/telemetry.test.ts (6 tests) 3ms
 ✓ test/disposition.test.ts (3 tests) 905ms
   ✓ computing the disposition needs nothing built and nothing on disk > classifies both namespaces in a process where fix-agent cannot be resolved at all  899ms
 ✓ test/resolve.test.ts (24 tests) 1012ms
 ✓ test/harness-trust.test.ts (2 tests) 1074ms
   ✓ harnessPath trust boundary at the runner > verifies the patched override while specId stays identical to baseline compile  657ms
 ✓ test/runner-fault.test.ts (9 tests) 4073ms
   ✓ RUNNER-FAULT — an exception no step handles > returns a typed escalation instead of throwing out of runTicket  1017ms
   ✓ RUNNER-FAULT — an exception no step handles > does NOT fire when nothing throws — the neighbouring run still completes  455ms
   ✓ RUNNER-FAULT — the tree it leaves behind > reverts its own write when it faults after step 8, and says so  388ms
   ✓ RUNNER-FAULT — the tree it leaves behind > SHOUTS when it wrote and cannot revert — the state a human must know first  379ms
   ✓ RUNNER-FAULT — the tree it leaves behind > says UNKNOWN rather than guessing when the revert itself throws  702ms
   ✓ RUNNER-FAULT — the tree it leaves behind > admits it cannot clean up when no reverter was supplied  456ms
 ✓ test/defect-d6.test.ts (16 tests) 6521ms
   ✓ D6 — a patch nobody was asked to write > reports the missing applier, NOT that the transform failed  409ms
   ✓ D6 — a declaration is an answer; an empty one is not > accepts `{ alreadyApplied }` and says so in the trace  404ms
   ✓ D6 — a declaration is an answer; an empty one is not > prints the declaration in the PR-READY warnings rather than keeping it  354ms
   ✓ D6 — a declaration is an answer; an empty one is not > refuses a malformed declaration rather than downgrading it to silence  733ms
   ✓ D6 — the guard does not fire on the cases it must not > does not fire when an applier is injected  557ms
   ✓ round 12 — an applier that reports success and writes nothing > escalates rather than verifying the unpatched page  549ms
   ✓ round 12 — an applier that reports success and writes nothing > treats an empty list the same as a missing one — both mean nothing is on disk  441ms
   ✓ round 12 — an applier that reports success and writes nothing > names the files it wrote, instead of asserting that it wrote  664ms
 ✓ test/escalations.test.ts (46 tests) 11270ms
   ✓ the happy path — what every escalation is measured against > reaches PR-READY with all twelve steps and evidence from each  684ms
   ✓ the happy path — what every escalation is measured against > counts the `count` param off the substrate and says so  458ms
   ✓ the happy path — what every escalation is measured against > records that nobody checked for test hooks when no scanner is injected  385ms
   ✓ the happy path — what every escalation is measured against > reports the hooks a scanner finds, without refusing the patch  344ms
   ✓ NO-KEY — step 1 > does not fire when the classifier answers  358ms
   ✓ UNRESOLVABLE-SELECTOR — step 2 > does not fire when the caller supplies the selector for the same phrase  330ms
   ✓ GATE0-REFUSED and CRITERION-MISMATCH — step 3 > does not fire when the ticket states no criterion at all  560ms
   ✓ SUBSTRATE-UNAVAILABLE — step 4 > does NOT fire when the injected opener landed where it was asked to  441ms
   ✓ FIX-REFUSED — step 7, the load-bearing refusal > classifies codemod's namespace too, so a transform that read the source is a ticket finding  562ms
   ✓ FIX-REFUSED — step 7, the load-bearing refusal > routes codemod's own host faults to the infrastructure sentence  318ms
   ✓ FIX-REFUSED — step 7, the load-bearing refusal > does not claim a human code fix when the cause is unclassified  320ms
   ✓ FIX-REFUSED — step 7, the load-bearing refusal > cannot be handed a non-string disposition by a bracketed prototype key  323ms
   ✓ OUT-OF-SCOPE and PATCH-NOT-APPLIED — step 8, the write boundary > fires on a path the spec does not admit, and nothing is written  312ms
   ✓ OUT-OF-SCOPE and PATCH-NOT-APPLIED — step 8, the write boundary > applies the patch only after the boundary passes, and verifies what it applied  462ms
   ✓ FIX-DID-NOT-VERIFY — step 9 > does not fire when the patch does satisfy the spec  393ms
   ✓ VACUOUS-PASS — step 10 > does not fire when the patch is a separate file  347ms
   ✓ REGRESSION-DETECTED and REGRESSION-NOT-MEASURED — step 11 > fires when the patch adds a violation outside the intended change  331ms
   ✓ REGRESSION-DETECTED and REGRESSION-NOT-MEASURED — step 11 > does not fire for the same patch without the collateral  326ms
   ✓ REGRESSION-DETECTED and REGRESSION-NOT-MEASURED — step 11 > refuses to ship an unmeasured regression as a clean one  330ms
 ✓ test/defect-d9.test.ts (13 tests) 11463ms
   ✓ D9 — one substrate, and the guard has nothing left to read > still refuses without a reverter, but names the D9 reading it cannot rule out  530ms
   ✓ D9 — one substrate, and the guard has nothing left to read > reverts, reproduces the defect, re-applies, and lets the run continue  464ms
   ✓ D9 — one substrate, and the guard has nothing left to read > still catches a genuinely vacuous PASS once the fix is physically removed  1568ms
   ✓ D9 — one substrate, and the guard has nothing left to read > names the not-caught-up reading before blaming the spec  1454ms
   ✓ D9 — one substrate, and the guard has nothing left to read > reports SUBSTRATE-LEFT-REVERTED when the guard passed and the re-apply failed  351ms
   ✓ D9 residual — waiting for the app, not for the write > waits for the reverted app to catch up instead of blaming the fix  2010ms
   ✓ D9 residual — waiting for the app, not for the write > refuses to let step 11 measure a page the re-applied fix never reached  1686ms
   ✓ D9 residual — waiting for the app, not for the write > continues once a slow re-apply becomes observable  1728ms

 Test Files  9 passed (9)
      Tests  126 passed (126)
   Start at  14:02:08
   Duration  12.61s (transform 2.88s, setup 0ms, collect 7.72s, tests 36.32s, environment 1ms, prepare 527ms)
```

### `pnpm --filter @wcag-bot/fix-agent test`

```text
$ vitest run

 RUN  v3.2.7 /Users/shrinivas.shah/Wcag bot/.worktrees/cost-telemetry/packages/fix-agent

 ✓ test/parse.test.ts (25 tests) 3ms
 ✓ test/fallback.test.ts (18 tests) 5ms
 ✓ test/classify-live.test.ts (8 tests) 23ms
 ✓ test/provider-probe.test.ts (12 tests) 47ms
 ✓ test/prompt.test.ts (10 tests) 4ms
 ✓ test/provider.test.ts (37 tests) 162ms
 ✓ test/mixed-eol.test.ts (9 tests) 427ms
 ✓ test/provider-select.test.ts (32 tests) 505ms
   ✓ identity capture against a real binary on PATH > PASS when a real binary on PATH answers --version  404ms
 ✓ test/loadable.test.ts (14 tests) 1185ms
   ✓ the attempt chain names the selected provider > is model:cursor-agent when nothing is configured — the unchanged default  430ms
 ✓ test/cursor-spawn.test.ts (9 tests) 7351ms
   ✓ a launcher that never answers > settles at the configured budget and kills the helper it backgrounded  1007ms
   ✓ a launcher that answers and exits while a descendant holds the pipe > settles promptly on exit, with what it said  949ms
   ✓ a binary that behaves > returns its stdout and stderr on exit 0  437ms
   ✓ a binary that behaves > extracts usage from cursor-agent JSON output when present  417ms
   ✓ a binary that behaves > reports a non-zero exit with both streams as evidence  429ms
   ✓ a binary that behaves > does not truncate a reply larger than one pipe buffer  488ms
   ✓ a binary that behaves > passes the prompt as ONE argv element, in the cwd it was given  417ms
   ✓ WCAG_BOT_CURSOR_BIN pointed at a launcher that hangs > escalates as a refusal at the configured budget instead of hanging  3205ms

 Test Files  10 passed (10)
      Tests  174 passed (174)
   Start at  14:02:24
   Duration  7.75s (transform 685ms, setup 0ms, collect 4.02s, tests 9.71s, environment 1ms, prepare 648ms)
```

### `node eval/phase2/run.mjs`

```text
==================================================================================================================================================
SOLVING 10 REAL CLOSED APEX ACCESSIBILITY TICKETS — every spec compiled from a key
==================================================================================================================================================
TICKET         COMPILE KEY                               BASELINE  FIXED   OUTCOME                   TITLE
--------------------------------------------------------------------------------------------------------------------------------------------------
DMSMVR-4569    act:97a4e1                                FAIL      PASS    SOLVED                    Notes "+" button has no label
DMSMVR-4913    act:97a4e1                                FAIL      PASS    SOLVED                    Summary toolbar actions lack labels
DMSMVR-4209    pattern:generic-wrapper-has-no-aria-label FAIL      PASS    SOLVED                    aria-label used as a test hook on wrappers
DMSMVR-4196    pattern:bypass-block-skip-link            FAIL      PASS    SOLVED                    No skip to main content link
DMSMVR-4195    pattern:focus-moves-into-region-on-open   FAIL      PASS    SOLVED                    Focus does not move into the search overlay
DMSMVR-5055    pattern:composite-arrow-traversal         FAIL      PASS    SOLVED                    Arrow keys do not navigate search results
DMSMVR-5110    pattern:composite-arrow-traversal         FAIL      PASS    SOLVED                    Arrow keys do not navigate main nav
DMSMVR-5192    pattern:composite-arrow-boundary          FAIL      -       FIX-REFUSED               ArrowDown on last nav item escapes the nav
DMSMVR-5071    pattern:pointer-activation-reaches-target FAIL      -       REFUSED                   Mouse click on result closes overlay first
DMSMVR-4584    pattern:dialog-focus-management           FAIL      -       REFUSED                   Native browser dialog cannot be focus-managed

==================================================================================================================================================
SOLVED   7/10  — baseline FAIL → fix → PASS, vacuity-guarded
REFUSED  2/10  — no PR, escalated with evidence
OTHER    1/10

What the fixer changed (files written by the codemod layer, then verified from disk):
  DMSMVR-4569  containers/react/src/fixtures/tickets.html (+4 -4)
    - Notes: named its "+" button "Add Note" (derived from what it creates, not from the heading)
    - Tasks: named its "+" button "Add Task" (derived from what it creates, not from the heading)
    - Activities: named its "+" button "Add Activity" (derived from what it creates, not from the heading)
    - Approvals: named its "+" button "Add Activity" (derived from what it creates, not from the heading)
  DMSMVR-4913  containers/react/src/fixtures/tickets.html (+2 -2)
    - Restore: named its icon-only toolbar button "Restore"
    - Archive: named its icon-only toolbar button "Archive"
  DMSMVR-4209  containers/react/src/fixtures/tickets.html (+2 -2)
    - removed aria-label="record-title" from a generic <div> wrapper
    - removed aria-label="record-sub-info" from a generic <div> wrapper
  DMSMVR-4196  containers/react/src/fixtures/tickets.html (+2 -1)
    - inserted a skip link immediately before the bypassed block "t4196-nav", so its target follows it
    - made #t4196-main focusable with tabindex="-1" and role="main"
  DMSMVR-4195  containers/react/src/fixtures/tickets.html (+26 -0)
    - focus moves into #t4195-overlay when #t4195-go opens it
  DMSMVR-5055  containers/react/src/fixtures/tickets.html (+38 -0)
    - applied the APG roving-tabindex recipe to #t5055-results, with the boundary held at both ends
  DMSMVR-5110  containers/react/src/fixtures/tickets.html (+38 -0)
    - applied the APG roving-tabindex recipe to #t5110-nav, with the boundary held at both ends

Test-selector co-changes REQUIRED (COMPLETENESS §4 — CI goes red without them):
  DMSMVR-4209  containers/test-ui/src/pages/NutshellContent.ts:25  aria-label="record-title" via [aria-label=…] [breaks-selector]
  DMSMVR-4209  containers/test-ui/src/pages/NutshellContent.ts:29  aria-label="record-sub-info" via getByLabel [breaks-selector]

House style, measured per patch (ROADMAP §5 — the gates cannot see this):
  DMSMVR-4569  house style: aria-label, by 4 usage(s) to 0 across 1 file(s) scanned.
  DMSMVR-4913  house style: aria-label, by 4 usage(s) to 0 across 1 file(s) scanned.
  DMSMVR-4209  house style: aria-label, by 4 usage(s) to 0 across 1 file(s) scanned.
  DMSMVR-4196  house style: aria-label, by 4 usage(s) to 0 across 1 file(s) scanned.
  DMSMVR-4195  house style: aria-label, by 4 usage(s) to 0 across 1 file(s) scanned.
  DMSMVR-5055  house style: aria-label, by 4 usage(s) to 0 across 1 file(s) scanned.
  DMSMVR-5110  house style: aria-label, by 4 usage(s) to 0 across 1 file(s) scanned.

Refusals (each hands the ticket back rather than opening a PR):
  DMSMVR-5071: The fix is app-specific overlay state management — deciding *when* the overlay may tear down relative to the pointer sequence. No bounded pattern covers it, and a transform that guessed would be authoring logic, not applying a recipe.
  DMSMVR-4584: The human fix replaces window.confirm with a new ConfirmDialog component across 14 files. That is a component being written, not a pattern being applied.

Neither solved nor cleanly refused:
  DMSMVR-5192 [FIX-REFUSED]: existing-behaviour: #t5192-nav already binds keydown. This transform only ADDS behaviour, and a second listener cannot undo what the first one does — both run. The defect here is wrong logic, not missing logic, and repairing it means rewriting a handler of unknown shape. Measured on DMSMVR-5192: injecting alongside the existing handler left focus escaping exactly as before while reporting success.
```

## What I could not verify

1. **Provider-level USD cost from `cursor-agent`.** The observed JSON output includes token counters but does not include `costUsd`, so cost remains typed unavailable unless a provider later publishes it.
2. **Whether token counters are billable-normalized or raw model counters.** The CLI shape does not document that distinction in output; this implementation treats them as raw and freezes `effectiveTokens` accordingly (ADR 0005).
3. **Non-`cursor-agent` provider telemetry shapes.** In this workspace, only `cursor-agent` was exercised empirically.
