#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { lintBrief } from './brief/lint.mjs';

/**
 * @param {string[]} argv
 * @returns {number}
 */
export function main(argv = process.argv.slice(2)) {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    process.stderr.write('Usage: node scripts/check-brief.mjs <brief.md> [...]\n');
    return argv.length === 0 ? 1 : 0;
  }

  let exitCode = 0;

  for (const filePath of argv) {
    const content = readFileSync(filePath, 'utf8');
    const result = lintBrief(content);
    if (result.ok) {
      process.stdout.write(`${filePath}: ok\n`);
      continue;
    }
    exitCode = 1;
    process.stderr.write(`${filePath}: FAIL\n`);
    for (const error of result.errors) {
      process.stderr.write(`  - ${error}\n`);
    }
  }

  return exitCode;
}

const invoked = process.argv[1]
  ? import.meta.url === pathToFileURL(process.argv[1]).href
  : false;
if (invoked) {
  process.exit(main());
}
