# MOS-1910 contrast-resolution preflight

Read-only inventory generated 2026-09-10T02:17:36.213Z; updated 2026-09-10T02:38:04.298Z; the comparator replay was 2026-09-10T02:22:30.145Z. No browser, model, tracker, or target-source mutation was performed.

- Target: clean `e10c23e4` (local checkout `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10`) on branch `MOS-1910-codex-calibration-2026-09-10`; baseline/default `d088069214f0b70e2fdd34b506132b81d180d401`; spec `df432e360f7235191690d59115cdafa3`.
- Hashes: candidate Form `0bfba86536a15ff8c8300cb3d60f48bd9d15dd3d878756651ed773945c463ee5`; baseline Form `dea2512de7925f015accb6f4848182411c2d7bc01380dea31b3460eb1c426c23`; spec `fa965e8c6fb33cb3ccc5fea189f6ca3b3400af89c4a1c9c1bbc88c185da7d737`.
- Retained live packet (pre-DR-007 serialized semantics): **INCONCLUSIVE / exit 5** after 3/3 oracle runs. Focus arm was baseline FAIL and candidate PASS; its message named only the Email incomplete as new/changed.
- Current pure DR-007 replay (02:22, **pre-engine-provenance schema**): measured, no regression, but still blocking on **1 persistent required-scope uncertainty plus 2 ambiguous persistent anonymous incomplete occurrences**. The retained 4.12 scan packet has no injected-source SHA and remains immutable legacy evidence; it is not certified comparable to future engine-provenanced scans.

## Current blocking identities

- `59dfcdcd58476f2d` div (color-contrast); **blocking-anonymous-identity-due-dr007**; nodeIdentifiable=false; occurrences baseline/fix=2/2.
- `fc6073b9fc6f7933` input[id=email-input][type=text] (color-contrast); **blocking-target-scope**; nodeIdentifiable=true; occurrences baseline/fix=1/1.

DR-007 makes a paired anonymous incomplete blocking even outside the target because its identity cannot prove node pairing. The two `59dfcdcd58476f2d` `div (color-contrast)` occurrences therefore join the target Email identity `fc6073b9fc6f7933` in the current blocking result. The four identifiable off-target field incompletes and `landmark-one-main` ambiguity remain explicit baseline limitations.

## All retained incomplete identities

- `59dfcdcd58476f2d` div (color-contrast); blocking-anonymous-identity-due-dr007; occurrences=2/2.
- `fc6073b9fc6f7933` input[id=email-input][type=text] (color-contrast); blocking-target-scope; occurrences=1/1.
- `b34002fa9613dbf6` input[id=number-input][type=text] (color-contrast); persistent-outside-target-scope; occurrences=1/1.
- `3fb158c85ea50a72` input[id=required-input][type=text] (color-contrast); persistent-outside-target-scope; occurrences=1/1.
- `139905d652e8acc8` input[id=slow-input][type=text] (color-contrast); persistent-outside-target-scope; occurrences=1/1.
- `dbd74c8310b5ae39` input[id=url-input][type=text] (color-contrast); persistent-outside-target-scope; occurrences=1/1.

## Harness and contrast caveats

Both arms use the same Storybook `iframe.html?id=components-form--validators&viewMode=story` URL. Setup reloads and replays Required=ok, Email=bad, then focuses Save; behavior resets replay setup, and the acceptance scan resets once more before axe. Regression attribution temporarily adds `data-g5-scope` to the target subtree, then runs axe over the document. Static review found no acceptance-path injected stylesheet or overlay; axe itself injects its scanner. The target input is transparent and raw axe reports `bgOverlap`, while center inspection found only the input and ancestors. Product stacking/pseudo-element paint remains unresolved.

Existing version calibration found the Mosaic Email case incomplete under both axe 4.12.1 and 4.13.0, despite an isolated 4.13.0 stacking case improving. The retained host packet reports 4.12.1 and has no injected-source SHA; the current workspace has direct axe 4.13.0 alongside wrapper 4.12.1. Future host observations must explicitly use axe 4.13.0 and record its injected-source SHA per arm. Do not retrofit or relabel the legacy packet.

DOM focus evidence does not establish screen-reader speech or full SC 3.3.1 conformance.

Raw inventory: [preflight-inventory.json](./preflight-inventory.json).
