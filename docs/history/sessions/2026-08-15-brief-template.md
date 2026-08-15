# Session report — C5 brief template + boilerplate lint

## Deliverables

| File | Purpose |
|---|---|
| `scripts/brief/template.md` | Canonical brief template with `{{placeholders}}` for mechanical sections |
| `scripts/brief/render.mjs` | Renders a brief from a JS/JSON input object |
| `scripts/brief/boilerplate.mjs` | Exemplar corpus + `BOILERPLATE_JACCARD_THRESHOLD` |
| `scripts/brief/lint.mjs` | Core lint logic (sections, placeholders, boilerplate) |
| `scripts/check-brief.mjs` | CLI entry point |
| `eval/brief-lint/test/check-brief.test.mjs` | Vitest suite (12 tests) |
| `eval/brief-lint/calibrate.mjs` | Threshold measurement helper (not wired to CI) |

Tests live in **`eval/brief-lint/`** following the `eval/review-ledger` convention for non-package tooling.

## Gate output (verbatim)

```
$ node scripts/check-brief.mjs <four real briefs>
/private/tmp/.../C1-telemetry.md: ok
/private/tmp/.../C5-brief-template.md: ok
/private/tmp/.../C6-structured-outputs.md: ok
/private/tmp/.../R1-root-sweep.md: ok
exit=0

$ pnpm test
(all workspace packages + eval/brief-lint: 12 passed in check-brief.test.mjs)
exit=0

$ pnpm typecheck
(includes eval/brief-lint node --check on scripts/*.mjs)
exit=0
```

Full `pnpm test` wall-clock was ~260s on this machine (dominated by `eval/fix-agent`, unchanged).

## Similarity threshold

**Constant:** `BOILERPLATE_JACCARD_THRESHOLD = 0.55` in `scripts/brief/boilerplate.mjs`.

**Algorithm:** token-set Jaccard similarity after lowercasing, stripping markdown punctuation, and dropping single-character tokens. A bespoke section is boilerplate when its score against *any* exemplar in `BOILERPLATE_EXEMPLARS` is ≥ threshold.

**Measurement (2026-08-15):**

| Corpus | Max / min Jaccard vs exemplars |
|---|---|
| 4 hand-written session briefs (failure mode + what NOT to do) | **max 0.113** |
| Exact playbook boilerplate | 1.000 |
| One-word-changed boilerplate ("silently" → "quietly") | 0.920 |
| Bespoke short failure mode (unrelated sentence) | 0.037 |

Threshold **0.55** sits between the real-brief band (≤ 0.113) and the weakest caught variant (0.917), with margin. Re-run: `node eval/brief-lint/calibrate.mjs`.

## Boilerplate variants tried

| Variant | Jaccard | Caught? |
|---|---|---|
| failureMode exact exemplar | 1.000 | yes |
| failureMode one-word change | 0.920 | yes |
| whatNotToDo exact exemplar | 1.000 | yes |
| whatNotToDo one-word change | 0.917 | yes |
| failureMode reordered (same tokens) | 1.000 | yes |
| failureMode paraphrase-heavy | 0.125 | **no** |
| failureMode short generic | 0.118 | **no** |

**Score: 5 of 7 variants caught.** The two misses are deliberate limits: heavy paraphrase or a short generic sentence that shares almost no tokens with the playbook exemplars. The lint targets *template echo*, not all possible generic prose.

## C5 round-trip gap list

Rendered `scripts/brief/examples/c5-input.mjs` via `render.mjs` and diffed against the hand-written C5 brief. Semantic content matches; formatting diverges:

1. **Intro framing paragraph** under "What to build" ("A small, dependency-free Node package…") has no template slot — only numbered items are rendered.
2. **Nested structure in what-to-build item 3** — the original uses a sub-bullet list under one numbered item; the renderer flattens to a single numbered paragraph.
3. **List marker style** — template `formatList()` always emits `1.` `2.` …; originals use `-` bullets for "What NOT to do".
4. **Fenced code in gates** — passing gates as a string array produces a numbered list wrapping a code fence (`1. ``` … 5. ``` `) instead of a bare fenced block.
5. **Blank lines after section headings** — hand-written briefs insert a blank line after `## …`; the template does not.
6. **Hard-wrapped line lengths** in long paragraphs differ (renderer preserves input newlines; hand file was wrapped at ~80 cols).

**Driver implication:** a headless author can express all *required* content, but not presentation details (nested lists, bullet vs number, code-fence layout, framing prose). Those need either richer template slots or post-render formatting the lint does not enforce.

## What I could not verify

- **Long-term threshold stability** — only four real briefs and seven synthetic variants were measured. A fifth brief style could land between 0.11 and 0.55.
- **Paraphrased boilerplate** — variants that rewrite most words while keeping meaning slip through (see table). Catching them would need a different signal (e.g. embedding similarity), which this ticket forbids (no dependencies).
- **`pnpm test` on a cold CI agent** — ran locally after `pnpm build`; did not re-run on a clean machine in this session.
- **Round-trip lint of rendered C5** — the rendered file has formatting gaps but passes `check-brief.mjs` (bespoke failure mode and what-NOT-to-do are preserved).
