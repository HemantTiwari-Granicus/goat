# Session report — ticket B2 (pin dead assistive-tech lane)

## Measured counts (2026-08-14, worktree `B2-dead-lane`)

### `compileFromKey` over `listKeys()` (product path)

| Metric | Measured value |
|---|---|
| Keys iterated | **31** |
| Compile refusals | **0** |
| `aria-at` assertions | **0** |
| `announcement` assertions | **0** |

Other assertion kinds observed on this path (informational, not pinned in the test):

| Kind | Count |
|---|---|
| `ax-node` | 8 |
| `rule` | 13 |
| `contrast` | 1 |
| `behavior` | 11 |
| `dom` | 1 |

### `compileFromRule` over `listTemplates()` (act-rule path)

| Metric | Measured value |
|---|---|
| ACT templates iterated | **23** |
| Compile refusals | **0** |
| `aria-at` assertions | **0** |
| `announcement` assertions | **0** |

## Refusals

None. All 31 keys compiled successfully with synthesised valid pattern params (`#<param>-probe` for selectors, `1` for counts). All 23 ACT templates compiled via `compileFromRule`.

## Test file

`packages/gate0/test/dead-assistive-tech-lane.test.ts` — pins the six numbers above as `MEASURED_*` constants and asserts them exactly. Input-count guards (`> 0` plus exact pin) and refusal-count pins prevent a vacuous pass over an empty or silently-failing enumeration.

## Gate results (actually run)

### `pnpm build`

```
Exit code: 0
All packages built successfully (gate0, a11y-verify, inference, runner, mcp-server, codemod, cli, adapters, fix-agent).
```

### `pnpm typecheck`

```
Exit code: 0
All 18 workspace packages typecheck clean.
```

### `pnpm --filter @wcag-bot/gate0 test`

```
Test Files  5 passed (5)
     Tests  84 passed (84)
  Duration  1.60s

New file: test/dead-assistive-tech-lane.test.ts (2 tests) — both passed.
```

### `pnpm --filter @wcag-bot/a11y-verify test`

```
Test Files  32 passed (32)
     Tests  401 passed (401)
  Duration  32.36s
```

No pre-existing test failures.

## What I could not verify

- **Runtime behaviour of G3/G4 on a live ticket.** This ticket only pins what Gate 0 *emits*; it does not execute G3/G4 or prove they are unreachable at runtime if a hand-built spec (bypassing Gate 0) includes `aria-at` / `announcement` assertions. That path exists for calibration and corpus eval but is outside Gate 0's compile registry.
- **Future keys added without updating the pin.** The test will fail loudly when `listKeys()` or `listTemplates()` grows; that is intentional. I did not verify CI wiring beyond the local `pnpm` commands above.
- **Cross-engine or cross-platform compile output.** Measurement was on macOS (darwin 25.5.0), Node v24.16.0, after `pnpm build`. Gate 0 compilation is pure TypeScript with no platform branches; divergence is unlikely but unmeasured here.
