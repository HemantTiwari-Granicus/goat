# Goat G5 identity loss after removing a redundant cell name

MOS-1907's pristine d4fc baseline contains 125 list data cells with
`aria-label` copied from the column header. The Goat-authored candidate removes
that redundant attribute. The target DOM assertion changes FAIL to PASS and
the Mosaic host suite passes, but the first cross-arm oracle reported 123 new
axe `region` violations on anonymous `<td>` nodes and escalated. This draft
must not be called ready on that run.

Paired raw `scanForRegression` captures at `MOS-1907/base-regression-scan.json`
and `candidate-regression-scan.json` used the same axe-core 4.13.0 source hash,
same scope selector matching 125 cells, and same Storybook state. The baseline
has 257 findings including 152 `region` findings; the candidate has 253
including 150 `region` findings. The 125 baseline data cells appear in the
scan as named `td "Image"`, `td "Title"`, etc.; 123 candidate data cells appear
as anonymous `td (region)`. The rule count *fell* by two. The reported 123
were identity-key changes, not 123 additional violations. Nine incomplete
color-contrast findings persist in each arm.

The repair in `packages/a11y-verify/src/ax/identity.ts` records whether a
finding's key rests on a stable author-controlled attribute, a fallback
accessible name, or only its shape. `compareRegressionScans` retains definite
new identifiable findings and true per-rule count growth. It also retains the
existing same-count sibling regression where a formerly broken stable-id node
is fixed and a new anonymous sibling appears. An anonymous result replacing
only a fallback-name identity without count growth becomes explicit
`identity-ambiguous` uncertainty, which blocks PASS; it is not silently
discarded as clean. The paired raw captures were replayed against the reviewed
source: zero definite new findings, 182 identity ambiguities (123 `region`,
34 `color-contrast`, 25 `image-alt`), and three baseline limitations. The
combined a11y-verify suite passed 713/713 before the dependency closure was
rebuilt and pinned for MOS-1906. The original MOS-1907 driver used the older
comparator dist, so the replay is source evidence, not a retroactive formal
driver PASS. Its overall disposition remains INCONCLUSIVE. Native reader
speech remains unobserved.
