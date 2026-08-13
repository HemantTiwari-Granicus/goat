# Handoff — 2026-08-13 (second session of the day)

The short entry point for a fresh chat. [ROADMAP.md](./ROADMAP.md) is the long view.
`NEXT.md` is superseded.

**On `main`, tree clean, 6 commits past the merge (`ef082ef..a004b4f`). No remote — nothing is
published, and publishing is a decision nobody has made.**

---

## 1. The goal, and where each step stands

This is the frame for everything else. The product is five steps; **two are built, one diverged, two
were never started.**

| | Step | State |
|---|---|---|
| 1 | A WCAG ticket enters the sprint and triggers the bot | ⬜ **NOT BUILT** — no Jira adapter |
| 2 | AI analyses the ticket | ✅ **BUILT** — the host's model classifies, answer validated against 33 keys |
| 3 | **AI fixes the issue** | ⚠️ **NOT BUILT** — 17 deterministic codemods instead; no model in the fix path |
| 4 | Verify with Playwright / Guidepup, and whatever else is possible | ✅ **BUILT** — 9 gates, ahead of the brief |
| 5 | Raise a PR | ⬜ **NOT BUILT** — `PR-READY` is a rendered string |

**Step 3 is the live question, and it should be re-decided rather than defended.** It was closed to
the model on real evidence: on `DMSMVR-5192` a fix that *added* a keyboard handler beside an existing
one left focus escaping exactly as before **while reporting success**. At the time nothing could
catch that.

That argument is weaker now. The oracle built since reproduces the defect in a browser, re-checks
after the fix, **reverts the fix and requires the defect to return**, diffs the rest of the page, and
has 0 false-PASSes across 106 known-failing W3C cases. **None of it cares who wrote the patch.** The
expensive half of "let AI fix it safely" is already built and measured.

`ARCHITECTURE.md` settles the question of intent: it has always specified a **`FIX AGENT`** component
and "fixer (codemod **or** model)" as step 5 of its loop. The model-authored path was never descoped
by design — it was simply never built, and the codemods are **the subset of fixes that need no model
at all**: the safe floor, not the ceiling.

### The three decisions that gate building it

Product calls, not technical ones. Nothing should be built until they are made:

1. May an AI-authored patch ever **auto-merge**, or does it always go to a human PR?
2. Is AI-authored fixing the **fallback** for the 3-in-10 the codemods refuse, or the **default**?
3. Should Guidepup drive **real NVDA/VoiceOver**? `PLAN.md` descoped the Dual-AT gate in favour of the
   Virtual Screen Reader simulator plus CDP's native tree. That was a cost decision and is reversible.

### The shape that gets there, with the pipeline unchanged

At step 7, when no codemod fits, hand the ticket and the collected evidence to the model, take its
patch, and run it through **steps 8–12 exactly as a codemod's patch is run**. Fail any proof,
escalate as today. A second fix *provider* behind the same gate — not a new pipeline.

**Headless Cursor is the right host** for both step 2 and step 3, because it keeps the "no LLM SDK, no
credential in this repo" property — Cursor owns the credential. `wcag prompt`, `wcag classify` (with a
retry budget) and `wcag run` already exist:

```bash
wcag prompt --ticket ./ticket.json | cursor-agent -p --output-format text | wcag classify --ticket-key <id> --answer - \
  && wcag run --input ./run-input.json --fixer <module>
```

**One constraint that decides its shape, measured not assumed:** there are two ways to attach a model
and only one works unattended. Over **MCP**, Cursor calls the bot — that is the interactive path and it
works today, but the server cannot pull an answer *out* of Cursor, because PHASE3 §6 records that MCP
*sampling* is **unimplemented in both hosts and deprecated in the current spec**. So the headless
pipeline must invert control and drive Cursor from the **CLI**. The demo uses MCP; the unattended
pipeline cannot.

---

## 2. Run it

```bash
pnpm install && pnpm build && pnpm test          # 954 tests, ~3 min
node eval/phase2/run.mjs                         # 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
node eval/phase5/run.mjs                         # 7 PR-READY / 3 escalated / 0 false PASSes
node eval/phase4/verify-transforms.mjs           # 38/38 decidable ACT failures; non-zero exit on regression
cd packages/a11y-verify && node scripts/calibrate-full.mjs   # 0/106 false-PASS, 92/106 correctly FAILed
#   Run calibration TWICE and diff the reports. Byte-identical now, so any move is a finding.
#   Comparing one run against a number in a file is what hid D11 for eleven rounds.
```

| Package | What it is |
|---|---|
| `assertion-spec` · `aria-at-data` · `act-corpus` | the IR, the ARIA-AT corpus, the ACT corpus |
| `a11y-verify` | the oracle — G1, G2a, G2b, G3, G4, G5, G6, G7, G8 |
| `gate0` | `compileFromKey` — 23 `act:` + 7 `pattern:` templates |
| `inference` | prose → key. 33-key namespace incl. 3 `abstain:` keys. No LLM SDK, no credential |
| `codemod` | 17 transforms (16 markup, 1 CSS); a patch is data, only the runner writes — and un-writes |
| `runner` | `runTicket` — PHASE5 §0's twelve steps, one escalation variant per cause |
| `mcp-server` · `cli` | the shipping form: 5 MCP tools, host-as-classifier; `wcag` on the CLI |

**Read in this order:** `CLAUDE.md` (fully — every line was paid for by a measured defect) ·
`ROADMAP.md` · `DEFECTS.md` (D1–D15 and D9's residual, all closed, with evidence) · `CALIBRATION.md`
(runs 12 and 13) · `ARCHITECTURE.md` (the target shape, with a built/not-built table) · `PHASE3.md` ·
`PHASE5.md` · `DEMO.md`.

---

## 3. What this session did

### Phase 4 — 6 transforms to 17, and every oracle-decidable rule is now covered
Thirteen of the 35 backlog rules have a transform, and **no remaining backlog rule has a Gate 0
template.** Coverage is bounded by the oracle, not by effort.

`node eval/phase4/verify-transforms.mjs` → **38 of 38 decidable ACT corpus failures handled**: 34
fixed and oracle-confirmed, 4 correctly refused. Ten more are declared pre-existing abstentions,
counted neither way.

Added: `allow-viewport-zoom`, `set-html-lang` (covers `b5c3f8` *and* `bf051a`),
`hide-focusable-from-aria-hidden`, `strip-invalid-role`, `strip-undefined-aria-attrs`,
`remove-meta-refresh`, `drop-broken-headers-attr`, `strip-aria-not-permitted`,
`restore-focus-indicator` (the only one that edits CSS), `wire-existing-label` (a split rule — repairs
miswired labels, refuses to write missing ones), `strengthen-text-contrast` (arithmetic; **its diff
must never auto-merge**, because it always changes a visible brand colour).

**Selection rule worth reusing:** pick the next transform by which rules Gate 0 *already has a
template for*, not by backlog score. A templated rule compiles to a real spec, so the shipped oracle
decides it and the corpus supplies labelled fixtures — you verify against markup the ACT maintainers
labelled `failed` instead of a fixture you wrote yourself.

**Why the remaining 22 are not more of the same.** None has a template. Five are in
`KNOWN_ENGINE_GAPS` — templates *removed* after calibration measured them false-PASSing (`6a7281`) or
never firing (`e6952f`/`3ea0c8` delegate to axe's `duplicate-id`, which axe ships **disabled**). A
transform for those can never reach PR-READY: the runner cannot reproduce a baseline the oracle will
not decide, so every run escalates at step 5. **Each needs a bespoke check first, and the check is the
larger half.**

### The review round that mattered — 38/38 green while the transforms corrupted React
An adversarial pass found **ten critical defects, every one reproduced by execution**, on code the ACT
harness had just passed. The corpus is simple static HTML: **no JSX, no nested tables, no `>` inside an
attribute value, no DPUB roles, none of the modern `:focus-visible` idiom.** Apex is React, so all of
them were live:

```
<button onClick={() => go()}>  →  <button onClick={() = tabindex="-1"> go()}>   syntax error in .tsx
<span aria-hidden="true" /><button>Delete</button>  →  strips a VISIBLE control from the tab order
:focus:not(:focus-visible){outline:none}  →  deleted — the idiom that PRESERVES the keyboard ring
```

All 21 reproductions re-run and fixed. Two rules came out of it, both now in `CLAUDE.md`:

- **A safety argument that holds in one direction is not a safety argument.** `tags.ts` argued the
  `[^>]*>` truncation was safe because a truncated tag "fails the attribute lookup rather than
  matching the wrong element". True of *removals*; `setAttribute` inserts before the tag's last
  character, which on a truncated tag sits inside an attribute value.
- **Never restate the oracle's data.** The hand-written ARIA tables disagreed with axe on **46 roles,
  every disagreement in the deleting direction** — `aria-expanded` was omitted from 43 roles axe
  allows it on, so an ordinary disclosure `<li>` had its state stripped. Both now derive from
  `axe.commons.aria` at runtime. axe *is* the oracle grading these rules; a table beside it can only
  drift, and drift in a removal transform deletes live semantics.

### Three harness properties worth keeping
- **A refusal counts as correct only when declared in advance** (`mustRefuse`), and an *unexpected fix*
  on a declared-refusal case fails the run too — that direction catches a transform inventing content.
- **Abstentions are declared with their measured reason.** A NEW abstention still fails the run.
- **A complete removal fix can make the rule inapplicable** — remove the only bad `role` and axe has
  nothing to evaluate, so the verdict is INCONCLUSIVE, not PASS. Confirmed instead by a second G8
  `dom` assertion built from the transform's own `attributeChanges`, where absence is a FAIL.
  **Consequence nobody has addressed: through the runner, removal-shaped transforms escalate at step 9
  rather than reaching PR-READY, because step 9 wants PASS.**

### Housekeeping and docs
Six stale worktrees removed (708 MB) after verifying each clean and fully merged; `.claude/`
gitignored. Artifact churn fixed — and the documented cause was wrong: `specId` was always stable
(10/10 identical), the real movers were a wall-clock `durationMs` nobody had named and calibration
results pushed in completion order by six concurrent workers. Both artifacts are byte-reproducible
now, **so a diff in either is a finding** — better than a rule saying don't commit them. All thirteen
docs swept for staleness.

---

## 4. Next moves, in order

1. **Make the three decisions in §1.** Everything about step 3 is blocked on them.
2. **Build the two adapters** — Jira in, PR out. They are the shorter path to an unattended loop and
   are independent of step 3. `checkScope()` already enforces the write boundary; wire the adapter's
   diff through it rather than reimplementing. **Refusals must transition the ticket back with a
   comment**, or everything the bot declines sits silently in In Progress and the board rots.
3. **Then the AI fix path**, as a second provider at step 7.
4. Not on the critical path: the remaining 22 rules need checks before transforms; Phase 3 is k=1
   with no variance estimate, and PHASE3 §8 argues 10 tickets cannot support a precision *rate*.

**Assume a fifteenth review round finds more.** Fourteen rounds have each found real defects in code
with passing tests. This session's round found ten in code that was 38/38 green.

---

## 5. Rules this codebase paid for

- **Treat "optional with a safe-looking default" as a defect smell.** Six fields have defaulted to the
  wrong side: `expectedAssertionIds: []`, `EMPTY_REGRESSION`, `.catch(() => -1)`, `mutatesPage?`,
  `applyPatch?`, `ApplyOutcome.written?`.
- **A number that moves is a defect in the instrument until proven otherwise, never a law of the
  world.** Both halves of D11, and this session's artifact churn, were first written down as
  properties of the world. All three were ordinary discarded observations.
- **A green corpus run means "no regression on what the corpus contains", never "verified."**
  Calibration and adversarial review measure disjoint things. Run a transform against the real
  codebase's idiom before trusting it.
- **A safety argument that holds in one direction is not a safety argument.**
- **Never restate the oracle's data — import it.**
- **Markup declares; only the browser acts.** For anything timing-shaped, observe it before writing
  down a cause. Three rounds in a row failed this on one fixture class.
- **When one observation has two causes, measure — do not pick the friendlier one.**
- **A writer that reports success must say what it wrote**, and so must the writer that puts things
  back. A write that landed is still not a page the app is serving: poll until it agrees.
- **A race has two sides; the one written down is the one that fails safely.** Step 10's revert-side
  race was named in three documents because it fails loudly. The identical race on the re-apply side
  failed *open* and appeared in none of them. Harden the quiet half first.
- **Worktrees share one `git stash` stack.** Three parallel agents collided on it. For before/after use
  `git checkout <base-sha> -- <path>` then `git checkout HEAD -- <path>`. **Never `git stash`** — and
  **commit before the red-before demo**, or the restore takes your uncommitted fix with it.
- **Calibration cannot see G4** — `calibrate-full.mjs` never instantiates it. Green calibration after a
  G4 change means "not measured", not "no regression".

---

## 6. Hazards and housekeeping

- **No credential is on disk.** `eval/phase5/capture-session.mjs` makes a fresh one cheap, and a stale
  one is D15 — never reuse. Nothing here should ever type a credential.
- `probe/` and `*.tmp.mjs` are gitignored scratch. `probe/d9-adversarial.mjs` (the five-reverter
  attack) is worth keeping locally.
- The Apex tree at `/Users/Shared/sv-kubernetes/applications/apex` was left **clean**, on
  `DMSMVR-3695-Fulfill-Brochures-in-Bulk-Using-Grid-Actions` at `304819fb6`.
- `packages/act-corpus/data/cases-patched/` is generated by the phase-4 harness on every run and is
  gitignored.

### Running the live-Apex loop

```bash
# 1. A fresh session — the state file expires and a stale one is D15.
OUT=/path/to/apex-state.json node eval/phase5/capture-session.mjs   # headed; waits for the redirect

# 2. Reproduce the defect on a SCRATCH branch, never on someone's feature branch.
cd /Users/Shared/sv-kubernetes/applications/apex
git checkout -b wcag-verify-$(date +%s)          # tree must be clean first
#   …remove the skip link from containers/react/src/components/App/AppContent.tsx…
#   webpack recompiles in ~500-800ms; check `kubectl logs apex-react-<pod> --tail=3`

# 3. Run it.
APEX_STATE=/path/to/apex-state.json node eval/phase5/live-ticket.mjs

# 4. Restore. The run ends with the tree PATCHED by design — step 11 needs it.
git checkout -- containers/react/src/components/App/AppContent.tsx
git checkout <original-branch> && git branch -D <scratch>
```

The D9 / D10 / D11 / D15 narratives that used to live here are in **`DEFECTS.md`**, which is their
proper home — all closed, with evidence.
