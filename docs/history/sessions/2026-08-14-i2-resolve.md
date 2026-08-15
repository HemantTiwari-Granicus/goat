# SESSION-REPORT: I2 resolve instrumentation

Branch: `work/I2-resolve`. Gates: `pnpm -r build && pnpm -r typecheck && pnpm -r test` green after the change.

## Bypass confirmation (independent)

Every eval path that would have hosted a "resolution rate" metric currently skips live resolve:

| Harness | How it bypasses |
|---|---|
| `eval/phase5/run.mjs` | `classification: { key, params: {} }` plus per-ticket `selectors` / `targetSelector` (e.g. lines 61, 79–80, 87–88, 175–177). Caller-supplied wins in `resolveParams`, so role+name never runs except for 4209's unsourced `count`. |
| `eval/fix-agent/phase5-fallback.mjs` | Same tickets and the same pattern: `targetSelector: '#t4569 button.add'` at line 73; `selectors` + `targetSelector` for the rest; `params: {}` at line 212. |
| `eval/phase5/live-ticket.mjs` | Supplies `selectors: { link: 'a.skipLink', bypasses: 'nav' }` (line 124). |
| `eval/phase3/score.mjs` | Scores classifier params against labels; fixture selectors are reported only as an optimistic upper bound (lines 237+), never fed through `resolveParams`. |

Verified in source before building. An instrument on the default path would have reported zero live attempts forever.

## `--resolve-live` design

- **Default path unchanged.** `node eval/phase5/run.mjs` does not enter the new arm. Frozen artifacts stay put (`calibration-full.json` `55902f0174e3df9f`, `eval/phase2/results.json` `a764f1a812cd4edd`).
- **Flag required.** `node eval/resolve-live/run.mjs` without `--resolve-live` exits 2 with a loud message. `node eval/phase5/run.mjs --resolve-live` delegates to the same arm and never writes `phase5/results.json`.
- **What the arm does:** for each in-scope Phase-3 label, open the shared fixture, withhold every selector, pass the adjudicated prose phrases as `classification.params`, call `resolveParams`, and record only substrate successes and typed failures (caller-supplied slots are dropped so the bypass cannot inflate the rate).
- **Resolution behavior untouched.** No edits to `resolve.ts` logic; existing resolve tests stay green and unmodified.

## Typed cause list

Report causes (exhaustive over what code can produce, plus one derived structural bucket):

| Report cause | Source | Reachable in `resolve.ts`? |
|---|---|---|
| `resolved-uniquely` | substrate success (`source: 'substrate'`) | yes |
| `unresolvable-selector` | raw `unstable-selector` | yes |
| `ambiguous-multiple-matches` | raw `ambiguous` (non-naming keys) | yes |
| `target-not-found` | raw `no-match` (non-naming keys) | yes |
| `name-absence` | derived: naming key + raw `no-match`/`ambiguous` (HANDOFF §4 signature) | derived from reachable failures; not a new resolve branch |
| `not-supplied` | raw `not-supplied` | yes |
| `no-role-in-phrase` | raw `no-role-in-phrase` | yes |
| `ambiguous-role` | raw `ambiguous-role` | yes |
| `empty-count` | raw `empty-count` | yes |
| `multiple-target-slots` | raw `multiple-target-slots` | yes |

Key families for the breakdown: `name-absence` (carved out of `act`), `act`, `pattern`, `abstain`, `other`. Naming keys pinned in `NAME_ABSENCE_KEYS` to the catalogue entries that assert a non-empty accessible name.

Loud zero: `formatResolutionReport` on zero attempts prints `*** ZERO RESOLUTION ATTEMPTS ***` and `rate: undefined (no attempts)`, never a fabricated `0/0` or `100%`. Guarded by `packages/runner/test/resolution-metrics.test.ts`.

## First real numbers (`node eval/resolve-live/run.mjs --resolve-live`)

```
attempted: 14   resolved-uniquely: 1   rate: 7.1%

By cause:
  resolved-uniquely: 1
  target-not-found: 8
  name-absence: 2
  no-role-in-phrase: 3

By key family:
  name-absence: 0/2 resolved-uniquely (0.0%)
  pattern: 1/12 resolved-uniquely (8.3%)
```

Per-ticket highlights:

- **4569 / 4913 (`act:97a4e1`)**: both `name-absence` via raw `no-match`. Confirms HANDOFF §4 on the adjudicated phrases, not only on live-model phrasing.
- **One unique hit**: 4584 `invoker` ("the Close bulletin button").
- **4584 `within`/`dialog`**: `target-not-found` even after opening the dialog; phrase includes "confirmation", accessible name is only "Unsaved changes".
- **4209 / 5055 / 4195.region**: `no-role-in-phrase` (labels name wrappers/rows/overlay without a lexicon role).
- Causes not observed on this 10-ticket set: `unresolvable-selector`, `ambiguous-multiple-matches`, `not-supplied`, `ambiguous-role`, `empty-count`, `multiple-target-slots` (all still emitable; unit tests cover the mapping).

Artifact: `eval/resolve-live/results.json` (not a generation-2 frozen baseline).

## What remains unmeasurable (and why)

- **Live-model phrase variance.** This arm uses frozen Phase-3 label phrases (correct key, adjudicated prose). It does not sample the classifier's live wording, so it understates phrasing noise and overstates how clean "given a correct key" can look.
- **Fixture co-location.** All ten tickets share one HTML page. Role+name queries see every section; some escalations are page-shape artifacts a single-component harness would not produce.
- **Absence tickets.** 4196's skip link does not exist on the baseline; resolve correctly returns `target-not-found`. That is not a resolver bug, and it is also not name-absence. Measuring "can we resolve a thing that is missing" needs `mustExist` / compile-time absence handling, not a resolve fix.
- **Name-free resolution.** Still not built (and must not be built here). The 0/2 name-absence rate is the baseline the next design has to beat without turning ambiguity into a ranked guess.
- **Causes with zero count on this set.** Reachable in code and in unit tests, but not exercised by these ten phrases against this fixture. A broader phrase corpus would be needed to observe them in the live arm.
