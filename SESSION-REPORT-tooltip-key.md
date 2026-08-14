# Session report: `pattern:keyboard-focus-exposes-tooltip`

Branch: `work/tooltip-key`  
Date: 2026-08-14  
Ticket that forced the key: DMSMVR-5139 (the one of nine open tickets that produced `abstain:no-key`)

## Scenario

- **Name:** `focus-exposes-description`
- **Where:** `packages/a11y-verify/src/gates/behavior.ts` (G6 switch case)
- **Params contract:** `packages/assertion-spec/src/behavior-params.ts` (`actions`, required; no `within`)
- **IR enum:** `packages/assertion-spec/src/schema.ts` (`BehaviorScenarioSchema`)

For each keyboard-focusable action in the named group: deliver keyboard-shaped focus, read the CDP accessible description of that node, FAIL on the first empty description (naming the action), ABSTAIN when there are no focusable actions or focus / CDP cannot be established.

## `.focus()` vs real `Tab` (measured)

Probe on Chromium headless (Playwright 1.62.1), fixture with a `:focus-visible`-gated `aria-describedby` sync:

| Delivery | `:focus-visible` | CDP description (when tip wired to `:focus-visible`) |
|---|---|---|
| `locator.focus()` / `el.focus()` | `true` | non-empty |
| real `Tab` from a prior control | `true` | non-empty |
| mouse click | `false` | empty (attribute not set) |

**Choice:** seed the first action with `.focus()`, then `Tab` for the rest. Chromium treats programmatic focus and Tab the same for `:focus-visible`, so either would catch a `:focus-visible`-only tooltip; Tab after the first still matches the ticket's "tabbing through the page actions." Mouse click is the delivery that must *not* be used (and is not).

## WCAG SC

- **Picked:** **1.4.13 Content on Hover or Focus (AA)**
- **Justification:** W3C Understanding SC 1.4.13 names custom tooltips that appear on hover or focus as the canonical example of "additional content" under this criterion. The catalogue key is about tooltip/description exposure on keyboard focus.
- **Alternative readings (in catalogue `caveat`):**
  1. Understanding 1.4.13 Additional Notes points hover/focus *trigger* parity at **2.1.1 Keyboard**.
  2. If the tooltip is the control's **only** accessible name, that is **4.1.2** and `act:97a4e1` already owns it.

## Scope

`component` (not `page`): the ticket names a group of page actions (toolbar grain), matching every other behaviour pattern. Page scope would exit the fix loop for no gain.

## Fixtures and verdicts

Fixture: `packages/a11y-verify/test/fixtures/focus-description.html`  
Tests: `packages/a11y-verify/test/focus-description.test.ts`

| Fixture | Intent | Verdict |
|---|---|---|
| `#pass-actions` | Icon-only actions; tooltip wired to `:focus-visible` + resolving `aria-describedby` | **PASS** |
| `#hover-only-actions` | Tooltip / `aria-describedby` only on `mouseenter` | **FAIL** |
| `#dangling-actions` | `aria-describedby` present, id missing (Apex `Link.tsx` 16/16 trap) | **FAIL** |
| `#no-focusable-actions` | Spans only; no keyboard-focusable action | **INCONCLUSIVE** |

### Dangling `aria-describedby` failure message (measured)

```
expected: every keyboard-focusable action in #dangling-actions exposes a non-empty accessible description on focus
actual:   Edit has an empty accessible description on focus
verdict:  FAIL
```

Attribute presence alone would have passed this fixture. The CDP-resolved description is what fails it.

## No-codemod / HUMAN fix path

- Catalogue `caveat` states detect-and-verify only; fix side is HUMAN (content authoring + existing-logic repair).
- `CODEMOD_NAMES` does **not** include `keyboard-focus-exposes-tooltip`.
- Measured through `createRunnerFixer({ codemod: 'keyboard-focus-exposes-tooltip', ... })`:

```
ok: false
reason: [unknown-codemod] no codemod named keyboard-focus-exposes-tooltip. …
```

Pinned by `packages/gate0/test/no-codemod-tooltip.test.ts`. The runner turns that into `FIX-REFUSED` at step 7 (same product shape as phase2's refused tickets).

`unreachable-capabilities.test.ts` stays green **without** an acknowledgement entry: the new scenario is emitted by `pattern:keyboard-focus-exposes-tooltip`.

## Catalogue / counts

| | Before | After |
|---|---|---|
| Catalogue keys | 33 (23 act + 7 pattern + 3 abstain) | **34** (23 + **8** + 3) |
| Gate 0 pattern templates | 7 | **8** |
| BehaviorScenario count (round9 pin) | 13 | **14** |
| a11y-verify tests | 388 | **394** (+5 fixture cases, +1 round9 scenario coverage) |
| Full `pnpm test` (sum of package totals) | ~1391 (CLAUDE.md working note) | **1497** (17+29+82+126+394+64+96+159+232+145+126+27) |

Exact package totals after this change:
`aria-at-data 17`, `assertion-spec 29`, `gate0 82`, `inference 126`, `a11y-verify 394`, `mcp-server 64`, `runner 96`, `jira-adapter 159`, `codemod 232`, `scm-adapter 145`, `fix-agent 126`, `cli 27`.

## Gate exit codes

| Gate | Result | Exit |
|---|---|---|
| `pnpm install` | ok | **0** |
| `pnpm build` | ok | **0** |
| `pnpm typecheck` | ok | **0** |
| `pnpm test` | all packages green | **0** |
| `node eval/phase2/run.mjs` | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** | **0** |
| `node eval/phase4/verify-transforms.mjs` | **38/38 decidable** | **0** |

No eval number moved.

## Follow-up (not built)

Hover/focus *parity* as its own check (tooltip on hover must also appear on focus as a paired assertion) was not built. This key is focus-only on purpose: moving the mouse in the oracle reintroduces the `:hover` contamination class (`UNIQUE-CASES` §1.1).

## Files touched outside the narrow list

`packages/assertion-spec/**` was required (scenario enum + `BEHAVIOR_SCENARIO_PARAMS`). Exact-count updates also landed in `packages/mcp-server` and `packages/cli` so `pnpm test` stays green. **`packages/codemod/**` was not modified.**
