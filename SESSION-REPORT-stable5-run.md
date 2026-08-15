# The STABLE-5 run — five real tickets, zero dishonest outcomes

**Date:** 2026-08-15. **Bot baseline:** generation-4 (`main` @ `80c3088`, tagged).
**Target:** sv-mosaic `develop` @ `5a5bad07`, the push-capable clone at
`/Users/Shared/sv-kubernetes/containers/sv-mosaic`. **Nothing was pushed anywhere.**
The user's clone was verified untouched after every stage.

This is the campaign the whole day built toward: five real, open MOS tickets run end-to-end
under the architecture contract — agent-first fixer, verifier-gated, cursor-cli implementation
only, cross-family refute to convergence, independent verification of every claim by re-running
it. Every seat ended either oracle-verified or honestly measured by the strongest available
plane, with the gap recorded.

## The scoreboard

| Ticket | Branch (worktree under `containers/sv-mosaic-worktrees/`) | Fix | Measurement | Rounds |
|---|---|---|---|---|
| **MOS-1850** FormFieldCheckbox has no accessible name | `MOS-1850-formfieldcheckbox-accessible-name` (7 commits) | invalid `<div>`-in-`<label>` fixed; `ariaLabel` threaded through the full FormFieldCheckbox → CheckboxList → Checkbox chain; precedence warning (dev-gated, once); story control | **Oracle FAIL→PASS** (act:e086e5, Checkbox story) — independently reproduced; integration tests pin the FormField layer (revert-proven ×4) | build + 1 fix round + 1 micro |
| **MOS-1912** DataViewTr missing `aria-selected` | `MOS-1912-dataviewtr-aria-selected` (2 commits) | `aria-selected` exposed when the row is selectable; absent otherwise | **Oracle not applicable — proven twice** (the act:4e8ab6 key binds to axe `aria-required-attr`, which cannot fire on a role-less `<tr>`; confirmed by the builder from axe source and by the refuter independently). Proof: 3 tests, revert-proven; suite green | build + 1 micro |
| **MOS-1913** Form section nav must move focus | `MOS-1913-form-nav-focus-to-section` (5 commits) | focus moves to the section heading on activation (APG shape); dead `aria-controls` placeholder replaced with real, per-Form-instance unique ids | **Oracle FAIL→PASS** first iteration — independently reproduced (spec recompiled from recorded params); two-form id-collision regression test; keyboard-path test | build + 1 fix round + 1 micro |
| **MOS-1929** Dialog must close on Escape | `MOS-1929-dialog-escape-close` (2 commits) | `onClose` forwarded to MUI (reason `escapeKeyDown`), MUI-native focus restore; Escape-close is opt-in — mosaic's destructive-confirm dialogs are unchanged | **Oracle FAIL→PASS on BOTH compiled specs** (trap+esc; restore) — independently reproduced. The agent discovered the invoker the classifier could not (`button[aria-label="Open Dialog"]`) | build + 1 micro |
| **MOS-1917** Tooltip popper unmounts, dangling `aria-describedby` | `MOS-1917-tooltip-dangling-describedby` (4 commits) | `keepMounted` + hidden popper (the ticket's own prescription); ControlButton's conditional-render leak closed; all 10 consumers dispositioned | **No catalogue key exists (the mandated no-key seat)**: compile refusal recorded; direct axe probe `inapplicable` on both arms (engine gap confirmed); contract pinned via `toHaveAccessibleDescription` tests, revert-proven | build + 1 fix round |

**Final independent sweep (all claims re-run from scratch by a separate agent):** suites
723/720/723/719/721 — all green; `git diff --check` exit 0 on all five; four oracle arms and two
revert-proofs reproduced exactly; user clone clean; no leftover worktrees, processes, or ports.

## What the refute layer caught (none of it visible to the oracle)

- 1850: the ARIA pass-through stopped one layer short of the ticket's component.
- 1913: `aria-controls` ids collided across multiple Form instances.
- 1917: one consumer (`ControlButton`, reachable via the text-editor toolbar defaults) still leaked
  a dangling reference; found by resolving the actual control config.
- 1929/1913/1917/1912: trailing whitespace/CRLF on added lines — four of five builders; now a
  standing brief rule (`git diff --check` before commit).
- One adjudicated disagreement, recorded openly: the 1917 refuter called the rest-state resolvable
  description a defect; overruled per the APG tooltip pattern and the ticket's own prescription.
  The human reviewer gets the final word — this is a verifier-vs-QE calibration data point.

## Verifier backlog earned by this run (each item evidence-backed)

1. New key: *selectable row/option exposes selected state* (1912 — currently unmeasurable).
2. New key: *every `aria-describedby`/`labelledby` reference resolves at rest* (1917 — decidable,
   axe's rule is a recorded engine gap here).
3. `dialog-focus-management` template: assertion ordering + invoker-reuse strands a correct fix
   (1929's two-spec workaround documents the exact mechanism).
4. Selector engine: `.first()`-match cannot isolate one bad instance among good ones (1850's
   FormFieldCheckbox story attempt).
5. Harness note: `--spec` port/story binding check works as designed (it refused mismatched
   re-runs during the sweep — the FR2 trust contract earning its keep).

## Human-only next steps (nothing proceeds without you)

1. **Review the five branches** (protocol: Safari + VoiceOver, as before). Evidence per ticket:
   `scratchpad/run/<KEY>/EVIDENCE.md` in the session scratchpad — verbatim oracle outputs,
   iteration history, disposition tables, revert-proofs.
2. **Authorize push + PR** per branch you accept (branches are PR-clean: fix + tests only).
3. Optional: the MOS-1908 abstention (too-vague: the drawer's opening control is unnamed) is a
   candidate for the first **draft Jira comment-back**; and `MOS-TICKET-DRAFT.md` (tooltip-on-focus,
   the separate Button gap) still awaits filing.
4. QE verdicts on submitted fixes become the ledger's first first-pass rows — the campaign metric
   (>90% first-pass acceptance) starts measuring there.

## Process facts worth keeping

Implementation: 100% cursor-cli (sonnet-thinking builds, composer mechanical rounds, codex/grok
refutes) — Claude wrote zero lines of bot or target code. Verification: Sonnet agents re-ran
everything; Fable orchestrated and adjudicated. Refute rounds found real defects in five of five
builds whose gates were green — the cross-family layer remains load-bearing. New standing
pattern adopted mid-run (user-proposed): research-artifact → plan-check → build for the next
batch. The two cursor platform quirks that cost time: plan-mode dies silently on substantial
briefs in some workspaces (workaround: default mode + read-only instruction + findings streamed
to a file), and stdout buffers until the final message (liveness = worktree diffs, not output size).
