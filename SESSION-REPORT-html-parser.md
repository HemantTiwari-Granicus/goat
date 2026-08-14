# SESSION-REPORT: HTML parser (`.html` / `.htm`)

Branch: `work/html-parser` · worktree: `.worktrees/html-parser`

## What changed

The re-parse guard no longer skips `.html`/`.htm`. Both map to `parse5-html`, which
runs `parse5.parse` with `onParseError` and refuses only on a measured **fatal**
code set. Everything else the tokenizer reports is tolerated.

No Angular/ERB/Handlebars-specific handling. Those are `.html` files; ordinary
HTML parsing covers them. `.astro` stays `refuse`.

## Disposition table (as built)

| Extension | Disposition | Parser id |
|---|---|---|
| `.ts` `.tsx` `.js` `.jsx` `.mjs` `.cjs` | `parse` | `typescript` |
| `.vue` | `parse` | `vue-sfc` |
| `.svelte` | `parse` | `svelte` |
| `.scss` | `parse` | `postcss-scss` |
| `.css` | `parse` | `postcss` |
| `.html` `.htm` | `parse` | `parse5-html` (fatal-code policy) |
| `.astro` | `refuse` | (sync compiler does not verify) |
| `.less` `.erb` `.py` `.txt` · no extension | `refuse` | fail-closed default |

No `skip` extensions remain.

## Pinned version

| Package | Version |
|---|---|
| `parse5` | `8.0.1` |

Exact pin (no `^`/`~`). Extended in `framework-parsers.test.ts` alongside the
other parser pins. Error codes read from
`parse5/dist/common/error-codes.d.ts` in that installed version (`ERR` enum /
`ErrorCodes` export).

## Step 2: ACT corpus error codes (1,134 fixtures)

Probe: `parse5.parse(html, { sourceCodeLocationInfo: true, onParseError })` over
every `packages/act-corpus/data/cases/*.html`.

| Result | Count |
|---|---|
| Files | 1134 |
| Clean (zero parse errors) | 1106 |
| With at least one parse error | 28 |

| Code | Occurrences | Files |
|---|---|---|
| `missing-doctype` | 21 | 21 |
| `duplicate-attribute` | 4 | 3 |
| `non-void-html-element-start-tag-with-trailing-solidus` | 3 | 3 |
| `non-conforming-doctype` | 1 | 1 |
| `unexpected-question-mark-instead-of-tag-name` | 1 | 1 |
| `eof-in-element-that-can-contain-only-text` | 1 | 1 |

Exported as `TOLERATED_HTML_PARSE_CODES`. Each is named in
`html-parser.test.ts` with a fixture that still emits that code under parse5@8.0.1.

## Step 3: corruption error codes (tag-truncation class)

Synthetic truncations (the class this guard exists for):

| Kind | Codes produced |
|---|---|
| JSX-style cut at `>` inside `onclick="() => …"` | `eof-in-tag` |
| Truncate open tag at `>` inside attr value (`alt="hello >`) | `eof-in-tag` |
| Drop closing quote mid-URL | `eof-in-tag` |
| EOF mid-tag (`aria-label="Save` unfinished) | `eof-in-tag` |
| EOF mid-tag-name (`<butt`) | `eof-in-tag` |
| Truncate self-closing input mid-attr | `eof-in-tag` |
| Cut at `>` inside `onclick="if(a>b)…"` | `eof-in-tag`, `missing-doctype` |

Plus 1,137 corpus-derived truncations (cut mid-attribute / EOF-in-open-tag /
truncate-at-gt-in-attr-value on the first 200 fixtures × up to 3 tags). Aggregated
corruption codes:

| Code | Count | Files/samples |
|---|---|---|
| `eof-in-tag` | 673 | 673 |
| `unexpected-solidus-in-tag` | 529 | 179 |
| `unexpected-character-in-attribute-name` | 487 | 457 |
| `missing-whitespace-between-attributes` | 314 | 314 |
| `non-void-html-element-start-tag-with-trailing-solidus` | 92 | 86 |
| `end-tag-without-matching-open-element` | 30 | 30 |
| `duplicate-attribute` | 26 | 21 |
| `eof-in-element-that-can-contain-only-text` | 16 | 16 |
| `missing-doctype` | 13 | 13 |
| `unexpected-character-in-unquoted-attribute-value` | 4 | 4 |
| `non-conforming-doctype` | 3 | 3 |

## Step 4: derived fatal set

Policy: codes in (3) and **not** in (2).

| Fatal (corruption only) | In both (cannot be fatal) | Corpus only (tolerated) |
|---|---|---|
| `eof-in-tag` | `duplicate-attribute` | `unexpected-question-mark-instead-of-tag-name` |
| `unexpected-solidus-in-tag` | `eof-in-element-that-can-contain-only-text` | |
| `unexpected-character-in-attribute-name` | `missing-doctype` | |
| `missing-whitespace-between-attributes` | `non-conforming-doctype` | |
| `unexpected-character-in-unquoted-attribute-value` | `non-void-html-element-start-tag-with-trailing-solidus` | |
| `end-tag-without-matching-open-element` | | |

Exported as `FATAL_HTML_PARSE_CODES`.

**Separation holds.** Simulating the fatal policy over all 1,134 corpus files:
**0 refused**. All 7 synthetic truncation fixtures refuse (every one via
`eof-in-tag`).

Codes that appear in both cannot be fatal. Cost: a transform that only introduces
`duplicate-attribute` or a trailing solidus on a non-void element would still pass
the guard. That is acceptable: those are not the tag-truncation class, and marking
them fatal would fail the corpus / real-web tolerance bar.

Legitimate messy HTML checked separately (must not refuse):

| Fixture | Codes | Refused? |
|---|---|---|
| Implicit `<tbody>` | (none) | no |
| Unclosed `<li>` | (none) | no |
| Unclosed `<p>` | (none) | no |
| Void elements + boolean attrs + script/style | (none) | no |
| CRLF line endings | (none) | no |

## Round-trip verdict

Parse → `serialize` → re-parse → compare structural tree fingerprints
(tag names + attribute names + child structure; text ignored).

| Set | Same tree | Changed tree |
|---|---|---|
| ACT corpus (1134) | 1134 | **0** |
| Synthetic truncations (7) | 7 | **0** |

Truncated tags survive as mangled-but-stable trees. Round-trip adds **nothing**
over the code policy for this corruption class. **Not wired into the guard.**

## Final disposition

`.html` / `.htm` → **`parse`** via `parse5-html` with the fatal-code policy above.

Wiring a rubber-stamp `parse()` that always returns ok was rejected (Astro
precedent). Leaving `skip` was unnecessary: the sets separate and phase4 stays
38/38.

## Test count

| | Count |
|---|---|
| Before (this task's baseline) | **1485** |
| After | **1503** (+18; mostly `html-parser.test.ts`, disposition table + pin updates) |

`pnpm test` exit **0**.

## Gates

| Command | Result | Exit |
|---|---|---|
| `pnpm install` | parse5@8.0.1 resolved | 0 |
| `pnpm build` | all packages | 0 |
| `pnpm typecheck` | all packages | 0 |
| `pnpm test` | 1503 passed | 0 |
| `node eval/phase4/verify-transforms.mjs` | **38/38** decidable | 0 |
| `node eval/phase2/run.mjs` | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** | 0 |

## Gaps / honesty

- `missing-whitespace-between-attributes` is fatal. `<div class="a"id="b">`
  (no space between attributes) will refuse. The corpus never produces it; the
  truncation-derived samples do. Tightening further would need a new measurement.
- `end-tag-without-matching-open-element` is in the fatal set from corpus-derived
  truncations, but a lone extra `</div>` under `<body>` produced **no** parse
  error in a spot check (tree construction recovers silently). Detection of
  stray end tags is therefore incomplete; the truncation class is still caught
  via `eof-in-tag`.
- Did not re-run full calibration or phase5; not on this task's gate list.
