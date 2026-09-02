# 2026-08-25 gap-fix evidence

Transcripts behind
[the session report](../../sessions/2026-08-25-mos-1850-gap-fixes.md), which builds
[plans/2026-08-25-mos-1850-gap-fixes.md](../../../plans/2026-08-25-mos-1850-gap-fixes.md).

| file | what it shows |
|---|---|
| `g3-abstention-probe.log` | The probe the abstention grader planned by itself, run against sv-mosaic `develop @ 5a5bad07`. `baseline: FAIL`, **exit 4** — the defect reproduces on an unmodified baseline story, so the 2026-08-25 abstention's stated reason is false. |
| `g5-rendered-prompt-mos-1850.txt` | The round-1 prompt for the real MOS-1850 ticket, rendered by `renderFixBrief` from the sv-mosaic profile. Every project fact in it comes from `packages/project-profile/profiles/sv-mosaic.json`; none is hand-written. Compare with the three hand-authored prompts in [`../2026-08-25-mos-1850-rerun/MOS-1850/`](../2026-08-25-mos-1850-rerun/MOS-1850/EVIDENCE.md). |
| `g2-auto-rendered-round2.txt` | A round-2 prompt `scripts/fix-round.mjs` produced with no human in the loop, after a round that rewrote a CRLF file as LF. The hygiene verdict is quoted verbatim and the first instruction is to restore the line endings. |

**No model was spent producing any of these.** The oracle run calls no model; the two prompts are
deterministic renders.
