# Independent acceptance evidence

An acceptance manifest declares obligations. It does not establish that its
caller list is complete, or that a native screen reader ran. Missing independent
evidence produces PARTIAL, even when every supplied browser assertion passes.

## Caller inventory

An independent reviewer or trusted source-graph adapter must inspect the exact
candidate revision and record every affected caller and unresolved edge in a
`CallerInventoryArtifactSchema` JSON artifact. The schema is exported by
`@wcag-bot/assertion-spec`. The artifact records ticket, candidate revision,
verifier version, acceptance policy hash, source scope/method/version, capture
and review timestamps, reviewer, discovered callers and unresolved edges.

The independently configured trust file pins that artifact's SHA-256. A second
list supplied by the fixer, a `verified: true` property, or a content hash alone
is not proof of a complete inventory. The operator must approve the source
inspection independently. This implementation supports that approval path; it
does not claim to discover all callers in arbitrary languages automatically.

Every discovered caller must have manifest scenarios. Manifest callers must also
be in the independent inventory. Any unresolved edge keeps acceptance PARTIAL.
The candidate, ticket, verifier, and policy must match; old inventories cannot be
reused after source or policy changes.

## Trusted configuration

Set `WCAG_ACCEPTANCE_TRUST_PATH` to an operator-controlled JSON file for
`wcag drive`, `wcag run`, or the stdio MCP server. Its shape is:

```json
{
  "artifactRoot": "/absolute/operator-owned/evidence",
  "callerInventory": {
    "path": "caller-inventory.json",
    "sha256": "<64 lowercase hex characters from the exact artifact bytes>"
  },
  "expectedAcceptancePolicyHash": "<current acceptance policy SHA-256>",
  "expectedBuildFingerprint": "<independently measured reader build fingerprint>"
}
```

`expectedBuildFingerprint` is needed for real-reader scenarios. Artifact paths
are relative to the trusted root. Traversal, symlink escapes, malformed JSON,
and digest mismatches are rejected. Keep the trust file and artifact root outside
the fixer's writable checkout. The CLI driver enforces this separation and
checkpoints the copied trust pins; changes require a fresh run. Other hosts must
enforce the same storage separation for their fixer permissions.

Build GOAT before computing policy identity. Use the exported
`readAcceptanceHarnessIdentity()` for CLI run/MCP, or pass the resolved project
profile as its second argument for drive. The profile's commands are part of
drive's policy. Pins are intentionally sensitive to source, compiled runtime,
package metadata, lockfile, and acceptance-harness changes.

Programmatic callers pass trust as the separate second argument to
`calculateAcceptance(input, trust)` or `acceptTask(input, trust)`. MCP hosts can
configure `createTools(store, { acceptanceTrust })`; `wcag_accept_task` arguments
cannot install their own trusted configuration. Driver config and run options
also expose `acceptanceTrust`. Never copy a trust field out of oracle results.

Inventory verification can happen after a candidate is produced. An initial fix
run without independent evidence remains PARTIAL; after reviewing the candidate,
the host can adjudicate its recorded results against separately pinned evidence.
A new candidate requires new inventory evidence.

## Native reader receipts

A real-reader manifest scenario must declare `readerAction`, exactly matching
the consequential action in its frozen `actions` list (for example, `Escape`).
The result must contain `readerReceipt: { path, sha256 }` for that exact action.
The pinned `ReaderReceiptArtifactSchema` requires native VoiceOver phrase and
cursor observations, their triggering action and tool/reader versions, exact
ticket/candidate/build/policy/manifest/scenario/assertion bindings, and clean
source. The raw phrase and cursor artifacts carry those identities and the full
observations; their bytes and contents must match the receipt. Both lanes must
pass. A measured failure blocks acceptance; missing or unmeasured lanes keep it
PARTIAL. Browser focus, predicted speech, and free-form text cannot substitute.

Candidate, scenario, project-check, and non-regression identities also carry
`acceptancePolicyHash`. A newly reviewed inventory cannot make observations
from an older acceptance policy current.

Existing native receipts marked as requiring sampled review do not satisfy this
contract. There is no new automatic VoiceOver capture worker in this change.
The trusted capture/review adapter must supply the complete typed artifacts;
the schemas and fixture tests demonstrate their format without claiming a live
reader measurement.
