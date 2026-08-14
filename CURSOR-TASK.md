# TASK: Rung-B re-run on LIVE Apex — the uncontaminated capability test, under the generation-2 oracle

Branch `work/live-apex-rungb`, based on merged `main` (generation 2, `b1209b5`). Apex is running locally.

## What this is
On 2026-08-13 the bot swept the live Apex global-search overlay, found 5 real defects, synthesised 5 honest
tickets, classified them, and ran them. **Result: 0 fixed / 5 refused / 0 wrong outcomes.**

That result was **un-interpretable**, because `runTicket` wired only 4 gates while the MCP server wired 8 — so
any G1/G7/ARIA-AT/simulator-dependent key died at step 5, mislabelled `BASELINE-DID-NOT-REPRODUCE`. **That is
now fixed and merged** (`createStandardGates`: G1, G2a, G2b, G8, G7, G4, G6, G3; typed `GATE-SET-INCOMPLETE`
replaces the lie). Also merged since: the focus-return assertion is now reachable, the JSX re-parse guard, and
the hardened classify path.

**Your job: re-run those same 5 tickets and report how many now reach PR-READY.** This is the only
uncontaminated capability measurement this project has — the tickets are real, open, and never fixed.

A specific falsifiable prediction to test: **APEXSEARCH-2** classified `act:afw4f7` (contrast) and died at
step 5 purely for want of G7. The recorded 8-gate result on that same spec was **FAIL at 3.91:1**
(`rgb(0,141,168)` on white, needs 4.5), and `strengthen-text-contrast` exists. It should now reproduce and be
fixable. If it does not, that is the finding.

## Inputs (all already exist — do NOT re-hunt or re-synthesise)
Surviving artifacts from the original hunt:
```
/private/tmp/claude-502/-Users-Shared-sv-kubernetes/3ecd3f78-bb2a-4ebc-bb66-ce357533106b/scratchpad/rung-b/
```
Contains `tickets/APEXSEARCH-{1..5}.json`, their `.validated.json` classifications, and for APEXSEARCH-2 a
full `input-*.json`, `compile-*.json`, `spec-*.json`, `result-*.json`. Reuse the existing tickets and their
validated classifications — re-classifying would contaminate the comparison.

Authenticated session (already captured, valid as of 15:06 today):
```
APEX_STATE=/private/tmp/claude-502/-Users-Shared-sv-kubernetes/d72da859-b76c-4566-af82-9a57434ebf1f/scratchpad/apex-state.json
```
Protocol is documented in `HANDOFF.md` → "Running the live-Apex loop".

## APEX SAFETY — read twice, this is someone's working tree
Apex lives at `/Users/Shared/sv-kubernetes/applications/apex`. It is on branch **`develop`** with **6 files of
the user's uncommitted work** (package.json version bumps + `containers/graphql-v1/lib/models/test.ts`).

Baseline recorded at:
`…/d72da859-…/scratchpad/apex-baseline-status.txt`, `apex-baseline-uncommitted.patch`, `apex-baseline-head.txt`

Rules, absolute:
- **Do NOT commit anything in the Apex repo. Do not create branches there. Do not `git stash`. Never run
  `git checkout .`, `git reset`, or `git clean` in Apex.** The user's uncommitted work must survive untouched.
- The run patches the tree at step 11 by design. Revert **only** the specific files the bot patched, by
  explicit path, using `git checkout -- <path>`.
- **Deliverable for any fix is a `.patch` file**, written to this worktree's `results/` directory — not a
  commit and not a branch in Apex. The user applies it later if they want it.
- At the end, `git status --porcelain` in Apex must match `apex-baseline-status.txt` **exactly**, and
  `git rev-parse HEAD` must match `apex-baseline-head.txt`. Verify this and paste both in your report. If they
  do not match, say so loudly at the top of the report — do not attempt a clever repair.

## Credential hygiene
`apex-state.json` is a live session credential. Do not print its contents, do not copy it elsewhere, and
**delete it as your final action**. Confirm the deletion in the report.

## What to run
For each of APEXSEARCH-1..5, using the existing ticket + validated classification, run the full pipeline
against live Apex on this generation-2 build, with the codemod-primary / model-fallback fixer. Record per
ticket: compile key, outcome, the gate that decided it, wall-clock, and the escalation reason when refused.

## Hard invariants
- **Report what happens. Do not tune anything to improve the number.** If it is still 0/5, that is the result
  and it is valuable — it would mean the binding constraint was never the gate wiring.
- A `GATE-SET-INCOMPLETE` outcome is now a legitimate, honest result — record it as such, distinct from
  `BASELINE-DID-NOT-REPRODUCE`.
- Never auto-merge anything, anywhere.
- Do not modify the bot's frozen artifacts (`calibration-full.json`, `eval/phase2/results.json`).
- If the session state has expired (a redirect to the OAuth login page — defect D15), **STOP immediately** and
  report it. Do not measure the login form.

## Deliverable
- Commits on `work/live-apex-rungb` (in the BOT repo only): the run harness/scripts you needed, the per-ticket
  results under `results/`, and any produced `.patch` files.
- `SESSION-REPORT.md` at this worktree root, leading with the headline: **N of 5 PR-READY (was 0 of 5)**.
  Then the per-ticket table, the APEXSEARCH-2 contrast verdict specifically, the Apex-tree restoration proof
  (both git checks), credential-deletion confirmation, and anything that blocked a ticket.
