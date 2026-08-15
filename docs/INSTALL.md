# Install — macOS, Linux, Windows (via WSL2)

[docs/demo.md](../docs/demo.md)'s install section is macOS-specific. This replaces it for every OS this
project supports. The decided strategy for Windows is **WSL2, not native execution**: the bot runs
inside a real Linux environment either way, and the only native-Windows surface is Cursor itself
talking to that environment over stdio. There is no plan to chase native-Windows execution parity —
see "Native Windows, without WSL" at the bottom for exactly what that path does and does not give you.

## What was actually run, vs reasoned through

Be precise about this, because "should work" and "ran" are different claims:

| Platform | Status |
|---|---|
| macOS | **Execution-verified** — build, full test suite (**1391 tests** across 12 packages), `eval/phase2/run.mjs`, `eval/phase4/verify-transforms.mjs`, and a live demo (see [docs/demo.md](../docs/demo.md)). |
| Linux (native or WSL2) | **Execution-verified via a clean Debian arm64 container** — 1391 tests green, identical count to macOS; `eval/phase2` and `eval/phase4` also green. Because WSL2 *is* a real Linux kernel and filesystem, that same container run is offered as the WSL2 proof too, not a separate claim — see [decisions/0004](../docs/decisions/0004-platform-support.md). Nothing here is Linux/WSL-specific enough to expect a divergent result, but no session in this line of work has booted a Windows or WSL2 box directly. |
| Native Windows (no WSL) | **Review-verified only.** The MCP-in-Cursor path (below) is expected to work because it only requires Cursor and `wsl.exe` on the Windows side; it has not been executed on a Windows machine. |

If something below turns out wrong for your platform, that gap is exactly what the table predicts —
please file it rather than working around it silently.

---

## Prerequisites (every platform)

- **Node ≥ 20** (`engines.node` in the root `package.json`). This was built and run on Node 24.
- **pnpm**, recent (`corepack enable` gets you one if you don't have it; there is no `packageManager`
  pin in this repo to match exactly).
- **Git.**

```bash
git clone <this-repo> wcag-bot
cd wcag-bot
pnpm install
pnpm build
pnpm test          # 1391 tests, ~3 min
```

### Playwright's browser binary

Several packages (`a11y-verify`, `runner`, `codemod`'s eval harness) drive real browsers via
Playwright. Install **both Chromium and Firefox**, through the workspace package that owns the
Playwright dependency — not bare `npx`:

```bash
pnpm --filter @wcag-bot/a11y-verify exec playwright install --with-deps chromium firefox
```

Two failures this replaces, both measured (in a clean Linux container; see the platform table above),
each with a one-sentence cause:

- **Bare `npx playwright install chromium`** fails outright (`playwright: not found`) — `npx` resolves
  against a top-level `playwright` binary that does not exist in this pnpm workspace; only `pnpm
  --filter <pkg> exec` reaches the nested one.
- **Chromium-only** (omitting `firefox`) installs cleanly but fails one real `a11y-verify` adversarial
  test that launches Firefox specifically to catch a cached-engine defect (CLAUDE.md's "a cached
  browser is not a cached engine" rule) — proving the negative needs the real second engine installed.

`--with-deps` also apt-installs the OS-level shared libraries the browsers need on Linux/WSL2 (harmless,
if slightly redundant, on macOS where they're usually already present); it asks for `sudo` once.

---

## macOS

Execution-verified in this session. As [docs/demo.md](../docs/demo.md) has it:

```bash
pnpm install && pnpm build
```

Put `wcag` on your PATH. `pnpm link --global` fails here because pnpm's global bin
(`~/Library/pnpm/bin` on macOS) is usually not on PATH, and fixing that means rewriting your shell
config. `~/.local/bin` is a common already-on-PATH location, so symlink into it instead:

```bash
mkdir -p ~/.local/bin   # if it doesn't exist yet
ln -sf "$PWD/packages/cli/dist/cli.js" ~/.local/bin/wcag
wcag --help
```

If `wcag --help` doesn't resolve, `~/.local/bin` isn't on your PATH yet — add
`export PATH="$HOME/.local/bin:$PATH"` to your shell profile (`~/.zshrc` on a modern macOS default
shell) and open a new terminal.

For Cursor or Claude Code running **outside this checkout** (e.g. pointed at Apex), register the
server globally with an absolute path — see [docs/demo.md § Using it on another repo](../docs/demo.md#using-it-on-another-repo-eg-apex):

```bash
node packages/mcp-server/scripts/print-host-config.mjs
```

Paste the result into `~/.cursor/mcp.json` or `~/.claude.json`, merging the `wcag-bot` key.

---

## Linux (native)

Same as macOS, minus the Mac-specific PATH note — pnpm's global bin location differs by
distro/install method, so the same "symlink into an already-on-PATH directory" approach is the
portable version of the same fix:

```bash
pnpm install && pnpm build
mkdir -p ~/.local/bin
ln -sf "$PWD/packages/cli/dist/cli.js" ~/.local/bin/wcag
wcag --help
```

`~/.local/bin` is on PATH by default on most modern distros (it's in the XDG base-dir convention);
if `wcag --help` doesn't resolve, add `export PATH="$HOME/.local/bin:$PATH"` to your shell profile.

If a browser fails to launch (missing shared libraries is the usual symptom), run the Prerequisites
command above: `pnpm --filter @wcag-bot/a11y-verify exec playwright install --with-deps chromium
firefox` — not bare `npx`, and not chromium alone (see Prerequisites for why each fails).

Registering the server on another repo works identically to macOS:
`node packages/mcp-server/scripts/print-host-config.mjs`, pasted into `~/.cursor/mcp.json` or
`~/.claude.json`.

---

## Windows, via WSL2 (the supported path)

Native-Windows execution is not the target — everything here runs **inside a WSL2 Linux
environment**. Install WSL2 itself first if you haven't (`wsl --install` from an elevated
PowerShell, then reboot when prompted). Everything below runs **inside your WSL distro's shell**
(e.g. `wsl` or the Ubuntu app), not PowerShell/cmd.exe.

### 1. Clone inside the WSL filesystem — not `/mnt/c`

```bash
# Inside WSL:
cd ~
git clone <this-repo> wcag-bot
cd wcag-bot
```

Do **not** clone into `/mnt/c/Users/...` and work on it from WSL. Two independent reasons, both
measured elsewhere in this project's own history, not guessed at here:

- **Performance.** `/mnt/c` is bridged to the Windows filesystem over a translation layer (9P/DrvFs).
  `pnpm install` and this repo's test suite do many thousands of small file operations across a
  pnpm workspace; on `/mnt/c` that bridge dominates wall-clock time. Inside the WSL-native
  filesystem (`~/wcag-bot`, on ext4) there is no bridge.
- **Line endings.** Git tooling on the Windows side commonly normalises line endings on checkout
  (`core.autocrlf` defaults vary by installer and by whether Git for Windows is involved at all).
  This repo's own source is LF throughout, and a checkout that silently rewrites it to CRLF turns
  every file into a diff against upstream for no reason. Cloning with WSL's own git, onto WSL's own
  filesystem, avoids the Windows-side git config entirely.

If you need to *edit target repos* that already live under `/mnt/c` (e.g. an existing Windows
checkout of the app you're fixing), that's a different concern from where **this bot's own checkout**
lives — the bot's codemod layer reads and writes target files by absolute path and does not care
where they are, but the bot's own install should be WSL-native for the two reasons above.

### 2. Node, pnpm, and the build

Install Node ≥ 20 inside WSL (via your distro's package manager, `nvm`, or `fnm` — same as any other
Linux install; the "Prerequisites" section above applies unchanged), then:

```bash
corepack enable    # if pnpm isn't already available
pnpm install
pnpm build
pnpm test
```

### 3. Playwright's browser, with system dependencies

WSL2's Linux environment does not come with the shared libraries Chromium/Firefox need pre-installed,
so `--with-deps` matters here specifically (it apt-installs them). Use the workspace filter — bare
`npx` does not find the nested Playwright binary in this pnpm workspace — and install **both**
engines, exactly as measured in the Linux container proof behind [decisions/0004](../docs/decisions/0004-platform-support.md):

```bash
pnpm --filter @wcag-bot/a11y-verify exec playwright install --with-deps chromium firefox
```

This asks for `sudo` once, to install the OS packages. You will not need `sudo` again after that.
Chromium-only is not enough: one `a11y-verify` adversarial test requires a real, installed Firefox to
prove the oracle isn't silently reusing a cached Chromium session under a Firefox label.

### 4. `wcag` on PATH, same as Linux

```bash
mkdir -p ~/.local/bin
ln -sf "$PWD/packages/cli/dist/cli.js" ~/.local/bin/wcag
wcag --help
```

### 5. `cursor-agent`, for the headless pipeline

The headless ticket→PR pipeline ([docs/roadmap.md § The headless-Cursor route](../docs/roadmap.md)) runs
`wcag classify --live`, which spawns `cursor-agent` through the same hardened `createCursorInvoker`
the fix path uses (`--mode ask`, timeout, process-group kill, empty scratch cwd). `cursor-agent`
must be installed **inside WSL** (it's Cursor's CLI, a separate
install from the Cursor editor itself) — follow Cursor's own instructions for installing it on
Linux; it is a normal Linux binary from WSL's point of view, and there is nothing WSL-specific
about invoking it once it's on PATH. For the exact current flags of each `wcag` subcommand in this
pipeline, run `wcag --help` and `wcag <subcommand> --help` — check those against
[docs/roadmap.md](../docs/roadmap.md)'s example rather than assuming the two stay in lockstep as the CLI
evolves.

### 6. Cursor the editor, running natively on Windows, driving the WSL-hosted bot

This is the interactive path, and the one genuinely Windows-specific piece: Cursor commonly runs as
a native Windows application even when your project lives in WSL (Cursor's own "Remote - WSL"–style
workflow). A native Windows process cannot load a server built for the WSL side directly — it has to
shell out to `wsl.exe` and let WSL run node on the far side. Generate that config rather than typing
it by hand — same reasoning as the plain form: a hand-written path is correct for one checkout and
silently wrong after any move:

```bash
# Inside WSL, from the repo root:
node packages/mcp-server/scripts/print-host-config.mjs --wsl
```

This prints:

```json
{
  "mcpServers": {
    "wcag-bot": {
      "command": "wsl",
      "args": [
        "node",
        "/home/<you>/wcag-bot/packages/mcp-server/dist/server.js"
      ]
    }
  }
}
```

Paste it into Cursor's config **on the Windows side** (Cursor Settings → MCP, or
`%USERPROFILE%\.cursor\mcp.json`), merging the `wcag-bot` key if one is already there. `command: wsl`
means "run this command inside your default WSL distro" — Windows-native Cursor spawns `wsl node
<path>`, WSL runs node against the Linux path it was given, and stdio bridges back across the
shell-out transparently. Re-run the command above (from inside WSL) after moving the checkout.

---

## Native Windows, without WSL

Not the supported path, and not chased for execution parity — but not fully unavailable either:

- **MCP-in-Cursor: best-effort.** If Cursor itself runs natively on Windows AND you have a WSL distro
  available for it to shell out to (the `--wsl` config above), the interactive path works without you
  ever leaving Windows day-to-day — Cursor is the only thing running natively; the bot itself still
  executes inside WSL. This is the realistic "native Windows" story, and it's the same config as the
  WSL2 section above.
- **Headless (the `cursor-agent` pipeline), and running the bot's own `wcag` CLI directly on the
  Windows filesystem: unsupported.** Nothing in this codebase has been ported to run natively as a
  Windows process (native `cmd.exe`/PowerShell, no WSL underneath at all) — install Node for Windows
  and run `wcag` directly there is not a path this project tests or claims. Use WSL2.

The codemod and text-processing layers this bot uses to edit target source are written to be
portable by construction (no Unix-only shell assumptions, no hard-coded path separators, CRLF-safe
line handling for target files) precisely so that a native-Windows execution path stays *possible*
to build later without a rewrite — but "possible to build" and "supported today" are different
claims, and only the second is what this document promises.
