# Reader calibration: axe `bgOverlap` for outlined inputs

## Scope

This is an isolated Chromium calibration for the persistent MOS-1910 Email
`color-contrast` uncertainty. It does not change Mosaic, run the campaign host
oracle, claim WCAG conformance, or observe a screen reader.

The older two-arm campaign packet records the same axe-core 4.12.1 incomplete
in baseline and candidate:

- [raw detail](../2026-09-10-codex-calibration/MOS-1910/host-oracle-after-e10c23e4/oracle-03-axe-detail.json)
- [normalized summary](../2026-09-10-codex-calibration/MOS-1910/host-oracle-after-e10c23e4/oracle-03-email-contrast-summary.json)

The new probe compares the actually installed `axe-core@4.12.1` with direct
installed `axe-core@4.13.0`. The latter is an isolated comparison engine only;
it does not establish which engine G1/G5 currently injects.

- [probe source](reader-axe-4.12.1-bg-overlap-probe.mjs)
- [static control result](reader-axe-4.12.1-bg-overlap-probe-result.json)
- [Mosaic stack probe source](reader-mosaic-axe-stack-probe.mjs)
- [Mosaic stack result](reader-mosaic-axe-stack-probe-result.json)

Both probes use only local Chromium. The static probe briefly owns
`127.0.0.1:10022`; the Mosaic probe attaches to the separately started local
Storybook on that port.

## Installed source interpretation

The effective historical engine is
`node_modules/.pnpm/axe-core@4.12.1/node_modules/axe-core/axe.js`.
`getTextElementStack` is at line 17444, `_getBackgroundStack` at 24423, and
`colorContrastEvaluate` at 26791. When the first text-stack node is not the
analysed input, `_getBackgroundStack` records `bgOverlap` and returns no
background. The evaluator's displayed zero is therefore a null-to-number
coercion, not a measured 0:1 ratio. The equivalent functions are still present
in the local 4.13.0 source at lines 17833, 24815, and 27188.

## Observations

The upstream nested transform/opacity controls provide valid engine controls:

| Control | axe 4.12.1 | axe 4.13.0 |
| --- | --- | --- |
| Nested opaque low contrast | `bgOverlap` incomplete | violation |
| Nested opaque high contrast | `bgOverlap` incomplete | pass |

For those controls, 4.12.1's text stack begins at an ancestor `div`, while the
browser's stack begins at the `span`; 4.13.0 starts at the `span`. Results
match in the top document and a same-origin iframe.

Mosaic is a distinct case. In the focused invalid Email state, both engines
return `bgOverlap`; each axe text stack begins
`fieldset.MuiOutlinedInput-notchedOutline`, and the native center-point stack
begins `#email-input`. Thus the 4.13 nested-stack correction alone does not
resolve this input structure.

The outlined-input controls establish the false-green boundary. Under both
engines, a transparent fieldset over a white high-contrast input and the same
structure with a deliberately low-contrast input both return `bgOverlap`
incomplete. A painted fieldset interior, a partial `::after` overlay, a
`::before` band crossing the text area, and an input gradient also remain
non-PASS. The painted overlays use `pointer-events:none`: that suppresses
pointer targeting, not visual paint.

## Repair-calibration contract

No exception that merely ignores an outlined `fieldset`, trusts a single
`elementsFromPoint` result, or treats `pointer-events:none` as non-paint is
supported. It would turn the deliberately low-contrast outlined control into a
false PASS and could hide a painted pseudo-element, legend, border crossing
the text, or gradient.

A future fallback may be considered only if it has all of the following:

1. Exact injected engine identity and bytes are recorded in the verifier result
   and verifier fingerprint.
2. It independently calculates the foreground/background contrast for the
   nominated text input; `bgOverlap`'s displayed zero cannot supply that value.
3. It checks paint across the text rectangles, rather than only at the input
   center, and rejects pseudo-content, gradients, painted fieldset interiors,
   legend/text overlap, and border paint crossing text.
4. It retains a real low-contrast outlined input as a violation control and
   treats unresolved paint as incomplete.

Current evidence supports neither an automatic PASS nor a waiver for the
Mosaic Email incomplete. It establishes a reproducible engine distinction and
a bounded no-bypass rule for a proposed repair.

## Rejected shortcut and bounded diagnostic alternative

Removing a nominated overlay and rerunning axe cannot itself turn an original
incomplete into PASS. It is a DOM mutation, and Mosaic's outlined fieldset
visibly paints its border: a full-raster comparison would correctly differ.
Cropping to the input centre or an estimated glyph area would hide that fact
and is not a safe substitute.

A separate, explicitly mutating diagnostic could establish only a
*same-raster observation for one captured Chromium state*. It would require
decoded-pixel, whole-viewport equality for repeated original captures, the
temporarily modified capture, and the restored capture; no tolerance, masking,
or PNG-byte comparison. It must also record viewport/DPR, scroll, focus,
selection, input value, computed style, geometry, loaded fonts, and animation
state. Any mismatch, restoration failure, caret/animation instability, or app
side effect remains inconclusive. The original axe incomplete and the
secondary raw axe result both remain evidence.

This alternative must be calibrated with a non-paint transparent overlay plus
both high- and low-contrast controls: equality cannot convert the low-contrast
secondary violation into PASS. Painted solid, partial pseudo-element,
cross-text border, and gradient controls must differ or otherwise remain
non-PASS. It says nothing about other states, forced colours, zoom, or native
assistive technology.

Moving a following overlay sibling before the input instead of removing it has
the same limits and adds a DOM-order risk. A `fieldset` with a `legend` is not
decorative by tag name. A candidate must move the same node in the same parent,
then prove that accessibility-tree output and relevant focusability are exact
before, during, and after the diagnostic as well as proving stable full-raster
captures. Sibling selectors and mutation observers can make a visually equal
move semantically different.

An 8-bit screenshot is not a generic contrast proof: colour space and
quantisation can conceal sub-8-bit compositing changes. A reorder diagnostic
must reject alpha/translucency, gradients/images, filters, backdrop filters,
blend modes, and pseudo-content. It remains evidence about the captured
browser state only; no unverified “high-margin” threshold or raster comparison
can promote an original axe incomplete to PASS without an independently
defensible lower bound on unobserved paint.
