/**
 * Print the host MCP config for **this checkout**, with an absolute path.
 *
 * ## Why this exists (D10)
 *
 * `.mcp.json` and `.cursor/mcp.json` register the server as
 * `node packages/mcp-server/dist/server.js` — a **relative** path, which resolves
 * only while the editor's workspace root is this repo. The whole point of the bot
 * is to be used *on another repo* (Apex), and there the relative entry silently
 * fails to launch.
 *
 * The fix is a global entry with an absolute path, and docs/demo.md used to carry that
 * JSON with the path typed by hand — which is correct for exactly one machine and
 * one checkout location, and wrong the moment either changes. This derives it from
 * its own location instead, so it cannot go stale:
 *
 *     node packages/mcp-server/scripts/print-host-config.mjs
 *
 * Paste the output into `~/.cursor/mcp.json` (Cursor, global) or
 * `~/.claude.json` (Claude Code, global). If the file already has an
 * `mcpServers` object, merge the `wcag-bot` key into it rather than replacing it.
 *
 * ## `--wsl` — native-Windows Cursor driving a WSL-hosted bot
 *
 * The decided Windows story is WSL2: the checkout, Node, and the bot all live
 * inside the WSL filesystem (see docs/INSTALL.md for why — performance and LF
 * line endings). Cursor itself, though, commonly runs natively on Windows, and
 * a native process cannot load a server built for the WSL side directly — it
 * has to shell out to `wsl` and let THAT run node. `--wsl` prints that shape:
 *
 *     wsl node packages/mcp-server/scripts/print-host-config.mjs --wsl
 *
 * Run it FROM INSIDE WSL, same as the default form — the path it derives from
 * its own location is then already a real Linux path (`/home/…`), which is
 * exactly what `wsl node <path>` needs on the far side of the shell-out. This
 * is why there is no separate "convert this path for WSL" step: the script
 * asks its OWN runtime where it lives, and running it under WSL's node is what
 * makes that answer a WSL path, the same way running it under macOS's node
 * makes the default form's answer a macOS path.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const wsl = process.argv.includes('--wsl');

const here = dirname(fileURLToPath(import.meta.url));
const server = resolve(here, '..', 'dist', 'server.js');

if (!existsSync(server)) {
  console.error(
    `error: ${server} does not exist.\n` +
      'The server is a build artefact — run `pnpm build` at the repo root first.',
  );
  process.exit(1);
}

const config = wsl
  ? { mcpServers: { 'wcag-bot': { command: 'wsl', args: ['node', server] } } }
  : { mcpServers: { 'wcag-bot': { command: 'node', args: [server] } } };

console.log(JSON.stringify(config, null, 2));
console.error(
  wsl
    ? '\n# ^ this shells out to `wsl node …` — for CURSOR RUNNING NATIVELY ON WINDOWS,\n' +
        '#   driving the bot inside your WSL checkout. Paste into Cursor\'s config on the\n' +
        '#   Windows side (Cursor Settings > MCP, or %USERPROFILE%\\.cursor\\mcp.json),\n' +
        '#   merging the `wcag-bot` key if an `mcpServers` object is already there.\n' +
        '#   Re-run this (from inside WSL) after moving the checkout — the path above is absolute.'
    : '\n# ^ paste into ~/.cursor/mcp.json (Cursor) or ~/.claude.json (Claude Code),\n' +
        '#   merging the `wcag-bot` key if an `mcpServers` object is already there.\n' +
        '#   Re-run this after moving the checkout — the path above is absolute.\n' +
        '#   Running inside WSL and driving from native-Windows Cursor instead? Use --wsl.',
);
