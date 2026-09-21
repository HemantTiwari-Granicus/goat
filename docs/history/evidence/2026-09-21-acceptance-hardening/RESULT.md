# Acceptance hardening implementation record

Date: 2026-09-21

The three acceptance-layer gaps are repaired. Exact historical Mosaic replay is
recorded separately in [REPLAY.md](./REPLAY.md), with immutable source/test
identities and raw results. Existing September 17 evidence remains historical.

## Implementation

- Caller completeness requires a separately trusted, SHA-pinned inventory for
  the ticket/candidate/verifier/policy. Manifest-only and unresolved caller lists
  stay PARTIAL. This is the independently reviewed evidence path, not a claim of
  automatic whole-repository caller discovery.
- Real-reader results require typed native VoiceOver phrase and cursor receipts
  backed by verified raw artifacts. Ticket, clean candidate, build, acceptance
  policy, manifest, scenario, assertions, and explicit consequential reader action
  must match. Earlier-action, old-build, tampered, sampled-review, and plain-text
  receipts cannot certify readiness.
- A shared policy fingerprint covers acceptance-critical source and runtime
  trees, harness code, package/config/lockfile inputs, and resolved project
  commands. CLI/MCP pin and recheck it; the driver preserves pins on resume.
  Candidate, scenario, project, and non-regression evidence carry the policy
  identity so a fresh inventory cannot upgrade old observations.
- Trust is separate from fixer/oracle output. CLI run/drive and the MCP server
  load `WCAG_ACCEPTANCE_TRUST_PATH`; the driver checkpoints the copied pins.
  Public MCP arguments cannot replace host trust. See the
  [configuration guide](../../../acceptance-evidence.md).

## Validation

[Build/typecheck](./build-typecheck.log): 36 successful tasks across 18 packages.

[Affected package suites](./acceptance-tests.log): 692 tests passed:

| Package | Passed |
|---|---:|
| Assertion specification | 103 |
| Job report | 118 |
| Driver | 175 |
| CLI | 118 |
| MCP | 77 |
| Mosaic harness | 101 |

[Review behavior suites](./behavior-tests.log): 72 passed across dialog
cancellation, section navigation, and Escape/parent navigation. These are
separate from the exact-revision replay.

[Final CLI verification](./cli-final.log), after adding the post-run policy
recheck: 99 tests passed. Documentation links, index coverage, repository shape,
and whitespace checks passed; two pre-existing dead links remain allowlisted.

The [actual-browser replay](./browser/browser-results.json) recorded 36
Chromium/WebKit scenario observations, all matching the expected before/after
outcomes. PR 1000's reviewed control passed; PRs 1001 and 1002 failed at their
reviewed revisions and passed after the manual corrections. In PR 1002's
reviewed revision, the generic Dialog passed while all three production callers
failed in both engines. Corrected callers passed repeated cancellation, state
and navigation preservation, and focus restoration.

The implementation review was intra-family: Astra planned, Sol implemented the
evidence boundary, Luna implemented policy identity and reviewed integration,
and the coordinating agent wired the public paths. Review found and closed stale
policy evidence mixing, earlier-action reader receipt substitution, and a missing
final CLI policy recheck after harness aggregation/teardown.

## Limits

The artifact store must be controlled independently of the fixer. Digests verify
bytes; the operator-approved inventory and capture adapter establish provenance.
Drive checks that control/artifact paths are outside its writable target; other
embedding hosts must enforce the corresponding filesystem permissions.

No new native VoiceOver session is claimed. Browser or host replay passing does
not make unmeasured reader obligations READY. There is no automatic native
capture worker or automatic caller graph for arbitrary projects in this change.
Missing evidence continues to produce PARTIAL.
