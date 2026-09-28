# MOS-1907 focused Playwright review

After Sol's corrective commit `da3d6433e`, the new focused Chromium E2E test
could not initially load because the clean worktree lacked the package's CJS
build artifact (`dist/cjs/theme/index.js`). `pnpm --filter @simpleview/sv-mosaic
build:cjs` passed, and rerunning the exact test against candidate Storybook
port 10001 reached the assertion. It failed because the new test expected the
Title column at CSS position 3, while `getPositionOfColumn("Title", true)`
returned 5. Browser inspection confirmed the actual headers and first-row
cells: reorder 1, select 2, actions 3, Image 4, Title 5, Categories 6,
Created 7, Rating 8; the Title cell at position 5 contains “Accessibility”.

The production correction `td:nth-child(${position})` points to the measured
Title cell. The hard-coded E2E assertion was wrong; the first E2E run does not
validate this ticket. A second bounded Sol Goat fixer call is correcting the
test and must rerun it before draft publication. The implementation remains
under independent review and formal acceptance is partial/inconclusive.
