# MOS-1910 Codex calibration result

## Outcome

Codex CLI authored the local Mosaic repair on branch
`MOS-1910-codex-calibration-2026-09-10` at commit
`e10c23e44689e1bc4ca47f35518df485ec8df584`. The target worktree is clean.
The patch changes `Form.tsx` so one failed-submit request is consumed, the first
mounted error still scrolls into view, and its `inputRef` receives focus in
`requestAnimationFrame`. The accompanying test covers Required-first and
Email-second ordering, repeated failed submits, no focus steal after later
validation, valid submission, and a missing input ref.

The accepted behavior itself is demonstrated: baseline
`d088069214f0b70e2fdd34b506132b81d180d401` FAILs exact Email focus and the
candidate PASSes it. Independent browser controls also pass Required, Email,
repeat-submit, post-submit blur/no-steal, and QuickSubmit behavior.

Overall acceptance remains **INCONCLUSIVE**. The baseline and candidate have
the same required-scope axe `color-contrast` incomplete result on
`#email-input`. The complete raw check is `messageKey: bgOverlap` with no
related nodes in both arms. Their normalized scans, input/label geometry and
styles, loaded-font state, scroll position, active Save button, and animation
state match. Axe could not compute a background; its emitted ratio `0` is a
null-coercion artifact, not a measured contrast failure. This is persistent
baseline uncertainty, with no observed candidate contrast delta. It remains a
readiness hold and was not waived. Real VoiceOver/speech verification also
remains pending because the required OS/admin permission was unavailable.

## Public command

The actual fresh-ledger drive used this configuration (the ticket body is
loaded from the named evidence file):

```sh
WCAG_DRIVE_SPEC_PATH=/Users/shrinivas.shah/goat/docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/spec.json \
WCAG_DRIVE_TARGET_REPO=/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10 \
WCAG_DRIVE_STORY=components-form--validators \
WCAG_DRIVE_BASELINE_REF=d088069214f0b70e2fdd34b506132b81d180d401 \
WCAG_DRIVE_ACCEPTED_PATH=/Users/shrinivas.shah/goat/docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/accepted-drive-input.json \
WCAG_DRIVE_RUN_DIR=/Users/shrinivas.shah/goat/docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/drive-run-02 \
WCAG_DRIVE_TICKET_TITLE='Form: focus first errored field (inputRef) when moveToError fires on submit failure' \
WCAG_DRIVE_TICKET_BODY="$(cat /Users/shrinivas.shah/goat/docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/drive-02-ticket-body.txt)" \
WCAG_DRIVE_TICKET_URL=https://jira.granicus.com/browse/MOS-1910 \
pnpm exec wcag drive --ticket MOS-1910 \
  --ledger /Users/shrinivas.shah/goat/docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/drive-ledger-02 \
  --profile sv-mosaic --provider codex-cli --model gpt-5.6-sol \
  --timeout-ms 900000 --max-oracle-runs 3 --max-fix-calls 2 \
  --budget-cap-tokens 2000000 --max-budget-usd 5
```

The provider record pins Codex CLI 0.153.4 at
`/opt/homebrew/Caskroom/codex/0.153.4/bin/codex`. Dollar cost remains unknown:
the Codex JSONL protocol did not publish USD cost, and the driver correctly
reported accounting as incomplete rather than coercing it to zero.

## Run history and accounting

The first classifier process was refused in a non-Git scratch directory before
it emitted a usage event. Attempt 02 used a stale built catalogue and truthfully
abstained `no-key`. Attempt 03 used the corrected catalogue and truthfully
abstained because the page-measured ordered selector was unavailable. Attempt
04 used the reviewed caller-supplied parameter-facts route, selected
`pattern:failed-submit-focuses-first-error`, and compiled the accepted spec.

Measured successful classifier calls reported:

| Attempt | Non-cached input | Cached input | Output | Result |
| --- | ---: | ---: | ---: | --- |
| 02 | 14,999 | 10,624 | 79 | truthful `no-key` on stale catalogue |
| 03 | 15,294 | 10,624 | 171 | truthful `too-vague` without selector facts |
| 04 | 15,832 | 10,624 | 39 | accepted exact key and bound facts |

Two of the campaign's three allowed fixer calls were started. The first was
cancelled after a wrong-reason baseline exposed verifier/driver defects; it
produced no `turn.completed` usage event, so its token use is unknown. The
second, Drive02 round 1, authored the candidate. Its raw JSONL reported
1,591,814 inclusive input tokens, of which 1,492,096 were cached; the adapter
therefore recorded 99,718 non-cached input tokens. It reported 8,764 output
tokens, of which the raw event separately identified 2,179 reasoning output
tokens. The third fixer call was not used.

Across completed calls, the additive adapter totals are 145,843 non-cached
input tokens, 1,523,968 cached input tokens, and 9,053 output tokens. Adding the
two input categories gives 1,669,811 inclusive input tokens. The reasoning
counter is a subset/detail of the fix call's output and is not added again.
These totals do not include the cancelled fixer's unknown usage or the first
classifier process, which emitted no usage event. No dollar total is claimed.

The original live Codex round predates the host-owned oracle correction and
therefore attempted the inner browser oracle. It failed under the Codex sandbox
when Git tried to write shared worktree metadata and Chromium tried to register
a macOS MachPort. That transcript remains the negative evidence for OR-001.
The corrected Codex brief deliberately omits the inner browser command, labels
it `NOTRUN`, and leaves verification to the host driver. Independent tests prove
that Codex receives this host-owned policy while the existing Claude path keeps
its prior inner-oracle command; they do not rewrite the historical live run.

## Verification and evidence

- `target-arm-provenance.json` binds baseline/candidate commits, source hashes,
  verifier `oracle-08b6ee6a20cb`, spec id/hash, outcomes, and test evidence.
- `drive-run-02/round-01/project-tests.log` records the host candidate suite:
  121 files passed, 1 skipped; 729 tests passed, 18 skipped; typecheck and lint
  completed with exit 0.
- `independent-browser-focus-review.json` contains the separate browser focus
  controls. `target-review-contract.md` contains independent source/lifecycle
  review and the bounded coverage limits.
- `host-oracle-after-e10c23e4/oracle-01.log` is the first complete host result.
  `oracle-02-raw.json` proves the normalized scans are byte-identical.
  `oracle-03-axe-detail.json` and `oracle-03-email-contrast-summary.json` retain
  the exact axe checks and rendered page state. All three host-oracle slots were
  used; no fourth run was attempted.
- `classify-attempt-04-result.json`, `compile-attempt-04-spec.json`, `spec.json`,
  and `accepted-drive-input.json` retain the accepted public classifier and
  compiler chain. The spec SHA-256 is
  `fa965e8c6fb33cb3ccc5fea189f6ca3b3400af89c4a1c9c1bbc88c185da7d737`.
- `drive-run-02/round-01/envelope.json` is the raw Codex JSONL transcript;
  `reply.txt`, `fix-prompt.txt`, provider metadata, ledger, checkpoint, project
  test output, and oracle output remain adjacent.

## Bot corrections found during the live route

The campaign issue files record each reproduced defect, expected and actual
behavior, impact, correction status, and verification. The final corrections
include host functional-test gating (DR-001), exact baseline-failure launch
identity (DR-002), persisted started-call caps (DR-003), aggregate reason
retention (DR-004), truthful persistent-uncertainty categorization (DR-005),
non-empty scan identities (DR-006), anonymous incomplete fail-closed handling
(DR-007), and the Codex host-owned oracle policy (OR-001). Independent review
approved the final DR-005/006/007 source packet with no readiness relaxation.

No PR, push, merge, Jira mutation, or native assistive-technology setup was
performed. Final combined repository validation was still running when this
ticket-local result was frozen; the campaign-level report owns that result.

## Cleanup

Ports 10021, 10002, and 10003 have no listening process. No Storybook,
campaign oracle, or temporary `wcag-mosaic-baseline`/`wcag-mosaic-fix` process
remains. The empty temporary directory left by the sandbox-denied inner
worktree attempt was removed after confirming it contained no files and was not
registered as a Git worktree. The intended target worktree and local branch
remain preserved at clean commit `e10c23e44689e1bc4ca47f35518df485ec8df584`.
