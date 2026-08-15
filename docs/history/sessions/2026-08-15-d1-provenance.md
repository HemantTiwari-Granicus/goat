# SESSION-REPORT — D1: make `MODEL_PROVENANCE` follow the selected provider

Branch: `work/D1-provenance`. No push, no merge, no PR.

## What changed, and why

**The problem.** `packages/fix-agent/src/provider.ts` stamped every model-authored patch
with the literal `MODEL_PROVENANCE = 'model:cursor-agent'` (`types.ts`), regardless of which
provider `createCursorFixProvider` actually resolved through `resolveInvoker`
(`provider-select.ts`). `scm-adapter`'s `classifyProvenance` reads `Patch.provenance` to
decide what may ever auto-merge, so the moment a second provider (Bedrock/Anthropic seams
already exist in `provider-select.ts`) is wired in, its patches would be mislabelled
`cursor-agent` — a label disagreeing with the thing it labels.

**The fix — `packages/fix-agent/src/provider.ts`.** `createCursorFixProvider` now derives the
stamp from the same resolution it already computes to pick an `invoke` function:

```ts
const providerId = resolution?.ok === true ? resolution.id : config.providerId ?? DEFAULT_PROVIDER_ID;
const provenance: PatchProvenance = `model:${providerId}`;
```

- On the real selection path (`config.invoke` omitted), `providerId` is `resolution.id` —
  the provider `resolveInvoker` actually picked, honouring `WCAG_BOT_PROVIDER`. A patch can
  no longer be labelled `cursor-agent` while the env var names something else.
- On the injected-invoke path (every unit test in `provider.test.ts`), there is no
  `resolution` at all — `config.invoke` bypasses `resolveInvoker` entirely, deliberately (see
  the existing comment: a stub must not be overridden by the ambient environment). A new
  **test-only** config field, `providerId?: string`, names the provider for that stub; it
  defaults to `DEFAULT_PROVIDER_ID` (`'cursor-agent'`), which is why every pre-existing test
  that injects `invoke` and never mentions a provider is unaffected.
- `provenance` (computed once per `createCursorFixProvider` call, not per request) replaces
  every use of `MODEL_PROVENANCE` inside `finishPatch`: the `codemod` field, the notes text,
  and `Patch.provenance` itself. `finishPatch` now takes `provenance: PatchProvenance` as an
  explicit parameter instead of closing over a module-level constant.
- **Usage-error guard, per the repo's input-handling rule.** Passing `providerId` without
  `invoke` would be silently ignored on the real selection path (the resolved provider's own
  id wins) — exactly the "argument silently dropped" defect class CLAUDE.md calls out
  (`wcag_run_ticket` dropping `scope`). `createCursorFixProvider` now throws at construction
  time in that case rather than accepting and ignoring it.

**`MODEL_PROVENANCE` — removed, not kept.** Per the brief's instruction ("if it does not
[have a role], remove it and say so"): after the change, nothing reads it. The provenance
value for the default provider is now *computed* (`` `model:${DEFAULT_PROVIDER_ID}` ``,
imported from `provider-select.ts`) rather than looked up from a second, disconnected
constant that could drift from it. `types.ts` no longer exports `MODEL_PROVENANCE`. I
searched the whole repo (`rg MODEL_PROVENANCE`) before removing it — the only references
were inside `fix-agent/src` itself (now updated) and prose in three historical handoff docs
(see "Out of scope" below).

**`packages/fix-agent/src/loadable.ts`.** The NOTE at the fallback-fixer composition site
said "this is still broken" (`MODEL_PROVENANCE` following the selection is part of landing a
second provider). Replaced with a `RESOLVED` note stating what is now true: the stamp is
computed inside `createCursorFixProvider`, `MODEL_PROVENANCE` no longer exists, and points at
the regression test that pins it.

## The judgment call (per the brief)

I read every real consumer of `Patch.provenance` before deciding anything:

- `packages/scm-adapter/src/provenance.ts` (`classifyProvenance`) — **not** a `model:`
  prefix match. It is the inverse: `isModelAuthored = !raw.startsWith('codemod:')`. Anything
  that isn't positively proven to be `codemod:<name>` — absent, malformed, `model:<anything>`,
  or a string nobody anticipated — is already treated as model-authored (the side that can
  never auto-merge; the bot does not implement auto-merge at all today, per `render.ts`'s
  footer, but the classification is the documented forward-looking gate for it).
- `packages/fix-agent/src/loadable.ts` (`isModelPatch`) — already `.startsWith('model:')`,
  not an equality check against the literal.
- I grepped the whole repo for `parseProvenance` (named in the brief) and found no such
  function; `classifyProvenance` is the only classifier that exists.

**Decision: keep the existing design — a safe *default*, not a `model:` prefix match and not
an allow-list of known provider ids — and add a regression test pinning it for an id nobody
registered.** Reasoning:

- An allow-list of "known provider ids" would have to be kept in sync with
  `provider-select.ts`'s `PROVIDERS` array from a second package that may not import the
  first (`scm-adapter` does not depend on `fix-agent`), which is a second source of truth
  that can only drift — the exact failure mode `MODEL_PROVENANCE` itself just demonstrated.
- More importantly, an allow-list built for *this* purpose would have to decide what an
  *unrecognised* id means. The only safe answer is "treat it as model-authored," which is
  precisely what the current default-to-unsafe design already does with zero entries and
  zero maintenance. Building an allow-list here would only ever be able to expand *what
  counts as recognised*, never what's permitted to auto-merge differently — there is no
  currently-planned scenario where one `model:*` provider should be more mergeable than
  another — so an allow-list adds a place to make that mistake for no present benefit.
- Prefix-matching specifically on `model:` (as `isModelPatch` already does in `loadable.ts`,
  for an unrelated purpose — deciding whether to skip test-hook scanning) is *equivalent* in
  outcome to the current design for well-formed input, but strictly weaker on malformed
  input: a value that is neither `codemod:*` nor `model:*` (a typo, a future third vocabulary)
  falls through a `model:` prefix match as "not model-authored, not codemod either" — an
  unhandled third case — whereas the current design has no such gap: unproven-safe is always
  model-authored.

I added `packages/scm-adapter/test/provenance.test.ts` cases for `model:bedrock` and for a
never-registered id (`model:some-future-provider-nobody-registered`), both asserting
`isModelAuthored === true`, so a future rewrite toward prefix- or allow-list-matching cannot
silently regress this.

## Definition-of-done checklist

- [x] Test proving a patch authored under a non-`cursor-agent` provider id is stamped with
  that id — `provider.test.ts` → `'provenance follows the resolved provider (D1)' > 'stamps a
  non-default provider id, not cursor-agent'`. Uses `providerId: 'bedrock'` with an injected
  stub `invoke`; no real second provider binary.
- [x] Test proving the default path still stamps exactly `model:cursor-agent` — same
  `describe` block, `'still stamps exactly model:cursor-agent when nothing names a provider'`,
  plus the pre-existing, untouched test at the top of the file that already asserted this.
- [x] Test covering the judgment call — `provenance.test.ts`'s two new cases above.
- [x] All gates EXIT:0 (below), eval artifacts unchanged apart from one pre-existing,
  unrelated drift I found and reverted (see "Out of scope").

## Gate output actually seen (this session, on this change)

```
$ pnpm install
Done in 1182 ms.   # (bin-wiring warnings only, pre-existing, unrelated to this change)

$ pnpm build
20 of 20 workspace projects — every package "Done", 0 errors.
(First attempt failed: TS2322 in provider.ts — `provenance` needed to be typed
`PatchProvenance`, not `string`. Fixed by importing the type from
`@wcag-bot/assertion-spec` and annotating both the local `const` and
`finishPatch`'s new parameter. Rebuilt clean.)

$ pnpm typecheck
20 of 20 workspace projects — 0 errors.

$ pnpm test
aria-at-data     17 passed (1 file)
assertion-spec   29 passed (3 files)
eval/review-ledger 45 passed (1 file)
gate0            84 passed (5 files)
inference        126 passed (6 files)
a11y-verify      458 passed (33 files)
mcp-server       64 passed (6 files)
runner           107 passed (6 files)
jira-adapter     166 passed (9 files)
codemod          253 passed (13 files)
scm-adapter      147 passed (7 files)   ← was 145 before this session's +2 tests
eval/e2e         12 passed (1 file)
fix-agent        164 passed (10 files)  ← was 161 before this session's +3 tests
cli              32 passed (1 file)
-----------------------------------------
TOTAL            1704 passed, 0 failed, 102 test files, 0 skipped

$ node eval/phase2/run.mjs
SOLVED   7/10  — baseline FAIL → fix → PASS, vacuity-guarded
REFUSED  2/10  — no PR, escalated with evidence
OTHER    1/10  (DMSMVR-5192, FIX-REFUSED)
→ 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED — matches CLAUDE.md's recorded expectation exactly.

$ node eval/phase5/run.mjs
7 PR-READY / 3 escalated / 0 false PASSes — expected 7 / 3 / 0 per eval/phase2/RESULTS.md
→ matches exactly. Ran twice; PR-READY/escalated ticket sets identical both times.

$ node eval/phase4/verify-transforms.mjs
38/38 decidable ACT failures handled correctly (of 48 total)
  34 fixed and confirmed by the oracle · 4 correctly refused (a human must write the text)
  wrongly refused 0 · wrongly fixed 0 · not fixed 0 · NEW unreproduced 0
  10 case(s) the oracle already could not decide before this work
Exit code: 0
→ matches CLAUDE.md's recorded expectation exactly.

$ git status --porcelain   (after every gate run, final state)
 M packages/fix-agent/src/loadable.ts
 M packages/fix-agent/src/provider.ts
 M packages/fix-agent/src/types.ts
 M packages/fix-agent/test/provider.test.ts
 M packages/scm-adapter/test/provenance.test.ts
```

Every number above was produced by running the command in this session, not copied from a
doc — including re-running `pnpm test` and all three eval scripts a second time after
reverting the unrelated artifact drift described below, to confirm the final tree is the one
these numbers describe.

## Out of scope, found and NOT fixed here (reported, not silently worked around)

**`eval/phase5/results.json` drifts on the unmodified `work/D1-provenance` HEAD, before any
of my edits.** Running `node eval/phase5/run.mjs` on a clean checkout (I `git stash`ed my
changes, rebuilt, and ran it) produces `specId` values that differ from the committed
`results.json` — e.g. recorded `f9bb4d7abcb272f8e1d45e22b31c2878` vs. measured
`e9648f7bdb3a64c98069beb3136fe866` for the first ticket. This is **deterministic, not
random**: two consecutive runs on the same tree (with or without my change) produce
byte-identical `specId`s, and the file's own comment
(`eval/phase5/run.mjs:273-278`) documents that `specId` was previously *measured* stable
across runs and that a diff here "is a finding." My change does not touch `specId`'s inputs
(spec compilation, `gate0`, `assertion-spec`) at all, and the same drift reproduces with my
diff fully stashed — so this is pre-existing and unrelated to D1. I did not investigate
further (out of scope for this brief), and I **reverted `eval/phase5/results.json`** both
times it appeared in `git status` so as not to bundle an unrelated, unregenerated artifact
change into this commit (Rule 5). This is worth a follow-up session; I did not silently
"fix" it by committing the regenerated file, because I have not diagnosed *why* it moved and
committing an artifact I don't understand the movement of is exactly the "fake check" this
repo's rules forbid.

**Three historical handoff/roadmap documents are now stale**, all describing
`MODEL_PROVENANCE` as a live, unfixed defect: `docs/plans/ux-plan.md:396,477`,
`docs/roadmap-next.md:64`, `docs/history/handoffs/2026-08-15-handoff.md:193`. The brief named only
`packages/fix-agent/src/loadable.ts`'s NOTE for this treatment, so I left these three
untouched rather than editing files outside the brief's scope. They should be updated (or
struck) in a follow-up so a future session doesn't re-discover this as "still open."

**`packages/scm-adapter/src` was not changed.** I considered this in-scope per the brief's
explicit invitation to decide the classifier's matching strategy, but concluded (see
"judgment call" above) that the existing implementation is already correct for arbitrary
provider ids, so the only defensible change was a regression test, not a source edit.

## What this does NOT establish

- **No real second provider was exercised.** `bedrock` and `anthropic-api` are still
  `status: 'planned'` in `provider-select.ts` — `resolveInvoker` refuses them with
  `not-implemented`. The new tests inject a stub `invoke` and a `providerId`; they prove the
  *stamping* logic is correct once a provider resolves, not that a real Bedrock/Anthropic
  `ModelInvoker` will exist or behave as assumed.
- **I did not audit every historical/prose mention of `MODEL_PROVENANCE` across the repo's
  markdown**, only the code. `rg MODEL_PROVENANCE` still finds it in three docs, listed above,
  deliberately left untouched as out of scope.
- **The `eval/phase5/results.json` `specId` drift is reported, not diagnosed.** I know it is
  pre-existing and unrelated to this change (reproduced on stashed/clean tree), but I do not
  know *what* changed between when that file was last committed and now to move the hash. It
  may be entirely benign (e.g. a dependency bump changing JSON key ordering somewhere in the
  hash's input) or it may be worth investigating on its own. I have not formed a view.
- **The usage-error guard for `providerId` without `invoke` is new behaviour**, not present
  before this session. It cannot regress anything (nothing in the tree calls
  `createCursorFixProvider` with `providerId` set and `invoke` unset), but it is a new
  constructor-time throw path with exactly one test, not exercised through the CLI or MCP
  server end to end.
- **I did not measure whether `scm-adapter`'s PR body / commit message rendering says
  anything provider-specific beyond the raw provenance string** (`render.ts` already renders
  `provenance.raw` verbatim, unchanged by this session) — i.e. I did not add a
  provider-specific rendering path, because none was asked for and the existing rendering
  already carries whatever id is stamped.

## Round 2, adversarial review response (2026-08-15)

An adversarial review from a different model family found four items in the round-1 commit
above. This section covers only round 2's work; round 1's content above is unchanged.

### 1. MEDIUM, empty `providerId` is accepted and stamps `model:`, fixed

`createCursorFixProvider` now throws at construction when `config.providerId` is defined and
is empty or whitespace-only (`packages/fix-agent/src/provider.ts`, before the existing
"providerId without invoke" check, and independent of whether `invoke` is given). Reproduced
the defect first, confirmed the throw fires, then added it.

Test: `provider.test.ts`, `it.each(['', '   ', '\t\n'])('refuses to construct when providerId
is %j', ...)`, three cases, with `invoke` supplied so only the emptiness guard is exercised.

### 2. MEDIUM, the headline test did not pin the production path, fixed

The reviewer's point stands on its own reading of the code: every existing test supplies
`invoke` directly, which takes `config.invoke === undefined ? resolveInvoker(...) : null` out
of the call graph. A test built entirely from that seam cannot fail if the ternary at
`provider.ts` (`providerId = resolution?.ok === true ? resolution.id : config.providerId ??
DEFAULT_PROVIDER_ID`) regressed to only reading the right-hand side.

I looked for a way to exercise this without mocking and found a real structural limit worth
recording: `ProviderId` has exactly one member with `status: 'built'` (`cursor-agent`, which is
also `DEFAULT_PROVIDER_ID`), so the ok branch of `resolveInvoker` can never resolve to an id
that differs from the default in this build. Even a full integration test that spawns a real
binary through the real selection path could not distinguish the correct ternary from the
regression the reviewer described, because both sides would agree on the one value that
exists today.

Given that, I stubbed at the resolver seam exactly as instructed: `provider.test.ts` now mocks
`../src/provider-select.js` with `vi.mock`, wrapping the real `resolveInvoker` in `vi.fn()` so
every other test in the file (all of which inject `invoke` and never touch `resolveInvoker`)
is unaffected, and adds one test that calls `vi.mocked(resolveInvoker).mockReturnValueOnce`
with an id (`'mock-resolved-provider'`) that cannot come from `DEFAULT_PROVIDER_ID` or from
`config.providerId` (neither is set in the test). I confirmed this test fails for the right
reason: temporarily reverting the stamp line to `config.providerId ?? DEFAULT_PROVIDER_ID`
makes it fail with `expected 'model:cursor-agent' to be 'model:mock-resolved-provider'`, then
restored the fix and reran to confirm green.

### 3. LOW, the literal was not gone repo-wide, fixed

`packages/fix-agent/src/fallback.ts`: `FallbackNames.secondary` had no default before this
round either (I checked git blame; it was `names.secondary ?? 'model:cursor-agent'` from the
original round-1 commit). The reviewer's finding was real: `loadable.ts` already computed the
label correctly (`model:${selectProvider().id}`), but `eval/fix-agent/phase5-fallback.mjs:220`
composed `createFallbackFixer` without overriding `secondary`, so it silently got the literal.

I chose "make it required" over "derive the default the same way", because
`createFallbackFixer`'s second parameter is an opaque `Fixer` function; the only place that
knows what a given `secondary` actually is is the caller that built it, and having
`fallback.ts` call `resolveInvoker` on its own to guess would recreate the exact
divergence-between-two-copies-of-one-decision defect `provider-select.ts`'s own module
docstring names as the reason that file exists. `secondary` is now a required field, both in
the TypeScript type and with a runtime guard (`typeof names?.secondary !== 'string' ||
names.secondary.trim() === ''`), because `eval/fix-agent/phase5-fallback.mjs` is a plain `.mjs`
file that TypeScript never checks, so the compile-time requirement alone would not have caught
the exact call site the reviewer found.

Updated call sites: `eval/fix-agent/phase5-fallback.mjs` now passes `{ secondary:
\`model:${selectProvider().id}\` }`, derived the same way `loadable.ts` does (not a duplicated
literal), and every `createFallbackFixer` call in `packages/fix-agent/test/fallback.test.ts`
now passes an explicit `secondary`. Added a new test asserting the constructor throws for
`undefined`, `''`, and `'   '`.

**Recorded artifacts did not move.** `eval/fix-agent/phase5-fallback-results.json` (the
`author` field for the model-authored rows is `model:cursor-agent`) is unaffected in principle,
because `model:${selectProvider().id}` evaluates to `model:cursor-agent` under this
environment's default (no `WCAG_BOT_PROVIDER` set), byte-identical to the previous hardcoded
literal. I could not regenerate and diff this artifact directly: running
`node eval/fix-agent/phase5-fallback.mjs` spawns the real `cursor-agent` binary for the three
tickets the codemods refuse, and it hung past a 60-second wait in this sandbox (no
authenticated Cursor session here), matching the documented behaviour in
`eval/demo/README.md` ("if cursor-agent is not set up for real use in your environment that
call can hang or fail slowly"). I killed it rather than waiting further, since this script is
not one of the three gates the brief requires. This is a real, reported gap: I verified the
label computation is correct by inspection and by the unit tests above, not by running the
one script the finding was about end to end.

### 4. LOW, stale docs, fixed

Updated `docs/plans/ux-plan.md` (two locations), `docs/roadmap-next.md`, and `docs/history/handoffs/2026-08-15-handoff.md` to record
that `MODEL_PROVENANCE` is fixed (dated, on this branch), rather than deleting the paragraphs.
Each edit keeps the original defect description struck through and adds what is now true, per
the brief's instruction to keep the historical record honest. `docs/plans/ux-plan.md`'s "defects found"
list also had a second, related paragraph about `phase5-fallback.mjs` composing without names;
marked fixed alongside, since finding 3 above closed it in the same round. Left the
`FIX-REFUSED`-conflation and `phase5-fallback.mjs`-overwrites-its-own-baseline defects in all
three docs marked as still open. I did not touch any other file these docs mention.

### The rejected finding: `WCAG_BOT_PROVIDER=` (env, explicitly empty) falls back to default

Left `packages/fix-agent/src/provider-select.ts` untouched, as instructed. I read
`selectProvider`'s existing comment and agree with the brief's framing: the governing rule is
about an argument explicitly passed by a caller in code, and an environment variable is
ambient state the process did not receive as an argument at all, let alone one it can
distinguish "explicitly passed empty" from "never set" for. Confirmed by reading the code that
this is exactly the case: `env[PROVIDER_ENV]?.trim()` cannot tell `WCAG_BOT_PROVIDER=` apart
from an unexported shell variable of the same name; both present as `undefined` or `''` to
this process with no way to recover which one happened. `providerId: ''` passed directly in a
config object, by contrast, is unambiguous: the caller wrote that literal. No change made.

### Gate output actually seen, this round

```
$ pnpm --filter @wcag-bot/fix-agent build
tsc -p tsconfig.json
(0 errors)

$ pnpm --filter @wcag-bot/fix-agent test
Test Files  10 passed (10)
     Tests  171 passed (171)   (was 164 before this round's +4 in provider.test.ts, +3 in fallback.test.ts)

$ pnpm build && pnpm typecheck
20 of 20 workspace projects, "Done", 0 errors, both commands.

$ pnpm test   (full monorepo)
17+29+45+84+126+458+64+107+166+253+147+12+171+32 = 1711 passed, 0 failed, 14 suites.
(was 1704 before this round; +7 matches the tests added above exactly.)

$ node eval/phase2/run.mjs
SOLVED 7/10, REFUSED 2/10, FIX-REFUSED 1/10, DMSMVR-5192 the FIX-REFUSED case.
Matches CLAUDE.md's recorded expectation exactly.

$ node eval/phase5/run.mjs
7 PR-READY / 3 escalated / 0 false PASSes, expected 7 / 3 / 0.
Matches exactly.

$ node eval/phase4/verify-transforms.mjs
38/38 decidable ACT failures handled correctly (of 48 total).
34 fixed and confirmed, 4 correctly refused, 0 wrong in either direction.
Matches exactly. Exit code 0.
```

`git status --porcelain` after running the phase5 gate showed `eval/phase5/results.json`
modified (all ten `specId`s different). This is the checkout-path dependence the brief warned
about, not a regression: `run.mjs` builds `harnessUrl` from an absolute `file://` path to this
worktree, and `computeSpecId` hashes the spec including that URL, so the same ticket set
produces a different hash from any other checkout path (including the original clone this
repo's `results.json` was committed from, and including this worktree versus a plain
`main` checkout). I reverted the file (`git checkout -- eval/phase5/results.json`) rather than
committing it, per the brief's explicit instruction. This resolves round 1's open question
about this exact drift ("I have not formed a view") to a specific, verified cause rather than
leaving it unexplained.

### What this round does NOT establish

- **Finding 3's fix was not verified by running the one script it was found in.**
  `eval/fix-agent/phase5-fallback.mjs` hung waiting on a real `cursor-agent` process in this
  sandbox; I verified the label computation by code inspection and by the unit tests in
  `fallback.test.ts`, not by regenerating `eval/fix-agent/phase5-fallback-results.json` and
  diffing it. If a real Cursor session is available, running that script and diffing its
  output against the committed file is the remaining check.
- **The resolver-seam test (finding 2) uses `vi.mock`, module-level mocking.** It proves the
  ternary reads `resolution.id` when the mock is in effect; it does not prove anything about
  the real `resolveInvoker` implementation itself, which is already covered elsewhere
  (`provider-select.test.ts`, untouched this round).
- **No second provider was built or exercised this round either.** Same limitation as round
  1: `bedrock` and `anthropic-api` remain `status: 'planned'`, so the one case that would make
  `createFallbackFixer`'s required `secondary` genuinely diverge from `'model:cursor-agent'`
  in the shipped `loadable.ts` path cannot be produced without also building a second
  provider.
- **I did not re-run `eval/gate-parity/compare.mjs` or check the `standingHashes` it
  computes**, since regenerating its inputs (`calibration-full.json`, `phase2-results.json`,
  `phase5-fallback-results.json`) was outside this brief's named files and the phase5-fallback
  half is exactly the script I could not run to completion above.
- **Whitespace and empty-string handling for `providerId` was tested at exactly three
  representative values** (`''`, three spaces, a tab-newline mix). `.trim() === ''` is a
  general check, but I did not enumerate Unicode whitespace variants (e.g. non-breaking
  space) beyond what `String.prototype.trim()` itself already recognises.
