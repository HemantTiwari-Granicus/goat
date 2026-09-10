# Eliminating routine manual screen-reader verification

**User directive, 2026-09-10:** make this an explicit North Star goal and work toward it by
understanding NVDA source, unpacking local JAWS artifacts, and reconstructing Safari/VoiceOver
behavior. The goal already existed partially; the mission now includes retiring routine manual
QE reader checks for qualified scenarios. This record details the existing [roadmap](../roadmap.md)
and its M2/M3 work; it is not a separate queue.

**Completed:** the mission amendment, an executable offline command comparison instrument with
regression tests, fresh reproduction of NVDA and JAWS vocabulary snapshots, and inspection of
WebKit's event bridge and installed macOS phrase resources. We have not built or qualified a
replacement for manual reader verification. No new live reader capture occurred.

## Commands and state are part of the model

An accessibility-tree node does not determine a unique utterance. The behavior contract needs:

```text
browser/platform AX tree + events + reader/profile + previous reader state
  + user command → new focus/cursor/mode + speech events + updated reader state
```

The browser bridge, navigation/state machine, and speech assembly need separate evidence.
At pinned NVDA commit `4c2ce75b592fa78e0ddf786d31fa492202f31ff5`, `browseMode.py:366` chooses
pass-through mode using output reason, settings, role and state; quick navigation returns browse
mode. `speech.py:2007` assembles object properties, while `speech.py:2249` selects content-first
behavior using reason, role, presentation category, table identity and editability. Property
speech also remembers prior table coordinates and tree level. These paths cannot be represented
by one fixed name/role/state order.
[NVDA speech source](https://github.com/nvaccess/nvda/blob/4c2ce75b592fa78e0ddf786d31fa492202f31ff5/source/speech/speech.py),
[NVDA browse-mode source](https://github.com/nvaccess/nvda/blob/4c2ce75b592fa78e0ddf786d31fa492202f31ff5/source/browseMode.py).

Source reconstruction explains behavior and generates hypotheses. Automated browser/reader
replay tests the whole chain, including platform events and timing, and removes manual labor
without assuming that an emulator already matches every reader behavior.

## First instrument and findings

[`analyze-command-effects.mjs`](../../packages/at-vocab/scripts/analyze-command-effects.mjs)
compares machine-captured ARIA-AT output within a report, test title, plan version, reader version
and browser version. It preserves ordered command sequences and mode annotations, raw output and
variation within one command. Aggregated repetition counts are not treated as independent trials.
Missing identity is counted as excluded; malformed evidence fails; missing rows never establish
silence. This offline instrument does not enter the verifier's runtime.

```sh
node packages/at-vocab/scripts/analyze-command-effects.mjs > /tmp/reader-command-effects.json
```

The existing 12,432-row corpus has **3,784 automated rows**; 8,648 human transcription rows are
excluded. All automated rows have the required grouping identity.

| Reader | Automated rows | Groups with multiple command sequences | Groups with different output sets across commands | Groups with variation for the same command |
|---|---:|---:|---:|---:|
| NVDA | 1,671 | 421 | 341 | 3 |
| JAWS | 1,108 | 265 | 200 | 18 |
| VoiceOver | 1,005 | 279 | 226 | 53 |

These are **raw-text comparison counts**, including whitespace, punctuation and capture
delimiters, not defect counts, accuracy scores or isolated causal effects. The variation columns
overlap: 784 candidate groups in total. Reports repeat examples across versions, so these are not
784 independent experiments. The harvested rows lack stable subject IDs, initial-state traces,
settings and event timestamps.

Examples, with raw output and source row indexes in the
[comparison evidence](../history/evidence/2026-09-10-reader-behavior/command-comparison-summary.json):

- **NVDA 2023.3 / Chrome 120.0.6099.217, report 230, link information:** Insert+Tab includes the
  name before the role plus focus/link state. Insert+Up Arrow in browse mode puts the role first;
  in focus mode the recorded output contains the name alone.
- **JAWS 2025.2508.120 / Chrome 148, report 566, link information:** Insert+Up Arrow with the
  virtual cursor puts the role before the name; the PC-cursor recording puts the name first.
  Insert+Tab in the PC cursor additionally includes the activation hint.
- **VoiceOver 15.6.1 / Safari 18.6, report 482, slider decrement:** interaction-command sequences
  include container speech and a different value from plain arrow-key recordings. This needs
  controlled replay with reset initial state; it does not prove one command alone caused the
  difference. Setup state cannot safely be inferred from a test title.

## Reader-source inspection

The [source inventory](../history/evidence/2026-09-10-reader-behavior/source-inspection.json)
contains revisions, hashes, payload URLs, selected resource values and scope limits.

**NVDA:** the local checkout is clean at the pinned commit. Re-running
`extract-nvda-source.py` reproduced the checked-in vocabulary snapshot byte for byte. Inspection
extended to the speech/browse-mode paths above and the system-test spy synth at
`tests/system/libraries/SystemTestSpy/speechSpySynthDriver.py`. The latter is a starting point
for a Windows capture worker; NVDA was not executed on this Mac.

**JAWS:** the local `J2026.2608.25.400-any.exe` was unpacked with 7-Zip. It is a Burn bootstrapper;
its manifest identifies the reader payloads. `JAWSBase.msi` (165,044,224 bytes) and
`JAWSLanguage.msi` (9,490,432 bytes), en-US x64, were downloaded from those URLs. Both sizes and
SHA-512 hashes matched the manifest. `msiextract` restored their install paths without executing
the installer. `extract-jaws-artifacts.py` reproduced the entire checked-in snapshot byte for
byte, including hashes for all eight source artifacts. Authenticode trust was not separately
validated here; the measured claim is equality to the local manifest.

The unpacked settings and scripts are available for tracing. `TutorialHelp.jss`, for example,
branches on control type, forms/virtual mode and attributes before selecting messages. Strings,
settings and visible script branches support narrow claims. Compiled speech-path selection,
queue interruption and timing still need disassembly hypotheses plus independent observations.
No engine-body inference was promoted to a verifier fact. Payloads remain outside the repo at
`~/at-sources/jaws-2026/`.

**Safari/VoiceOver:** three installed resource files were parsed read-only: VoiceOver's
`SCRGeneral.loctable`, HIServices' `RoleDescriptions.loctable`, and WebCore's English
`Localizable.strings`. Selected existing vocabulary was found in those files. The host is
**macOS 26.6.2 (25G83)**; the model pins **26.5.2 (25F84)**. This is new-version resource evidence,
not a recheck of the older profile. Its pin and confidence remain unchanged.

WebKit source was fetched at commit `965bde9fd2a8a6aba855793ba4a94816228b56f3`.
`AXObjectCache::postPlatformNotification` maps checked/value changes to platform value notifications,
and live-region creation/change and expansion to their respective notifications. Load completion
is handled specially through the UI process. A final tree snapshot therefore omits part of the
input VoiceOver receives. This commit has **not** been matched to the installed Safari build.
The bridge describes browser output, not how VoiceOver queues or speaks it.
[WebKit event bridge](https://github.com/WebKit/WebKit/blob/965bde9fd2a8a6aba855793ba4a94816228b56f3/Source/WebCore/accessibility/mac/AXObjectCacheMac.mm).

The practical VoiceOver path is to pin Safari's AX bridge, extract versioned phrase/configuration
resources, run controlled command sequences, capture full speech and focus traces, and vary one
input at a time. Binary inspection can guide unresolved hypotheses; independent captures remain
the qualification evidence. Apple documents the AppleScript control setting and Guidepup provides
reader automation. The previously deferred Accessibility/VoiceOver permissions remain deferred;
this work did not launch VoiceOver or change system settings.
[Apple's control setting](https://support.apple.com/en-in/guide/voiceover/cpvougen),
[Guidepup](https://github.com/guidepup/guidepup).

## Implementation within M2/M3

| Step | Deliverable | Completion evidence |
|---|---|---|
| M2: scenario contract | Subject identity, fixture/route hash, setup/reset actions, ordered commands, focus/reader cursor, mode, AX events, speech chunks and timing; reader/browser/OS versions, locale, verbosity and hints. Start with dialogs, toggles and disclosures. | Equivalent accessible implementations and broken variants enter through the compiler/shared acceptance contract. Missing instrumentation produces unknown. |
| M2: reader models | NVDA source-derived transitions; JAWS script/resource and binary hypotheses; WebKit mappings and VoiceOver resource/behavior hypotheses. Keep predictions separate from observations. | Every supported claim cites a pinned source or capture; counterexamples become regression cases; unsupported paths abstain. |
| M3: replay workers | Windows NVDA/JAWS workers and a permission-ready Mac Safari/VoiceOver worker; full speech stream, focus/cursor transitions, explicit completion/timeout. | Resettable good/broken controls with matching environment identity. A lone `last phrase` cannot prove no missing, repeated or interrupted speech. Inspect the existing [AT Driver protocol](https://github.com/w3c/at-driver) and implementations before building a transport. |
| M3: qualification | Freeze held-out cases and reviewed error/coverage thresholds before evaluation. Measure false passes, false failures, abstentions and coverage separately. | Separate model development from evaluation; no runtime verifier learning. Version/settings drift removes qualification until revalidated. |
| North Star stage 3 | Retire routine manual checks for qualified scenario/profile combinations; retain automated replay and drift controls. | Calibration and ledger evidence authorize each promotion; a false pass restores the human gate. |

The next bounded implementation is the M2 scenario contract through M1's shared acceptance seam,
with controlled link read/query and disclosure-toggle cases seeded by this evidence. The comparison
instrument guides fixture selection; it cannot supply missing runtime observations on supported
versions or itself qualify a scenario.

## Reproduction and validation

```sh
python3 packages/at-vocab/scripts/extract-nvda-source.py ~/at-sources/nvda > /tmp/nvda-recheck.json
cmp /tmp/nvda-recheck.json packages/at-vocab/src/data/nvda-source.snapshot.json
python3 packages/at-vocab/scripts/extract-jaws-artifacts.py ~/at-sources/jaws-2026 > /tmp/jaws-recheck.json
cmp /tmp/jaws-recheck.json packages/at-vocab/src/data/jaws-artifacts.snapshot.json
node packages/at-vocab/scripts/analyze-command-effects.mjs > /tmp/reader-command-effects.json
pnpm --filter @wcag-bot/at-vocab test
pnpm --filter @wcag-bot/at-vocab typecheck
node scripts/check-doc-links.mjs
node scripts/check-repo-shape.mjs
```

Comparison evidence records corpus and instrument SHA-256s. Tests cover command order, modes,
version/report separation, transcription exclusion, missing identity, corrupt evidence, repeated
output variation and a pinned NVDA link example. Existing export/corpus guards keep advisory
material and recordings outside runtime verdicts.

**Validation, 2026-09-10:** all 306 package tests passed across seven files, including 13 new
comparison tests; package typecheck and script syntax check passed. Documentation link and shape
checks passed (two pre-existing allowlisted links remain). A fresh uncached instrument run matched
the checked-in counts, examples, corpus hash and instrument hash. Both source snapshots matched
byte for byte. These checks validate this research instrument, not reader equivalence.
