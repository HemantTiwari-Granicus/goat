# Merge integration — `main` into `fix/phase5-specid-path`

**Branches:** `fix/phase5-specid-path` @ `5d15541` merged with `main` @ `1b7110e`  
**Conflicts resolved:** 2 files (semantic union, no behavior dropped)

## What each side contributed

| Mechanism | Source | Preserved in merge |
|---|---|---|
| D2 refusal-split (`refusal.ts`, `CODEMOD_REFUSAL_DISPOSITION`, `parseRefusalCause`, disposition-aware `FIX-REFUSED`) | `main` | Yes — `export * from './refusal.js'` in `index.ts`; `dispositionOfRenderedRefusal` + `refusalDispositionFromReason` in `run.ts` |
| specId trust contract (`harnessPath` XOR `harnessUrl`, `substrateForIdentity`, `resolveSubstrate`/`repoRoot`, `substrateForCompile`, `specForVerify`) | branch | Yes — harness-path exports, identity hashing, runner compile/verify paths unchanged |

## Conflict resolution

### `packages/assertion-spec/src/index.ts`

Union of exports/imports:

- `export * from './errors.js'` (branch)
- `export * from './refusal.js'` (main)
- named harness-path exports (branch)
- `substrateForIdentity` + `computeSpecId` substrate stripping (branch)

### `packages/runner/src/run.ts`

Single import block carries both sides:

- `resolveSubstrate`, `SpecValidationError` (branch substrate boundary)
- `dispositionOfRenderedRefusal`, `isRefusalDisposition` (main D2 routing)

Disposition escalation sites (`runnerAuthoredDisposition`, `refusalDisposition`, `disposition` on `FIX-REFUSED`) auto-merged from `main` and were left intact alongside branch helpers (`specForVerify`, `substrateForCompile`, `urlOf` guard).

## Proof

### Build / typecheck / test

| Command | Exit |
|---|---|
| `pnpm build` | 0 |
| `pnpm typecheck` | 0 |
| `pnpm test` | 0 |

Target test families:

| File | Tests |
|---|---|
| `packages/runner/test/harness-trust.test.ts` | 2 |
| `packages/runner/test/disposition.test.ts` | 3 |
| `packages/assertion-spec/test/refusal.test.ts` | 11 |

### Eval gates

| Command | Result | Tree after |
|---|---|---|
| `node eval/phase5/run.mjs` | **7 PR-READY / 3 escalated / 0 false-PASS** | clean |
| `node eval/phase2/run.mjs` | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** | clean |

### Calibration

| Command | Result |
|---|---|
| `node packages/a11y-verify/scripts/calibrate-full.mjs` | **0/106 false-PASS** |
| `packages/act-corpus/data/derived/calibration-full.json` sha256 | `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` (unchanged) |

Tree clean after calibration run.
