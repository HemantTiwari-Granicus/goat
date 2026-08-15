# {{id}} — {{title}}

## Situation
{{situation}}

## What to build
{{whatToBuild}}

## What NOT to do
{{whatNotToDo}}

## The failure mode I am most worried about
{{failureMode}}

## Gates — all must pass
{{gates}}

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
{{deliverable}}
