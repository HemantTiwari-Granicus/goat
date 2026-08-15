# TASK: Build phase L0 — the experience ledger writer

You are working in a dedicated git worktree on branch `learn/L0-ledger`. Base commit b1c6f0c, main is green.

## Read first, in this order (do not skip)
1. `CLAUDE.md` — repo rules. They are binding.
2. `LEARNING.md` — the full plan. You are building **only the L0 row of §7**. Sections §0, §1, §2, §5, §6 and §8 constrain the design.
3. `ARCHITECTURE.md` — find the runner's `deps` injection seam (L0 attaches there) and the twelve-step runner.
4. `packages/runner` and `packages/cli` source — the CLI boundary where deps are wired.

## Setup
- Run `pnpm install` (this worktree has no node_modules yet; the machine's pnpm store is warm).
- Confirm the baseline is green BEFORE any change: `pnpm -r build && pnpm -r typecheck && pnpm -r test`. Record the totals in SESSION-REPORT.md.

## Scope — L0 exactly (LEARNING.md §7)
1. A ledger **writer** behind `deps.ledger`, injected at the CLI boundary like every other dep.
2. Activation: `--ledger <dir>` flag or `WCAG_BOT_LEDGER` env. **Absent means off**, and the run output must print `ledger: off`. Never defaulted on.
3. Append-only JSONL records, schema per LEARNING.md §2 (ticket, ruleKey, specHash, componentPath repo-relative, fingerprint, outcome incl. ESCALATED, escalationCause, provenance, minimal patch, gateEvidence, attempts chain, recordedAt). Records for ALL outcomes — failures and refusals are first-class (§2's three deliberate choices).
4. The **node fingerprint** helper per §1: deterministic structural hash from baseline evidence — tag, role, attribute *names*, parent landmark kind. Never absolute URLs or filesystem paths (the specId lesson). Must survive a checkout moving.
5. `wcag ledger stats` CLI subcommand (counts by ruleKey/outcome/provenance; read-only).

## Adopted decisions (from §8 — do not relitigate, do note in report)
- Decision 1: ledger is git-tracked in this repo (`ledger/` at repo root, gitignored NOT — tracked), revisit at publish.
- Decision 2: per-target-repo namespace inside one store, e.g. `ledger/<targetRepo>/records.jsonl` — patches must not leak across tenants.
- Decision 3 (human PR feedback): out of scope until L3.

## Hard invariants (violating any of these = the work is rejected)
- **Verification never learns (§0).** `a11y-verify`, `gate0`, the compiler, and the runner's control flow must have ZERO imports/reads of the ledger. Prove it in the report (grep output).
- **Default path byte-identical to today.** With no `--ledger`/env, behavior and all persisted artifacts are unchanged. The existing eval results files must not change.
- Timestamps only inside ledger records (§2's stated carve-out) — nowhere else new.
- No absolute paths, no `harnessUrl`, in any record field.
- The ledger is data, never instructions (§5) — no rendering into prompts in L0; recall is L1, not yours.
- Do NOT edit LEARNING.md, existing eval baselines, or any existing test's expectations. If an existing test seems to need changing, STOP that thread and record it as an open question instead.

## Exit criterion (from §7)
A 10-ticket eval run with `--ledger` produces 10 well-formed records; default path unchanged. If the eval harness in `eval/` needs live network/model access to run, do NOT fake or stub the result at the eval level — instead cover the writer with unit/fixture tests (well-formedness, append-only, off-by-default, fingerprint determinism, per-target namespacing, stats command) and record "live eval pending" in the report.

## Gates (all must be green before you finish)
```
pnpm -r build && pnpm -r typecheck && pnpm -r test
```
New code ships with its own vitest tests in the owning package's existing test layout.

## Deliverable
- Small logical commits on `learn/L0-ledger` (this branch). Never touch `main`. Never push. Never modify files outside this worktree.
- `SESSION-REPORT.md` at the worktree root: what was built and where, baseline vs final gate totals, the §0 grep proof, adopted-decision notes, open questions, anything left for a live run.
