# C7 — Scripted verification sweep (`scripts/sweep.mjs`)

**Date:** 2026-08-15
**Scope:** TICKET-CALIBRATION.md §9 lever 3(a) — "Script the mechanical layer": re-runs, exact
count comparisons, `git diff --check`, revert-proof/oracle-arm exit codes. Judgment stays out of
scope by design (no adjudication, no "is this defect real" calls).
**Baseline commit:** `57e93b4` (branch point; pinned baseline was **1843 tests** before any
dossier work landed). This branch never merged main's dossier work — see "Which test count" below.
**Worktree:** `.worktrees/cost-sweep-script`, branch `work/cost-sweep-script`.
**Resuming:** an agent terminated mid-task by a session limit; its work was committed as
`68cafc9 WIP — INCOMPLETE, DO NOT MERGE` (17 files, ~2280 insertions). This session assessed it,
found it substantively complete, fixed two real gaps, proved every check can fail with live red
output, and re-commits it honestly.

## Verdict: the WIP label was too pessimistic, not wrong

The terminated agent's own diagnosis of *why* it stopped was correct (see next section) and it
had reason to distrust its last background run. But the *code* it left behind — `scripts/sweep.mjs`
plus six lib modules plus six test files (76 tests, all real assertions, many explicitly
"RED:"-labeled to prove a failure mode fires) — was essentially done. I found and fixed two real
gaps (below), strengthened the self-manifest, and verified everything else already worked. This is
not a rescue of broken work; it is finishing a nearly-complete deliverable and being honest that
"nearly" is not "done" until proven.

## 1. The stale-snapshot problem — diagnosed and resolved

The terminated agent's last words: it had edited `sweep.mjs` and its tests *after* staging them,
while a background sweep run was still in flight, so that run's result would describe a snapshot
that no longer matched the working tree.

I found the artifact of that exact run on disk: `scripts/sweep/results/self.result.json`
(gitignored, not committed). Its contents prove the staleness directly rather than requiring me to
take the terminated agent's word for it:

```
startedAt:  2026-08-15T09:05:34.502Z
finishedAt: 2026-08-15T09:08:53.460Z
branch cwd: /Users/shrinivas.shah/Wcag bot/.worktrees/cost-sweep-script
```

That path is the repo's **pre-rename** location. The repo was renamed to `/Users/shrinivas.shah/goat`
today (main's `f84ee78`, not merged into this branch), and this worktree now physically lives at
`/Users/shrinivas.shah/goat/.worktrees/cost-sweep-script`. A result recording the old path is
doubly stale — both older than the last code edit *and* older than the rename — so I treated it as
inadmissible evidence and did not cite anything from it as a finding. It was never trusted as
proof of anything in this report; it only proved the terminated agent's fear was justified.

**Resolution:** I made no further edits to `scripts/sweep.mjs` or `scripts/sweep/lib/**` after
staging them, ran the full self-manifest sweep once from that exact staged state (§5), and did not
touch sweep code again afterward. The only files touched after that run are this report and (if
needed) `docs/INDEX.md` — neither affects sweep behavior, so they cannot re-introduce the same
staleness. `scripts/sweep/results/self.result.json` (gitignored) now holds that fresh run's real
output, timestamped `2026-08-15T14:01:52Z`–`14:05:35Z`, `cwd` correctly under `goat/`.

## 2. Two real gaps found and fixed (not hypothetical)

### 2a. `buildIdentity.mjs` had a raw NUL byte where the source meant an escape sequence

`git show --stat` on the WIP commit listed `scripts/sweep/lib/buildIdentity.mjs` as
`Bin 0 -> 4018 bytes` — a binary diff, for a `.mjs` file. Byte-level inspection found the cause:
the hashing separator was written as an actual embedded `0x00` byte inside a string literal
(`hash.update('<raw NUL>')`) instead of the four-character escape sequence `'\x00'`. Both produce
the identical single-character runtime string (confirmed: `'\x00'.length === 1`,
`'\x00'.charCodeAt(0) === 0`), so this was never a runtime bug — but it made the file permanently
binary to git, meaning `git diff --check` and every future code review would silently skip it.
Fixed to the escape-sequence form; `file` now reports it as UTF-8 text; all 8 `buildIdentity.test.mjs`
tests still pass unchanged.

### 2b. The self-manifest's `phase2-eval` check was checking almost nothing

`eval/phase2/run.mjs` contains **zero** occurrences of `process.exit` or `exitCode` (`grep -n
"exitCode\|process\.exit" eval/phase2/run.mjs` — no output). It always exits 0 regardless of
whether it solves 10/10 or 0/10 tickets. The self-manifest's `phase2-eval` check declared only
`expectedExitCode: 0`, which such a script satisfies unconditionally — exactly the "exit 0 is not
proof" failure mode this whole tool exists to catch, hiding in the tool's own self-check. Fixed by
adding `expectedStdoutPattern` asserting the real breakdown text (`SOLVED\s+7/10...REFUSED\s+2/10
...OTHER\s+1/10`), verified against real captured output (§4) and proven to fail on a deliberately
wrong count before being trusted (§4). Also added an explicit pattern to `phase4-eval` for the
same reason, even though `verify-transforms.mjs:404` does gate its exit code on
`notFixed+refused+wrongFix+unreproduced === 0` (real signal already), for defense in depth and
because the self-manifest should read like documentation of what "correct" means, not just "it
exited fine."

## 3. Gates — real output

```
$ pnpm build && pnpm typecheck && pnpm test
...
EXIT:0                       (build — 21 packages, all "Done")
EXIT:0                       (typecheck — 21 packages, all "Done")
EXIT:0                       (test — 21 of 22 workspace projects; eval/phase3 is a non-vitest self-test)
```

Summed every `Tests N passed (N)` line from the real `pnpm test` run by hand:

```
17+64+45+84+126+461+60+64+120+166+253+147+12+171+32+21 = 1843
```

This matches the self-manifest's pinned `expectedPassing: 1843` exactly — a fresh number, not the
old fixture comment's claim. **Which test count:** main is now at **1921** (1843 + 78 dossier
tests, `packages/dossier`, merged in main's `8c2cdcc`). This branch predates that merge and was
told explicitly not to rebase to pick it up, so **this branch's real, freshly-measured number is
1843**, and that is what `self.json` declares — not 1921. Anyone diffing this branch's manifest
against main's should read the difference as "branch predates the merge," not as a regression.

`eval/phase2/run.mjs` (real run): `SOLVED 7/10`, `REFUSED 2/10`, `OTHER 1/10` (the one line item is
labeled `[FIX-REFUSED]` in the per-ticket detail for DMSMVR-5192), exit 0 — matches the brief
exactly.
`eval/phase4/verify-transforms.mjs` (real run): `38/38 decidable ACT failures handled correctly (of
48 total)`, `wrongly refused 0 · wrongly fixed 0 · not fixed 0 · NEW unreproduced 0`, exit 0 —
matches the brief exactly.

`scripts/sweep/**`'s own test suite is **not** part of `pnpm test`'s 1843 (it lives outside every
`pnpm-workspace.yaml` glob — `eval/*`, `packages/*`, `adapters/*`, `services/*` — none of which
match `scripts/`, and there is no `scripts/sweep/package.json`). Run directly:

```
$ npx vitest run scripts/sweep
 Test Files  6 passed (6)
      Tests  76 passed (76)
```

## 4. Proving every check can fail — real red output, not just unit tests

`scripts/sweep/test/**` already had strong "RED:"-labeled coverage for all of this (76 tests). The
brief asked for more than trusting a pre-written suite, so beyond running those 76 (all green), I
drove the real CLI (`node scripts/sweep.mjs <manifest>`) against fresh scratch manifests for each
check type, so every claim below is a live transcript, not a description.

**Count parser — real number extracted, then a deliberately wrong expectation:**
```
[PASS] suite-correct-count            :: exit 0 and passing count matched exactly       (passing=17, parsed=true)
[FAIL] suite-DELIBERATELY-WRONG-count :: passing count 17 !== expected 18               (passing=17, parsed=true)
```
(real `pnpm test` inside `packages/aria-at-data`; the extracted number is unchanged between the
two rows — only the declared expectation changed, and only the second row failed.)

**Zero-tests-but-exit-0 trap:**
```
[FAIL] suite-zero-tests-exit-0-trap :: no numeric "Tests ... passed" line found in output -- count is unverified, not zero   (passing=0, parsed=false)
```
(command: `node -e "console.log('nothing resembling a test summary here')"`, real exit code 0.)

**Command-not-found is not coerced into a pass:**
```
[FAIL] exec-command-not-found :: exit code 127 !== expected 0   (exitCode=127)
```

**`git diff --check` on a staged, real defect** (scratch git repo, trailing whitespace, staged):
```
[FAIL] diff-check-staged-dirty :: exit code 2 !== expected 0; output: a.txt:2: trailing whitespace.
+dirty line with trailing space
```

**Manifest validation rejects a check with no declared expected value** (both `--dry-run` and a
real run, using the pre-existing `test/fixtures/malformed-manifest.json`):
```
Invalid sweep manifest (1 issue):
  - .../malformed-manifest.json: manifest.branches[0].checks[0].expectedPassing is required and must be a non-negative integer -- "exit 0" alone is never accepted as proof the suite ran (a suite that collects zero tests can still exit 0)
EXIT: 2
```

**Hygiene — worktrees and ports, same check, real state flips it both ways:**
```
RED   (allow: [], real repo, real worktrees):
  [FAIL] hygiene.worktrees (checked)  17 worktree(s) not in the allowlist: /Users/shrinivas.shah/goat, ...
GREEN (allow: ["<repoRoot>", "<repoRoot>/.worktrees/*"], same repo, same moment):
  [PASS] hygiene.worktrees (checked)  all 17 worktree(s) are within the allowlist

RED   (a demo listener bound to port 18923, allow: []):
  [FAIL] hygiene.ports (checked)  port(s) listening and not in the allowlist: 18923
GREEN (listener closed, same manifest):
  [PASS] hygiene.ports (checked)  checked 1 port(s); any listening are within the allowlist
```
(The demo listener was closed and its absence verified — `lsof -i :18923` empty — before moving on;
nothing was left running.)

**Build-identity catches a rebuild landing mid-sweep** (scratch repo; the one check mutates
`dist/` while it "runs", simulating a concurrent rebuild):
```
[FAIL] build-identity  build output CHANGED during the sweep run -- before: 1 file(s), digest 81e92640ca682e7d...; after: 1 file(s), digest ebec3ff993c13a65.... A measurement taken across this run spans a rebuild and must be rejected, not reported.
```

## 5. The final, real self-manifest run

Run once, from the fully staged final state (§1), with no code edits afterward:

```
startedAt: 2026-08-15T14:01:52.081Z   finishedAt: 2026-08-15T14:05:35.474Z

[PASS] root-suite      :: exit 0 and passing count matched exactly            (1843)
[PASS] git-diff-check  :: clean (no whitespace/conflict-marker issues)
[PASS] phase2-eval     :: exit code matched and output pattern matched
[PASS] phase4-eval     :: exit code matched and output pattern matched
[PASS] build-identity  :: build output unchanged (552 files, digest 15d5c22a0dcef6dd...)
[PASS] hygiene.worktrees :: all 16 worktree(s) are within the allowlist
[FAIL] hygiene.processes :: 30 process(es) matched a watch pattern and are not in the allowlist
[PASS] hygiene.ports    :: checked 3 port(s); none listening

TOTAL: 4/4 checks passed, hygiene FLAGGED, build-identity stable -- SWEEP FAIL
summary.pass: false (read from the JSON result directly)
```

**This FAIL is correct, not a defect.** The 30 flagged processes are real, currently-running work
from other jobs on this shared machine: six `cursor-agent worker-server` processes, seventeen
vitest worker threads (someone else's concurrent `pnpm test`), four `chrome-headless-shell`
processes (someone else's concurrent Playwright run), and one live `cursor-agent` invocation
actively fixing ticket DMSMVR-5192. The brief is explicit that hygiene is report-only and that
other jobs are legitimately live right now — this is the check doing exactly its job against real
conditions, not synthetic ones, and I did not touch, kill, or wait out any of those processes to
launder the number green.

**A shell mistake on my end, caught and corrected:** my first attempt to capture this run's exit
code piped through `tee` (`node scripts/sweep.mjs ... | tee log; echo $?`), which reports `tee`'s
exit status (0), not `node`'s. The printed `SWEEP FAIL` text and the JSON's `summary.pass: false`
disagreed with that `$?`, which is what caught it. `main()`'s exit line
(`process.exit(result.summary.pass ? 0 : 1)`) has no logic between those two values for a bug to
hide in, and `cli.test.mjs`'s direct (non-piped) `spawnSync` assertions already prove the real
mechanism works — five other live demos in this session (§4), run without a pipe, show the correct
`0`/`1` split directly. The real process exit code for this run was 1. Recorded here rather than
silently fixed and forgotten, per the brief's own standing rule to state what tripped you up.

## 6. What I did not verify

- **Windows/WSL behavior.** `scripts/sweep/lib/hygiene.mjs` and `git.mjs` have explicit `win32`
  branches (PowerShell process listing, `windowsHide`, git-common-dir path normalization) but I
  have no Windows/WSL machine in this session to exercise them. Untested, not unwritten.
- **`node scripts/check-repo-shape.mjs` / `node scripts/check-doc-links.mjs`.** These do not exist
  on this branch. They were added by main's Phase-1 reorg (`d0ef531`/`9aaae34`), which this branch
  predates and was not told to merge (same reasoning as the 1843-vs-1921 test count above). I
  verified the *spirit* of the shape rule by hand instead: `git diff --stat` shows no new file at
  repository root, and every file I touched or added is under `scripts/sweep/` or
  `docs/history/sessions/`.
- **`docs/INDEX.md`.** Does not exist on this branch for the same reason. I did not fabricate a
  stub for it — that file is a Phase-1 artifact belonging to a reorg this branch hasn't merged, and
  a partial/invented version would misrepresent that work. When this branch merges past the reorg,
  add a line here for this report.
- **`scripts/sweep/results/self.result.json`** is gitignored and therefore not part of this commit;
  it holds the real §5 run at the time of writing, not a curated artifact.

## 7. What exists vs. what this session added

Existing (from `68cafc9`, unmodified): `scripts/sweep.mjs`, `scripts/sweep/lib/{checks,exec,git,
hygiene,manifest,parseCounts}.mjs`, `scripts/sweep/test/**` (76 tests), `scripts/sweep/.gitignore`.

Changed this session: `scripts/sweep/lib/buildIdentity.mjs` (NUL byte -> `\x00` escape, §2a),
`scripts/sweep/manifests/self.json` (stdout-pattern hardening for phase2/phase4, §2b; de-staled the
name field, which previously pinned an exact commit SHA — the same kind of label that goes stale
the moment the file is touched again, which is exactly what happened upstream in §1).

Added this session: this report.
