#!/usr/bin/env bash
# First live run of `wcag drive`. B3's whole point.
set -u
GOAT=/Users/shrinivas.shah/goat
EV=$GOAT/docs/history/evidence/2026-09-02-mos-1914-live/MOS-1914
WT=/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1914-bot-run-1

export WCAG_DRIVE_TARGET_REPO="$WT"
export WCAG_DRIVE_SPEC_PATH="$EV/spec.json"
export WCAG_DRIVE_ACCEPTED_PATH="$EV/accepted.json"
export WCAG_DRIVE_BASELINE_REF=5a5bad07
export WCAG_DRIVE_STORY=formfields-formfieldadvancedselection--playground
export WCAG_DRIVE_ARGS="instructionText:Pick at least one category"
export WCAG_DRIVE_PERMISSION_MODE=bypassPermissions
export WCAG_DRIVE_RUN_DIR="$EV/run2"
export WCAG_DRIVE_MAX_BUDGET_USD=3
export WCAG_DRIVE_MAX_ORACLE_RUNS=4
export WCAG_BOT_CLAUDE_MODEL=claude-sonnet-5
export WCAG_DRIVE_TICKET_TITLE="$(node -e "process.stdout.write(require('$EV/ticket.json').title)")"
export WCAG_DRIVE_TICKET_BODY="$(node -e "process.stdout.write(require('$EV/ticket.json').body)")"
export WCAG_DRIVE_TICKET_URL="$(node -e "process.stdout.write(require('$EV/ticket.json').url)")"

cd "$GOAT" || exit 2
node packages/cli/dist/cli.js drive \
  --ticket MOS-1914 \
  --ledger "$EV/ledger" \
  --profile sv-mosaic
echo "DRIVE EXIT=$?"
