# Virtual control results

Run: `node docs/history/evidence/2026-09-10-codex-calibration/run-virtual-controls.mjs`.
Raw output: `virtual-controls-observation.json`.

Runtime: macOS 26.6.2; headless Chromium 151.0.7922.34; `en-US`. This is Chromium CDP AX tree,
native keyboard delivery, and axe. It is not Safari/WebKit, VoiceOver, or a QE result.

| Control | Expected | Observed |
|---|---|---|
| Label, good | named Add item; no `button-name` | AX button named `Add item`; no violation |
| Label, bad | `button-name` violation | `button-name` violation |
| Disclosure, good | `false → true`; controlled panel visible | `false → true`; panel `hidden=false` |
| Disclosure, bad | `false → true`; panel stays hidden | `false → true`; panel `hidden=true` |
| Contrast, good | no `color-contrast` | no violation |
| Contrast, bad | `color-contrast` violation | `color-contrast` violation |
| Gradient | `color-contrast` incomplete | no violation; `color-contrast` incomplete |
| Same target | repaired name must not conceal new low contrast | baseline `button-name`; candidate `color-contrast` |
| Keyboard order, good | `first → second → third` | `first → second → third` |
| Keyboard order, bad | `second → first → third` | `first → third → body` |

The raw keyboard negative control is therefore not a usable browser calibration. Its expectation
was left unchanged and the claim was stopped in CI-001. The separate virtual verifier regression
suite passed 77 assertions: behavior, disclosure correlation, contrast/simulator, and M0 regression
accounting. That suite gives virtual gate coverage only; it does not repair the raw browser-order
calibration gap.

ACT calibration numbers are intentionally absent from this record. They are rules-plane
instrument-regression figures and must not be substituted for these controls or a reader observation.
