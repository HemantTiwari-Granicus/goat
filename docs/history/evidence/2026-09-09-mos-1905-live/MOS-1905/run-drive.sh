#!/usr/bin/env bash
# `wcag drive` on MOS-1905 — Escape does not close the Drawers panel.
#
# COVERAGE NOTE (read before reading any result): the key compiles a TRIAD
# (patterns.ts:232-243) — focus-trapped-in-dialog + escape-closes +
# focus-returns-to-invoker — and MOS-1905 asks for only the escape-closes third.
# Measured on origin/develop d0880692 (verify-baseline-live.log):
#     trap[pass]  esc[fail]  restore[inconclusive]
# `trap` was never broken; `restore` is UNDECIDABLE on this component because the
# MUI modal backdrop intercepts the click that focus-returns-to-invoker makes on
# the invoker. computeVerdict step 4 makes an undecidable assertion block PASS,
# so the best reachable outcome here is INCONCLUSIVE. See param-resolution.md.
#
# Params were resolved by MEASURING the live story, not by reading the ticket
# (classify abstained `too-vague`: it could not name `invoker` from the prose):
#   within  = body > .MuiDrawer-root:last-of-type .MuiDrawer-paper
#   dialog  = body > .MuiDrawer-root:last-of-type .MuiDrawer-paper
#   invoker = #storybook-root > .App > button
set -u
GOAT=/Users/shrinivas.shah/goat
EV=$GOAT/docs/history/evidence/2026-09-09-mos-1905-live/MOS-1905
WT=/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1905-live

export WCAG_DRIVE_TARGET_REPO="$WT"
export WCAG_DRIVE_SPEC_PATH="$EV/spec.json"
export WCAG_DRIVE_ACCEPTED_PATH="$EV/accepted.json"
export WCAG_DRIVE_BASELINE_REF=d0880692
export WCAG_DRIVE_STORY=components-drawers--playground
# No WCAG_DRIVE_ARGS: `Playground` takes no args, so the canonical iframe URL
# carries no &args= — and spec.substrate.harnessUrl must match it exactly.
export WCAG_DRIVE_PERMISSION_MODE=bypassPermissions
export WCAG_DRIVE_RUN_DIR="$EV/run1"
# Backstops, not targets. CLAUDE.md: --max-budget-usd is a stop, not a bound
# (measured overshoot 1.86x-9.4x on small caps).
export WCAG_DRIVE_MAX_BUDGET_USD=12
export WCAG_DRIVE_BUDGET_CAP_TOKENS=12000000
export WCAG_DRIVE_MAX_ORACLE_RUNS=4
# Provider: CLAUDE.md bans the built-in default `cursor-agent` outright.
export WCAG_BOT_PROVIDER=claude-code
export WCAG_BOT_CLAUDE_MODEL=claude-sonnet-5
export WCAG_DRIVE_TICKET_TITLE="$(node -e "process.stdout.write(require('$EV/ticket.json').title)")"
export WCAG_DRIVE_TICKET_BODY="$(node -e "process.stdout.write(require('$EV/ticket.json').body)")"
export WCAG_DRIVE_TICKET_URL="$(node -e "process.stdout.write(require('$EV/ticket.json').url)")"

cd "$GOAT" || exit 2
node packages/cli/dist/cli.js drive \
  --ticket MOS-1905 \
  --ledger "$EV/ledger" \
  --profile sv-mosaic
echo "DRIVE EXIT=$?"
