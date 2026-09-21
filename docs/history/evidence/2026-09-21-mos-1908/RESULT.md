# MOS-1908 — local drawer focus repair, 2026-09-21

The local repair is implemented and its browser focus behavior is verified. Whole-ticket
GOAT acceptance remains **PARTIAL**, not QE-ready. After user authorization, the verified
branch was pushed and [draft PR #1004](https://github.com/simpleviewinc/sv-mosaic/pull/1004)
was opened against `develop`. Jira MOS-1908 was moved to **In Progress** using `atl-axi`;
the draft PR was created using `gh-axi`.

Ticket: [MOS-1908](https://jira.granicus.com/browse/MOS-1908), directly blocking
[DMSMVR-4197](https://jira.granicus.com/browse/DMSMVR-4197). The latter still needs its
own async Bulletin heading-focus work after a Mosaic release and Apex version update.
MOS-1905 Escape dismissal remains separate work.

## Candidate and execution

- Base: `bf402e0e7c023d0a5e1a820635d3337e3c7c5f96`, freshly fetched `origin/develop`.
- Branch: `MOS-1908-focus-on-open`.
- Worktree: `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1908-focus-on-open`.
- Final commit: `71561e761c1ae4492133142f5a432dc89abdf293`, clean working tree.
- Reviewable combined change: [fix.patch](./fix.patch), two files, 241 insertions / 3 deletions.
- Actual author: GOAT public `wcag drive`, Codex CLI 0.154.0, `gpt-5.6-sol`.
  Two fixer calls started and completed; a third was not used. Dollar cost is unmeasured.
- Operator source and browser review was intra-family; no cross-family review or QE verdict.

The shared Drawers component now focuses the first eligible h1/h2 after the opening
transition, otherwise an eligible control, otherwise its paper. It preserves deliberately
focused descendants, cancels queued focus on unmount, limits initial focus to the topmost
drawer, and does not refocus on ordinary or late async content updates. Dialog semantics
and a programmatically focusable paper are explicit. Focus candidates are checked for
native disabled state, suppressed ancestors, and actual successful focus.

The first candidate `10f1798cc9ec4914d7d3ad75ec593e665e132f2c` passed heading tests but
failed two independently mounted production-component controls: a disabled fieldset input
and a disabled button with tabindex. Both left focus on paper despite an enabled button.
[First controls](./controls-round1.json) preserve these failures. The second public drive
used the review findings in [accepted-review.json](./accepted-review.json), corrected the
selection and added regressions. Target code was authored by GOAT in both rounds.

## Verification

| Check | Before | Final candidate |
| --- | --- | --- |
| Exact heading after pointer/keyboard opening, Drawers Playground | Container focused | Heading focused |
| Nested drawer opening | Container focused | Child heading focused |
| FormFieldMatrix drawer, pointer and keyboard | Container focused | Heading focused |
| Nested/outer close | Exact invoker restored | Preserved |
| Typing and ordinary rerender | Field keeps focus | Preserved |
| Heading/control/empty/hidden/disabled/autofocus/async browser controls | First candidate missed two disabled cases | All 8 pass |
| Dialog role, aria-modal and tabindex | Pass | Pass |
| Public compiled heading assertion, Chromium and WebKit | FAIL | PASS |
| Mosaic full test command (including types/lint) | 725 passed, 18 skipped | 734 passed, 18 skipped |

The [Playground baseline](./browser-baseline-final.json) and
[candidate](./browser-candidate-final.json), [Matrix baseline](./matrix-baseline-final.json)
and [candidate](./matrix-candidate-final.json), and [final controls](./controls-final.json)
retain the observations. Raw CLI receipts and reproducible probes are adjacent. Controlled
fixtures mount the production library in the browser; they are supplemental scenarios, not
claims about additional real product callers. The two existing in-repository Drawers callers
are the Playground and FormFieldMatrix stories; consumers outside this repository remain
outside the local caller inventory.

[WebKit results](./webkit-result.json) cover the exact focus assertion, not VoiceOver.
An initial WebKit probe omitted the run declaration and correctly returned INCONCLUSIVE;
its `webkit-undeclared-run` artifacts are retained. The corrected single-state declaration
matches the existing acceptance harness and leaves regression comparison separate.

The exact [baseline](./baseline-primary-scan.json) and
[candidate](./candidate-primary-scan.json) scans bind clean revisions and built module hashes
to verifier `oracle-d9edb741d641`. Open-state [baseline](./baseline-open-scan.json) and
[candidate](./candidate-open-scan.json) scans verify dialog attributes and include the rendered
drawer contents. The [48 evidence checks](./evidence-validation.json) passed.

## GOAT changes and acceptance limits

The old region-entry pattern can pass the pristine bug because MUI already focuses the
paper. Added `pattern:focus-moves-to-destination-on-open`, compiled to an exact destination
check with an explicit content-readiness marker. Its adversarial controls reject container,
wrong-control and outside focus; ambiguous/missing destinations or missing readiness abstain.
The public classifier accepted the measured selectors in [classify.json](./classify.json).
Its `covered` flags are not native-reader evidence or a complete acceptance decision.

Affected GOAT suites passed **515 tests**: behavior 71, compiler 169, inference 140,
assertion schema 103 and MCP operations 32. GOAT build and verifier typecheck passed.
Namespace count assertions were updated for the single added key. Prior unrelated dirty
GOAT/Mosaic work was preserved; GOAT changes remain uncommitted in the existing checkout.

Both public drive runs ended `verify-inconclusive`: the original regression scope named the
drawer, which is absent after the harness resets to the closed story. The heading assertion
itself changed FAIL to PASS. Preserved driver records are [first](./drive.log) and
[review correction](./drive-review.log). The host follow-up recompiles the identical heading
assertion with a stable whole-scene scan scope, and separately measures the open drawer.
It does not waive the original result or change the target focus condition.

The [cross-arm comparison](./regression-comparison.json) measured no new detected violations
or new/changed incomplete findings, but retains persistent required-scope uncertainty.
These include existing landmark/region identity ambiguity in the closed story and
aria-valid-attr-value, contrast and dialog-name uncertainty in the open story. These are
not waived and do not establish a clean accessibility scan.

No formal frozen whole-ticket acceptance manifest and independently pinned inventory were
supplied to the driver. Native screen-reader capture remains deferred/unmeasured. The
supplemental browser controls do not turn these missing evidence lanes into PASS. Release,
QE acceptance and the downstream Apex ticket remain pending.
