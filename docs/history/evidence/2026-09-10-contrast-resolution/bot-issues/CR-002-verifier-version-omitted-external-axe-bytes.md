# CR-002 — Verifier identity omitted external axe engine bytes

## Reproduction

Before this correction, `VERIFIER_VERSION` hashed the verifier's emitted local module tree, gate composition, and assistive-technology vocabulary version. It did not hash the axe-core source or version used by G1 and G5. Changing only the injected axe dependency could therefore leave `VERIFIER_VERSION` unchanged.

## Expected

The verifier fingerprint must change when the external axe source used by G1 and G5 changes. Two runs using different axe source bytes must have different verifier identities even when all local TypeScript output is unchanged. Binding other runtime dependencies remains outside this correction.

## Actual

The external axe engine was outside the fingerprint payload. Dependency-only rule-engine changes could reuse the same `oracle-*` identifier.

## Impact

Saved evidence could appear comparable under one verifier version even though axe evaluated the two runs with different rule logic. That makes replay and before/after attribution unreliable.

## Status

Fixed locally. `VERIFIER_VERSION` now includes the pinned axe engine name, reported version, and SHA-256 of the exact injected source. G1 and G5 use the same identity, and the regression comparator separately refuses cross-engine scans.

## Verification

The verifier-version regression test holds local module bytes fixed, changes only the axe source digest, and proves the `oracle-*` fingerprint changes. It passed as part of the 100/100 focused a11y-verifier packet. Typecheck and the 80/80 Mosaic acceptance suite also passed.

Independent review passed. The reviewer confirmed that the exact source digest participates in the verifier fingerprint and reran the focused verifier packet. See [`../reader-engine-provenance-review.md`](../reader-engine-provenance-review.md).

The final rebuilt identity is `oracle-46092af7fabe`. The post-CR003 combined run passed 72/72 tasks; the fresh two-arm host replay did not start because CR-004 stopped at required project tests, so this issue's fix is validated without claiming a new ticket aggregate.
