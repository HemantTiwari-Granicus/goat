# SESSION-REPORT — Ticket B (E2E generators, links 4 and 8)

**Branch:** `work/B-generators`  
**Date:** 2026-08-14

## What was built

Two generators under `eval/e2e/` (exclusive ownership of this directory):

| Script | Role |
|--------|------|
| `eval/e2e/make-run-input.mjs` | Assembles a complete `RunTicketInput` from jira-pull fragment, classification, selectors, substrate flags, scope, and fix hints. |
| `eval/e2e/make-pr-envelope.mjs` | Assembles the `wcag-prepare-pr --outcome` envelope from `wcag run --json` output and the jira-pull fragment. |
| `eval/e2e/_lib.mjs` | Shared arg parsing, JSON I/O, refusal helper (no defaults). |
| `eval/e2e/test/generators.test.ts` | Six tests: consumer acceptance, refusal paths, space-in-path round-trip. |
| `eval/e2e/package.json` | Workspace package `@wcag-bot/eval-e2e` wired into `pnpm test`. |

`eval/demo/make-run-input.mjs` and `eval/phase5/live-ticket.mjs` were read but not modified. No `packages/**` changes.

## Gate output (exact)

```
pnpm build     — exit 0 (all workspace packages built)
pnpm typecheck — exit 0
pnpm test      — exit 0
  eval/e2e: 6 passed (6)
  full suite: all packages green (no pre-existing test regressions)
```

## Required inputs and why

Derived from `RunTicketInput` (`packages/runner/src/types.ts`), `SubstrateSchema` / `ScopeSchema` (`packages/assertion-spec/src/schema.ts`), and `cmdRun` (`packages/cli/src/commands.ts`).

### `make-run-input.mjs`

| Flag | Required when | Maps to |
|------|----------------|---------|
| `--ticket <file>` | always | `ticket` (from jira-pull `{ticket, rawRef}` fragment) |
| `--classification <file>` | always | `classification` — accepts `{key, params}` or classify envelope with `.prediction` |
| `--selectors <json\|file>` | always | `selectors` — must be a non-empty object (refuses `{}`) |
| `--kind page\|component` | always | substrate discriminant |
| `--url <url>` | `kind=page` | `substrate.url` |
| `--harness-url <url>` | `kind=component` | `substrate.harnessUrl` |
| `--component <name>` | `kind=component` | `substrate.component` (required by `SubstrateSchema`, not named in ticket brief) |
| `--fixture <name>` | `kind=component` | `substrate.fixture` (same) |
| `--intended-scope <selector\|null>` | always | `intendedScope` — literal `null` string → JSON `null` |
| `--repo-root <dir>` | always | `fixHint.repoRoot` — must be absolute filesystem path |
| `--scope <file>` | always | `scope` (`ScopeSchema` fields) |

Optional (omitted when not passed):

| Flag | Maps to |
|------|---------|
| `--target-selector` | `targetSelector` |
| `--codemod` | `fixHint.codemod` |
| `--fix-files <a,b,c>` | `fixHint.files` |
| `--fix-param k=v` (repeatable) | `fixHint.params` |
| `--out <file>` | write instead of stdout |

Not exposed (optional on `RunTicketInput`, no safe default): `componentPath`, substrate `setup` steps.

### `make-pr-envelope.mjs`

| Flag | Required when | Maps to |
|------|----------------|---------|
| `--result <file>` | always | `outcome` from `wcag run --json` (`RunResult.outcome`) |
| `--ticket <file>` | always | `ticket.key` / `title` / `url` from jira-pull fragment |
| `--wcag-sc <id>` | optional | `ticket.wcagSc` (overrides fragment when passed) |
| `--base-ref <ref>` | optional | `baseRef` |
| `--out <file>` | optional | write instead of stdout |

## Validation strategy (not vacuous JSON checks)

- **Link 4:** Tests parse output through `SubstrateSchema` + `ScopeSchema`, structural `RunTicketInput` checks (ticket fields, `intendedScope` presence, non-empty `selectors`, classification shape).
- **Link 8:** Generated envelope is passed to `runCli` from `@wcag-bot/scm-adapter`, which calls `readOutcomeFile` internally. A non-PR-READY outcome yields exit **1** (accepted envelope), not exit **2** (shape rejection).
- **Refusal:** Missing `--scope` / `--ticket` tests assert non-zero exit and stderr names the flag.
- **Space trap:** Harness URL built with `pathToFileURL`; test asserts `fileURLToPath(harnessUrl)` equals the original spaced path.

## Admitted gaps / could not verify

1. **No end-to-end `wcag run --input` execution** in these tests — validating through schemas + `cmdRun`'s documented preconditions, not a full twelve-step pipeline run (would need fixer module, browser, staged repo).
2. **`--component` and `--fixture` are required CLI flags** for `kind=component` because `SubstrateSchema` requires them; the ticket brief listed only `--url` / `--harness-url` for substrate. Documented here rather than invented.
3. **`--intended-scope` is required** because `RunTicketInput.intendedScope` is required (`string | null`, no default) and the brief did not list a flag name; added explicitly.
4. **`readOutcomeFile` is not exported** — envelope acceptance is verified indirectly through `runCli`, which is the production consumer path.
5. **Page substrate path** not exercised in tests (component path used, matching phase5 fixtures); page branch is implemented and schema-validated if used.
6. **`substratePath` in `fixHint`** (seen in demo example) is not generated — no flag was specified and it is not part of `RunTicketInput`; codemod fixers may need it from `--fix-files` instead.

## Fix round — six adversarial defects (2026-08-14)

Applied the governing rule: **explicit empty = exit 2; absent required = exit 2; nothing inferred from cwd/repo state.**

| Defect | Fix |
|--------|-----|
| 1 — `--repo-root` resolved before absolute check | `isAbsolute(raw)` on the flag value before `resolve()` |
| 2 — `--base-ref=` silently dropped | `flags['base-ref'] !== undefined` guard; same pattern for `--codemod`, `--fix-files`, `--target-selector`, `--out` in both generators |
| 3 — relative `file:` URLs accepted | `requireAbsoluteUrl()`: `file:///` prefix required on input, plus pathname + round-trip checks |
| 4 — `params` values not validated as strings | `Record<string, string>` enforced; offending key named in refusal |
| 5 — `params ?? {}` invented absent field | `'params' in classification` required; caller must write `{}` explicitly |
| 6 — vacuous PR-envelope test | PR-READY envelope exercised through `runCli` exit 0; separate case distinguishes well-formed escalation (exit 1 / `OUTCOME_NOT_READY`) from malformed `{ kind: 'PR-READY' }` stub (exit 2) |

### Gate output after fix round (exact)

```
pnpm build     — exit 0
pnpm typecheck — exit 0 (all 19 workspace packages including eval/e2e)
pnpm test      — exit 0
  eval/e2e: 12 passed (12)
  full suite: 1647 tests across 13 packages, all green
```

### Could not verify

1. **End-to-end `wcag run --input`** still not executed — generators validated through schemas + `runCli`, not a twelve-step pipeline run.
2. **`readOutcomeFile` still not exported** — PR-READY path verified via `runCli` happy path (branches, commits, writes artifact); malformed stub rejected at `preparePullRequest` wrapping (exit 2), not by calling `readOutcomeFile` directly.
3. **Windows `file:///` edge cases** — file URL validation tested on macOS only; `file:///C:/…` shape assumed correct per Node conventions but not measured on Windows CI.

## Intentional refusals (no fake passes)

- No default `repoRoot`, `baseRef`, selectors, scope, or substrate URLs.
- Empty `selectors: {}` refused.
- Relative `--repo-root` refused.
- Substrate URLs must be absolute `http(s)://` or `file://` (not filesystem paths passed where a URL is expected).
- Classification params never converted to selectors.
