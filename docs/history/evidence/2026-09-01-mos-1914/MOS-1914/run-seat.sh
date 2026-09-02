#!/usr/bin/env bash
# The write-enabled fix seat, spawned by hand because B3's FixerPort is unbuilt.
# Round number is $1. Everything else is a per-ticket constant.
#
# The prompt goes in on STDIN, never as a positional argument: `--add-dir` is
# variadic and swallows a trailing positional, which is the same trap
# packages/fix-agent/src/claude.ts documents for `--tools`.
set -u
ROUND="$1"
GOAT=/Users/shrinivas.shah/goat
EV="$GOAT/docs/history/evidence/2026-09-01-mos-1914/MOS-1914"
WT=/Users/shrinivas.shah/src/sv-mosaic-wt/MOS-1914

cd "$WT" || exit 2
WCAG_FIX_GOAT_REPO="$GOAT" \
WCAG_FIX_TARGET_REPO="$WT" \
WCAG_FIX_BASELINE_REF=5a5bad07 \
WCAG_FIX_KEY=pattern:keyboard-focus-exposes-tooltip \
WCAG_FIX_RUN_DIR="$EV" \
WCAG_FIX_MAX_ORACLE_RUNS=4 \
WCAG_FIX_PORT=10021 \
claude -p \
  --model claude-sonnet-5 \
  --max-budget-usd 3 \
  --add-dir "$GOAT" \
  --output-format json \
  --permission-mode bypassPermissions \
  < "$EV/fix-prompt-r${ROUND}.txt" \
  > "$EV/fix-r${ROUND}.envelope.json" 2> "$EV/fix-r${ROUND}.stderr.txt"
echo "SEAT EXIT=$?"
