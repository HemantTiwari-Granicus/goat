# MOS-1910 axe-core 4.12.1 `bgOverlap` interpretation

## Scope and source

This note interprets only the installed axe-core version used by the third
two-arm packet: `axe-core@4.12.1`, at
`node_modules/.pnpm/axe-core@4.12.1/node_modules/axe-core/axe.js`.

- `_getBackgroundStack` (line 24423) sets `bgOverlap` and returns no background
  color when a text-element stack's first node is not the target.
- `colorContrastEvaluate` (line 26791) calls that background computation,
  then emits incomplete data and its collected background `relatedNodes`.
- The rule messages (line 30926) define `bgOverlap` as an undetermined
  background due to overlap.

## Raw observation

The two arms in [the detailed packet](host-oracle-after-e10c23e4/oracle-03-axe-detail.json)
and [the slim summary](host-oracle-after-e10c23e4/oracle-03-email-contrast-summary.json)
have the same identifiable Email input and the same `color-contrast` incomplete
check:

```json
{
  "messageKey": "bgOverlap",
  "contrastRatio": 0,
  "fontSize": "12.0pt (16px)",
  "fontWeight": "normal",
  "expectedContrastRatio": "4.5:1",
  "relatedNodes": []
}
```

The packet also records equal input/label geometry and styles, loaded fonts,
zero scroll, Save as the active element, no active animations, and byte-identical
normalized scans. It observes the input as topmost at its center point, but that
does not contradict axe's `bgOverlap`: axe evaluated its text-element stack,
not the single center-point stack captured by the packet.

The empty `relatedNodes` list does not identify a culprit. On this axe path,
`_getBackgroundStack` can return before a background node is accumulated.

## Ratio limitation and verdict boundary

`contrastRatio: 0` is not a measured foreground/background ratio. `bgOverlap`
leaves the background null; `getContrast(null, foreground)` returns null; the
evaluator then computes `Math.floor(contrast * 100) / 100`, whose JavaScript
numeric coercion turns that null into zero for the emitted field. The missing
foreground/background colors and `bgOverlap` reason are the governing evidence.

The repeated result is persistent required-scope uncertainty in both arms. It
does not show a candidate-introduced contrast delta or a measured contrast
failure, and it still blocks overall readiness. This note establishes neither
general WCAG conformance nor native assistive-technology behavior.
