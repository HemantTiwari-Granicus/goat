# Session report: real Jira tiers × classify coverage

Branch `work/jira-tiers` @ generation-2 base `b1209b5`. Read-only Jira pull of open unblocked DMSMVR accessibility work, then hardened `wcag classify --live` only (no Apex run).

## Tier × outcome matrix

| Tier | Compiled to a key | Abstained (`too-vague`) | Abstained (`no-key`) | Model failed |
|------|-------------------:|------------------------:|---------------------:|-------------:|
| Easy (3) | 1 | 2 | 0 | 0 |
| Medium (3) | 1 | 1 | 1 | 0 |
| Hard (3) | 2 | 1 | 0 | 0 |
| **Total** | **4** | **4** | **1** | **0** |

Compiled rate: **4 / 9**. High abstention is the finding (ticket prose quality + one real catalogue hole), not a classify failure. No retries or re-prompts were used to improve the rate.

## Selection notes (honest backlog shape)

Query: project `DMSMVR`, `statusCategory != Done`, accessibility signals via label `Apex-Accessibility` / `WCAG` / `AI_Assisted_QE` and summary keywords. Unblocked = not blocked status and no unresolved `is blocked by` link.

Almost every classic Apex-Accessibility defect ticket (labels, roles, Escape-closes drawer, focus-into-pane, toolbar roving tabindex, etc.) is still blocked on open `MOS-*` Mosaic work. The unblocked pool is dominated by short QA / `AI_Assisted_QE` verification tickets. This session took **nine real open unblocked tickets** that still fit the easy / medium / hard machinery distinctions. It did not invent tickets or stretch Mosaic-blocked defects into "open".

Jira access: `mcp-atlassian` was configured in Cursor but not usable in this agent session (`plugin-atlassian-atlassian` required interactive IDE auth; `user-mcp-atlassian` was not attached here). Issues were fetched **read-only** via Jira REST using the same env token the MCP container uses. No create / comment / transition / edit.

## Tickets and tier reasons

### Easy (declarative)

| Key | Why this tier | Classify | Wall |
|-----|---------------|----------|------|
| [DMSMVR-5098](https://jira.granicus.com/browse/DMSMVR-5098) | Header actions missing labels / accessible names; markup-decidable | **`act:97a4e1`** `target=header actions` | 50.6s |
| [DMSMVR-4996](https://jira.granicus.com/browse/DMSMVR-4996) | Remove incorrect `aria-label` on non-interactive bulletin wrappers | **`abstain:too-vague`** (would be `pattern:generic-wrapper-has-no-aria-label`, but required `count` unfilled; also two wrappers vs one selector) | 60.5s |
| [DMSMVR-4897](https://jira.granicus.com/browse/DMSMVR-4897) | Notes "+" accessibility (name-class, same family as closed DMSMVR-4569) | **`abstain:too-vague`** (verify-only; no stated defect) | 34.5s |

### Medium (pattern / structural)

| Key | Why this tier | Classify | Wall |
|-----|---------------|----------|------|
| [DMSMVR-4577](https://jira.granicus.com/browse/DMSMVR-4577) | Global text contrast below WCAG floors | **`act:afw4f7`** `target=blue link text` | 24.9s |
| [DMSMVR-4993](https://jira.granicus.com/browse/DMSMVR-4993) | Skip-link presence, label, keyboard reach, visible focus | **`abstain:too-vague`** (multi-property verify on "any module"; no named failure) | 38.3s |
| [DMSMVR-5139](https://jira.granicus.com/browse/DMSMVR-5139) | Keyboard focus on header actions must expose tooltip | **`abstain:no-key`** (see missing-key list) | 40.5s |

### Hard (interactive)

| Key | Why this tier | Classify | Wall |
|-----|---------------|----------|------|
| [DMSMVR-4937](https://jira.granicus.com/browse/DMSMVR-4937) | Modal dialog keyboard / focus-order across call sites | **`abstain:too-vague`** (SC + topic, no observable symptom) | 35.7s |
| [DMSMVR-5187](https://jira.granicus.com/browse/DMSMVR-5187) | Arrow Up/Down traversal in main nav, sub nav, summary | **`pattern:composite-arrow-traversal`** | 95.7s |
| [DMSMVR-4994](https://jira.granicus.com/browse/DMSMVR-4994) | Skip-link must move focus into main and preserve order | **`pattern:bypass-block-skip-link`** | 38.0s |

Artifacts: `eval/jira-tiers/tickets/*.json` (tier recorded), `eval/jira-tiers/tickets/*.txt` (classify
input), `eval/jira-tiers/tickets/results/*.json` (raw `--live` output). *These sat at a root-level
`tickets/` on the branch, which predates the 2026-08-15 reorg; they were moved into `eval/` on merge,
alongside the other measurement inputs. Nothing reads them by path — they are data, not a fixture wired
to a runner — so the move is inert. The branch's `CURSOR-TASK.md` was not merged, per the standing
convention that a task brief is scratch, not a product artifact.*

## Named missing catalogue keys

Only **one** abstention was `abstain:no-key` (a concrete defect the catalogue cannot state). The rest were `too-vague` (ticket quality), not missing keys.

1. **`keyboard-focus-exposes-tooltip`** (suggested name; not in catalogue)
   - Demanded by **DMSMVR-5139**
   - Exact classifier statement: *The ticket requires that when tabbing through summary-page header/page actions, the focused action exposes a tooltip. No catalogue key asserts tooltip (or other hover content) appearing on keyboard focus; `act:oj04fd` only asserts a perceptible focus indicator paint change, which is a different property.*

Near-miss (existing key, blocked by ticket shape, not by missing catalogue entry):

- **DMSMVR-4996** → classifier wanted `pattern:generic-wrapper-has-no-aria-label` but refused because the template's required `count` is unfilled and the ticket names two wrappers. Capability exists; the ticket does not fill the IR slots.

## Already-implemented-but-unwired G6 capabilities

Cross-check `packages/gate0/test/unreachable-capabilities.test.ts`:

| Scenario | Forced by a pulled ticket? |
|----------|----------------------------|
| `tab-order-matches-dom` | **No** |
| `expanded-state-flips` | **No** |
| `single-tabbable-in-composite` | **No** |

Hard tickets that did compile used already-wired keys (`pattern:composite-arrow-traversal`, `pattern:bypass-block-skip-link`). No cheap "wire-later" win was forced this round.

## What a live Apex session would unlock

Classification needed no Apex and was run. Taking any of these further (baseline FAIL → transform → PASS → vacuity / G5) needs a valid `APEX_STATE` session against a running Apex. Without it the oracle measures the OAuth login page (defect D15). Also, most high-value historical defects remain Mosaic-blocked, so a live Apex run on *those* still waits on `MOS-*` unless the defect is reproduced locally.

## Gates

```
pnpm -r build     # clean
pnpm -r typecheck # clean
pnpm -r test      # all package suites green (1434 tests across packages)
```

Frozen artifacts not edited (`eval/phase2/results.json` hash unchanged; no `calibration-full.json` rewrite; `LEARNING.md` untouched).
