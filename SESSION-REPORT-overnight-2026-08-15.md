# Overnight session — 2026-08-15

Worked from [HANDOFF-2026-08-15.md](./HANDOFF-2026-08-15.md) §8. Nothing was pushed. No PR was
opened. The Apex repo was not touched at all.

---

## 1. The headline: E2E link 6 is reached

The handoff's §8.3 asked for the sv-mosaic fix. It exists, and — the part that had never happened
before — **the bot's own oracle measured it on the real component**, not on a fixture this repo
wrote for itself.

| Build of `sv-mosaic` | Oracle verdict | Evidence |
|---|---|---|
| `develop` @ `5a5bad07` (pre-fix) | **FAIL** | "Browse Mosaic has an empty accessible description on focus" |
| the fix branch | **PASS** | "1 action(s) in #storybook-root expose a non-empty accessible description on keyboard focus" |

Both measured through `PlaywrightSubstrate` + `createBehaviorGate` with the
`focus-exposes-description` scenario, reading the CDP accessible description in Chromium, against a
live Storybook render of the real published component.

**The baseline arm is the point.** A PASS alone would have proved nothing; the unfixed build going
through the same gate is what makes it evidence.

### The harness, because it is cheap and reusable

`#mosaic` resolves to the built package, so:

```bash
cd ~/src/sv-mosaic
pnpm --filter @simpleview/sv-mosaic build:esm
pnpm --filter @simpleview/sv-mosaic-storybook start        # port 10001
# then point the oracle at:
# http://localhost:10001/iframe.html?id=components-button--playground&viewMode=story&args=tooltip:string
```

About two minutes per arm; the baseline arm is a `git checkout` + rebuild + restart away. This
should be the standard acceptance step for any component-library ticket from now on.

---

## 2. What it took: the oracle could not see the fix

`focus-exposes-description` returned **INCONCLUSIVE on both arms** at first — "Browse Mosaic could
not be focused", about an element it had just focused.

`listFocusableInGroup` fell back to `sel + ' ' + tag + ' >> nth=' + index` for any element without a
DOM `id`. That is **Playwright's selector-engine syntax**, and only the Playwright half of the
scenario speaks it. `isFocused` and `readCdpDescription` re-evaluate the same string *in the page*
via `querySelectorAll`. Proven by execution:

```
Playwright locator.focus() succeeded       : true
element genuinely focused (activeElement)  : Browse Mosaic
page-context querySelectorAll(selector)    : SyntaxError: '#storybook-root button >> nth=0'
                                             is not a valid selector
```

`isFocused`'s `.catch(() => false)` turned that into a confident "not focused". **Every fixture
button in the repo has an `id`**, so only the `'#' + id` branch was ever under test — and real
component output (MUI, styled-components) has no ids, so the untested branch is the branch real
tickets take. Same shape as the JSX-corpus and safe-path findings already recorded.

Then, writing the adversarial brief for my own fix, I found that **my first version introduced a
false PASS**: it skipped elements it could not address, so a group holding one correct action and
one unreachable undescribed action would PASS having never measured the second. Reproduced against
that version: `expected 'PASS' to be 'INCONCLUSIVE'`. It now abstains and names the element.

Branch `fix/focus-selector-fallback`, two commits, both verified failing-first.

---

## 3. The sv-mosaic fix — `~/src/sv-mosaic`, 3 commits, **not pushed**

Branch `MOS-XXXX-tooltip-keyboard-focus` (rename once the ticket exists).
**727 → 729 passed / 18 skipped / 121 files**, which includes the in-suite lint and typecheck.

1. `useTooltip` binds `onFocus`/`onBlur`, closes on Escape, and makes `aria-describedby` conditional
   on being open.
2. `Button` composes the new handlers and applies `aria-describedby`, guarded on a `<Tooltip>`
   actually being rendered; `ButtonProps` gains `onFocus`/`onKeyDown`.
3. `ControlButton` and `FormFieldNumber` get the same guard — both spread `anchorProps` while
   deciding tooltip visibility themselves, so both advertised a description for a tooltip that was
   not rendered.
4. Hover and focus are tracked **separately**, after measuring that a single `open` flag let a blur
   close a tooltip the pointer was still resting on. Escape needs its own `dismissed` flag because
   it must hide content while focus remains on the anchor.

### Corrected after cross-model review

The first commit message claimed the nine other `useTooltip` consumers "pick up the fix without
changes". **That was an overclaim and is fixed in the message.** They receive the handlers, but the
anchor is not focusable in six of them (`DataViewTh`, `ContentFieldTooltip`, `StyledOptionLabel`,
`FieldWrapper/Label` — SVG icons; `MainMenuItem` — a div; `DataViewPrimaryFilter` — a span), so no
tooltip fix reaches a keyboard user there. That is a larger and more valuable defect than the one
fixed, and it is written up in [MOS-TICKET-DRAFT.md](./MOS-TICKET-DRAFT.md) as its own ticket.

Also stated rather than implied: **SC 1.4.13 "Hoverable" remains broken** — the tooltip has
`pointer-events: none` and leaving the anchor closes it immediately.

---

## 4. Execution policy, second measurement

The handoff's §6 recorded that three cursor builders all reported green gates while carrying 2, 6
and 4 real defects. **Tonight reproduced that, including against my own work.**

| Job | Builder | Refuter | Confirmed defects |
|---|---|---|---|
| sv-mosaic tooltip fix | **me** | `gpt-5.3-codex-xhigh` | overclaimed commit message; 2 consumers dangling; hover/blur regression |
| oracle selector fix | **me** | (found while writing the brief) | a false-PASS pathway |
| D1 provenance | `claude-sonnet-5-thinking-high` | `gpt-5.3-codex-xhigh` | 3 confirmed, 1 rejected |
| D2 refusal split | `gpt-5.3-codex-xhigh` | `claude-opus-5-thinking-high` | 6, one invalidating the mechanism |
| D3 baseline pin | `composer-2.5` | `gpt-5.3-codex-xhigh` | 4 confirmed, 2 rejected |

**Every single job, mine included, was carrying a real defect behind green gates.** The refute step
is not optional overhead; it is the step that finds things.

Two refuter findings were **rejected with reasons**, because refuter output is evidence, not a
verdict:

- `WCAG_BOT_PROVIDER=` (empty) falling back to the default. The governing rule is about an argument
  *explicitly passed*; an env var cleared in a sourced profile is not that, and the code already
  carries that rationale in writing.
- D3's "drift run is not write-free" — it stages `.work` data before comparing. That is a
  precision-of-claim issue, not a defect.

---

## 5. Track A — the merge queue (done)

`main` `feb690c` → `7251b58`. Merged `work/A-jira-live`, `work/B-generators`,
`work/C-review-ledger`, `docs/e2e-walk`. Session reports renamed per-branch on merge, per repo
convention. `pnpm install --frozen-lockfile` passes over 21 workspace projects — git auto-merged the
lockfile and that was checked rather than trusted.

Verified on the **integrated** result, by running:

- build EXIT:0 · typecheck EXIT:0 · **1699 tests** EXIT:0
- phase2 **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED**
- phase4 **38/38** decidable ACT failures
- phase5 **7 PR-READY / 3 escalated / 0 false PASSes**
- calibration **0/106 false-PASS → PASS**, 92/106 correctly FAILed, 0 unscoreable, and
  **byte-identical across two consecutive runs** once the corpus server's ephemeral port is
  normalised

Nothing merged moved the oracle.

---

## 6. A trap worth knowing: phase5 specIds are path-dependent

`node eval/phase5/run.mjs` rewrites `eval/phase5/results.json` with **all ten** `specId`s changed
whenever it runs from a worktree. `eval/phase5/run.mjs:180` sets `harnessUrl: BASELINE_URL`, an
absolute `file://` URL from `import.meta.url`, and `computeSpecId` hashes the whole spec — so the id
encodes the absolute checkout path.

This is a moved number that is **not** a finding, and it fires in exactly the situation the
cursor-offload workflow creates. Two independent jobs hit it tonight. Distinguish it from the real
staleness recorded earlier: that one moved **one** template's specId; this moves all ten and
correlates with the directory, not the diff.

---

## 7. On the review ledger — deliberately NOT recorded

The handoff's §8.4 asks for a verdict in `eval/review-ledger/`. **I did not record one, on purpose.**

Precision-at-merge measures whether a human accepts a **bot-authored** patch. The sv-mosaic fix was
hand-authored in this session, not produced by `wcag run`. Recording it would inflate the one metric
the project cares about with a patch the bot did not write. The denominator is still zero, and it
should stay zero until the bot authors something a human reviews.

---

## 8. The three known defects — all built, refuted, fixed, and verified by running

Each went build → refute on a different model family → I reproduced the findings myself → fix round
→ I re-ran every gate. **None is merged.**

### D1 — provenance follows the resolved provider (`work/D1-provenance`, 2 commits)

`MODEL_PROVENANCE` was a hardcoded `'model:cursor-agent'` that `scm-adapter` reads to decide
auto-merge. Now derived from the provider actually resolved; the symbol is gone.

Refuter found 3 real defects, and I **rejected a 4th with reasons**. Fixed: an explicitly empty
`providerId` used to stamp the malformed `model:` (now rejected at construction — verified:
`"" => REJECTED`, `"bedrock" => OK`); the headline test only exercised the injected seam, so it
would have passed against a regression to the literal; `fallback.ts` still defaulted the secondary
name to `'model:cursor-agent'`, so the literal was not gone repo-wide (now a required argument).
Docs corrected with strikethrough rather than deletion, keeping the record honest.

**Verified by me: typecheck EXIT:0 · 1711 tests · phase2 7/2/1 · phase4 38/38 · tree clean.**

### D2 — the refusal split (`work/D2-refusal-split`, 3 commits)

The biggest rework, because the refuter invalidated the mechanism rather than a detail.

The first version loaded `parseRefusalCause` by `import()`ing `packages/fix-agent/dist/index.js`
with bare catches. `dist/` is gitignored, so **`disposition: null` meant any of four different
things** — not built, built from an older commit, a non-workspace install layout, or a genuinely
unknown cause — and the failure was memoised for the process lifetime. The value was inferred from
repo state, which is exactly what the governing rule forbids.

The vocabulary now lives in `@wcag-bot/assertion-spec`, which runner, fix-agent and codemod all
already depend on — the `BEHAVIOR_SCENARIO_PARAMS` precedent. The dynamic import, both catches and
the memoisation are deleted.

**I verified the central claim by execution: with `packages/fix-agent/dist` removed entirely,**
`[model-unavailable]` still classifies `infrastructure` and `[patch-empty]` still classifies
`ticket`. The prototype-chain hole (`[constructor]` returning a *function* into a field typed as a
string union) returns `undefined`, and an unbracketed composed reason stays unclassified.

The job also found something the review did not: `eval/phase5/fixer.mjs:114` is a **third** renderer
writing `kind: reason` with no brackets, so the real DMSMVR-5192 escalation is unclassified rather
than `ticket`. It left that alone and named it, because fixing it would rewrite a recorded artifact.

**Verified by me: build/typecheck EXIT:0 · 1718 tests · phase2 7/2/1 · phase4 38/38 · phase5
EXIT:0 · tree clean.**

### D3 — the baseline pin (`work/D3-baseline-pin`, 2 commits)

`phase5-fallback.mjs` overwrote its own recorded baseline every run, so a moved number silently
updated the evidence. It now compares and exits non-zero on drift.

The refuter found 4 real defects and I reproduced 3 of them by running before acting. All now fixed
and re-verified by execution:

| Defect | Before | After |
|---|---|---|
| Zero-row compare | `diff([],[]) === []` → clean pass | usage error, exit 2, naming the cause |
| Duplicate ticket keys | silently collapsed, conflict invisible | `findDuplicateTicketKey` → `"D-1"` |
| `--update-baseline=0` / `=no` | **enabled** the destructive path | usage errors |

Writes are now atomic (temp + rename), and a subprocess test drives the real entrypoint rather than
only the helpers.

**Verified by me: build/typecheck EXIT:0 · 1720 tests · phase2 7/2/1 · phase4 38/38 ·
`phase5-fallback-results.json` byte-identical to HEAD.**

---

## 9. State

- `main` @ `7251b58`, clean. The four handoff branches are merged into it.
- `fix/focus-selector-fallback` — **3** commits (the fix plus two false-PASS guards found by
  reviewing it), all gates green, refuted by `gpt-5.3-codex-xhigh`.
- `work/D1-provenance` (2) · `work/D2-refusal-split` (3) · `work/D3-baseline-pin` (2) — each built,
  refuted on a different family, fixed, and re-verified by me. **None merged.**
- `docs/overnight-2026-08-15` — this report and the MOS ticket draft.
- `~/src/sv-mosaic` on `MOS-XXXX-tooltip-keyboard-focus`, 3 commits, 729 tests, clean, never pushed.
- Apex untouched. No credential was created or used. Storybook stopped.

**Why nothing is merged.** The four branches in §8 and the oracle fix are all gate-verified and
adversarially reviewed, but no human has read a line of them. Merging is cheap to do and expensive
to undo, and every prior session in this repo has ended with branches waiting for review rather than
on `main`. They are ready; the call is yours.

Suggested order if you do merge: `fix/focus-selector-fallback` first (it is the one the sv-mosaic
verification depends on), then D1 → D3 → D2 (D2 moves symbols between packages, so it wants the
cleanest base), then the docs branch.
