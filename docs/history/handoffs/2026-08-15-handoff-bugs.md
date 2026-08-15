# Handoff — remaining bot bugs, 2026-08-15

**Read [docs/history/sessions/2026-08-15-overnight-2026-08-15.md](../sessions/2026-08-15-overnight-2026-08-15.md) first**
for what landed overnight. This file is only the *unfixed* work, in the order I would do it.

Agreed sequence with the owner: **bot bugs first, sv-mosaic after.**

---

## State — nothing is merged

`main` is at **`7251b58`** (the four handoff branches merged; 1699 tests; all five gates re-verified;
calibration `0/106` byte-identical). Everything below sits on branches off it.

| Branch | Commits | Status |
|---|---|---|
| `fix/focus-selector-fallback` | 3 | oracle selector fix + 2 false-PASS guards. Gates green, refuted, fixed |
| `work/D1-provenance` | 2 | built → refuted → fixed → I re-ran gates (1711 tests) |
| `work/D2-refusal-split` | 3 | built → refuted → **mechanism reworked** → gates re-run (1718 tests) |
| `work/D3-baseline-pin` | 2 | built → refuted → fixed → gates re-run (1720 tests) |
| `docs/overnight-2026-08-15` | 3 | reports + `docs/history/generations/MOS-TICKET-DRAFT.md` |

Suggested merge order if you take them: `fix/focus-selector-fallback` → D1 → D3 → D2 (D2 moves
symbols between packages, so it wants the cleanest base) → docs.

`~/src/sv-mosaic` is on `MOS-XXXX-tooltip-keyboard-focus`, 3 commits, 729 tests, clean, **never
pushed**.

---

## Bug 1 — the phase5 fixer never brackets its cause, so D2's feature is inert

**This was in progress when the session ended. Read this whole section before touching code; the
obvious one-line fix is the wrong one.**

### The symptom

D2 added `disposition: 'infrastructure' | 'ticket' | null` to `FIX-REFUSED`. `parseRefusalCause`
recovers the cause by reading a **leading `[bracket]`** off the rendered reason string. Both real
renderers emit that shape:

- `packages/fix-agent/src/provider.ts:83` → `` `[${refusal.cause}] ${refusal.reason}${evidence}` ``
- `packages/codemod/src/runner-adapter.ts:122` → `` `[${outcome.kind}] ${outcome.reason}${evidence}` ``

`eval/phase5/fixer.mjs` — the fixer the phase5 eval actually runs — does not. So **the classified
fraction of real escalations in the phase5 run is zero**: 1 of 1 `FIX-REFUSED` comes back `null`
and gets the unclassified sentence.

### What I found, which changes the fix

`eval/phase5/fixer.mjs` has **five** refusal returns, not one, and they are not the same shape:

| Line | Shape | Has a cause? |
|---|---|---|
| `:85` | `NOT_COVERED[key] ?? 'no bounded codemod covers …'` | **no kind at all** — bare prose |
| `:94` | `'… is covered by X, but nothing selected which recipe …'` | **no kind at all** — bare prose |
| `:112` | `` `${outcome.kind}: ${outcome.reason}` + evidence `` | has the kind, but **colon, not bracket** |
| `:134` | `{ ok: false, reason: 'no staged patch …', kind: 'io-error' }` | **structured `kind` field** |
| `:139` | `{ ok: false, reason: result.reason, kind: result.kind }` | **structured `kind` field** |

**The two last returns already carry `kind` as a structured field.** D2's own doc-comment says
*"Until the runner carries the cause as a field, reading the bracket back is the only route"* — but
the field partially exists already, on this very fixer.

So the better fix is almost certainly **not** to bracket a string at `:112`. It is to have the
refusal carry `kind` structurally wherever it is known, and have the runner **prefer the structured
field over parsing prose**, keeping `parseRefusalCause` as the fallback for renderers that only
produce text. That removes a stringly-typed round trip rather than adding a third place that has to
remember to format correctly — which is exactly the "two sources of truth that can only drift"
shape D2's refuter already flagged as finding S5.

Decide explicitly what `:85` and `:94` should be. They are genuine refusals with **no cause in the
vocabulary at all** ("no codemod covers this key", "nobody chose a recipe"). Either add causes for
them or leave them honestly unclassified — but say which, in writing.

### The artifact question, which may be a non-issue

I left this unfixed overnight because D2 reported that fixing it *"would rewrite the artifact's
`summary`"*. **I now think that may be wrong, and it is worth five minutes before assuming churn:**

- DMSMVR-5192's reason begins `existing-behaviour: …`, so it takes the `:112` path.
- `existing-behaviour` **is** in the classified vocabulary, at
  `packages/assertion-spec/src/refusal.ts:176`, mapped to **`'ticket'`**.
- D2 deliberately kept the **ticket** branch's advice byte-identical to the pre-split wording, and
  pinned it with a full-string assertion.

So classifying 5192 correctly should land it on the *same sentence it already has*. The `disposition`
field itself moves `null → 'ticket'`, which may or may not appear in a recorded artifact. **Check
what actually moves before planning an update**, and if something legitimately does, refresh it in
the *same commit* — the repo has been bitten by a gate fix that moved a compiled spec without
refreshing the artifact alongside it.

### Definition of done

- The real phase5 `FIX-REFUSED` (DMSMVR-5192) classifies as `ticket` rather than `null`.
- A test that fails if a fixer's refusal loses its cause on the way to the escalation.
- Whatever the runner prefers (field over prose) is stated in the doc-comment that currently says
  the bracket is the only route.
- Gates: phase2 `7/2/1`, phase5 `7/3/0`, phase4 `38/38`, calibration `0/106` byte-identical.

---

## Bug 2 — phase5 specIds encode the absolute checkout path

`eval/phase5/run.mjs:180` sets `harnessUrl: BASELINE_URL`, an absolute `file://` URL derived from
`import.meta.url`, and `computeSpecId` hashes the whole spec. So **every specId encodes the directory
the repo happens to sit in**, and running the gate from any worktree rewrites
`eval/phase5/results.json` with all ten specIds changed.

This repo's central rule is *a moved number is a finding*. This is a moved number that is **not** a
finding, and it fires in exactly the situation the cursor-offload workflow creates — every parallel
job runs in its own worktree. **It cost two separate jobs time in one night**, and one of them spent
effort proving it "reproduces even with the change stashed" (correct experiment, right conclusion).

Fix: make the hashed value repo-relative, or otherwise path-stable. **Acceptance test: two runs from
two different directories produce identical specIds.** That is the check that proves it, and it is
not currently possible to write.

Distinguish this from the real staleness recorded earlier in the repo's history: that moved **one**
template's specId after a gate fix; this moves **all ten** and correlates with the directory rather
than the diff.

---

## Bug 3 and below — documented, lower value

Ranked, with my read on whether they are worth doing:

1. **Refusal-namespace disjointness is pinned by a test, not the type system.** Adding `patch-empty`
   to `CodemodRefusalKind` still compiles; the merged `Map` takes codemod's value (last write wins)
   and only the test fails. D2 looked for a type-level construction that rejects it without a third
   table and did not find one. **Probably leave it** — the test exists and fails loudly.
2. **The bracket pattern is `[a-z-]+`.** `[IOError]` or `[patch_empty]` is not classified. Now
   asserted rather than incidental. **Leave it**, but note that widening the character class makes
   `constructor` reachable again — D2 found that `constructor` is the *only* inherited key the
   current class can reach, and pinned that fact.
3. **Nothing routes on `disposition`.** `jira-adapter` includes it generically in the JSON evidence
   block; `scm-adapter` refuses every non-`PR-READY` outcome uniformly. The field is evidence a human
   reads plus one advice sentence. **Fine for now** — but it means Bug 1's value is entirely in what a
   triager reads, not in behaviour.
4. **`focus-exposes-description` now abstains on any group containing a shadow-DOM action.** I chose
   that deliberately over a false PASS. It is a coverage gap, not a defect. Closing it needs a
   selector dialect that can cross shadow boundaries in both evaluators.
5. **The advice wording is locked in the runner's tests only.** If `jira-adapter` paraphrases those
   sentences into a Jira comment, no test compares the two.

---

## Not bugs — the risks worth naming

- **No second provider exists.** `bedrock` and `anthropic-api` are `status: 'planned'` and
  `resolveInvoker` refuses them, so D1's stamping is proven against a stub, not a real provider.
- **Precision-at-merge still has a denominator of zero.** No human has reviewed a bot-authored PR.
  Deliberately, I did **not** record the sv-mosaic fix in `eval/review-ledger/` — it was hand-authored
  in session, not `wcag run` output, and recording it would inflate the one metric the project cares
  about with a patch the bot did not write.
- **Nothing ran against live Apex overnight.** That needs a fresh headed `APEX_STATE` capture, which
  only a human can do.

---

## Human-only, still outstanding

1. **File the MOS ticket** — a Jira *write*, in a different project from the authorising
   DMSMVR-5139. Full text is drafted at [docs/history/generations/MOS-TICKET-DRAFT.md](../generations/MOS-TICKET-DRAFT.md). Then
   `git -C ~/src/sv-mosaic branch -m MOS-XXXX-tooltip-keyboard-focus MOS-<n>-tooltip-keyboard-focus`.
2. **Authorise any push or PR** — nothing was pushed in either repo.
3. **Decide whether the six non-focusable tooltip anchors get their own MOS ticket.** Bigger than the
   defect that was fixed; details in the ticket draft.

---

## sv-mosaic, for when you come back to it

Already written up in `docs/history/generations/MOS-TICKET-DRAFT.md` §"Deliberately NOT in this change". In short:
**Hoverable** is still broken (`pointer-events: none`); **six components** anchor tooltips to
elements that cannot take keyboard focus; **`FormFieldNumber.test.tsx` is `describe.skip`** for all
17 tests so the fix there has no running test; and a consumer passing `muiAttrs.onFocus` can
silently override the tooltip wiring (no live instance today).

---

## How to pick this up

```bash
cd "/Users/shrinivas.shah/Wcag bot"
git log --oneline -1 main                 # expect 7251b58
git worktree list                         # D1/D2/D3 worktrees are still on disk
```

Bug 1 lives on `work/D2-refusal-split` (it completes D2's own feature). Bug 2 is independent of every
branch and can go straight off `main`.

**Machine note:** a detached `caffeinate -ims` (PID 25038, 13h from 00:12) is holding the machine
awake. Kill it when you no longer need it.
