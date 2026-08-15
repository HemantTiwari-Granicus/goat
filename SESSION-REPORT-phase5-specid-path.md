# Bug 2 — phase5 specIds path-stable

## Problem

`computeSpecId` hashes the full `AssertionSpec`, including `substrate.harnessUrl`. Phase 5 passes an absolute `file://` URL derived from `dirname(import.meta.url)`, so every parallel worktree rewrites all ten `specId` values in `eval/phase5/results.json` with no behavioral change — violating the repo rule that a moved number is a finding.

## Fix shape

1. **`harnessPath`** — optional repo-relative POSIX path on component substrates (`packages/assertion-spec/src/schema.ts`). Declares which fixture file the spec targets for identity purposes.
2. **`substrateForIdentity`** — when `harnessPath` is set, `computeSpecId` hashes the substrate **without** `harnessUrl` (`packages/assertion-spec/src/index.ts`). Runtime callers still pass and gates still load the absolute `harnessUrl`; only the content hash changes.
3. **Phase 5 harness** — `eval/phase5/run.mjs` sets `harnessPath: 'eval/phase2/fixtures/tickets.html'` alongside the existing absolute `BASELINE_URL`.

Gates are untouched. Verification still navigates to `harnessUrl`; assertions, scope, criterion, and ticket metadata are still fully hashed.

## `computeSpecId` caller enumeration

| Location | Role | Compares stored ids across runs? |
|---|---|---|
| `packages/assertion-spec/src/index.ts` | **Definition** — `computeSpecId`, `withSpecId`, `verifySpecId` | — |
| `packages/gate0/src/index.ts` | `withSpecId` at compile time (`compileFromRule`, `compileFromKey`) | Gate0 tests pin same-input → same-id |
| `packages/codemod/src/fixer.ts` | `verifySpecId` before applying a patch | No cross-run artifact |
| `packages/mcp-server/src/operations.ts` | `verifySpecId` on verify tool | No cross-run artifact |
| `packages/assertion-spec/test/spec.test.ts` | Unit tests for hash stability / tamper detection | — |
| `eval/phase4/verify-transforms.mjs` | `withSpecId` for removal-check specs (page `url`, localhost) | Not file-backed |
| `eval/phase5/run.mjs` | Indirect via `runTicket` → Gate 0; writes `specId` to `results.json` | **Yes — primary consumer** |
| `packages/runner/src/run.ts` | Reads `spec.specId` from Gate 0 output; does not recompute | Carries id in outcome |
| `packages/a11y-verify` (via `verify`) | Uses `spec.specId` from parsed spec; does not recompute | No |
| Test fixtures (`codemod`, `fix-agent`, `a11y-verify`, …) | `withSpecId` for hand-built specs | No |

No other production callers invoke `computeSpecId` directly.

## Identity: included / excluded / limitations

**Included in hash (unchanged):** `specVersion`, `ticket`, `criterion`, `target`, `assertions`, `scope`, `substrate.kind`, `substrate.component`, `substrate.fixture`, `substrate.setup`, and `substrate.harnessPath` when set.

**Excluded from hash when `harnessPath` is set:** `substrate.harnessUrl` only.

**Still included when `harnessPath` is absent:** `substrate.harnessUrl` (http:// Storybook URLs and legacy file:// specs without a path token behave as before).

**Why no behavioral collision:** The gates read DOM/assertions from whatever page `harnessUrl` loads. `harnessPath` names the intended fixture file in repo coordinates; two specs that differ only in absolute checkout path but share the same `harnessPath`, assertions, and scope describe the same verification contract. Different fixture *content* at the same `harnessPath` is a repo/working-tree concern, not something the hash can distinguish without reading the file (same as before for http URLs).

**Admitted limitation (superseded by fix round below):** A caller could set `harnessPath` to fixture A while pointing `harnessUrl` at fixture B; `verifySpecId` would not detect that mismatch because `harnessUrl` is excluded from identity when `harnessPath` is present. Mitigation: `harnessPath` is set only at trusted compile/harness sites; tamper detection still covers assertions and scope. HTTP substrates without `harnessPath` are unchanged. **Fix round closes this** — see bottom of this file.

## Two-directory proof (original — rsync, superseded)

Rsync copy of this worktree to `/Users/shrinivas.shah/Wcag bot/.worktrees/bug2-specid-proof-copy` (different absolute root), `pnpm install && pnpm build`, then `node eval/phase5/run.mjs` from both roots. **Fix round re-did this with a real `git worktree`** — see below.

### Primary worktree (`bug2-specid`)

```
DMSMVR-4569: 8da0214dba0fdcc2bd78f2d397757b9d
DMSMVR-4913: fb3c1e3ebcbcb354b75661b7a60b1403
DMSMVR-4209: d5c85cea2269789c86581765a9169529
DMSMVR-4196: 68fd5125afffa3101c892818e2eeed6d
DMSMVR-4195: fa809ade8dc0f490924b6ebb0b717bd8
DMSMVR-5055: 0cc6aeb637cf8f3aaa93ec057e8b82ff
DMSMVR-5110: 3c462ad74fe1f922b3a90cd31c9e193d
DMSMVR-5192: 40a34ec384700aae51bb2871d6220911
DMSMVR-5071: 7ef7bcef66731b22feeb35417a71df3f
DMSMVR-4584: 302d32f007d7d2167fac48bff517eab6
```

### Copy root (`bug2-specid-proof-copy`)

```
DMSMVR-4569: 8da0214dba0fdcc2bd78f2d397757b9d
DMSMVR-4913: fb3c1e3ebcbcb354b75661b7a60b1403
DMSMVR-4209: d5c85cea2269789c86581765a9169529
DMSMVR-4196: 68fd5125afffa3101c892818e2eeed6d
DMSMVR-4195: fa809ade8dc0f490924b6ebb0b717bd8
DMSMVR-5055: 0cc6aeb637cf8f3aaa93ec057e8b82ff
DMSMVR-5110: 3c462ad74fe1f922b3a90cd31c9e193d
DMSMVR-5192: 40a34ec384700aae51bb2871d6220911
DMSMVR-5071: 7ef7bcef66731b22feeb35417a71df3f
DMSMVR-4584: 302d32f007d7d2167fac48bff517eab6
```

**Result:** all ten specIds byte-identical across roots.

Unit test: `packages/assertion-spec/test/spec.test.ts` — `is stable across checkout paths when harnessPath is set`.

## Gate exit codes

| Gate | Exit | Counts / notes |
|---|---|---|
| `pnpm build` | 0 | clean |
| `pnpm typecheck` | 0 | clean |
| `pnpm test` | 0 | all packages green (assertion-spec 32 tests, +3 new) |
| `node eval/phase5/run.mjs` | 0 | **7 PR-READY / 3 escalated / 0 false PASSes** (unchanged) |
| `node eval/phase2/run.mjs` | 0 | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** (unchanged) |
| `node eval/phase4/verify-transforms.mjs` | not run | no shared code touched |

## Artifact refresh

All ten `specId` values in `eval/phase5/results.json` changed legitimately under the new stable identity (previously encoded absolute checkout paths). Refreshed in this commit alongside the code.

Example: DMSMVR-4569 `f9bb4d7a…` → `8da0214d…`.

---

## Fix round (refuter findings)

Addresses adversarial review of commit `951bbbd`: identity/runtime drift, weak `harnessPath` validation, and proof hygiene.

### Changes

1. **`harnessPath` is the single source of truth at load time.** `parseSpec` / `resolveSubstrate` derive `harnessUrl` from `repoRoot + harnessPath` when `harnessUrl` is absent. When both are present and `repoRoot` is supplied, mismatch hard-errors. Already-resolved specs (compiled baseline with `harnessUrl` populated) pass through `verify()` without `repoRoot`. Patched recompiles intentionally override `harnessUrl` at the staged copy; `repoRoot` agreement is checked only on the baseline compile.
2. **Strict `harnessPath` validation** — non-empty (no trim), no leading `/`, no drive letter, no backslashes, no `.`/`..`/empty segments, must not normalize to a different string. Each rejected class has a unit test in `packages/assertion-spec/test/spec.test.ts`.
3. **CLI/MCP scope narrowed, not widened.** `packages/cli/src/commands.ts` and `packages/mcp-server/src/tools.ts` document that `file://` specs compiled there without `harnessPath` remain path-sensitive by design; eval fixture sites set `harnessPath` and `repoRoot`.
4. **`eval/phase5/run.mjs`** passes `harnessPath` only plus `repoRoot`; no duplicate `harnessUrl`.

### Identity: included / excluded (unchanged intent)

Same as above: `harnessUrl` excluded from `specId` when `harnessPath` is set. **Former admitted limitation closed:** path/URL drift at trusted compile sites is now loud (mismatch error) or structurally impossible (derive-only input).

### Two-directory proof (git worktree)

Detached worktree at a different absolute path (not rsync), same commit, `pnpm install && pnpm build`, `node eval/phase5/run.mjs` in both roots. Worktree removed after.

| Root | Absolute path |
|---|---|
| Primary | `/Users/shrinivas.shah/Wcag bot/.worktrees/bug2-specid` |
| Proof worktree | `/Users/shrinivas.shah/Wcag bot/.worktrees/bug2-specid-proof-wt` |

**Result:** all ten `specId` values byte-identical across roots.

```
DMSMVR-4569: 8da0214dba0fdcc2bd78f2d397757b9d
DMSMVR-4913: fb3c1e3ebcbcb354b75661b7a60b1403
DMSMVR-4209: d5c85cea2269789c86581765a9169529
DMSMVR-4196: 68fd5125afffa3101c892818e2eeed6d
DMSMVR-4195: fa809ade8dc0f490924b6ebb0b717bd8
DMSMVR-5055: 0cc6aeb637cf8f3aaa93ec057e8b82ff
DMSMVR-5110: 3c462ad74fe1f922b3a90cd31c9e193d
DMSMVR-5192: 40a34ec384700aae51bb2871d6220911
DMSMVR-5071: 7ef7bcef66731b22feeb35417a71df3f
DMSMVR-4584: 302d32f007d7d2167fac48bff517eab6
```

### Gate exit codes (fix round)

| Gate | Exit | Counts / notes |
|---|---|---|
| `pnpm build` | 0 | clean |
| `pnpm typecheck` | 0 | clean |
| `pnpm test` | 0 | all packages green (assertion-spec 44 tests, +12 new) |
| `node eval/phase5/run.mjs` | 0 | **7 PR-READY / 3 escalated / 0 false PASSes** (unchanged) |
| `node eval/phase2/run.mjs` | 0 | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** (unchanged) |
| `node packages/a11y-verify/scripts/calibrate-full.mjs` ×2 | 0 | byte-identical across runs and vs committed artifact; hash `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` unchanged; `VERIFIER_VERSION` `oracle-c967892dbaa5` unmoved; **0/106 false-PASS** |

### Commits on `fix/phase5-specid-path`

- `7479a68` — derive `harnessUrl` from `harnessPath`, strict path validation
- `12935e6` — wire `repoRoot` through compile and runner
- `841ebe5` — phase5 harnessPath-only input; CLI/MCP scope docs

---

## Fix round 2 (mismatch-check bypass)

Round-2 review found the round-1 guard could be skipped when both `harnessPath` and `harnessUrl` were present and `repoRoot` was absent (silent trust), and when patched compiles substituted `harnessUrl` on the spec substrate (conditional `repoRoot` at compile).

### Changes

1. **Mutual exclusion at the trust boundary.** `ComponentSubstrateSchema` and `resolveComponentSubstrate` reject both `harnessPath` and `harnessUrl` together — no silent-trust cell when `repoRoot` is absent.
2. **`harnessPath` ⇒ non-empty `repoRoot`.** Compiling or resolving a path-backed substrate without `repoRoot`, or with explicit empty/whitespace `repoRoot`, is a usage error everywhere (`parseSpec` options and `requireRepoRoot`).
3. **Patched-arm override is runner-internal.** `compileFromKey` always receives path-only substrate plus unconditional `repoRoot`; patched verification navigates via `specForVerify(target, url)` without recompiling against a staged URL on the spec. `specId` is unchanged across baseline and patched verify.
4. **MCP/CLI stay URL-only, loudly.** Schemas unchanged; doc-comments state that `harnessPath`/`repoRoot` are not accepted and path-backed specs fail at compile without them.

### Tests

- `packages/assertion-spec/test/spec.test.ts` — matrix: both-present → error; path without `repoRoot` → error; `repoRoot` `''`/`'   '` → error; golden URL-only `specId` pin `cb49bedf88782277e88765054c6bf589`.
- `packages/runner/test/harness-trust.test.ts` — baseline compile rejects the old bypass shape; patched override reaches PR-READY with a different navigation URL and unchanged `specId`.

### Two-directory proof (git worktree)

Detached worktree at a different absolute path, same commit, `pnpm install && pnpm build`, `node eval/phase5/run.mjs` in both roots. Worktree removed after.

| Root | Absolute path |
|---|---|
| Primary | `/Users/shrinivas.shah/Wcag bot/.worktrees/bug2-specid` |
| Proof worktree | `/Users/shrinivas.shah/Wcag bot/.worktrees/bug2-specid-proof-wt2` |

**Result:** all ten `specId` values byte-identical across roots.

```
DMSMVR-4569: 8da0214dba0fdcc2bd78f2d397757b9d
DMSMVR-4913: fb3c1e3ebcbcb354b75661b7a60b1403
DMSMVR-4209: d5c85cea2269789c86581765a9169529
DMSMVR-4196: 68fd5125afffa3101c892818e2eeed6d
DMSMVR-4195: fa809ade8dc0f490924b6ebb0b717bd8
DMSMVR-5055: 0cc6aeb637cf8f3aaa93ec057e8b82ff
DMSMVR-5110: 3c462ad74fe1f922b3a90cd31c9e193d
DMSMVR-5192: 40a34ec384700aae51bb2871d6220911
DMSMVR-5071: 7ef7bcef66731b22feeb35417a71df3f
DMSMVR-4584: 302d32f007d7d2167fac48bff517eab6
```

### Gate exit codes (fix round 2)

| Gate | Exit | Counts / notes |
|---|---|---|
| `pnpm build` | 0 | clean |
| `pnpm typecheck` | 0 | clean |
| `pnpm test` | 0 | all packages green (assertion-spec 47 tests, +3; runner 109 tests, +2) |
| `node eval/phase5/run.mjs` | 0 | **7 PR-READY / 3 escalated / 0 false PASSes** (unchanged); tree clean after |
| `node eval/phase2/run.mjs` | 0 | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** (unchanged) |
| `node packages/a11y-verify/scripts/calibrate-full.mjs` ×2 | 0 | byte-identical across runs and vs committed artifact; hash `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` unchanged; **0/106 false-PASS** |

### Commits on `fix/phase5-specid-path` (fix round 2)

- `0d05172` — enforce harnessPath XOR harnessUrl at the assertion-spec boundary
- `fc4a045` — keep patched harness URLs runner-internal and always compile with repoRoot
- `a010528` — document that MCP and CLI surfaces remain URL-only for substrates
