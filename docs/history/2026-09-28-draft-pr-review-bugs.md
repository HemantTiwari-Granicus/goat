# Draft PR #1 review bugs — 2026-09-28

PR #1 adds a working-tree mode to the diff-hygiene checker. This review treated each reproducible failure as data for improving GOAT's review and test process. The fixtures live in `eval/diff-hygiene/test/worktree.test.mjs`; the checker fix lives in `scripts/check-diff-hygiene.mjs`.

## DH-01 — Explicit default head bypassed mutual exclusion

- **Origin:** Original PR.
- **Reproduction:** Run with `--base HEAD --head HEAD --worktree`, in either flag order.
- **Expected / actual:** A usage error because `--head` and `--worktree` are mutually exclusive; the parser accepted the combination.
- **Cause / fix:** It checked whether the parsed head value differed from the default `HEAD`. It now records whether the flag was supplied.
- **Regression / GOAT lesson:** The argument test covers both orders and the explicit default. Test option *presence* separately from option *value* when defaults are legal explicit inputs.

## DH-02 — Git's human-readable path output lost unusual names

- **Origin:** Original PR.
- **Reproduction:** Add or edit source paths containing quotes, tabs, newlines, or Unicode, then run `--worktree` or a ref comparison.
- **Expected / actual:** Exact path names and their comments and line counts appear; quoted/newline names were split or read as nonexistent files, sometimes reporting zero source files and zero added comments.
- **Cause / fix:** The checker split `git diff` and `git ls-files` output on newlines. It now consumes NUL-delimited name/status and numstat records, then passes exact paths to source extraction.
- **Regression / GOAT lesson:** The unusual-name and ref-mode fixtures assert exact file lists, comments, and line counts. Parse machine output with an unambiguous delimiter; Git's display quoting is for humans.

## DH-03 — Staged deletion plus same-path recreation was counted twice

- **Origin:** Original PR.
- **Reproduction:** `git rm src/component.tsx`, then recreate it on disk without staging. Test both byte-identical and edited recreations.
- **Expected / actual:** An identical disk candidate has zero change; an edited candidate is compared with the base once. The checker combined Git's staged deletion with an untracked addition, inflating size and comment counts.
- **Cause / fix:** The same path appeared in `git diff` and `git ls-files --others`. The checker now overrides that pair with a direct base-to-disk diff and removes identical recreations from the file list.
- **Regression / GOAT lesson:** Both recreation fixtures assert files, counts, and comments. Candidate state must be defined consistently when index and disk disagree.

## DH-04 — Direct symlink read escaped the repository

- **Origin:** Original PR.
- **Reproduction:** Add an untracked `src/link.tsx` symlink to a file outside the repo containing many comments.
- **Expected / actual:** The candidate blob is the symlink's target-path text; `readFileSync` followed the link and scanned the outside file.
- **Cause / fix:** Worktree blob reads did not distinguish a symlink from a regular file. They now use `lstatSync` and `readlinkSync` for symlink bytes.
- **Regression / GOAT lesson:** The external-target fixture asserts one link-text line and no outside comments. Treat filesystem object type as part of the candidate, and test read boundaries with a real external target.

## DH-05 — Disabling rename detection regressed ref comparisons

- **Origin:** Intermediate review patch, caught by the independent reviewer.
- **Reproduction:** Commit a pure rename and compare the two refs.
- **Expected / actual:** One renamed path, zero added/removed lines and no new comments; the first patch's `--no-renames` treated it as a deletion and full addition.
- **Cause / fix:** A path parsing shortcut changed Git's established diff semantics. The final checker retains rename detection, records old-to-new paths from NUL-delimited status output, and extracts a rename patch with both literal paths.
- **Regression / GOAT lesson:** The staged and committed pure-rename fixture asserts file and line counts. Any parser change needs a preserved-behavior check for ref mode.

## DH-06 — A renamed file's old line endings were not compared

- **Origin:** Original PR; found while reviewing the patch.
- **Reproduction:** Stage a rename of a CRLF file, then rewrite the renamed file with LF endings.
- **Expected / actual:** A `crlf -> lf` failure; the checker looked up `base:<new path>`, found no blob, and treated the file as newly added.
- **Cause / fix:** Rename metadata was not used for the base blob lookup. The checker now reads the old path from the base when Git reports a rename.
- **Regression / GOAT lesson:** The renamed-line-ending fixture asserts the failure. Compare a rename against its source blob for content invariants.

## DH-07 — A replaced parent directory symlink escaped the repository

- **Origin:** Original PR; found during independent review of the patch.
- **Reproduction:** Remove a tracked `src/component.tsx`, replace `src` with an untracked symlink to an outside directory containing `component.tsx`, then run `--worktree`.
- **Expected / actual:** The tracked file is deleted and outside content is excluded from inspection; `lstatSync` on only the final file followed the parent link and could report a false line-ending failure from outside bytes.
- **Cause / fix:** The direct-symlink fix did not inspect ancestor components. The checker now requires each parent path component to be a real directory before reading the final object.
- **Regression / GOAT lesson:** The parent-link fixture asserts no outside comment or churn. Security boundary tests must include every path component, not only the leaf.

## DH-08 — Rename plus recreated source described the wrong disk candidate

- **Origin:** Original PR; persisted through the first review patch.
- **Reproduction:** Stage `git mv a.ts b.ts`, then recreate `a.ts` on disk with its original bytes.
- **Expected / actual:** The disk candidate adds `b.ts` while `a.ts` is unchanged; the checker reported `a.ts` as an addition and attributed the copied comment to it, while Git's rename record hid `b.ts`'s added lines.
- **Cause / fix:** Git describes the staged index as a rename while `--worktree` promises disk content. The checker now treats this case as an addition of the destination and a separate base-to-disk comparison of the recreated source.
- **Regression / GOAT lesson:** The rename-and-recreate fixture asserts the destination-only file list, 2/0 size, and correct comment path. Test mixed index/disk transitions, not just isolated staged and untracked changes.

## DH-09 — Per-file diff interpreted a filename as a pathspec

- **Origin:** Intermediate review patch, caught by the independent reviewer.
- **Reproduction:** Change both a file literally named `:(glob)*.ts` and `normal.ts`.
- **Expected / actual:** One added comment per file; the first per-file diff matched the glob expression and attributed `normal.ts`'s comment to the special path too.
- **Cause / fix:** `--` stops command options but does not disable Git pathspec syntax. Per-file diff arguments now use Git's `:(literal)` pathspec form.
- **Regression / GOAT lesson:** The pathspec-name fixture asserts exactly two comments with correct paths. Paths from data remain data even when passed as process arguments.

## DH-10 — CRLF added comments were omitted

- **Origin:** Original PR; reproduced while testing mixed staged and unstaged edits.
- **Reproduction:** Add a `// latest` line to a CRLF source file and run the checker.
- **Expected / actual:** One added comment; patch lines retained a trailing carriage return, which the comment scanner's anchored pattern rejected.
- **Cause / fix:** Patch extraction split on LF but did not remove CR. It now removes the trailing CR from an added line before comment and deprecation checks.
- **Regression / GOAT lesson:** Mixed index/disk and ref-mode CRLF fixtures assert comment detection. Preserve raw bytes for line-ending classification, then normalize line terminators when scanning source lines.

Validation for this review: the focused diff-hygiene suite, package syntax/typecheck, both CLI modes, and `git diff --check`. The tests exercise Git repositories rather than mocked command output so index and worktree behavior is observable.
