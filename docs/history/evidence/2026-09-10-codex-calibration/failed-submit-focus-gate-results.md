# Failed-submit focus gate controls — MOS-1910

This record covers the new browser behavior gate only. It does not report a
screen-reader observation or establish the complete WCAG 3.3.1 criterion.

## Contract exercised

`pattern:failed-submit-focuses-first-error` compiles to G6 scenario
`failed-submit-focuses-first-error` with four required selectors:

- `form`: one native form;
- `submit`: one associated submit control, focused before keyboard Enter;
- `errorTarget`: the exact expected first invalid field;
- `orderedFields`: the ticket-frozen field sequence used to determine first
  visible eligible invalid field.

The gate requires all matches in one open root, rejects duplicate/cross-root
relationships and stale focus on the target, then presses Enter. A one-shot
listener must observe a trusted click on the exact nominated control. This fits
the real MOS-1910 Save button, which is `type="button"` and calls validation from
`onClick`. The gate polls for `aria-invalid="true"` and exact
`document.activeElement` equality, with a second 125 ms stability sample. It
fails if no visible eligible invalid field appears, the target is
later/hidden/disabled, or focus ends elsewhere. An omitted eligible invalid
descendant *before* the nominated target makes first-field ordering
insufficient and returns INCONCLUSIVE. A
later omitted composite wrapper does not refute an earlier target being first.

## Positive and negative controls

Fixture: `packages/a11y-verify/test/fixtures/failed-submit-focus.html`.

| Control | Observed verdict |
| --- | --- |
| Errors exposed and first field focused in `requestAnimationFrame` | PASS |
| Errors exposed, focus remains Save | FAIL |
| Focus moves to later invalid field | FAIL |
| Focus lands on wrapper | FAIL |
| Delayed validation + requestAnimationFrame focus | PASS |
| Focus reaches target briefly then returns to Save | FAIL |
| Submit exposes no errors | FAIL |
| Duplicate `errorTarget` selector | INCONCLUSIVE |
| Hidden nominated target | FAIL |
| Target focused before submit setup | INCONCLUSIVE |
| `orderedFields` narrowed to the later invalid target | Historical FAIL; current result INCONCLUSIVE (FG-005) |
| Invalid composite wrapper omitted from `orderedFields` after the focused target | PASS (FG-004) |
| Stale invalid state + unrelated Enter focus movement, no Save activation | FAIL |
| Preexisting invalid state + trusted exact Save activation | PASS, preexisting state labelled |
| Filled Required valid, Email invalid, setup returns focus to Save | PASS |

Replay:

```sh
pnpm --filter @wcag-bot/a11y-verify exec vitest run \
  test/failed-submit-focus.test.ts test/adversarial-round9.test.ts test/standard-gates.test.ts
```

Historical observation after the first adversarial correction: 3 files, 50
tests passed. At that point the omitted-earlier control was reported as FAIL;
that observation is retained as the FG-005 reproduction, not relabelled.

Current focused observation after FG-004 and FG-005: 15/15
`failed-submit-focus` controls passed, with omitted-earlier typed
INCONCLUSIVE, omitted-later-wrapper PASS, and exact wrong focus FAIL. The
failed-submit controls use the compiled Gate 0 pattern and
`createStandardGates`, not a hand-selected behavior gate array.

## Limits

`aria-invalid` is deliberate: native constraint validity can be false before
the user submits. A trusted exact-control activation establishes the action;
preexisting `aria-invalid` is labelled and is not described as newly exposed.
The gate does not establish visible error text, error descriptions, summaries,
live-region delivery, subject/name binding, assistive-technology speech, or
the broader WCAG 3.3.1/SCR32 outcome. Real VoiceOver observation remains
deferred by the user on this host.
