# SESSION-REPORT: JSX tag-truncation class + post-transform re-parse

Branch: `fix/jsx-reparse` (based on `main` @ `b1c6f0c`)

## Verdict

Insertion transforms that still used `/…[^>]*>/` now scan with the quote-/brace-/generic-aware `eachOpenTag` / `endOfTag` path. A mandatory TypeScript re-parse guard refuses any `.ts`/`.tsx`/`.js`/`.jsx` edit that does not parse, so emitting broken source is structurally impossible. ACT stayed **38/38**. Calibration hash is byte-identical.

## Baseline (before any change)

| Gate | Value |
|---|---|
| `pnpm -r build && typecheck && test` | green |
| ACT (`eval/phase4/verify-transforms.mjs`) | **38/38** |
| `calibration-full.json` sha256 | `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` |

## After

| Gate | Value |
|---|---|
| `pnpm -r build && typecheck && test` | green (codemod 211 tests, was 194) |
| ACT | **38/38** |
| calibration sha256 | `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` (unchanged) |

## Transform audit

| Transform | Kind | Verdict |
|---|---|---|
| `name-toolbar-actions` | INSERT (`setAttribute` / visually-hidden) | **was-broken / fixed**: `/<button\b[^>]*>/` → `eachOpenTag` |
| `name-card-icon-buttons` | INSERT | **was-broken / fixed**: card + button `[^>]*>` → `eachOpenTag` (also reads `className`) |
| `insert-skip-link` | INSERT | **was-broken / fixed**: nav/main capture used `[^>]*>`; now resolves anchors via `eachOpenTag` |
| `strip-generic-aria-label` | REMOVE | **was-broken matcher / fixed**: still a removal (historically safer), but shared the bad regex; now `eachOpenTag` |
| `hide-focusable-from-aria-hidden` | INSERT (`tabindex`) | **already-safe**: already on `eachOpenTag`; JSX fixture re-verified (arrow + self-closing sibling) |
| `set-html-lang` | INSERT (`lang`) | **already-safe**: `eachOpenTag` |
| `wire-existing-label` | INSERT (`aria-label`) | **already-safe**: `eachOpenTag` |
| `allow-viewport-zoom` | MODIFY meta content | **already-safe**: `eachOpenTag` |
| `strengthen-text-contrast` | MODIFY style text | **already-safe**: `eachOpenTag` |
| `strip-invalid-role` | REMOVE | **already-safe**: `eachOpenTag` |
| `strip-undefined-aria-attrs` | REMOVE | **already-safe**: `eachOpenTag` |
| `strip-aria-not-permitted` | REMOVE | **already-safe**: `eachOpenTag` |
| `drop-broken-headers-attr` | REMOVE | **already-safe**: `eachOpenTag` |
| `remove-meta-refresh` | REMOVE element | **already-safe**: `eachOpenTag` |
| `apply-roving-tabindex` | script inject | **already-safe**: no open-tag truncation path |
| `focus-region-on-open` | script inject | **already-safe**: no open-tag truncation path |
| `restore-focus-indicator` | CSS edit | **already-safe**: no markup tag scan |

Shared helpers also fixed (they fed the insertion path):

| Helper | Verdict |
|---|---|
| `html/tags.ts` `endOfTag` | Extended for template literals inside `{…}` and TSX type-argument angle depth (`<Foo<Bar> …>`) |
| `html/section.ts` | **was-broken / fixed**: open match no longer uses `[^>]*>` |
| `html/edit.ts` `elementExtent` | **was-broken / fixed**: nested opens use `endOfTag` |

No transform was left “could not make safe.” Where JSX is still too ambiguous to edit confidently, the re-parse guard **refuses** (`unparseable-output`) instead of emitting.

## Re-parse guard

**Design (this session):** after any successful transform (and again in `buildPatch`), every edited `.ts`/`.tsx`/`.js`/`.jsx`/`.mjs`/`.cjs` file is parsed with `typescript.createSourceFile`. Parse errors become refusal kind `unparseable-output`. `.html`/`.css` were skipped so the ACT corpus path is unchanged.

**Later:** `docs/history/sessions/2026-08-14-framework-parsers.md` extends the same guard with a parser registry (`.vue`/`.svelte`/`.scss`/`.css` parse; `.html`/`.htm` still skip).

**Where enforced (transform cannot opt out):**

1. `packages/codemod/src/transforms/index.ts`: every `TRANSFORMS` entry is wrapped with `guardTransformOutput`
2. `packages/codemod/src/patch.ts` `buildPatch`: second backstop before a patch is returned
3. Implementation: `packages/codemod/src/parse-guard.ts` (`checkScriptParses`, `refuseIfUnparseable`, `guardTransformOutput`)
4. New `RefusalKind`: `unparseable-output`

## Fixture list (`packages/codemod/test/jsx-reparse.test.ts`)

| Fixture | Proves |
|---|---|
| Arrow `onClick={() => go()}` | Full open tag kept; `aria-label` / `tabindex` inserted; output parses; no `onClick={() =…` corruption |
| Nested braces `() => { if (n > 0) … }` | `>` inside nested block does not end the tag |
| Template literal `` className={`ratio > 1`} `` | `>` inside `` `…` `` inside `{…}` does not end the tag |
| Generic `<Foo<Bar> …>` / `<StyledMain<Props> …>` | Type-argument `>` is not the tag end; skip-link can still attribute-edit |
| Multi-line tag with `{...props}` spread | Scanner spans lines; toolbar naming still applies |
| Self-closing `<span … />` then sibling `<button>` | Sibling not swallowed (removal-half regression) |
| Deliberate truncation → `buildPatch` | Corrupted `.tsx` → `unparseable-output`, no patch emitted |
| `.html` after-text | Guard does not re-parse HTML (ACT path stays open) |

## Commits on this branch

1. `f94a07c` Fix JSX tag truncation in insertion transforms
2. `2c601f7` Refuse unparseable JS/TSX transform output
3. (this report)

## Out of scope (honoured)

- Did not touch `packages/a11y-verify/`, `packages/runner/`, or `packages/mcp-server/`
- Did not edit `docs/learning.md` or weaken existing tests
- Did not regenerate `calibration-full.json`
- Did not push; did not touch `main`
