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
 * The fix is a global entry with an absolute path, and DEMO.md used to carry that
 * JSON with the path typed by hand — which is correct for exactly one machine and
 * one checkout location, and wrong the moment either changes. This derives it from
 * its own location instead, so it cannot go stale:
 *
 *     node packages/mcp-server/scripts/print-host-config.mjs
 *
 * Paste the output into `~/.cursor/mcp.json` (Cursor, global) or
 * `~/.claude.json` (Claude Code, global). If the file already has an
 * `mcpServers` object, merge the `wcag-bot` key into it rather than replacing it.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const server = resolve(here, '..', 'dist', 'server.js');

if (!existsSync(server)) {
  console.error(
    `error: ${server} does not exist.\n` +
      'The server is a build artefact — run `pnpm build` at the repo root first.',
  );
  process.exit(1);
}

const config = { mcpServers: { 'wcag-bot': { command: 'node', args: [server] } } };

console.log(JSON.stringify(config, null, 2));
console.error(
  '\n# ^ paste into ~/.cursor/mcp.json (Cursor) or ~/.claude.json (Claude Code),\n' +
    '#   merging the `wcag-bot` key if an `mcpServers` object is already there.\n' +
    '#   Re-run this after moving the checkout — the path above is absolute.',
);
