# 2026-08-15 — job-report repair: 2 blockers, 1 serious, advisories

**Ticket:** repair pass on `packages/job-report` following an adversarial refuter's
pre-merge review. A previous repair agent was killed by a session limit before
writing anything; this session starts fresh from the committed state (HEAD
`2872a7d`, branch `work/cost-structured-outputs`). **Scope:** `packages/job-report/`
and this report only, plus one wording correction in the sibling build report
(`docs/history/sessions/2026-08-15-structured-outputs.md`) that the advisories
section explicitly called out.

## Environment mismatch found before any code was touched

The repair brief described this worktree as already past the repo reorg: root
markdown moved under `docs/`, root holding exactly `CLAUDE.md` + `README.md`,
`scripts/check-repo-shape.mjs`/`check-doc-links.mjs` enforcing that shape, and
`docs/INDEX.md` as the doc map. None of that is true on this branch. The root
still carries roughly fifty `*.md` files, there is no `README.md`, no
`docs/INDEX.md`, and no `scripts/` directory at all. `docs/plans/2026-08-15-repo-reorg.md`
(present in this worktree) is a written plan, not an implemented one — its own
"NEW" annotations on `README.md`, `docs/INDEX.md`, and both scripts confirm
they don't exist yet anywhere on this history.

The final gate line was run verbatim:

```
$ node scripts/check-repo-shape.mjs && node scripts/check-doc-links.mjs
node:internal/modules/cjs/loader:1503
Error: Cannot find module '.../scripts/check-repo-shape.mjs'
  code: 'MODULE_NOT_FOUND'
exit code: 1
```

This is the expected result of the scripts not existing on this branch, not a
regression from this repair. Given the explicit scope boundary in the repair
brief itself ("do not touch `scripts/**`", "do not create any file at the
repository root"), I did not fabricate the missing scripts, `README.md`, or
`docs/INDEX.md` — creating repo-wide indexing/shape infrastructure is the
reorg ticket's job, on whatever worktree is actually doing that work, and
inventing a competing copy here risks colliding with it. This report is at
the requested path (which does exist: `docs/history/sessions/` already held
one sibling file). I could not add a line to `docs/INDEX.md` because there is
no such file to add a line to; whoever lands the reorg should fold this
report's line in then, and re-run the shape/doc-links gate at that point —
it was never actually exercised against this repair's changes.

## BLOCKER 1 — gate `status` vs `exitCode`: full combination table

`verdict.ts`'s `failingGates()` read `exitCode` only. That correctly caught a
self-reported `'passed'` next to a non-zero exit code (the STABLE-5 shape),
but silently dropped the mirror case: `status: 'failed'` next to `exitCode: 0`.
Reproduced with a throwaway `tsx` script importing `src/index.ts` directly
(pre-fix): `needsJudgment: false, failingGates: [], reasons: []` for
`gates: [{status:'passed', exitCode:0}, {status:'failed', gate:'test',
exitCode:0}]`.

Full `status` x `exitCode` table (only `'passed'`/`'failed'` carry `exitCode`;
`'skipped'` has none — see Blocker 2):

| status  | exitCode | in `failingGates`? | why |
|---|---|---|---|
| passed  | 0       | no  | both agree: success |
| passed  | nonzero | YES | exit code overrides a false "passed" (pre-existing, STABLE-5) |
| failed  | 0       | YES | status overrides a falsely-clean exit code — **the fix** |
| failed  | nonzero | YES | both agree: failure |
| skipped | (none)  | no  | not a failure signal at all — see Blocker 2's zero/all-skipped check |

Fix: `g.status !== 'skipped' && (g.status === 'failed' || g.exitCode !== 0)`.
Neither field is trusted alone, in either direction.

**Red/green, then deleted and confirmed red again:** reverted the fix
in-place, ran `vitest run test/verdict.test.ts -t "BLOCKER 1"` — the 2 tests
targeting the mirror case failed (`expected false to be true`), the other 3
covering the already-correct rows stayed green. Restored the fix, all 5 green.
Tests are left in `test/verdict.test.ts`'s `BLOCKER 1` block (1 targeted
mirror-case test + a `.each` table test covering all 3 "must be flagged" rows).

## BLOCKER 2 — zero gates / all-skipped gates now force judgment

`buildAdjudicationPacket` had no check on `job.gates` itself. `gates: []` and
`gates: [{status:'skipped', ...}]` both produced `needsJudgment: false,
reasons: []` — confirmed against the pre-fix source the same way. The schema
comment explaining why an empty `gates` array must stay schema-valid ("a job
that escalated before reaching any gate is still a valid report") is correct
and untouched; the defect was downstream, in `verdict.ts` reading that empty
or all-skipped state as clean.

Fix, checked ahead of `failingGates` (both an empty list and an all-skipped
list make `failingGates()` return `[]` too — the exact shape being guarded
against):

```ts
if (job.gates.length === 0) {
  reasons.push('job.gates is empty — zero gates were run; ...');
} else if (allSkipped(job.gates)) {
  reasons.push(`all ${job.gates.length} gate(s) were skipped, none actually executed (...); ...`);
}
```

Two distinct reason strings, one per case, both stating "verified nothing
must not read as may-proceed." A `{status:'skipped', reason:'flaky'}` entry
carries no `exitCode` and satisfies the schema's required `reason` field —
exactly the cheaper laundering path the brief named.

**Red/green:** reverted, ran `-t "BLOCKER 2"` — all 3 new tests (empty gates,
all-skipped multi-gate, all-skipped single-gate) failed; restored, all green.
The pre-existing "does NOT flag a gate that is skipped" test (mixed
passed+skipped) was not touched and stayed green throughout — confirms the
fix doesn't over-trigger on a partial skip.

## SERIOUS 3 — `nonBlank` now strips invisible codepoints, not just whitespace

`z.string().refine(v => v.trim().length > 0)` — `.trim()` only removes
ECMA-262 WhiteSpace/LineTerminator (which already includes NBSP, BOM,
ideographic space). Confirmed live against the pre-fix schema: all 11 listed
codepoints (`U+200B U+200C U+200D U+2060 U+180E U+3164 U+2800 U+00AD U+0000
U+061C U+200E`) were accepted as `claims`, `gate`, `command`, `reviewer`, and
`scenario` values.

Fix: strip `\s`, `\p{Cf}` (Unicode Format), `\p{Cc}` (Control), plus three
codepoints Unicode does *not* classify as Cf/Cc despite rendering as nothing —
`U+180E` (recategorized Cf→Mn in Unicode 6.3), `U+3164` (category Lo), `U+2800`
(category So) — then check length > 0. The three extras are built from
`String.fromCodePoint(0x180e | 0x3164 | 0x2800)`, never typed as literal
characters or `\u` source escapes in `schema.ts`, so the regex definition
itself stays reviewable in a diff.

**ZWJ-emoji check, as required:** a family emoji (`MAN, ZWJ, WOMAN, ZWJ,
GIRL` — `U+1F468 U+200D U+1F469 U+200D U+1F467`) is correctly **accepted**:
the base emoji characters are not in `\p{Cf}`/`\p{Cc}` and are not among the
three extras, so plenty of non-invisible content survives the strip. Also
verified: ordinary text with a stray ZWSP mixed in (`"fixed​it"`) stays
accepted, and all 4 already-correctly-rejected codepoints (`U+0020 U+00A0
U+FEFF U+3000`) are pinned against regression. Both directions hold — no
tradeoff was needed.

**Red/green:** reverted `nonBlank` to `.trim()`-only, ran `-t "SERIOUS 3"` —
14 of the 20 matched tests failed (11 individual codepoints + 1 JSON-string-path
+ 2 gate/command targeted tests), the other 6 (4 pinned-correct + ZWJ emoji +
mixed text) stayed green. Restored, all 20 green.

## Advisories — decisions

- **4 (never throws):** confirmed live that `zod`'s `safeParse` throws
  uncaught for a throwing-getter object, a Proxy with a throwing `get`/`has`
  trap, and a revoked Proxy — none arise from `JSON.parse` output, all are
  legal `unknown` values. **Decision: wrapped both bodies**, via a shared
  `safely()` helper in `validate.ts`, converting any throw into a typed
  `ParseFailure`. Chose "wrap" over "narrow the doc" because it's cheap, keeps
  the documented contract literally true, and directly serves the module's
  own stated purpose (never crash a driver loop over one bad report).
  Red/green: temporarily made `safely` a passthrough (no try/catch) — all 6
  hostile-input tests (4 in `job-report.test.ts`, 2 in `refute-report.test.ts`)
  failed with the underlying error escaping; restored, all green.
- **5 (severityRank fails open):** confirmed live that `"blocker"`, `"URGENT"`,
  `"Medium"`, and `""` all ranked `-1` and were silently excluded from
  `findingsAtOrAboveFloor`. Fixed `severityRank` to return `SEVERITY_ORDER.length`
  (one past `'critical'`) for anything `indexOf` doesn't find, and widened its
  parameter to `string` (was `Severity`) since the whole point is defending
  against a caller who bypassed `parseRefuteReport`. Also `Object.freeze`d the
  exported `SEVERITY_ORDER` in `schema.ts`. Red/green for both: reverting the
  fail-closed return failed exactly the 4 garbage-severity tests (the
  "recognized low severity" and "frozen" tests stayed green); reverting the
  freeze failed exactly the 3 frozen/throws-on-mutation tests.
- **6 (filesTouched not repo-relative):** confirmed live that `/etc/passwd`,
  `../../../../etc/shadow`, a Windows drive path, `~/.aws/credentials`, and a
  URL are all accepted today. **Decision: documented the gap, did not close
  it.** `normalizeHarnessPath` in `@wcag-bot/assertion-spec` already does
  exactly this check for a sibling field, but reusing it would add this
  package's first cross-package dependency for a field nothing downstream
  reads yet (no runner/CLI wiring exists per the original report's "what I
  could not verify"). Rewrote the field's doc comment to say plainly it is
  NOT repo-relative-validated, name the reuse path, and say why it's deferred.
  Added 5 characterization tests pinning current (accepted) behaviour so a
  future change is deliberate.
- **7 (duplicate JSON keys):** confirmed live that
  `'{"leftOpen":["a real gap"],"leftOpen":[]}'` resolves to `{leftOpen: []}`,
  discarding the honest first value with no signal. **Decision: judged not
  worth the complexity.** `JSON.parse`'s `reviver` cannot help — it runs
  per-key on the already-collapsed object, after duplicates are gone —  so
  closing this needs a custom tokenizer or a dependency, a real addition of
  parsing surface for a package with no existing precedent for it. Documented
  the gap in detail on `coerceToUnknownRecord` in `validate.ts` and added a
  test pinning today's last-write-wins behaviour, so the gap is on the record
  rather than silently absent.
- **"all 22 packages" wording:** fixed in
  `docs/history/sessions/2026-08-15-structured-outputs.md`. Verified directly
  (every `package.json` under `eval/*` and `packages/*`): 22 workspace
  projects, 18 define a `test` script, 17 are vitest-based (the 18th is
  `eval/phase3`'s `node score.mjs --self-test`, present in this run's
  transcript but absent from the original doc's shorter excerpt). The pnpm
  "Scope: 22 of 23" header is unrelated to test-script presence — the 23rd
  project is the workspace root itself (root's own `test`/`build`/`typecheck`
  scripts are `pnpm -r <script>`, so pnpm excludes root from `-r` to avoid
  recursing into itself). Replaced the wrong claim with a correction note
  naming the real 18/17 split and which 4 legitimately have no `test` script.

## Gates — after-numbers

```
$ pnpm build && pnpm typecheck
Scope: 22 of 23 workspace projects   (both commands)
All packages built / typechecked clean, including packages/job-report.
```

```
$ pnpm --filter @wcag-bot/job-report test
 ✓ test/verdict.test.ts (27 tests)
 ✓ test/refute-report.test.ts (21 tests)
 ✓ test/job-report.test.ts (61 tests)
 Test Files  3 passed (3)
      Tests  109 passed (109)        # was 59 — +50 from this repair
```

```
$ pnpm test        # pnpm -r test
Scope: 22 of 23 workspace projects
0 failed, 0 skipped-as-error, all 17 vitest projects + eval/phase3's self-test green
Sum of "Tests N passed": 1952        # was 1902 — +50, entirely job-report's own
```
No other package's test count moved (verified by summing every package's own
"Tests N passed" line; every one matches the original report's numbers
exactly except `packages/job-report`).

```
$ node eval/phase2/run.mjs
SOLVED 7/10, REFUSED 2/10, OTHER 1/10, exit 0   (unchanged shape)
```

```
$ node eval/phase4/verify-transforms.mjs
38/38 decidable ACT failures handled correctly (of 48 total), exit 0   (unchanged)
```

```
$ node scripts/check-repo-shape.mjs && node scripts/check-doc-links.mjs
MODULE_NOT_FOUND — scripts/ does not exist on this branch (see "Environment
mismatch" above). Not run against this repair's actual changes.
```

`git diff --check`: clean (verified below, alongside the full diff stat).

## What I could not verify

- The shape/doc-links gate, for the reason above — the scripts do not exist
  on this branch. Whoever merges the reorg should re-run it.
- Whether `docs/INDEX.md` should eventually carry a line for this report —
  deferred to whoever owns that file's creation.
- Advisory 7's gap is demonstrated for `parseJobReport` only (one test); the
  underlying `coerceToUnknownRecord` is shared by `parseRefuteReport` too, so
  the same behaviour applies there by construction, but it isn't separately
  pinned by a second test.
- I did not fuzz the `INVISIBLE` regex against the full Unicode `Cf`/`Cc`
  category tables beyond the 11 named codepoints plus the 4 pinned-correct
  ones and the ZWJ/mixed-text cases — those 17 characters are what's
  measured, not a general Unicode conformance sweep.

## Files touched

- `packages/job-report/src/schema.ts` — `nonBlank`'s invisible-codepoint
  strip (Serious 3), `Object.freeze(SEVERITY_ORDER)` (Advisory 5),
  `filesTouched`'s doc correction (Advisory 6).
- `packages/job-report/src/verdict.ts` — `failingGates` status/exitCode fix
  (Blocker 1), zero/all-skipped gates check (Blocker 2), fail-closed
  `severityRank` (Advisory 5), doc updates throughout.
- `packages/job-report/src/validate.ts` — `safely()` wrapper making "never
  throws" literal (Advisory 4), duplicate-key gap documented (Advisory 7).
- `packages/job-report/test/verdict.test.ts`,
  `packages/job-report/test/job-report.test.ts`,
  `packages/job-report/test/refute-report.test.ts` — new tests for every
  item above; no existing test weakened or renumbered.
- `docs/history/sessions/2026-08-15-structured-outputs.md` — "all 22
  packages" wording correction.
- `docs/history/sessions/2026-08-15-structured-outputs-repair.md` — this
  file.

No file under `scripts/**`, root `package.json`, `pnpm-workspace.yaml`, or any
other package was touched.
