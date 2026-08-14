# D2 Session Report

## What changed and why

Goal: split `FIX-REFUSED` into the two real causes (`ticket` vs `infrastructure`) without re-deriving cause classification in runner code.

### 1) Runner escalation type now carries disposition

- Updated `packages/runner/src/types.ts`.
- Added `FixRefusalDisposition = 'infrastructure' | 'ticket'`.
- Added `disposition: FixRefusalDisposition | null` to the `FIX-REFUSED` escalation variant.
- `null` is intentional for unknown/non-fix-agent refusal strings so the runner does not silently classify to either side.

### 2) Runner now populates disposition from fix-agent helpers

- Updated `packages/runner/src/run.ts`.
- Step 7 now computes `FIX-REFUSED.disposition` by calling fix-agent's `parseRefusalCause` and `dispositionOf`.
- Loading is done lazily from `packages/fix-agent/dist/index.js` to avoid introducing a workspace dependency cycle between `runner` and `fix-agent`.

### 3) Advice text now branches on disposition

- Updated `packages/runner/src/run.ts`.
- `infrastructure` branch now states that no fix attempt completed and instructs to fix environment/provider then retry.
- Ticket-compatible branch keeps the exact previous wording:
  - `A refusal is the product working. The baseline reproduced, so this ticket comes back with a verified defect and a stated reason no bounded transform covers it — that is a human fix, not a retry.`
- Unknown disposition (`null`) keeps the ticket-compatible wording for backward compatibility, while still exposing `disposition: null` for explicit consumer routing.

### 4) Tests added for both dispositions, null path, and DMSMVR-5192 wording lock

- Updated `packages/runner/test/escalations.test.ts`.
- Added:
  - infrastructure-cause refusal test (`[model-unavailable] ...`) asserting `disposition === 'infrastructure'` and infrastructure advice.
  - ticket-cause refusal test (`[patch-empty] ...`) asserting `disposition === 'ticket'` and exact legacy advice text.
  - unknown-cause test (`[existing-behaviour] ...`) asserting `disposition === null` and not silently mapped.
  - DMSMVR-5192 wording regression test asserting byte-identical legacy advice text.
- Existing runner tests for no-op patch and thrown fixer now also assert `disposition === null`.

### 5) Consumer checks and decision

- Checked `packages/jira-adapter` refusal write-back path:
  - `renderEscalationComment()` is generic over escalation evidence, so the new `disposition` field is included automatically in JSON evidence.
  - No routing change made.
- Checked `packages/scm-adapter`:
  - It only proceeds on `PR-READY`, and throws `OutcomeNotReadyError` for any escalation (including `FIX-REFUSED`).
  - No routing change made.
- One test fixture update was required for type completeness:
  - `packages/jira-adapter/test/report.test.ts` (`FIX_REFUSED` literal now includes `disposition: null`).

## Measured gate output

All required gates were run and exited 0.

### Workspace gates

Command:

`pnpm install && pnpm build && pnpm typecheck && pnpm test`

Result:

- Exit code: `0`
- Full workspace build/typecheck/test completed successfully.

### Phase 2

Command:

`node eval/phase2/run.mjs`

Result:

- Exit code: `0`
- Measured:
  - `SOLVED 7/10`
  - `REFUSED 2/10`
  - `OTHER 1/10` (the single `FIX-REFUSED`, DMSMVR-5192)

### Phase 5

Command:

`node eval/phase5/run.mjs`

Result:

- Exit code: `0`
- Measured:
  - `PR-READY 7/10`
  - `ESCALATED 3/10`
  - `0 false PASSes`
- Printed expectation check in output:
  - `7 PR-READY / 3 escalated / 0 false PASSes — expected 7 / 3 / 0`

### Phase 4

Command:

`node eval/phase4/verify-transforms.mjs`

Result:

- Exit code: `0`
- Measured:
  - `38/38` decidable ACT failures handled correctly
  - `34` fixed and confirmed
  - `4` correctly refused
  - `10` pre-existing oracle-abstained cases (declared separately)

## Numbers measured in this session

- Runner package tests after wiring: `110 passed`, `0 failed`.
- Phase 2: `7 solved / 2 refused / 1 fix-refused`.
- Phase 5: `7 PR-READY / 3 escalated / 0 false PASSes`.
- Phase 4: `38/38` decidable handled correctly.

## What this does NOT establish

1. It does not classify non-fix-agent refusals into ticket vs infrastructure.
   - Those now surface as `disposition: null` by design.
2. It does not make `jira-adapter` or `scm-adapter` branch behavior depend on disposition.
   - Both were reviewed; behavior is intentionally unchanged.
3. It does not prove every external consumer now routes on `disposition`.
   - It only guarantees the field is present on runner `FIX-REFUSED` outputs.
4. It does not claim artifact-level equivalence for regenerated eval files.
   - I validated gate outputs and counts from execution logs; no eval artifact file was included in this commit.
