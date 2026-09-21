# Acceptance hardening and historical review replay

Date: 2026-09-21

Planning model: GPT-6 Astra. Implementation: GPT-5.6 Sol for evidence contracts,
GPT-5.6 Luna for policy identity, coordinating agent for integration and replay.
All pre-existing workspace changes must be preserved.

## Plan

1. Require independently verified caller inventory at acceptance time. Keep old
   manifests readable, but return PARTIAL without a separately trusted inventory.
   Bind source revision, ticket, scope, method/version, discovered callers,
   unresolved edges, and the inventory artifact digest. A second self-declared
   caller list or `verified: true` flag is not independent verification.
2. Require typed native VoiceOver receipts for real-reader results. Bind ticket,
   candidate/build, manifest/scenario/assertions, triggering actions, phrase and
   cursor observations to actual capture artifacts. Missing, stale, malformed,
   or untrusted evidence yields PARTIAL; observed failures yield BLOCKED.
   Existing sampled-review-only captures cannot become natural-action PASS.
3. Hash the acceptance policy's executable dependencies, including CLI, driver,
   MCP, shared acceptance/readiness, reader validation, harness, package metadata,
   and resolved project commands. Detect additions/deletions as well as edits.
   Pin before execution and check afterward and across resume.
4. Replay the exact original base, reviewed candidate, and manual corrections
   for Mosaic PRs 1000–1002. Confirm historical SHAs from review records, execute
   the same checks against actual components, and retain raw evidence. Preserve
   PR 1000 as the valid reviewed control. Separate browser results from native
   reader readiness; never replace an unperformed measurement with a claim.

## Validation

Exercise the Playground-only and plain-text-reader bypasses through the shared
acceptance calculation and public integration boundaries. Include artifact
tampering, stale identities, unresolved callers, and positive fixture controls.
Build workspace dependencies before tests, run affected package suites and
Chromium/WebKit review checks, then repository consistency checks. Record exact
replay outcomes and any limitations in a new dated evidence record; do not
rewrite the September 17 historical record as if replay had occurred then.
