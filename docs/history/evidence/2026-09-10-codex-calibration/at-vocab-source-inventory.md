# Reader-source inventory and hardening candidates

This is a source/provenance inventory only. It contains no new real assistive-technology observation.

| Reader/material | Pinned provenance already checked in | Local reproduction material |
|---|---|---|
| NVDA | `nvda@4c2ce75b`; generated `src/data/nvda-source.snapshot.json`; extractor `scripts/extract-nvda-source.py`; `test/nvda-source.test.ts` | Exact clean checkout located at `/Users/shrinivas.shah/at-sources/nvda`, `HEAD 4c2ce75b592fa78e0ddf786d31fa492202f31ff5`. On 2026-09-10 the extractor output byte-matched the checked-in snapshot. |
| JAWS | `jaws@J2026.2608.25.400`; generated `src/data/jaws-artifacts.snapshot.json`, including SHA-256s for eight shipped artifacts; extractor `scripts/extract-jaws-artifacts.py`; `test/jaws-artifacts.test.ts` | The referenced extracted JAWS payload paths are absent. The licensed payload is intentionally not committed; the snapshot and extractor are present. |
| Recorded AT corpus | `src/data/aria-at-recordings.snapshot.json`; `scripts/extract-aria-at-recordings.mjs`; recording tests | This is a versioned recording corpus, not an observation made in this calibration. |
| VoiceOver | resource-derived tables and Safari fixture/capture harness | Empirical capture remains deferred by the user. |

The primary reference is `docs/research/screen-reader-ground-truth.md`; the recheck records are
`docs/research/nvda-source-recheck-2026-08-20.md` and
`docs/research/jaws-artifacts-recheck-2026-08-20.md`. `test/export-graph.test.ts` also prevents
advisory JAWS binary-behavior claims from reaching the package decision entry point.

## Concrete hardening candidates

1. **Pin the Chromium IA2 bridge.** NVDA and JAWS role-token claims remain pending because the
   web-role to IA2-role mapping was read from Chromium `main`, not a pinned release. A released
   Chromium source pin plus an extractor/test for `ax_platform_node_win.cc` would make this bridge
   reproducible. Do not promote claims merely because NVDA or JAWS sources are now available.

2. **Use unpacked JAWS only for exact, reproducible artifact facts.** The current JAWS snapshot
   proves strings and default settings, but does not prove which of `jfw.exe`'s two control-type
   tables the web speech path selects. If reverse-engineered material identifies a concrete table
   lookup with reproducible bytes and a testable extraction, add that narrow mapping. Engine-body
   behavior remains advisory unless it is independently observed; the existing import-graph guard
   must continue to block `JAWS-BIN-BEHAVIOR` from verdict paths.

3. **Keep order and conditional speech demoted.** JAWS heading-marker placement, final utterance
   separator, live-region queue behavior, and the `SayBlankForEmptyEdit=0` versus script-string
   conflict are not settled by vocabulary presence. A source change may improve provenance, but it
   cannot make an unrecorded final utterance a reader fact.

4. **Already closed in current verifier code.** The dated `at-vocab` pin comment says
   `AT_VOCAB_VERSION` was not yet in the verifier hash, but current
   `packages/a11y-verify/src/standard-gates.ts` imports it and includes it in
   `deriveVerifierVersion()`. No hardening change is proposed here; the current code, rather than
   that stale comment, is the verified state.

## Bounded local-source recheck (2026-09-10)

The NVDA checkout above is clean and exactly matches the pinned commit. Replay:

```sh
python3 packages/at-vocab/scripts/extract-nvda-source.py /Users/shrinivas.shah/at-sources/nvda \
  > /tmp/nvda-source-rerun-2026-09-10.json
cmp -s /tmp/nvda-source-rerun-2026-09-10.json \
  packages/at-vocab/src/data/nvda-source.snapshot.json
pnpm --filter @wcag-bot/at-vocab exec vitest run test/nvda-source.test.ts test/export-graph.test.ts
```

Observed: byte-identical snapshot; 2 files and 35 tests passed. This strengthens the
reproducibility of source-derived vocabulary only. It is not a runtime NVDA or browser-bridge
observation.

An exact local Chromium file was also found at
`/Users/shrinivas.shah/at-sources/chromium/ax_platform_node_win.cc` (328,910 bytes), but the file
has no adjacent Git metadata or release identity. It must not satisfy candidate 1's source-pin
requirement until a revision and extraction contract are established.

The exact JAWS bootstrapper named by the existing pin is locally present at
`/Users/shrinivas.shah/Downloads/J2026.2608.25.400-any.exe` (PE32 GUI executable, 15 MiB;
SHA-256 `c06c7f102e9a44c84a6e7cf84505ab79411a1066d380a59ea729547a491933ed`). It was inspected only
for file identity and was not executed, unpacked, or treated as an extracted JAWS payload. Its
presence does not change the artifact or runtime-behavior claims above.
