#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const cliPath = fileURLToPath(new URL('../packages/campaign/dist/cli.js', import.meta.url));

if (!existsSync(cliPath)) {
  process.stderr.write('campaign-tier-selection: missing packages/campaign/dist/cli.js. Run pnpm build first.\n');
  process.exit(1);
}

const { main } = await import(pathToFileURL(cliPath).href);
const code = await main(process.argv.slice(2));
process.exit(code);
