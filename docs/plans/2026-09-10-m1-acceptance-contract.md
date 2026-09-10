# M1 — complete contracts and one acceptance service

Planned 2026-09-10 by Fable, from checkpoint `cec9fd9` on `work/codex-calibration-2026-09-10`.
This executes milestone **M1** of the
[reliability plan](./2026-09-09-accessibility-reliability-review.md#5-implementation-sequence-and-completion-conditions),
which the [roadmap](../roadmap.md) names as next. It does not authorize a push, a PR, a Jira
write, or native screen-reader setup.

Shri's instruction for this session: "plan using fable but fix using the models that are
needed. If a fix is easy use a cheaper model. If it is difficult use a thinking model." After
the work is complete, "get a mosaic ticket which is untouched, solve it to check if the fixes
work." The ticket run uses the bot with the Codex CLI provider, per the campaign directive in
`CLAUDE.md`.

## M1's completion condition, restated as three tests

1. **A two-property ticket cannot close with one property unchecked.** A classifier answer
   must enumerate the ticket's requested outcomes and mark each covered or not. A green oracle
   on a ticket with an uncovered requirement ends as a *partial* outcome routed to a human,
   never as `awaiting-pr-authorization`.
2. **A second profile runs unchanged core code.** The acceptance harness executes the loaded
   profile's install, rebuild and serve commands. No Mosaic package name is hardcoded.
3. **Test failure and verifier tampering block verification.** A failing candidate project test
   already blocks readiness (DR-001). A verifier whose on-disk identity changes between the
   pre-fix record and an oracle run invalidates the run with a typed reason.

Also in scope, because the unattended-operation clarification names them: the candidate arm
is a fresh detached worktree of the round commit, and the MCP compiler applies the same
readiness step as the CLI compiler.

## Work items, tiers and owners

| Id | Item | Tier | Builder | Reviewer | Files owned |
|---|---|---|---|---|---|
| W1 | Requirement coverage on the classifier contract, carried to the drive outcome | hard | opus | fable (fresh) | `packages/inference/src/{validate,prompt}.ts`, `packages/mcp-server/src/operations.ts` (submit only), `packages/fix-agent/src/{classify,fix-brief}.ts`, `packages/cli/src/{commands,drive}.ts` (accepted input, brief, driver config), `packages/driver/src/{states,driver,config}.ts`, tests |
| W2 | Profile-driven acceptance harness | medium | sonnet | opus | `eval/mosaic/{lib,acceptance,README}.mjs/.md`, `eval/mosaic/test/*`, `packages/cli/src/drive.ts` (`#runAcceptance` deps only) |
| W3 | Oracle integrity: verifier identity pinned across the run; candidate arm pinned to the round commit; candidate project-test gate proven | hard | opus | fable (fresh) | `packages/a11y-verify/src/{verifier-version,standard-gates,index}.ts`, `packages/cli/src/drive.ts` (`baseline`/`check`/provider record/checkpoint), tests |
| W4 | Write scope: a round that writes outside `profile.sourceRoots` fails the hygiene gate | medium | sonnet | opus | `scripts/check-diff-hygiene.mjs`, `scripts/diff-hygiene/*`, `packages/cli/src/drive.ts` (`#runHygiene` args only), tests |
| W5 | One readiness answer: `compileSpec` in the MCP operations applies `withReadinessSetup`; the CLI consumes it | small | haiku | sonnet | `packages/mcp-server/src/operations.ts` (compile only), `packages/cli/src/commands.ts` (compile only), tests |

Every builder works failing-test-first in its own worktree under `.worktrees/m1-*` on branch
`m1/<id>`, cut from `cec9fd9`. Reviews are fresh, packet-only, and **intra-family**. A reviewer
reads the diff and runs the tests; it does not edit. A refuted item goes back to its builder
with the finding as a failing test.

## W1 design — requirement coverage

The classifier answer gains a required `requirements` array:

```json
"requirements": [
  { "quote": "<verbatim words from the ticket naming one requested outcome>", "covered": true },
  { "quote": "<another requested outcome>", "covered": false }
]
```

Validator rules (`validate.ts`):

- `requirements` absent → `malformed` (retryable once, like any missing contract field).
- Not an array, an item without a non-blank `quote` string, or `covered` not boolean → `malformed`.
- A non-abstained key with an empty array → refused, new kind `coverage-missing`: the model
  chose a key but assessed no requirement.
- A non-abstained key with no `covered: true` item → refused, new kind `coverage-contradiction`.
- An abstained key may carry an empty array.

`Prediction` gains `requirements` (required) and `uncoveredRequirements` (derived: the quotes
with `covered: false`). The prompt's `## Output` gains the field with a rule: list every
outcome the ticket asks for, mark the one(s) the chosen key states as covered, mark the rest
uncovered, and never omit an outcome to make the list shorter. `abstain:*` answers may leave
it empty.

Downstream, the field is non-defaultable everywhere:

- `wcag classify` prints it. The MCP `wcag_submit_classification` input schema requires it.
- `WCAG_DRIVE_ACCEPTED_PATH` JSON (`parseAccepted` in `drive.ts`) requires `requirements` with
  the same shape and refuses at exit 2 without it. `AcceptedKey` carries it.
- The fix brief renders a section "Ticket requirements outside this run's oracle" listing the
  uncovered quotes, telling the seat not to change behavior for them and not to claim them.
- `DriverConfig` gains required `uncoveredRequirements: readonly string[]`. `#stepVerify`, on
  PASS, writes evidence and then transitions `partial-coverage` (new edge
  `VERIFYING → ESCALATED`, source R7/B4) when the list is non-empty, else `verify-all-green`.
  The reason names each uncovered quote. The states test count moves 35 → 36 and asserts the
  new edge explicitly.
- `runDrive` prints `partial: N requirement(s) unverified` and exits 1 for that outcome. The
  evidence directory records the list.

Acceptance: a fake two-requirement accepted input with one uncovered requirement, a green
oracle, and a `stopAfterEvidence` driver ends `ESCALATED` with a reason naming the uncovered
quote and never prints "stopped at the human gate". The same input with both covered reaches
`REVIEWING`. Existing recorded classifier fixtures that lack the field are migrated as inputs,
with their expected verdicts unchanged; a moved expected verdict is a finding, not a test to relax.

## W2 design — profile-driven harness

`createDefaultDeps({ log, profile })` requires a profile and builds three commands from it:
`profile.commands.install`, `profile.ui.substrate.rebuild ?? profile.commands.build`, and
`profile.ui.serve` with `${port}` substituted. A `serve` without `${port}` is a usage refusal.
Commands run through `/bin/sh -lc` in a detached process group so the existing group-kill
teardown still works. `acceptance.mjs` takes a required `--profile <id>`. `drive.ts` passes
its loaded profile. Log lines print the actual command.

Acceptance: a test with a fake profile whose commands are marker-writing `node` scripts proves
the harness spawned exactly those commands in order, and a second test proves the Mosaic
profile reproduces the previous three commands byte for byte.

## W3 design — oracle integrity

- `@wcag-bot/a11y-verify` exports `readVerifierVersion()` that re-derives the version from the
  built files on disk each call. `VERIFIER_VERSION` stays the load-time constant.
- `drive.ts` records an *acceptance identity* before the baseline runs: the on-disk verifier
  version plus SHA-256 of `eval/mosaic/lib.mjs` and `eval/mosaic/acceptance.mjs`. It is
  written to the provider record and the checkpoint. Before every oracle call and after every
  seat call the identity is recomputed. A mismatch yields `INCONCLUSIVE` with failing kind
  `verifier-identity-changed` and the driver escalates on `verify-inconclusive`.
- `check()` passes `fixRef` = the target repo's `HEAD` after the round commit. A dirty target
  worktree at that point is `INCONCLUSIVE` with kind `candidate-not-committed`. The candidate
  arm is therefore a fresh detached worktree with a frozen install, as the unattended-operation
  clarification requires. The evidence names the ref.
- Prove with a test that a non-zero candidate project-test exit ends the round as an admitted
  gap (DR-001 wiring); add the test if none exists.

## W4 design — write scope

`check-diff-hygiene.mjs` gains `--source-root <repo-relative path>` (repeatable). A changed
path outside every root is a **FAIL** finding naming the path. `drive.ts` passes the profile's
`sourceRoots`. A FAIL already lands in `couldNotVerify` as an admitted gap, so no driver change
is needed. Acceptance: a diff touching a story file under `packages/storybook` fails; a diff
under `packages/mosaic/src` passes; the flag absent means no scope check and the transcript says so.

## W5 design — one readiness answer

`compileSpec` in `operations.ts` applies `withReadinessSetup` to a compiled spec. The CLI's
`compile` command stops wrapping locally and uses the returned spec. Acceptance: the MCP
`wcag_compile_spec` result for a component substrate has the `waitFor` setup step; the CLI's
`--json` output for the same input is byte-identical before and after.

## Merge order and validation

1. W5, W4, W2 (small to medium, few shared lines).
2. W3, then W1 (both touch `drive.ts`; W1 last because it changes the driver table).
3. Compose on `m1/integration`. Then `pnpm exec turbo run build typecheck test --concurrency=2 --force`
   plus the doc-link and repo-shape gates, then the four instruments uncached. Compare run-vs-run
   against the recorded post-M0 headlines: phase 2 `7/2/1`, phase 4 `38/38`, phase 5 `6/4/0`,
   ACT `0/106` false-PASS and `9/123` false-FAIL. A moved number is a finding.

## The live ticket

After M1 composes green: select one Mosaic accessibility ticket that is unresolved, unassigned,
not in progress or review, with no PR, no local branch or worktree, and no prior fix attempt.
The exclusion inventory under
`docs/history/evidence/2026-09-10-codex-calibration/intake/` lists what is already taken.
Run the bot through the public seam — `wcag classify --live`, `wcag compile`, `wcag drive` —
with `--provider codex-cli --model gpt-5.6-sol`, at most three started fix calls, a local
branch only, and evidence under `docs/history/evidence/2026-09-10-m1-live/<TICKET>/`.
The run proves the composed pipeline reaches an honest outcome. It exercises a specific M1
change only where the ticket happens to hit it, and it is not a QE verdict.
