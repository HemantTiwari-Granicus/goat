# ADR 0004 — Platform support: macOS + Linux native, Windows via WSL2

**Status:** accepted · **Date:** 2026-08-13

## Decision

macOS and Linux are both supported **natively**, and both are **execution-verified**, not reasoned
through. Windows support is **WSL2** — recommended, not merely tolerated. Native Windows (no WSL) gets
**MCP-in-Cursor, best-effort only**; the headless `cursor-agent` pipeline and the `wcag` CLI run
directly against the Windows filesystem are **unsupported**.

## Why

**macOS and Linux are both execution-verified.** macOS: the full suite (1391 tests across 12
packages), `eval/phase2/run.mjs`, `eval/phase4/verify-transforms.mjs`, and this session's live demo
(`DEMO-TRANSCRIPT.md`) all ran on this machine, this session. Linux: a clean Debian arm64 container ran
`pnpm install`, the build, and the identical test suite to the identical count, plus phase2 and phase4
— see docs/INSTALL.md's own verified-vs-reasoned table, which states this plainly rather than
extrapolating from macOS.

**The Linux container run is offered as the WSL2 proof, not a substitute standing in for one.** WSL2 is
a real Linux kernel and filesystem, not an emulation layer with its own behaviour that would need
separately verifying — so a clean-container Linux run and a WSL2 run have no known reason to diverge.
No session in this project's history has actually booted a Windows or WSL2 box directly; the container
run is the executed evidence offered in its place, and docs/INSTALL.md's table says exactly that rather
than quietly treating the two as the same claim.

**Native Windows gets MCP-in-Cursor only, and even that is best-effort.** Cursor can run natively on
Windows and shell out to a WSL distro via `wsl.exe` for the actual `node` process —
`print-host-config.mjs --wsl` generates that config — so the interactive editor path is realistic
without the user leaving Windows day to day. But nothing in this codebase has been ported to run as a
native Windows process, and the headless pipeline (`wcag classify --live` / `wcag run`, which spawn
`cursor-agent` via `createCursorInvoker`) has no native-Windows story at all. That was true before this session and stays
true after it — this is a decision not to chase native-Windows execution parity, not a claim that it
was attempted and failed.

## The container-verified browser-install command

Measured this session, in the clean Debian arm64 container used for the Linux execution proof:

```bash
pnpm --filter @wcag-bot/a11y-verify exec playwright install --with-deps chromium firefox
```

Both engines, through the workspace package that owns the Playwright dependency. Two failures this
command replaces, both reproduced in-container before landing on it:

- **Bare `npx playwright install --with-deps chromium`** fails outright: `sh: 1: playwright: not
  found`, exit 127. `npx` resolves against a top-level `playwright` binary that does not exist in this
  pnpm workspace — the binary is nested under the package that depends on it, and only `pnpm --filter
  <pkg> exec` reaches it.
- **Chromium-only** (the same command without `firefox`) installs cleanly and the majority of the
  suite passes, but one `a11y-verify` adversarial test fails: `does not hand back a firefox-labelled
  session running on chromium` (`test/adversarial-round12.test.ts:365`), with `browserType.launch:
  Executable doesn't exist at .../firefox-1538/firefox/firefox`. That test exists specifically to
  catch a cached-engine defect — CLAUDE.md's "a cached browser is not a cached engine" rule, where a
  session claiming `firefox` silently ran on a cached Chromium instance — and proving the negative
  needs a real second engine actually installed, not a mock.

## What this costs

- Every fresh Linux/WSL2 install now pays for two browser downloads instead of one.
- Windows users without WSL2 get a materially smaller surface (interactive MCP only) and are told so
  up front, in docs/INSTALL.md's table, rather than discovering it partway through the headless
  pipeline.

## What would reverse this

- **An actual WSL2 execution run diverging from the container proof.** Nothing currently distinguishes
  "Linux (native)" from "Linux via WSL2" in docs/INSTALL.md's table; a real divergence would split that
  row back into two with its own evidence, rather than collapsing them on the "WSL2 is a real Linux
  kernel" argument.
- **A concrete adopter need for native-Windows headless execution.** Nothing in the codemod / text
  layer blocks this — it is already written CRLF-safe and separator-agnostic, per docs/INSTALL.md's own
  closing note, specifically so a native port stays possible without a rewrite. "Possible to build" and
  "supported today" remain different claims; only a real need would move the second.

## Not considered seriously

A CI matrix actually booting Windows and WSL2 VMs to replace the container's stand-in proof — the
container run already gives execution evidence at a fraction of the setup cost, and nothing measured
so far suggests WSL2 has a divergent failure mode worth that cost to rule out pre-emptively.
