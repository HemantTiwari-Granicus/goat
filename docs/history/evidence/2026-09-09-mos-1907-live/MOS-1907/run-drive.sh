#!/usr/bin/env bash
# `wcag drive` on MOS-1907 — the <td> aria-label half ONLY.
#
# COVERAGE LIMITATION (read before reading any green result): the ticket bundles
# a second property, scope="col" on the <th> column headers, which the Gate 0
# catalogue cannot express (known gap act-d0f69e-table-header-cells). This spec
# asserts only that the 125 DataView data cells carry no aria-label. A PASS here
# is NOT "MOS-1907 is fixed". See param-resolution.md.
#
# Params were resolved by MEASURING the live story, not by reading the ticket:
#   selector = tbody[data-testid="mos:DataView:tableBody"] td.expandCell
#   count    = 125   (25 rows x 5 active columns, stable over 5 loads)
# The classifier only produced `selector: "the <td> cells"` and no `count` —
# see param-resolution.md for the measurement and the raw output.
set -u
GOAT=/Users/shrinivas.shah/goat
EV=$GOAT/docs/history/evidence/2026-09-09-mos-1907-live/MOS-1907
WT=/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1907-live

export WCAG_DRIVE_TARGET_REPO="$WT"
export WCAG_DRIVE_SPEC_PATH="$EV/spec.json"
export WCAG_DRIVE_ACCEPTED_PATH="$EV/accepted.json"
export WCAG_DRIVE_BASELINE_REF=d0880692
export WCAG_DRIVE_STORY=components-dataview--playground
# No WCAG_DRIVE_ARGS: Playground.args already renders the list display with
# checkboxes (displayList/showCheckboxes default true), so the canonical iframe
# URL carries no &args= — and spec.substrate.harnessUrl must match it exactly.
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
  --ticket MOS-1907 \
  --ledger "$EV/ledger" \
  --profile sv-mosaic
echo "DRIVE EXIT=$?"
