# Exact Mosaic review revision replay

The original base, reviewed revision, and manually corrected revision were replayed
against real Mosaic production components on 2026-09-21. All nine cells matched
their predetermined expectations. A subsequent **actual-component Chromium and
WebKit replay** also matched all 36 predetermined scenario outcomes. Native
VoiceOver remains unmeasured. These results prove the selected host/browser
assertions; they do not independently establish whole-ticket READY.

## Revisions and results

The original base for all three branches is
`d088069214f0b70e2fdd34b506132b81d180d401`.

| Ticket / PR | Original base | Reviewed revision | Corrected / valid control |
|---|---|---|---|
| MOS-1912 / #1000 | FAIL: 1 passed, 2 failed | PASS: 3 passed | PASS: 3 passed |
| MOS-1913 / #1001 | FAIL: 1 passed, 7 failed | FAIL: 4 passed, 4 failed | PASS: 8 passed |
| MOS-1929 / #1002 | FAIL: 0 passed, 5 failed | FAIL: 1 passed, 4 failed | PASS: 5 passed |

- #1000 reviewed/control: `bc3d05e9172593af69d651d4169741f37a3d033e`.
  There is no separate manual correction because the reviewed fix is valid.
  The duplicate control execution deliberately uses the same commit and recipe.
- #1001 reviewed: `d2d28e722ba4f2e9abfca01dc2e36b70b9d13224`;
  corrected: `8111a5eda20700472f2faa3c953088b53dfc4e84`.
- #1002 reviewed: `1e4af2287c0ee3946999029f203c94f25d0f3558`;
  corrected: `8fa0a3596f544aa596def8a20eb63cd755885458`.

The machine-readable [replay results](./replay/replay-results.json) contain every
assertion, exact revision, source Git tree, source fingerprint, complete frozen
test-archive identity, test-file hashes, lockfile hashes, runtime versions, and
start/finish times. Each row points to its raw verbose log and Vitest JSON report.

## What reproduced

#1000's base lacks the requested row `aria-selected` mapping. Its reviewed fix
passes selected, unselected, and selection-disabled cases. This control has no
invented requirement that VoiceOver announce row selection while its cursor is
on the checkbox, and it introduces no grid-display requirement.

#1001's reviewed revision fails the corrected focus/structure, collapsed-section,
and disclosure/id assertions. Enter/Space and repeated section changes are
included in the frozen tests. The corrected revision passes all eight assertions.
These are the upstream `Form.sectionNavFocus.test.tsx` and
`Form.sectionIdScoping.test.tsx` tests; host tests do not establish native reader
cursor or speech behavior.

#1002's reviewed revision **passes its generic Dialog close-and-focus test while
all three production callers fail their Escape cancellation checks**:
`Form`, `FormFieldAddress`, and `FormFieldMapCoordinates`. This is the exact
component-only confidence gap identified in the review. The additional generic
Dialog callback-shape assertion also fails because the reviewed version forwards
MUI event arguments and the corrected contract invokes a no-argument callback.
The Form test requires `handleDialogClose(false)`, the Address test checks that no
data-change callback fires and focus returns, and MapCoordinates checks dialog
closure and focus restoration. All five pass on the corrected commit.

The host replay uses the upstream correction tests unchanged. The separate
browser replay measures two open/Escape cycles for each actual production caller,
requiring unchanged data, unchanged navigation state and URL, and focus restored
to the invoker after both cancellations. Its stateful mounting adapters expose
destructive callback effects as observable state changes.

## Browser replay

The [browser results](./browser/browser-results.json) include 36 scenario records,
browser versions, source/recipe/build fingerprints, timestamps, detailed failures,
rendered HTML, and screenshots. All 36 matched expectations; none was inconclusive.
Expected failing cells remain failures in the raw reports.

| Scope, per browser engine | Base | Reviewed | Corrected / control |
|---|---|---|---|
| #1000 row selection, select and deselect | FAIL | PASS | PASS |
| #1001 collapsed section navigation and first-field progression | FAIL | FAIL | PASS |
| #1002 generic Dialog, repeated cancellation | FAIL | PASS | PASS |
| #1002 Form, repeated safe cancellation | FAIL | FAIL | PASS |
| #1002 Address, repeated safe cancellation | FAIL | FAIL | PASS |
| #1002 MapCoordinates, repeated safe cancellation | FAIL | FAIL | PASS |

Both Chromium and WebKit produced this entire matrix. Section navigation repeats
Enter/Space activation, requires an independent heading and `aria-expanded`, and
follows Tab through the disclosure control to the first field. The generic Dialog
control uses Mosaic's Button and the Playground's controlled `open`/`onClose`
pattern. The three production callers and other components are imported directly
from each unchanged historical checkout. The external
[mounting fixture](../../../../eval/mosaic/replay-review-browser.fixture.tsx)
contains no replacement cancellation or section-navigation implementation.

The [independent Dialog caller source review](./dialog-caller-source-review.json)
records all four direct caller paths, import/JSX lines, corrected source hashes,
and excluded implementation/reexport references. It is a review handoff, not an
automatic arbitrary-source graph completeness claim or a policy-pinned acceptance
receipt by itself.

## Reproducibility and isolation

Run from the GOAT repository with the Mosaic dependencies already installed:

```sh
node eval/mosaic/replay-review.mjs \
  --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --out docs/history/evidence/2026-09-21-acceptance-hardening/replay
pnpm exec vitest run eval/mosaic/test/replay-review.test.mjs
node eval/mosaic/replay-review-browser.mjs \
  --target-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --out docs/history/evidence/2026-09-21-acceptance-hardening/browser
```

The [runner](../../../../eval/mosaic/replay-review.mjs) creates detached temporary
worktrees at full commit SHAs. It extracts each ticket's corrected test tree into
a separate temporary harness once, then applies that identical recipe to all
three production revisions. `@root` resolves directly to each historical
checkout's production source. No production fix is copied or cherry-picked into
an earlier revision. Tracked source changes cause the run to abort.

All nine historical lockfiles match the dependency installation's lockfile:
`ca0ba4baaa491cd26152f23c30d656059d9608bc9905514ce0c6e7df4ca71a46`.
The harness reuses those installed dependencies; it does not fetch dependencies
or modify the existing Mosaic worktrees. Only temporary worktrees created by the
runner are removed afterward. Raw evidence remains in this directory.

Collection failures, zero executed tests, abnormal termination, and a nonzero
exit without an assertion failure are `INCONCLUSIVE`, never a reproduced defect
or a passing control. Three runner tests verify this distinction and the pinned
review/control matrix.

The first smoke invocation exposed macOS `/var` versus `/private/var` path
canonicalization in Vitest and produced no tests. It remains recorded under
`replay-smoke/`; the corrected-path smoke is under `replay-smoke-2/`. Neither is
used in the final matrix. The final runner resolves the temporary root's real
path before constructing the harness.

The initial browser smoke in `browser-smoke/` exposed two mounting-adapter issues:
an unstable Form field-array prop caused a rerender loop, and a plain native
button used as the generic Dialog invoker did not receive pointer focus in
WebKit. The final fixture hoists its stable field/data inputs and uses the actual
Mosaic Button, matching Playground. The successful corrected smoke is retained
under `browser-smoke-2/`; the complete final matrix is only under `browser/`.

Native VoiceOver is explicitly **unmeasured** throughout this replay. Existing
sampled reader artifacts were not promoted into new passing evidence.
