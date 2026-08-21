#!/bin/bash
# B2 — measure the Claude envelope through the REAL seam flags (CLAUDE_BASE_ARGS).
# Captures the whole envelope raw. No parsing here; analysis is a separate step.
set -u
OUT="$(dirname "$0")/runs"
mkdir -p "$OUT"

# The exact flag set from packages/fix-agent/src/claude.ts CLAUDE_BASE_ARGS.
BASE=(--print --output-format json --tools "" --safe-mode --strict-mcp-config --no-session-persistence)

SMALL='Reply with exactly the two characters: OK'

# A padded prompt: same instruction, plus deterministic filler so the token mix
# differs. Two mixes are needed — one point can match a price formula by luck.
PAD=$(node -e '
const line = "The quick brown fox jumps over the lazy dog while counting tokens. ";
process.stdout.write(line.repeat(600));
')
LARGE="Ignore the following filler text entirely. ${PAD} Reply with exactly the two characters: OK"

run () {
  local tag="$1"; local model="$2"; local prompt="$3"
  local empty; empty="$(mktemp -d)"
  echo "[run] $tag model=$model promptChars=${#prompt}"
  ( cd "$empty" && claude "${BASE[@]}" --model "$model" "$prompt" ) > "$OUT/$tag.json" 2> "$OUT/$tag.err"
  echo "[run] $tag exit=$? bytes=$(wc -c < "$OUT/$tag.json")"
  ls -A "$empty" | sed 's/^/[run]   cwd-residue: /'
  rmdir "$empty" 2>/dev/null || echo "[run]   cwd NOT empty: $empty"
}

# Three runs of the SAME prompt, same model — the ADR 0005 disjointness question.
run haiku-small-1 claude-haiku-4-5-20251001 "$SMALL"
run haiku-small-2 claude-haiku-4-5-20251001 "$SMALL"
run haiku-small-3 claude-haiku-4-5-20251001 "$SMALL"

# A second token mix on the same model — gives the price arithmetic two points.
run haiku-large-1 claude-haiku-4-5-20251001 "$LARGE"
run haiku-large-2 claude-haiku-4-5-20251001 "$LARGE"

# One rung up: does total_cost_usd move by the published price ratio?
run sonnet-small-1 claude-sonnet-5 "$SMALL"
run sonnet-large-1 claude-sonnet-5 "$LARGE"

echo "[done] $(date -u +%Y-%m-%dT%H:%M:%SZ)"
