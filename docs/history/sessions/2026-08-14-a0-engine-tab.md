# A0 — a Tab the engine ignored is not evidence about the markup

Ticket A0 from [docs/plans/capabilities-plan.md](../../plans/capabilities-plan.md) §P0, the queue's "do first" item in
[docs/next-session.md](../2026-08-14-next-session.md). Fixed, measured on three engines, guarded by a test that was
confirmed to fail without the fix.

---

## What was wrong

`tabOutOfScope` decided "trapped" from a single observation: focus landed on a node it had already
visited. Firefox headless never moves focus off the document's **last** tab stop, so the second press
re-observed the same node, and the walk called that a closed cycle.

Two scenarios read that outcome, and both produced a confident wrong answer:

| scenario | `trapped` means | Firefox verdict on clean markup | direction |
|---|---|---|---|
| `no-keyboard-trap` | FAIL | **FAIL** on three plain buttons, no script | false FAIL |
| `focus-trapped-in-dialog` | PASS | **PASS** — "focus cycled within the dialog" | **false PASS** |

The false PASS is the serious one. It certifies containment on a region with no trap of any kind, it
is the direction calibration exists to protect, and **calibration cannot see it** — calibration runs
on Chromium.

## Two recorded claims were wrong

Both were corrected in [CLAUDE.md](../../../CLAUDE.md) and docs/plans/capabilities-plan.md.

1. **"Firefox returned `trapped` in all four cells — the scenario has zero discriminating power on
   that engine."** Not so. Firefox was measured **correct in 3 of the 4** recorded cells. The defect
   is not about `body` scope; it fires for **any scope containing the document's last tab stop**. A
   component harness renders the component with nothing after it, so the affected shape is the
   ordinary case, not an edge case — which makes the blast radius larger than recorded, not smaller.
2. **"The engine did not deliver the key."** It delivers it. A `keydown` for Tab arrives at the page
   and is not cancelled; Firefox's focus manager simply declines to act on it. The mechanism matters
   because the fix keys on exactly this distinction.

## The discriminator

"Focus did not move" has four causes and only three are about the markup. One Tab press from the
named state, measured on all three engines:

| case | Tab seen | prevented | focusout | moved |
|---|---|---|---|---|
| clean page, mid-document | yes | no | 1 | yes |
| trap: `preventDefault` + refocus | yes | **yes** | 1 | yes |
| trap: `preventDefault` only | yes | **yes** | 0 | no |
| trap: `blur` → refocus | yes | no | **1** | no |
| **Firefox on the last tab stop** | yes | **no** | **0** | **no** |

The last row is the only one where focus stayed put with nothing the page did to explain it. A page
can only hold focus by cancelling the key or by letting it go and taking it back, and both are
observable. What is left is the engine, so the verdict is an abstention naming it.

**This is why "focus did not move ⇒ abstain" would have been the wrong fix.** Row 4 — the
`blur`→refocus trap, a real ACT-corpus idiom — looks identical to a broken engine from focus position
alone. That rule would have silently stopped detecting it **on all three engines**. Measured, not
argued: the controls are in the fixtures and in the test.

An undelivered press joins the abstention row rather than deciding it: a page *can* swallow the event
before the probe sees it, and an unobservable cause must not become a verdict.

## The matrix, measured

`no-keyboard-trap` unless marked. Pre-fix → post-fix; unchanged cells shown once.

| cell | chromium | firefox | webkit |
|---|---|---|---|
| clean, mid-document | PASS | PASS | PASS |
| clean, holds last tab stop | PASS | **FAIL → INCONCLUSIVE** | PASS |
| clean, `body` scope | PASS | **FAIL → INCONCLUSIVE** | PASS |
| real trap, inner scope | FAIL | FAIL | FAIL |
| real trap, `body` scope | FAIL | FAIL | FAIL |
| trap via `blur`→refocus | FAIL | FAIL | FAIL |
| trap via `preventDefault` only | FAIL | FAIL | FAIL |
| *contained?* clean region | FAIL | **PASS → INCONCLUSIVE** | FAIL |
| *contained?* real trap | PASS | PASS | PASS |

Chromium and WebKit are byte-for-byte unchanged. WebKit agrees with Chromium on all nine cells.

## Gates

| gate | result |
|---|---|
| `pnpm build`, `pnpm typecheck` | pass |
| `pnpm test` | **1593 passed** (1536 + 57 new), 0 failed |
| calibration | **0/106 false-PASS**, `correctly FAILed` 92/106, hash `55902f0174e3…` — **byte-identical to the recorded baseline** |
| phase2 | 7 / 2 / 1 — as recorded |
| phase5 | 7 PR-READY / 3 escalated / **0 false PASSes** — as recorded |

The byte-identical calibration hash is the load-bearing one: it proves the change is **inert on the
Chromium path** and moves only the stalled-engine case.

## The test was confirmed to fail without the fix

A check that cannot fail is worse than no check, so the guard was falsified before being trusted:
neutralising `tabStalled` turned **6 tests red, all Firefox, none Chromium or WebKit** — which also
independently confirms the fix is engine-neutral.

`pnpm build` and phase4 were not re-run against the disabled build; the falsification used the
already-built tree with the discriminator switched off at its single decision point.

## This change demonstrates the C3a hole, live

`VERIFIER_VERSION` is **identical before and after this fix**: `oracle-c967892dbaa5` on both sides.

It is derived from `VERIFIER_COMPOSITION` in `standard-gates.ts`, which hashes three things — the
standard gate id list, the `kind → gate` map, and `pipelineOnly: ['G5']`. This commit changed none of
them, and `git diff` over that file across the commit is empty. What it changed is **what G6 decides**:
a FAIL became an INCONCLUSIVE and a PASS became an INCONCLUSIVE on an entire engine.

So the oracle now returns different verdicts under a version string that claims it is the same
verifier. Any record stamped `oracle-c967892dbaa5` before this commit and after it asserts a common
provenance that does not exist, and re-measurement across the boundary is illegible in exactly the way
the version was introduced to prevent.

This is [docs/roadmap-next.md](../2026-08-14-roadmap-next.md)'s **C3a**, which it promotes from a 1.4.11 sub-task to a
standalone safety ticket. That promotion is correct, and this is no longer a hypothetical: the hole
was demonstrated by the first gate-behaviour change that went past it. The version needs to cover gate
behaviour, not just gate composition.

Not fixed here — widening the hash is its own ticket with its own blast radius (every stored
calibration record and every ledger row carries the old string), and doing it inside a verdict fix
would bury it.

## What I could not verify

- **Headed Firefox was not measured.** Everything here is headless, which is the configuration the
  repo actually runs. Whether a headed Firefox stalls the same way is open — it does not change the
  verdict, since the abstention is correct either way, but it would change the diagnosis.
- **Only WebKit's button behaviour was measured by me.** The recorded claim that WebKit excludes
  `<a href>` from tab order is carried over from the earlier session's measurement, not re-measured
  here; my fixtures contain no links.
- **No real adopter markup was tested**, only the fixtures in this repo. The claim that a component
  harness typically holds the document's last tab stop is reasoning about harness shape, not a
  measurement of one.
- **phase4 was not run.** It is an ACT-corpus transform gate with no path to `behavior.ts`; the
  gate list was scoped to the blast radius deliberately, per this session's own operational rule.
- **Whether Firefox's stall has other triggers** beyond the last tab stop was not explored. The fix
  does not depend on the trigger — it keys on the page's evidence, not on where focus is.
