# Generation 4 — the stable baseline for the five-ticket campaign

**Date:** 2026-08-15. **Tagged at:** the commit carrying this file, on `main` (parent `48fbed3`).
**Verified by:** a clean-install verification (node_modules wiped, 20 dirs) run by an independent
agent after all merges — not by trusting any branch's own reports.

## What this generation is

Generation 3 plus, in merge order: the five overnight branches
(`fix/focus-selector-fallback` — the oracle can now decide id-less markup, with two false-PASS
pathways closed and regression-covered; `work/D1-provenance`; `work/D3-baseline-pin`;
`work/D2-refusal-split` — disposition-aware FIX-REFUSED; `docs/overnight-2026-08-15`), then the
two handoff bugs fixed:

- **Path-stable specIds** (`fix/phase5-specid-path`): a spec's identity no longer encodes the
  checkout directory. Trust contract: `harnessPath` XOR `harnessUrl` at the assertion-spec
  boundary; `harnessPath` requires a non-empty `repoRoot`; patched-arm URLs are runner-internal
  and never ride the spec; a golden URL-only specId pin guards legacy identity. Proven: all ten
  phase5 specIds byte-identical across three different absolute paths (two builders' proofs plus
  an independent verifier's third path).
- **Structured refusal causes** (`fix/refusal-cause-field`): `FixOutcome.cause` is preferred over
  prose parsing in exactly one precedence function; an unmapped cause stays honestly `null` even
  when a parseable bracket is present (test-pinned); DMSMVR-5192 now classifies as `ticket`.
  The two harness-level bare-prose refusals (5071, 4584) remain deliberately unclassified — a
  recorded vocabulary-gap decision, not an accident.

Plus one new instrument: **`eval/mosaic/acceptance.mjs`** — the scripted
FAIL-before/PASS-after harness that measures a fix on a real component through the bot's own
oracle against a live Storybook. Exit 0 only for FAIL(baseline)→PASS(fix) with full teardown;
abstain/unknown verdicts can never reach success; cleanup failures exit 6; emergency signal
cleanup registers resources synchronously at spawn. Proven live against
`/Users/Shared/sv-kubernetes/containers/sv-mosaic` (`develop` @ `5a5bad07`): it measured the
known tooltip-on-focus defect — baseline FAIL, fix FAIL, exit 4 — and left the target repo
clean, no worktrees, port freed.

## The numbers (clean install, main @ 48fbed3)

- `pnpm build` / `typecheck` / `test`: EXIT 0 — **1843 vitest tests** (assertion-spec 64,
  runner 120, eval/mosaic 60, …) + phase3 **35/35** = 1878 green.
- phase2 **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED**; phase4 **38/38**; phase5
  **7 PR-READY / 3 escalated / 0 false-PASS** with the tree byte-clean after the run.
- Calibration ×2: **0/106 false-PASS · 92/106 FAILed · 0 unscoreable**, byte-identical, hash
  `55902f0174e3df9f…` unchanged. `VERIFIER_VERSION = oracle-c967892dbaa5`, unmoved.

## How it was built

Every code change was authored by cursor-cli agents (composer-2.5 and
claude-sonnet-5-thinking-high), adversarially refuted to convergence by a different model family
(gpt-5.3-codex-xhigh, read-only), and verified by an independent agent that re-ran every gate
rather than reading reports. The specId fix took three refute rounds; the harness took two; the
refusal-cause fix passed its first. Refuters found real, blocking defects in work whose gates
were green — the cross-family refute remains load-bearing, not ceremonial.

## What this generation does NOT establish

- The bot has still fixed **zero** real open tickets; precision-at-merge still has a denominator
  of zero. Generation 4 is the launchpad, not the result.
- `file://` specs compiled via CLI/MCP without `harnessPath` remain checkout-path-sensitive by
  design (documented at both surfaces); real tickets compile against http(s) URLs.
- Two phase5 refusal reasons (5071, 4584) carry no cause in the vocabulary yet.
- Parked follow-ups (session task #9): D3's missing-baseline-path auto-establish; D1's
  injected-invoker providerId default; an end-to-end golden pin through `compileFromKey`; a
  direct `FixOutcome.cause` pin at the fix-agent provider seam; gate-checklist wording that
  points the disposition check at phase5, not phase2.

## Next

Classify the locked 7-candidate MOS slate on this exact binary; run 5 tickets end-to-end with
cursor fixers, each accepted only on the mosaic harness's FAIL→PASS with the target repo's own
tests green.
