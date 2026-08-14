# SESSION-REPORT: framework parsers

Branch: `work/framework-parsers` · worktree: `.worktrees/parsers`

## What changed

The re-parse guard maps extensions to a **parser registry** (`SourceParser` / `parserForPath`). `dispositionForPath` is: parser exists → `parse`; `.html`/`.htm` → `skip`; else → `refuse`. Every parser is synchronous (`buildPatch` stays sync).

No Vue/Svelte/Astro **transforms** were added. Verification only.

## Disposition table (as built)

| Extension | Disposition | Parser id |
|---|---|---|
| `.ts` `.tsx` `.js` `.jsx` `.mjs` `.cjs` | `parse` | `typescript` |
| `.vue` | `parse` | `vue-sfc` (SFC + embedded script re-parse) |
| `.svelte` | `parse` | `svelte` |
| `.scss` | `parse` | `postcss-scss` |
| `.css` | `parse` | `postcss` |
| `.html` `.htm` | `skip` | (ACT corpus; parse5 is a separate ticket) |
| `.astro` | `refuse` | (see Astro decision) |
| `.less` `.erb` `.py` `.txt` · no extension | `refuse` | fail-closed default |

## Pinned versions (exact, no `^`/`~`)

| Package | Version |
|---|---|
| `@vue/compiler-sfc` | `3.5.41` |
| `svelte` | `5.56.9` |
| `postcss` | `8.5.26` |
| `postcss-scss` | `4.0.9` |

Pin test: `packages/codemod/test/framework-parsers.test.ts` reads `package.json` and fails if any of these carries a range specifier.

`@astrojs/compiler` was installed temporarily to probe sync behaviour, then **removed** (not a dependency) because `.astro` stays `refuse`.

## Astro decision (evidence)

Throwaway probe against `@astrojs/compiler@4.0.0`:

- `@astrojs/compiler/sync` **exists** and `parse()` is genuinely synchronous (no `initialize()`, ~54ms cold parse, returns `{ ast, diagnostics }`).
- `parse()` returned **empty `diagnostics`** for every broken fixture tried: unclosed tags, broken frontmatter (`const x = ;`), truncation-class markup (`onClick={() =>`), and junk (`{{{`).
- Frontmatter is stored as **raw text** (`type: 'frontmatter', value: '…'`), same trap class as Vue `<script>` bodies.
- Truncated expression attributes were accepted and stored as attribute `value` strings without JS validation.

Wiring that as `parse` would be a fake always-ok check (the fail-open class this guard exists to kill). **`.astro` stays `refuse`**, with a comment in `parse-guard.ts` naming the reason. Not "no sync entry point", but "sync entry does not verify".

## `.css` decision (evidence)

Implemented `.css` → `parse` via `postcss.parse`. Then ran:

```text
node eval/phase4/verify-transforms.mjs
→ 38/38 decidable ACT failures handled correctly (of 48 total)
→ exit 0
```

`restore-focus-indicator` still FIXED `a4cd21db6368`. **Kept `.css` as `parse`.** No revert.

## Vue: two parses (required)

Confirmed: `@vue/compiler-sfc` `parse()` reports zero SFC errors when `<template>` is fine and `<script setup lang="ts">` holds a truncated expression; `descriptor.scriptSetup.content` is still present as raw text. The guard re-parses `script` / `scriptSetup` with the existing TypeScript path (`lang` ts/tsx → TS/TSX, else JS) and offsets diagnostics by `block.loc.start.line`. Test asserts `Card.vue:6:` exactly for the truncated body line.

## Svelte: script-block behaviour

Checked with `svelte/compiler` `parse(src, { modern: true })` on 5.56.9:

- Broken `<script>` throws `CompileError` (`js_parse_error`).
- Truncated markup expression `on:click={() =>` throws.
- `lang="ts"` type/syntax errors throw with `start.line` / `start.column`.
- Script is not left as unverified raw text the way Vue SFC scripts are.

**No second TS pass required for Svelte.** Documented in the `svelte` parser comment in `parse-guard.ts`.

## Test count

| | Count |
|---|---|
| Before (task baseline) | **1436** |
| After | **1452** (+16 in `framework-parsers.test.ts`; `jsx-reparse` updated in place) |

`pnpm test` exit **0**.

## Gates

| Command | Result | Exit |
|---|---|---|
| `pnpm install` | deps resolved; parsers pinned | 0 |
| `pnpm build` | all packages | 0 |
| `pnpm typecheck` | all packages | 0 |
| `pnpm test` | 1452 passed | 0 |
| `node eval/phase4/verify-transforms.mjs` | **38/38** decidable | 0 |
| `node eval/phase2/run.mjs` | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** | 0 |

## Gaps / honesty

- Did not re-run full calibration (`calibrate-full.mjs`) or phase5; not required by this task’s gate list.
- Astro could in principle get a Vue-style two-parse (frontmatter + expression attributes via TS). Not built here: the host `parse()` still would not catch HTML structure errors, and the task’s bar for a fake parse is refuse. A future ticket can own a verifying Astro path.
- `.html`/`.htm` remain skipped on purpose (unchanged).
- `.less` out of scope (refuse).
