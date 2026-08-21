#!/bin/bash
# Does --max-budget-usd meter against total_cost_usd, and is the abort honest?
set -u
OUT="$(dirname "$0")/cap-runs"; mkdir -p "$OUT"
BASE=(--print --output-format json --tools "" --safe-mode --strict-mcp-config --no-session-persistence)
SMALL='Reply with exactly the two characters: OK'
PAD=$(node -e 'process.stdout.write("The quick brown fox jumps over the lazy dog while counting tokens. ".repeat(600));')
LARGE="Ignore the following filler text entirely. ${PAD} Reply with exactly the two characters: OK"

run () {
  local tag="$1"; local cap="$2"; local prompt="$3"
  local empty; empty="$(mktemp -d)"
  echo "[cap] $tag --max-budget-usd=$cap promptChars=${#prompt}"
  ( cd "$empty" && claude "${BASE[@]}" --model claude-haiku-4-5-20251001 --max-budget-usd "$cap" "$prompt" ) \
    > "$OUT/$tag.json" 2> "$OUT/$tag.err"
  echo "[cap] $tag exit=$?"
  local left; left="$(ls -A "$empty")"
  echo "[cap]   cwd residue: ${left:-<none>}"
  rm -rf "$empty"
}

# The large call is known to cost $0.0341; the small one $0.0049.
run cap-tiny-large   0.001 "$LARGE"
run cap-tiny-small   0.001 "$SMALL"
run cap-mid-large    0.02  "$LARGE"
run cap-ample-large  1.00  "$LARGE"
echo "[cap] done"
