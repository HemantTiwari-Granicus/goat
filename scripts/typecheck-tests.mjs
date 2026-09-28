#!/usr/bin/env node
/**
 * Strict TypeScript checking for workspace tests.
 *
 * Package tsconfigs intentionally compile production source; this separate
 * entry point makes test coverage explicit. JavaScript eval/test harnesses are
 * discovered and reported as excluded policy, so this command never implies
 * that they received TypeScript diagnostics.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const tsFiles = [];
const jsFiles = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '.turbo') continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path);
    else if (/(^|[/\\])test([/\\]).*\.tsx?$/.test(relative(root, path))) tsFiles.push(path);
    else if (/(^|[/\\])test([/\\]).*\.(?:jsx?|mjs|cjs)$/.test(relative(root, path))) jsFiles.push(path);
  }
}

walk(join(root, 'packages'));
walk(join(root, 'eval'));
tsFiles.sort();
jsFiles.sort();
if (tsFiles.length === 0) {
  process.stderr.write('typecheck-tests: no TypeScript test files found\n');
  process.exit(2);
}

const compilerArgs = [
  'exec', 'tsc', '--noEmit',
  '--target', 'ES2022', '--lib', 'ES2023,DOM,DOM.Iterable', '--module', 'NodeNext', '--moduleResolution', 'NodeNext',
  '--strict', '--noUncheckedIndexedAccess', '--exactOptionalPropertyTypes', '--noImplicitOverride',
  '--noFallthroughCasesInSwitch', '--isolatedModules', '--skipLibCheck', '--resolveJsonModule',
  '--forceConsistentCasingInFileNames', '--types', 'node,vitest',
  ...tsFiles,
];
process.stdout.write(`TypeScript test files checked: ${tsFiles.length}\n`);
process.stdout.write('JavaScript test/eval files excluded by policy: ' + `${jsFiles.length}\n`);
if (jsFiles.length) process.stdout.write(jsFiles.map((path) => `  ${relative(root, path)}`).join('\n') + '\n');

const result = spawnSync('pnpm', compilerArgs, { cwd: root, stdio: 'inherit' });
process.exit(result.status ?? 1);
