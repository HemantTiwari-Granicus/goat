# SESSION-REPORT — S1 skills (learn/S1-skills)

Branch: `learn/S1-skills` (base `learn/S0-skills`). Task: CURSOR-TASK.md / LEARNING.md §7 S1 only.

## What was built

| Piece | Where |
|---|---|
| Skill: event timing / teardown (5071) | `skills/event-timing-teardown.json` (`reviewStatus: DRAFT`) |
| Skill: live regions / announcements | `skills/live-regions-announcements.json` (`DRAFT`; near-miss `sc-4.1.3-status-messages`) |
| Skill: composite-widget keyboard | `skills/composite-widget-keyboard.json` (`DRAFT`; overlaps dialog on composite-arrow keys) |
| S0 promotion: focus-return | `skills/dialog-modal-focus.json` lore `focus-return-no-key` → testableClaim `focus-returns-to-invoker` |
| Calibration fixtures + tests | `packages/skills/test/calibrate-*.test.ts` + `test/fixtures/{event-timing,live-regions,composite-widget}*` |
| Escalation → skill citation | `packages/skills/src/escalation.ts`; `packages/jira-adapter/src/report.ts` (`renderSkillGuidanceAppendix`) |
| Per-skill A/B harness | `eval/skills/ab.mjs` (`rows` + `bySkill`) |

**Not touched (invariants):** `packages/fix-agent/`, `eval/ledger/`, `LEARNING.md`, oracle packages (`a11y-verify`, `gate0`, runner control flow).

## Gate totals

| | Tests passed |
|---|---|
| Baseline (before any S1 change) | **1416** |
| Final | **1432** |

Delta: +15 skills package tests (calibration + multi-skill / escalation matching), +1 jira-adapter skill-citation test. Build and typecheck clean for all packages. Also re-pinned `packages/fix-agent/test/skills.test.ts` provenance expectation for dual-skill load on composite-arrow (test only; renderer untouched).

```
pnpm -r build && pnpm -r typecheck && pnpm -r test
```

## Skill-blind grep proof

```
rg '@wcag-bot/skills|loadSkillCatalog|skillsForRuleKey|renderSkillsSection|dialog-modal-focus|event-timing|live-regions|composite-widget' \
  packages/a11y-verify packages/gate0 packages/runner/src \
  packages/assertion-spec/src packages/inference/src packages/mcp-server/src
```

**Result: no matches.** Consumers of `@wcag-bot/skills`: `packages/fix-agent` (S0 seam, unchanged here), `packages/skills`, `packages/jira-adapter` (escalation write-back only), `eval/skills`.

## Distillation tables

### event-timing-teardown

| Claim | Source | Disposition |
|---|---|---|
| Pointer sequence must land on the item | WCAG 2.1.1; UI Events click sequencing; G6 `pointer-activation-reaches-target` | **testableClaims** `pointer-reaches-stable-target`, `teardown-mid-gesture-fails` |
| Do not tear down on mousedown/blur mid-gesture | DMSMVR-5071 measured fixture; phase2 #t5071 | **antiPattern** `teardown-on-mousedown` |
| Keyboard-only workaround is not a fix | Catalogue discriminators | **antiPattern** `keyboard-only-workaround` |
| Synthetic `click()` is not evidence | G6 implementation notes | **antiPattern** `trust-synthetic-click` |
| Safari focusout-on-mousedown timing | Authoring lore | **lore** `safari-focusout-timing` |
| pointerdown/up/cancel dismiss guards | Human PR shape | **lore** `pointercancel-guard` |

Guidance bytes: **1320** (≤8 KB).

### live-regions-announcements

| Claim | Source | Disposition |
|---|---|---|
| Status container exists before inject | WCAG 4.1.3 Understanding; ARIA22 procedure | **testableClaims** `status-region-preexists`, `status-role-or-live` (G8) |
| Prefer role=status / polite; alert sparingly | ARIA22 / ARIA19 / WAI-ARIA aria-live | guidance + **antiPattern** `assertive-for-routine-toast` |
| Same-tick create+fill often silent | edgecases.md; ARIA22 | **antiPattern** `same-tick-create-and-fill`; **lore** `same-tick-silent` (AT timing) |
| No Gate 0 template | catalogue `sc-4.1.3-status-messages` | **lore** `no-compile-key`; escalation matches that label |

Guidance bytes: **1372**. No fix-prompt ticket in the standing set (NO KEY); cited on escalation when reason contains the near-miss label.

### composite-widget-keyboard

| Claim | Source | Disposition |
|---|---|---|
| Arrows traverse composite (roving or activedescendant) | APG keyboard interface; G6 | **testableClaims** `arrows-traverse`, `arrows-stay-within` |
| Import ARIA-AT activedescendant menu-button P1 | vendored `@wcag-bot/aria-at-data` | **testableClaim** `activedescendant-import` (import, not restate) |
| Second keydown beside broken handler | DMSMVR-5192 | **antiPattern** `second-keydown-on-composite` |
| Do not Tab-ify activedescendant children for axe FP | UNIQUE-CASES §1.2; axe-core#4914 | **antiPattern** `tabbable-activedescendant-children`; **lore** `scrollable-region-fp` |
| Sync posinset/setsize before recycle | UNIQUE-CASES §6.2; MDN | **antiPattern** `async-posinset-update`; **lore** `virtualized-stale-posinset` |
| Overlap with dialog skill on composite-arrow keys | S0 open question | **lore** `overlap-with-dialog-skill` (both apply) |

Guidance bytes: **1679**.

### dialog-modal-focus (S0, S1 promotion only)

| Claim | Was | Now |
|---|---|---|
| Focus returns to invoker on close | lore `focus-return-no-key` | **testableClaim** `focus-returns-to-invoker` (G6; fixture PASS) |
| inert-restore-order, native-tab-to-chrome, popover | lore | still lore (no dedicated G6 native/inert fixture pair REVIEWED) |

## Calibration results

All testableClaims green in `packages/skills` vitest:

| Skill | Claims exercised | Verdicts |
|---|---|---|
| dialog-modal-focus | trap, escape, focus-on-open, aria-hidden-focusable, **focus-returns-to-invoker** | PASS / FAIL as designed |
| event-timing-teardown | stable PASS, 5071 teardown FAIL | PASS / FAIL |
| live-regions-announcements | G8 role/aria-live + empty pre-inject | PASS |
| composite-widget-keyboard | roving traverse, activedescendant traverse, boundary; ARIA-AT import | PASS |

## Budget / overlap numbers (`node eval/skills/ab.mjs`)

| Ticket | Key | Skills | Prompt Δ bytes | Section bytes | Under budget |
|---|---|---|---|---|---|
| DMSMVR-4584 | `pattern:dialog-focus-management` | dialog-modal-focus | +6318 | 6317 | yes |
| DMSMVR-5192 | `pattern:composite-arrow-boundary` | **composite-widget-keyboard + dialog-modal-focus** | +11611 | 11610 | yes |
| DMSMVR-5071 | `pattern:pointer-activation-reaches-target` | event-timing-teardown | +4330 | 4329 | yes |

**Overlap (for human decision):** on `pattern:composite-arrow-boundary` / `traversal`, both `composite-widget-keyboard` (1679 guidance B) and `dialog-modal-focus` (1899 guidance B) load. Combined skills section **11610 bytes**. Loader order is id-sorted and byte-reproducible. S0 left the keys on dialog; S1 did not remove them.

live-regions-announcements has no standing compileKey ticket (NO KEY); A/B `bySkill` row has empty `tickets[]`. Escalation path covers it.

**live A/B pending:** first-attempt success / attempts / wall-clock with real `cursor-agent`, skills the only variable.

## Open questions

1. Human review of all four DRAFT skills (dialog + three S1), window per LEARNING §8 decision 4.
2. **Inherited:** should `pattern:composite-arrow-*` stay on `dialog-modal-focus`, move solely to `composite-widget-keyboard`, or keep dual apply? Measured overlap above; do not silently resolve.
3. Close-path inert ordering and native Tab-to-chrome: still lore (no dedicated fixture pair REVIEWED).
4. `sc-4.1.3-status-messages` still has no Gate 0 key; skill is escalation/authoring only until a template exists.
5. Virtualized posinset sync: needs a virtualized harness before promoting lore → testableClaim.
6. Live model A/B still pending (prompt instrument is ready).
7. S0 `format-loader` pinned a single skill for composite-arrow; S1 extended the pin to two ids (required for multi-skill overlap). Not a relaxed oracle expectation.

## Left for live runs / human review

- Sign off DRAFT → REVIEWED on each skill file.
- Decide composite-arrow ownership (item 2).
- Run live fixer A/B on 4584 / 5192 / 5071 with `$WCAG_BOT_SKILLS` on vs off.
- Optional: tooling-fp abstain family for scrollable-region-focusable on activedescendant (LEARNING §4 route 1; not a skill).
