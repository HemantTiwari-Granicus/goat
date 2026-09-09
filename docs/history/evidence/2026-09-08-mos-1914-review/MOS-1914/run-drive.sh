#!/usr/bin/env bash
# `wcag drive` against the PR review, not against the Jira ticket.
#
# The bot has no PR-review intake — packages/watcher (B6) has no src/ — so the
# review enters through the seam a ticket enters through: its prose is the
# ticket body, fenced as untrusted data by renderFixBrief like any tracker text.
#
# The baseline is the PR head, 36a8b889, NOT develop. The AdvancedSelection half
# is already fixed there, so an oracle run against develop would go green on
# work that is already merged into the branch. Against 36a8b889 the text field
# still has no description, so baseline FAIL -> fix PASS is a statement about
# the review's first finding and nothing else.
set -u
GOAT=/Users/shrinivas.shah/goat
EV=$GOAT/docs/history/evidence/2026-09-08-mos-1914-review/MOS-1914
WT=/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1914-bot-run-1

export WCAG_DRIVE_TARGET_REPO="$WT"
export WCAG_DRIVE_SPEC_PATH="$EV/spec.json"
export WCAG_DRIVE_ACCEPTED_PATH="$EV/accepted.json"
export WCAG_DRIVE_BASELINE_REF=36a8b889
export WCAG_DRIVE_STORY=formfields-formfieldtext--playground
export WCAG_DRIVE_ARGS="instructionText:Instruction text"
export WCAG_DRIVE_PERMISSION_MODE=bypassPermissions
export WCAG_DRIVE_RUN_DIR="$EV/run3"
# A runaway backstop, not a target. Run 3 on 2026-09-02 committed ~5M tokens and
# ~$2.24 for one fix call; the driver caps the fix loop at 3 iterations, so an
# honest run is ~$7. These caps cannot stop that and cannot let a broken run
# spend all night.
export WCAG_DRIVE_MAX_BUDGET_USD=12
export WCAG_DRIVE_BUDGET_CAP_TOKENS=12000000
export WCAG_DRIVE_MAX_ORACLE_RUNS=4
export WCAG_BOT_CLAUDE_MODEL=claude-sonnet-5
export WCAG_DRIVE_TICKET_TITLE="$(node -e "process.stdout.write(require('$EV/ticket.json').title)")"
export WCAG_DRIVE_TICKET_BODY="$(node -e "process.stdout.write(require('$EV/ticket.json').body)")"
export WCAG_DRIVE_TICKET_URL="$(node -e "process.stdout.write(require('$EV/ticket.json').url)")"

cd "$GOAT" || exit 2
node packages/cli/dist/cli.js drive \
  --ticket MOS-1914 \
  --ledger "$EV/ledger3" \
  --profile sv-mosaic
echo "DRIVE EXIT=$?"
