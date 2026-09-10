# Clean detached e10 project-test diagnostic

The one authorized checkout-state diagnostic passed. A new detached worktree at exact candidate `e10c23e44689e1bc4ca47f35518df485ec8df584` received `pnpm install --frozen-lockfile` and the unchanged `CI=true pnpm --filter @simpleview/sv-mosaic test` command under the existing 30-second per-test deadline.

Result: 121 files passed, 1 skipped; 729 tests passed, 18 skipped. `quality/types.test.ts` completed in 11.12 seconds. The full command completed in 43.00 seconds with exit 0. [`result.json`](result.json) records Node 24.16.0, pnpm 11.21.0, lockfile SHA-256 `ca0ba4baaa491cd26152f23c30d656059d9608bc9905514ce0c6e7df4ca71a46`, the exact target source hashes, timings, commands, and cleanup.

This result supports checkout/install state as a confound for the two reused-worktree timeouts. It does not identify the exact cause and does not erase or clear those failures. It is not an accessibility oracle result. No browser, Storybook, model/provider, or phase oracle counter was used.

The diagnostic worktree was removed successfully and the original target remained clean at e10. The initial shell redirection attempt never started Node because the output directory did not yet exist; that pre-start operator error is retained separately in `prestart-redirection-error.txt` and did not consume the one diagnostic execution.
