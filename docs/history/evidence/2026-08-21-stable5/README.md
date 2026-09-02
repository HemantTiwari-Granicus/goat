# STABLE-5 verification evidence — captured 2026-08-21

The verification transcripts for the five sv-mosaic fixes of batch one: MOS-1850, MOS-1912,
MOS-1913, MOS-1917 and MOS-1929. One directory per ticket.

## Why these files are here and not on the fix branches

They were committed to the sv-mosaic branches as a `.refute/` directory, and they were removed from
those branches on 2026-08-21 before any pull request was opened. Three reasons:

1. `.refute` is **not** in sv-mosaic's `.gitignore`, so every file appeared in the pull-request
   diff. MOS-1912's real change is **one line** of `DataViewTr.tsx`; its diff was **34,722 lines**.
2. The bot's own working directory does not belong in a customer's product tree. It becomes part of
   their codebase forever and somebody has to delete it later.
3. Evidence is for a **reviewer**, and a reviewer reads the pull-request description. Evidence
   summaries now live there; these are the full transcripts behind them.

The fixes themselves were not touched. Each rewritten branch's product diff was checked
byte-for-byte against the original and is identical. The pre-rewrite branch tips are kept as
`refs/backup/pre-refute-strip/*` in the sv-mosaic clone, and in
`~/wcag-bot-backups/stable5-pre-refute-strip-2026-08-21.bundle`.

## What is deliberately not here

`MOS-1912/axe.js` — a vendored copy of **axe-core v4.13.0**, 34,165 lines,
sha256 `138a93a4ce7b7c6c08ed84144e45dcd8cc36d2d4ff8ed673619faf0406906d88`. It is stock
third-party code, re-derivable from the package at that version, and it was 1.3M of the 1.5M this
directory would otherwise weigh. Recorded by identity rather than copied, so its absence is a
statement and not a gap. It remains in the backup bundle.

## What these transcripts do and do not establish

Read them against the honest count, which is **not** "five verified":

| Ticket | Acceptance signal |
|---|---|
| MOS-1850 | **Oracle** — compiled check FAILs on `develop`, PASSes on the branch, plus a repeatability run |
| MOS-1913 | **Oracle** — FAIL → PASS on both arms, transcripts and exit codes recorded |
| MOS-1929 | **Oracle** — two specs (keyboard trap + Escape, and focus restoration), both FAIL → PASS |
| MOS-1912 | **Component tests only.** The story cannot be driven into the defect state through its args, so the oracle abstained rather than claim a pass it could not make |
| MOS-1917 | **Component tests and an AX-tree assertion only.** A dangling `aria-describedby` is invisible to axe; the spec compiler refused, and the refusal is recorded verbatim |

Say *"three oracle-verified and two component-test-verified"*. The two abstentions are the honest
outcome of a verifier that will not grade what it cannot see, and the transcripts show the refusals
in their own words.

## Status

**No pull request has been opened.** The five branches are rewritten, hygiene-checked and staged in
`/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/`, waiting on write access to
`simpleviewinc/sv-mosaic` — the account that would open them has `pull` permission only. The ledger
denominator is still zero.

## The five `.log` transcripts, added 2026-08-25

`acceptance-*-2026-08-21.log` under MOS-1912, MOS-1913, MOS-1917 and MOS-1929 were written on
2026-08-21 and **were never committed**: `.gitignore`'s `*.log` line matched them, so `git add -A`
took none of them. The rule now carries `!docs/history/evidence/**` and they are tracked.

They are the primary evidence for CLAUDE.md's standing sentence — *three of the five carry an oracle
FAIL→PASS; two do not and never could.* MOS-1913 and both MOS-1929 arms read `PASS`; MOS-1912 reads
`BASELINE-VACUOUS-PASS`; MOS-1917 reads `INCONCLUSIVE — axe did not evaluate`. Nothing in them
contradicts the claim. The finding is that the claim had been travelling without them.
