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
   In a target repo, also run `node scripts/check-diff-hygiene.mjs --repo <repo> --base <base ref>`
   and clear every FAIL. Line-ending churn and a whitespace-inflated diff are not style: they
   re-render untouched lines as authored, and that has already cost a human review round.
7. No `git stash`, no rebasing, no touching other branches. Commit on the current branch. Do not push.
8. State what you could not verify. An unverified claim presented as fact is the worst outcome.
9. Match the host repo, not your own style. Read 2–3 neighbouring components and their tests
   first — **and check the neighbour is not stale.** A prop a neighbour still uses can be
   deprecated; MOS-1850 forwarded an accessible name through MUI's `inputProps` because
   `RadioButton` does, and twelve other files in the same package already used `slotProps`.
10. Minimal diff. Touch only files the defect requires. A change to shared types or a second
   component needs explicit justification in the evidence bundle.
11. Comments follow the host's own practice. Add one only where the codebase already comments
   that sort of thing, or where the change touches critical functionality. Never to explain
   yourself to your reviewer — that belongs in the evidence bundle. Never comment out code.
12. Tests only on functional change. New behaviour → test it. Unchanged behaviour → no new test.
   Update an existing test only when the change genuinely breaks it.

## Deliverable
{{deliverable}}
