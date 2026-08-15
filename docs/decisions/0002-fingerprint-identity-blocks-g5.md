# ADR 0002 — axe node identity is unstable; G5 cannot be built on it

**Status:** RESOLVED 2026-08-12 · **Date:** 2026-08-11 · ~~Blocks: Gate 5~~ — G5 is built

## The finding

docs/build.md C3 says to fingerprint axe findings as `rule.id + ancestry` rather than axe's `target`,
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
   whose job it is. docs/build.md C3 already assigns the regression gate to IBM; this reinforces it, but
   **the xpath keying must be measured against the same sibling-insertion attack before trusting it.**
4. **Set-difference on counts per rule** — coarse: "did any rule's violation count increase". Immune to
   identity entirely, loses the ability to say *which* node.

## Decision required before writing G5

Measure option 3 against the sibling-insertion attack. If IBM's xpath keying breaks the same way, build
option 1 with option 4 as the backstop, and accept that the regression gate reports rule-level rather
than node-level regressions where elements carry no stable attributes.

Do not write G5 until this is settled — a regression gate with unstable identity is worse than no
regression gate, because it manufactures trust it has not earned.

---

## RESOLUTION — 2026-08-12

**Option 3 is out. Option 1 built, with option 4 as the backstop, exactly as the decision rule
specified.**

### The measurement the ADR asked for

Same untouched `<button id="keep">`, only sibling markup differing, run against the shipped tools:

```
             axe ancestry                              generic xpath
baseline     html > body > main > div > button         /html[1]/body[1]/main[1]/div[1]/button[1]
insert BEFORE  … > div > button:nth-child(2)           /html[1]/body[1]/main[1]/div[1]/button[2]
insert AFTER   … > div > button:nth-child(1)           /html[1]/body[1]/main[1]/div[1]/button[1]
             3 distinct keys                           2 distinct keys
```

Then **IBM Equal Access 4.0.30 was installed and its source read directly**, rather than trusting a
model of it. `lib/common/report/BaselineManager.js` reduces every issue to exactly `{ ruleId, xpath }`:

> *"Only need to compare the ruleId and xpath in for each of the issues"* — with its own documented
> examples `"/html[1]/head[1]/style[1]"` and `"/html[1]/body[1]/div[2]/table[3]"`, and
> `issue.xpath = issue.path.dom` at the comparison site.

Positional, by construction. IBM inherits the identical weakness, so delegating to it would have
imported the blocker rather than solving it. **The dependency was removed after the measurement** — it
pulls 92 packages including puppeteer and chromedriver, its ignored build scripts broke `pnpm build`,
and its only value here was this one-time source inspection.

### What was built

`packages/a11y-verify/src/ax/identity.ts` — content-addressed identity keyed on the rule id plus the
element's author-controlled attributes (`id`, `data-testid`, `name`, `type`, `href`, `for`), its role,
and — only when nothing else distinguishes it — its author-supplied name. Position, ancestry, xpath
indices and **text content** are all excluded; text is excluded specifically because a fix legitimately
changes it, and a fix that adds a name must read as "fixed", not as "one vanished and another appeared".

Two refinements the implementation forced, neither anticipated by the ADR:

- **Framework-generated ids are worse than no id.** React's `useId` (`:r7:`), MUI's `mui-1234` and
  friends change between renders, so keying on them makes an unchanged node look new on every scan —
  the false-FAIL storm in another guise. They are filtered out and the node falls back to
  not-identifiable.
- **The diff is a multiset, not a set.** Two identical unnamed buttons produce the same key by
  construction, which is the honest answer. Set difference would report zero new violations when one
  broken button became two.

`packages/a11y-verify/src/gates/regression.ts` — G5 itself. It reports at the **coarsest honest
granularity**: node-level when every finding in the comparison carries a stable attribute or an
author-supplied name, and per-rule counts otherwise, saying which it used in `detail.granularity`. With
no baseline it returns gate-level `inconclusive`, never a pass.

### Two bugs the tests caught, both in the direction the ADR warned about

- Attribution used axe's `node.html`, which is the element's whole outerHTML — so `<html>` "contained"
  the target scope and every page-level finding was attributed to the ticket and silently excluded from
  the regression check. Now reads the element's own opening tag.
- The accessible-name fallback used the element's text, contradicting this module's own design note. A
  page-level finding on `<html>` took the entire document's text as its "name", so any content change
  moved its key — measured as a spurious `html-has-lang: 0 → 1` between two near-identical pages.

11 tests in `test/regression-g5.test.ts`, including the ADR's own attack: **one key for the unchanged
element across all three variants**, where axe gives three and xpath gives two.
