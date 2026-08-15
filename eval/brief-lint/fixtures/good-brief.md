# T1 — Example ticket

## Situation
Ground the entry point in `packages/foo/src/index.ts`.

## What to build
1. Add a counter that cannot pass at zero inputs.

## What NOT to do
- Do not touch `packages/bar/**` — another job owns it.
- Do not add dependencies.

## The failure mode I am most worried about
**A counter that passes at zero.** If the test fixture hardcodes the count, the gate looks green while measuring nothing. Prove the test fails when the instrument is blind.

## Gates — all must pass
```
pnpm test
```

If a test that already existed fails, that is a finding: report it, do not edit it to go green.

## Standing rules

1. Tests assert measured numbers exactly. A moved number is a finding, never a test to relax.
2. An admitted gap beats a fake pass. A check that cannot fail is worse than no check.
3. Fail closed on anything unverifiable, with a typed refusal carrying evidence.
4. Do not weaken an existing test to make a new one pass.
5. Cross-platform: no `.pathname`-as-path, no Unix-only shell tools, handle CRLF.
6. `git diff --check` must be clean before you commit — no trailing whitespace. Verify it.
7. No `git stash`, no rebasing, no touching other branches. Commit on the current branch. Do not push.
8. State what you could not verify. An unverified claim presented as fact is the worst outcome.

## Deliverable
Code + report at `docs/history/sessions/2026-08-15-example.md`. Commit on the current branch. Do not push.
