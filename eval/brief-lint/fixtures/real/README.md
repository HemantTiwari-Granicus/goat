# The real-brief corpus

These are **real briefs that were actually sent to cursor**, not invented fixtures. The lint's
false-rejection side is calibrated against them: a lint that rejects a brief a human wrote and
cursor executed is worse than no lint.

**They live in the repo, committed.** They used to live in a session scratchpad under
`/private/tmp`, and that is why three of the four are gone — see below.

## What is here

| File | Provenance |
|---|---|
| `C5-brief-template.md` | The C5 brief, rebuilt by rendering the committed template input `scripts/brief/examples/c5-input.mjs`. `test/check-brief.test.mjs` asserts this file is byte-identical to `renderBrief(c5Input)`, so it cannot drift from its source |

## What was lost, and how

`C1-telemetry.md`, `C6-structured-outputs.md` and `R1-root-sweep.md` are **permanently gone**.

They were hand-written into a session scratchpad
(`/private/tmp/claude-502/-Users-Shared-sv-kubernetes/00145909-.../scratchpad/briefs/`). macOS
cleaned the files. The directory survives and is empty. A search of the whole home directory on
2026-08-21 found no copy, and no git bundle in `~/wcag-bot-backups/` contains one.

C5 survives only because someone committed its *input* to the repo for an unrelated reason.

**The measurement cost.** The false-rejection corpus is now 1 brief, not 4. Two calibration
claims shrank with it: `calibrate.mjs` substitutes each lazy-section attack into every real
ticket context, so the (section, context) pair count dropped by three quarters. Read any
calibration number printed after 2026-08-21 against a corpus of 1.

This is the second recorded instance of the same defect — the STABLE-5 evidence bundles were
lost the same way on 2026-08-20. The rule that came out of it:
**evidence is a deliverable, and a deliverable never lives only in a scratchpad.**

## Adding to it

Drop the brief in this directory and add its filename to `REAL_BRIEFS` in `../../calibrate.mjs`.
The guard in `test/check-brief.test.mjs` checks the directory and the manifest agree in both
directions, so adding a file without listing it fails, and listing a file that is not here fails.
