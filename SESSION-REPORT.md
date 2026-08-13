# SESSION-REPORT — S0 skills (learn/S0-skills)

Branch: `learn/S0-skills` (base `b1c6f0c`). Task: CURSOR-TASK.md / LEARNING.md §7 S0 only.

## What was built

| Piece | Where |
|---|---|
| Seed research (byte-identical) | `skills/research/edgecases.md`, `skills/research/UNIQUE-CASES.md` |
| Skill file format (zod) | `packages/skills/src/schema.ts` |
| Rule-key loader + codemod-owned skip list | `packages/skills/src/load.ts`, `owned.ts` |
| Fenced prompt render + budget truncate | `packages/skills/src/render.ts` |
| A/B mode (`on`/`off`, `$WCAG_BOT_SKILLS`) | `packages/skills/src/mode.ts` |
| First skill: dialog/modal focus | `skills/dialog-modal-focus.json` (`reviewStatus: DRAFT`) |
| Provenance skill-id stamp | `withSkillIds` / `skillIdsFromProvenance` in `packages/assertion-spec/src/scope.ts` |
| Fix-prompt injection | `packages/fix-agent/src/provider.ts` (`buildPromptWithSkills`), `prompt.ts` (`skillsSection`) |
| Fixture calibration | `packages/skills/test/calibrate-dialog.test.ts` + `test/fixtures/dialog-modal-focus.html` |
| A/B harness entry | `eval/skills/ab.mjs` (prompt-only; live model delta pending) |

## Gate totals

| | Tests passed |
|---|---|
| Baseline (before any change) | **1391** |
| Final | **1416** |

Delta: +5 provenance tests (`assertion-spec`), +16 skills package tests, +4 fix-agent skill tests. Build and typecheck clean for all packages.

```
pnpm -r build && pnpm -r typecheck && pnpm -r test
```

## Skill-blind grep proof

Oracle / control-flow packages must not load skills. Ran:

```
rg '@wcag-bot/skills|loadSkillCatalog|skillsForRuleKey|renderSkillsSection|dialog-modal-focus' \
  packages/a11y-verify packages/gate0 packages/runner/src \
  packages/assertion-spec/src packages/inference/src packages/mcp-server/src
```

**Result: no matches** in a11y-verify, gate0, runner, inference, mcp-server.

`assertion-spec` only gained provenance *string helpers* (`withSkillIds` / `skillIdsFromProvenance`). It does not read skill files or inject prompt content. Consumers of `@wcag-bot/skills`: `packages/fix-agent`, `packages/skills` itself, `eval/skills`.

## Distillation notes (dialog-modal-focus)

Verified against normative sources (retrieval 2026-08-13):

| Claim | Source | Disposition |
|---|---|---|
| Tab cycles inside modal; Escape closes; focus moves in on open; role=dialog + aria-modal; named | WAI-ARIA APG Dialog (Modal) | **testableClaims** `trap-while-open`, `escape-dismisses`, `focus-on-open` (G6) |
| dialog / aria-modal semantics | WAI-ARIA 1.2 | guidance |
| native `<dialog>` mapping | HTML-AAM | guidance |
| modal-dialog P1 assertions (role/name/cursor containment) | vendored `@wcag-bot/aria-at-data` pattern `modal-dialog` | imported in calibration test; **not restated** in the skill |
| aria-hidden on focusable subtree | edgecases + axe via G1 | **testableClaim** `aria-hidden-focusable` |
| Popover API ≠ dialog (no role/trap/inert from platform) | UNIQUE-CASES §4.1 + MDN | **lore** `popover-guards-not-role` + antiPattern `dialog-pattern-on-popover` |
| inert-then-restore-focus ordering | UNIQUE-CASES §4.2 + web.dev inert | **lore** `inert-restore-order` + antiPattern `inert-before-restore` (no catalogue key for close-path stranding alone) |
| native showModal Tab-to-chrome ≠ trap | UNIQUE-CASES §4.3 | **lore** `native-tab-to-chrome` + antiPattern `fail-native-tab-to-chrome` |
| Focus return to invoker | APG (required) | **lore** `focus-return-no-key` (NO_KEY in catalogue; G6 can decide on a hand-built spec) |
| Second keyboard handler | DMSMVR-5192 | **antiPatterns[0]** `second-keyboard-handler` |

Time-sensitive / §10 limits: no live AT re-check; popover Safari omissions and forced-colors left out of guidance encoding. Guidance is 1899 bytes (≤8 KB).

`appliesTo.ruleKeys`: `pattern:dialog-focus-management`, `pattern:focus-moves-into-region-on-open`, `pattern:composite-arrow-boundary`, `pattern:composite-arrow-traversal` (4584 + 5192 class).

## A/B harness (prompt-only)

`node eval/skills/ab.mjs`:

| Ticket | Key | Bytes off | Bytes on | Delta | Under budget |
|---|---|---|---|---|---|
| DMSMVR-4584 | `pattern:dialog-focus-management` | 5169 | 11518 | +6349 | yes |
| DMSMVR-5192 | `pattern:composite-arrow-boundary` | 5163 | 11512 | +6349 | yes |

**live A/B pending:** first-attempt success / attempts / wall-clock with a real `cursor-agent` run, skills the only variable.

Toggle: provider `skills: 'on'|'off'`, or `$WCAG_BOT_SKILLS=off`. Product default is load-by-rule-key (`on`).

## Open questions

1. Human review of `skills/dialog-modal-focus.json` (DRAFT → REVIEWED), window 2026-08-14/15.
2. Whether composite-arrow keys should stay on this skill long-term or move to the S1 composite keyboard skill (antiPattern #1 is why they are here now).
3. Close-path inert ordering and native Tab-to-chrome: promote from lore to calibrated fixtures once dedicated G6 scenarios exist.
4. Ledger seam (L0/L1): not built here; skill efficacy later joins ledger analytics via provenance `+skills:` suffix.
5. `research-scrapes/axe-rules.md` left untracked (reading index only; never commit).

## Not in scope (left alone)

- LEARNING.md (plan only; not edited)
- Ledger / recall (L0–L3)
- Skills S1 (event timing, live regions, composite pack as a separate skill)
- Push / main
