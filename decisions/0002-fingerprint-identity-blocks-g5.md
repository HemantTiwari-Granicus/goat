# ADR 0002 — axe node identity is unstable; G5 cannot be built on it

**Status:** open blocker · **Date:** 2026-08-11 · **Blocks:** Gate 5 (non-regression delta)

## The finding

BUILD.md C3 says to fingerprint axe findings as `rule.id + ancestry` rather than axe's `target`,
because axe's own maintainers flag `target` as unstable. That was right as far as it went. Adversarial
review measured the replacement and it is **also unstable**.

Same untouched `<button id="keep">`, only sibling markup differing:

```
baseline          button-name@html > body > main > div > button
sibling BEFORE    button-name@html > body > main > div > button:nth-child(2)
sibling AFTER     button-name@html > body > main > div > button:nth-child(1)
```

Three fingerprints for one unchanged element. The trailing case is the nastiest: with a single child
axe emits no `:nth-child` qualifier at all, so adding **any** sibling anywhere in a container renumbers
every finding inside it.

## Why this blocks G5

G5's whole job is "zero new violations", computed by diffing a before-scan against an after-scan. With
positional identity:

- a patch that adds one element makes every pre-existing violation in that container look **new** → a
  false-FAIL storm that would make the gate unusable within a day, and
- symmetrically, a violation that merely got renumbered is indistinguishable from one that was
  genuinely **fixed** → a false-PASS, which is the error class that reaches production.

Which direction it lands in depends on how the diff is written, so this cannot be papered over by
choosing the comparison carefully. The identity itself is wrong.

## Also confirmed

The shape normalisation in `fingerprint()` is correct, but the code comment attributed nesting to
frames. It is actually **shadow DOM**: axe's `UnlabelledFrameSelector` is `CrossTreeSelector[]`, the
outer array is the frame dimension and the nesting comes from `ShadowDomSelector`. Comment corrected;
behaviour was already right.

Separately: with `ancestry: true` absent, `fingerprint()` **silently** falls back to `node.target` — the
exact field C3 says never to use. A silent fallback to a known-bad key is a fail-open. It must throw or
return inconclusive.

## Candidate identities, none yet chosen

1. **Content-addressed** — hash of the element's own stable attributes (`id`, `data-testid`, `name`,
   `role` + accessible name) plus the rule id. Stable under sibling churn; fails on elements with no
   distinguishing attributes.
2. **Anchor-relative path** — path from the nearest ancestor carrying a stable id, so renumbering only
   affects findings inside that anchor. Degrades gracefully; still positional in the tail.
3. **Delegate to IBM Equal Access** — `getDiffResults`/`assertCompliance` already implement baselining,
   keyed on xpath + ruleId. Inherits the same positional weakness but is at least maintained by someone
   whose job it is. BUILD.md C3 already assigns the regression gate to IBM; this reinforces it, but
   **the xpath keying must be measured against the same sibling-insertion attack before trusting it.**
4. **Set-difference on counts per rule** — coarse: "did any rule's violation count increase". Immune to
   identity entirely, loses the ability to say *which* node.

## Decision required before writing G5

Measure option 3 against the sibling-insertion attack. If IBM's xpath keying breaks the same way, build
option 1 with option 4 as the backstop, and accept that the regression gate reports rule-level rather
than node-level regressions where elements carry no stable attributes.

Do not write G5 until this is settled — a regression gate with unstable identity is worse than no
regression gate, because it manufactures trust it has not earned.
