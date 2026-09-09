# MOS-1904 — classify abstained

**Ticket:** [MOS-1904](https://jira.granicus.com/browse/MOS-1904) — "Add aria-hidden=\"true\" to
CheckboxIcon decorative spans to fix WCAG SC 1.1.1". Target: `sv-mosaic`'s
`packages/mosaic/src/components/Checkbox/CheckboxIcon.tsx`, adding `aria-hidden="true"` to the
`StyledCheckboxIcon` wrapper so screen readers stop double-announcing the decorative icon spans
alongside the native `input[type="checkbox"]`.

**Command run:**

```bash
WCAG_BOT_PROVIDER=claude-code WCAG_BOT_CLAUDE_MODEL=claude-sonnet-5 \
  pnpm exec wcag classify --live --ticket-key MOS-1904 \
  --ticket docs/history/evidence/2026-09-09-mos-1904-live/MOS-1904/ticket.txt --json \
  > docs/history/evidence/2026-09-09-mos-1904-live/MOS-1904/classify-result.json
```

Exit code 0. Full output: [`classify-result.json`](./classify-result.json).

**Verdict:** `status: "accepted"` — the classifier's abstain answer is itself a correct, accepted
response (per this repo's own contract, an `abstain:*` answer is not a failure). It did **not**
compile to a catalogue key.

```json
{
  "key": null,
  "abstained": true,
  "abstainKey": "abstain:no-key",
  "abstentionCode": "no-key",
  "reason": "no-key: The ticket reports that decorative icon spans inside CheckboxIcon (StyledCheckboxIcon, StyledCheckboxOutline) are exposed in the accessibility tree and get announced redundantly alongside the native checkbox's own state, and asks that they be hidden via aria-hidden while leaving the sibling input and the outer button root untouched. No catalogue key states 'a non-interactive decorative element should be excluded from the accessibility tree to avoid duplicate/redundant announcement.' act:6cfa84 asserts the opposite direction (that content already marked aria-hidden must not be keyboard-focusable), and none of the other keys address whether visual/decorative sub-elements should be suppressed from AT. This is the same class of judgment as the uncompiled sc-1.1.1-decorative-judgment defect class."
}
```

**Why this is the correct outcome, not a bug.** The bot's 34-key catalogue (`wcag keys`) is
act-rule-ids and APG interaction patterns — a fixed, deterministic key space with no RAG and no
free-text judgment call baked in (CLAUDE.md, "No RAG, no vector store, no embeddings" / "Fixed
gates + a bounded loop"). MOS-1904 asks for a decorative-element/redundant-announcement judgment —
"this icon span is decorative and should be hidden from AT, but the sibling input must stay
exposed" — which is not the same claim as any of the 23 `act:` rule ids or 8 `pattern:` interaction
keys. The classifier named the nearest key it considered (`act:6cfa84`, aria-hidden-must-not-
contain-focusable) and correctly rejected it as asserting the opposite direction. This matches
CLAUDE.md's own five standing rules: "Abstention is honest and free; a wrong fix is not," and it
matches the class of gap already named in the reason string
(`sc-1.1.1-decorative-judgment`, an uncompiled defect class this repo already knows about).

**Cost:** 1 model invocation, $0.0989, 12,941 input / 1,899 output / 4,439 cache-read / 16,544
cache-write tokens (`docs/history/evidence/2026-09-09-mos-1904-live/MOS-1904/classify-result.json`,
`.accounting`).

**Stopping here per the recipe.** `prediction.abstained` is `true`, so per instructions this is a
valid, honest, complete outcome. No `compile`, no worktree, no `wcag drive` was run for MOS-1904.
Nothing was pushed; no PR was opened or touched.
