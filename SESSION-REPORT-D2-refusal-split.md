# D2 Session Report — FIX-REFUSED disposition

Branch `work/D2-refusal-split`. Two commits:

| Commit | What |
|---|---|
| `b312641` | Round 1: added `FIX-REFUSED.disposition` and the infrastructure advice branch. **Its mechanism is replaced below.** |
| `41f8962` | Round 2 (this rework): the disposition is computed from the reason string alone, in `@wcag-bot/assertion-spec`. |

Round 1 is kept in history rather than amended, because the review it drew is the reason the
mechanism changed and the diff between the two is the evidence.

## 1. HIGH — the field's value was inferred from repo state (fixed)

Round 1 put the classifier in `@wcag-bot/fix-agent` and had `run.ts` reach it with
`await import(new URL('../../fix-agent/dist/index.js', import.meta.url))` behind two bare
`catch { return null }` and a memoised promise. `dist/` is gitignored, so `disposition: null` meant
any of: not built (runner does not depend on fix-agent, so `pnpm --filter runner build` alone
produces this), built from a commit predating the exports, a non-workspace install layout where the
sibling package is simply not there, a bundled runner resolving `/fix-agent/dist/index.js` at the
filesystem root, or a cause genuinely not one of fix-agent's. Nothing distinguished them, and the
memoised failure survived for the process lifetime.

**Measured, not argued** (`/tmp/d2probe/old-mechanism.mjs`, the round-1 loader reproduced verbatim in
shape, run against the real built `packages/fix-agent/dist/index.js`):

| fix-agent resolvable | `[model-unavailable]` | `[patch-empty]` |
|---|---|---|
| yes | `infrastructure` | `ticket` |
| no (every `fix-agent` specifier blocked) | `null` | `null` |

Same input, two answers, decided by the build. Fixed by moving `RefusalDisposition`, the cause
tables, `REFUSAL_CAUSES`, `dispositionOf` and `parseRefusalCause` into
`packages/assertion-spec/src/refusal.ts`, which runner, fix-agent and codemod all already depend on.
This is the `BEHAVIOR_SCENARIO_PARAMS` precedent the brief names, for the same reason: two packages
must agree and neither may import the other. The loader, both catches and the memoisation are gone,
and `refusalDispositionFromReason` is now a synchronous pure function over one string.

The cycle claim was checked before relying on it: every fix-agent → runner import in `src/` is
`import type`, runner is a **devDependency** of fix-agent, so the only real cycle is at the tsc
project-reference level. Nothing in this change adds a runtime edge.

## 2. HIGH — `parseRefusalCause` could return a function (fixed, twice)

`candidate in REFUSAL_DISPOSITION` walked the prototype chain. Measured (`/tmp/d2probe/proto.mjs`,
the round-1 membership test verbatim):

```
constructor      cause=constructor      typeof disposition=function  JSON={}
toString         cause=null             typeof disposition=object    JSON={"disposition":null}
valueOf          cause=null             typeof disposition=object    JSON={"disposition":null}
hasOwnProperty   cause=null             typeof disposition=object    JSON={"disposition":null}
```

**`constructor` is the only inherited key the bracket pattern can even reach** — `[a-z-]+` rejects
the capital in `toString`, `valueOf`, `hasOwnProperty` and the rest, so those three lines are the
regex refusing, not the membership test working. That is now pinned
(`LEXICALLY_ELIGIBLE` in `packages/assertion-spec/test/refusal.test.ts` asserts
`['constructor']`), so widening the character class shows up as a new live key rather than as a
silently re-opened hole.

Fixed at both ends, as a trust boundary:

- **The table**: membership is a `Set`/`Map` lookup (`MODEL_CAUSES.has`, `ALL_DISPOSITIONS.get`). A
  `Map` inherits no keys.
- **The consumer**: `refusalDispositionFromReason` in `run.ts` re-narrows through
  `isRefusalDisposition` before the value reaches the escalation, so a hostile `deps.fix` reason
  cannot smuggle a non-member out even if the table were wrong.

Reproduced through the real `runTicket` and asserted, including that the field survives
serialisation, which is where it vanished: `JSON.parse(JSON.stringify(outcome))` must still have a
`disposition` key.

## 3. MEDIUM — the `null` path no longer gets the ticket sentence

`null` now means exactly one thing: **the reason names no cause either vocabulary publishes**. It
gets its own sentence, which asserts nothing about who owns the refusal:

> The refusal reason names no cause this build can classify, so who owns it is unknown: it may be an
> environment problem that never reached the code, or a considered no about this ticket. Read the
> reason below before routing it — and if it came from a fixer you own, render its cause as a leading
> [cause] so the next run classifies itself.

Two escalations that used to sit in that bucket are **not** unknown, and now say so, because the
runner authored their reason strings itself and therefore knows:

- the fixer threw → `infrastructure` (this run could not happen)
- the fixer returned `ok` with an empty patch → `infrastructure` (it claimed a change it did not
  make; nothing was learned about the ticket). Its bespoke "A fixer bug, not a ticket outcome" advice
  is unchanged.

## 4. MEDIUM — two `[kind]` namespaces, one field

**Decision: classify codemod's namespace too.** Four of its twelve kinds are infrastructure by any
reading and were receiving the ticket sentence: `unknown-codemod` (the caller named a transform this
build does not have), `missing-param` (the caller did not say what to act on), `spec-tampered` (the
hash does not match, so nothing may run) and `io-error`. The other eight all mean the transform read
the source and declined, which is the `ticket` half.

`codemod/src/types.ts`'s `RefusalKind` is now an **alias** of the shared `CodemodRefusalKind` rather
than a second declaration, so `Record<CodemodRefusalKind, RefusalDisposition>` cannot stop being
exhaustive by drifting. Same for fix-agent's `ModelRefusalCause` and runner's
`FixRefusalDisposition`. This is the repo's own rule about not restating the data your table
classifies.

Disjointness is pinned in `packages/assertion-spec/test/refusal.test.ts`: the intersection of the two
published arrays must be empty, and the same computation over a deliberately overlapping array must
report the overlap, so the guard cannot pass by matching nothing. It fails when either namespace
grows into the other, because growing either one forces an edit to the union and the map in that file
(the size assertions `15` and `12` fail first).

## 5. LOW — both advice branches are locked full-string

`escalations.test.ts` now asserts all three sentences with `toBe` against literals spelled out in the
test. Deliberately literals and not imports of the constants: a test that imports the string it
asserts cannot detect that string being rewritten, which is the whole point of locking a sentence a
triager routes on.

## Not fixed, recorded as instructed: `eval/phase5/results.json`

`node eval/phase5/run.mjs` rewrites the file with **all ten `specId`s changed and nothing else**.
Not caused by either commit: `eval/phase5/run.mjs:180` sets `harnessUrl: BASELINE_URL`, an absolute
`file://` URL derived from `import.meta.url`, and `computeSpecId` hashes the whole spec, so the id is
**checkout-path dependent** and this is a worktree at `.worktrees/D2-refusal-split`. Measured: two
consecutive runs inside this worktree are byte-identical to each other, and differ from the committed
file only in those ten fields. I reverted the file; the comment in `run.mjs` claiming "a diff here is
a finding" is true only within one checkout path.

**A third renderer, found while doing this and also left alone:** `eval/phase5/fixer.mjs:114` renders
`` `${outcome.kind}: ${outcome.reason}` `` — a colon, not brackets. So the real DMSMVR-5192
escalation is *unclassified*, not `ticket`, and gets the unknown-author sentence. Fixing the renderer
would change `results.json`'s `summary` field, which I must not regenerate here. It is a one-line
change for whoever owns that harness.

## Gate output actually seen

Every command below was run on `41f8962` after `pnpm install && pnpm build`.

| Gate | Exit | Measured |
|---|---|---|
| `pnpm build` | 0 | — |
| `pnpm typecheck` | 0 | — |
| `pnpm test` | 0 | **1718 passed, 0 failed** across 14 projects |
| `node eval/phase2/run.mjs` | 0 | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED**; `eval/phase2/results.json` byte-identical |
| `node eval/phase5/run.mjs` | 0 | **7 PR-READY / 3 escalated / 0 false PASSes**; artifact diff = 10 `specId`s only (above) |
| `node eval/phase4/verify-transforms.mjs` | 0 | **38/38** decidable (34 fixed and confirmed, 4 correctly refused, 0 wrongly refused, 0 wrongly fixed, 0 not fixed, 10 pre-existing undecidable declared); artifact byte-identical |

### Test counts, before and after, both measured

`pnpm test` was run at `b312641` (checked out in this worktree, then returned to the branch) and at
`41f8962`:

| Project | `b312641` | `41f8962` |
|---|---|---|
| `packages/assertion-spec` | 29 | 40 (+11) |
| `packages/runner` | 110 | 115 (+5) |
| every other project | unchanged | unchanged |
| **total** | **1702** | **1718** |

The +5 in runner is 3 new tests in `test/disposition.test.ts` and a net +2 in
`test/escalations.test.ts` (one test replaced by four, one rewritten).

### The new tests fail on the pre-fix build

Measured, not asserted: the new `escalations.test.ts` was run against `b312641`'s source **with
fix-agent's `dist/` freshly built**, so the round-1 loader was working. **6 of 43 fail**, four of them
because the disposition is wrong and one because it is not a string at all:

```
× classifies codemod's namespace too …            expected null to be 'ticket'
× routes codemod's own host faults …              expected null to be 'infrastructure'
× does not claim a human code fix …               expected 'A refusal is the product working. The…'
                                                    to be 'The refusal reason names no cause thi…'
× cannot be handed a non-string disposition …     expected [Function Object] to be null
× treats a patch that changes nothing …           expected null to be 'infrastructure'
× reports a fixer that threw …                    expected null to be 'infrastructure'
Tests  6 failed | 37 passed (43)
```

`expected [Function Object] to be null` is the reviewer's reproduction, reproduced here through the
real `runTicket`.

The two pre-existing wording tests (`infrastructure` and `ticket` branches) pass on both builds,
which is the point: this change does not move the wording those two lock.

### Proving the disposition needs nothing built

`packages/runner/test/disposition.test.ts`, three tests:

1. **Executed.** A child process installs `module.registerHooks` that makes *every* specifier and
   every resolved URL containing `fix-agent` throw `ERR_MODULE_NOT_FOUND` — strictly stronger than a
   missing `dist/`, which is why the test does not have to delete anything (deleting `dist` would race
   the other packages' tests, which run in parallel). It then classifies six reasons through the
   runner's own built entry point: `infrastructure`, `ticket`, `ticket` (codemod),
   `infrastructure` (codemod), `null`, `null`. The same child first imports fix-agent's built entry
   point *through the hook* and asserts it got `ERR_MODULE_NOT_FOUND`, so the run cannot pass by the
   hook silently not firing.
2. **Static.** No module specifier in any `packages/runner/src/*.ts` names fix-agent (prose in doc
   comments is allowed and excluded deliberately), no file contains a dynamic `import(` at all, and
   `package.json` declares no fix-agent dependency — so there is no second route back to one. The scan
   asserts it saw more than four specifiers, so it cannot pass by matching nothing.
3. **Narrowing.** Seven hostile reason strings, including four prototype keys, all return `null`,
   never a function, and all survive `JSON.stringify` as `{"disposition":null}`.

## Existing tests that changed — every one a finding, per the rules

None were weakened. Two had locked the defect in:

1. `leaves unknown refusal causes unclassified as disposition=null` used
   `[existing-behaviour]`, which is **codemod's** kind. Once codemod's namespace is classified this is
   `ticket`, so the test's premise is gone. Replaced by four tests: codemod-ticket, codemod-
   infrastructure, a genuinely unclassified reason, and the prototype key.
2. `keeps DMSMVR-5192 advice byte-identical to the pre-split ticket wording` asserted
   `disposition === null` **and** the ticket sentence. That is exactly the item-3 defect written down
   as a requirement. It now asserts the unclassified sentence for the same input, and additionally
   asserts the action is neither of the other two.
3. Two tests asserting `disposition === null` (empty patch, fixer threw) now assert
   `'infrastructure'`. This is a strengthening, not a relaxation, and the reasoning is in §3.
4. The infrastructure branch's two `toContain` calls became one `toBe` (item 5).

## Files touched outside the brief's named files

The brief named `packages/runner/src/run.ts`, `packages/fix-agent/src/types.ts`,
`packages/codemod/src/runner-adapter.ts` and `packages/runner/test/escalations.test.ts`, and
instructed the move into `@wcag-bot/assertion-spec`. Additionally touched:

- **`packages/assertion-spec/src/refusal.ts`** (new) and **`src/index.ts`** — the move itself.
- **`packages/assertion-spec/test/refusal.test.ts`** (new) — the table's own tests.
- **`packages/runner/test/disposition.test.ts`** (new) — the no-build-state proof.
- **`packages/runner/src/types.ts`** — `FixRefusalDisposition` is now an alias of the shared type.
- **`packages/codemod/src/types.ts`** — `RefusalKind` is now an alias of the shared
  `CodemodRefusalKind`. **This is the one that goes beyond the brief.** The alternative was to restate
  codemod's twelve kinds beside the map that classifies them, i.e. a second source of truth in a repo
  whose recorded rule is "import the oracle's data; never restate it". The alias keeps the map
  exhaustive by construction; every doc comment about each kind stays in codemod.
- `packages/codemod/src/runner-adapter.ts` was **not** changed: item 4 asked for a disjointness test
  and a decision, not a renderer change.

## What this does NOT establish

1. **The executed no-dist proof runs the runner's classification boundary in the child process, not a
   full `runTicket`.** A whole pipeline under the loader hook would need a browser and the fixtures in
   the child. The full-pipeline evidence is the in-process `escalations.test.ts` runs plus the static
   scan showing there is no specifier to reach; the two together, not either alone.
2. **Disjointness is pinned by a test, not by the type system.** Adding `patch-empty` to
   `CodemodRefusalKind` still compiles. The merged `Map` would take codemod's value (last write wins)
   and the test is what fails. I did not find a type-level construction that rejects it without a
   third table.
3. **Nothing enforces that a fixer brackets its cause.** Both real renderers do
   (`fix-agent/src/provider.ts:83`, `codemod/src/runner-adapter.ts:122`); `eval/phase5/fixer.mjs` does
   not, and a future provider need not. The consequence is the unclassified sentence, which is the
   safe direction, but it means the classified fraction of real escalations is currently **1 of 1
   FIX-REFUSED in the phase5 run: zero classified**.
4. **A composed two-provider refusal is deliberately unclassified.** `createFallbackFixer` renders
   `"codemod refused, then model:… refused."` with no leading bracket. Two authors can have two
   dispositions and the field holds one, so it reports unknown rather than picking the first.
5. **The bracket pattern is `[a-z-]+`.** A cause spelled `[IOError]` or `[patch_empty]` is not
   classified. That is unchanged from round 1 and is now asserted rather than incidental.
6. **No consumer routes on `disposition`.** `jira-adapter` includes it in the JSON evidence block
   generically; `scm-adapter` refuses every non-`PR-READY` outcome. Neither branches on it. The field
   is evidence a human reads, and one advice sentence.
7. **The phase5 `specId` path-dependence is not fixed**, as instructed. Any future diff of that file
   from a different checkout path will look like a finding and will not be one.
8. **Nothing here was run against a live Apex.** The 7/3 phase5 result is still reproduced markup, as
   `CLAUDE.md` already says.
9. **The advice wording is locked in the runner's tests only.** If `jira-adapter`'s renderer
   paraphrases these sentences into a comment, no test compares the two.
