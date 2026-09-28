/**
 * Production packages communicate through declared workspace packages. The one
 * temporary Mosaic adapter is named here until acceptance runtime extraction
 * removes it; adding another eval import requires an explicit boundary review.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const reviewedEvalImports = [
  { file: 'packages/cli/src/drive.ts:', source: '../../../eval/mosaic/lib.mjs' },
  // This fixture proves public CLI/driver/Mosaic acceptance parity. It is test
  // code only; no production package may use this eval implementation path.
  { file: 'packages/cli/test/acceptance-parity.test.ts:', source: '../../../eval/mosaic/lib.mjs' },
];

const sourceLine = /^(.+?):\d+:(.*)$/;
const evalImport = /(?:\bfrom\s+|\bimport\s*\(\s*)['"]([^'"]*eval\/[^'"]*)['"]/g;

const reviewedLine = (line) => {
  const match = line.match(sourceLine);
  if (!match) return false;
  const [, file, code] = match;
  const specifiers = [...code.matchAll(evalImport)].map(([, specifier]) => specifier);
  return specifiers.length > 0 && reviewedEvalImports.some((reviewed) => reviewed.file === `${file}:` && specifiers.every(specifier => specifier === reviewed.source));
};

export const packageBoundaryOffenders = (output) => (output ? output.split('\n') : []).filter(line => !reviewedLine(line));

if (process.argv.includes('--self-test')) {
  assert.deepEqual(packageBoundaryOffenders("packages/cli/test/acceptance-parity.test.ts:194:  const { runAcceptance } = await import('../../../eval/mosaic/lib.mjs')"), []);
  const production = "packages/cli/src/unreviewed.ts:7: const value = await import('../../../eval/mosaic/lib.mjs')";
  assert.deepEqual(packageBoundaryOffenders(production), [production]);
  const unreviewedTest = "packages/cli/test/unreviewed.ts:7: const value = await import('../../../eval/mosaic/lib.mjs')";
  assert.deepEqual(packageBoundaryOffenders(unreviewedTest), [unreviewedTest]);
  const commentSpoof = "packages/cli/src/unreviewed.ts:7: // packages/cli/test/acceptance-parity.test.ts:194 import('../../../eval/mosaic/lib.mjs'); const value = await import ( '../../../eval/other.mjs' )";
  assert.deepEqual(packageBoundaryOffenders(commentSpoof), [commentSpoof]);
  const mixedAllowlisted = "packages/cli/test/acceptance-parity.test.ts:194: const first = import('../../../eval/mosaic/lib.mjs'); const second = import ( '../../../eval/other.mjs' )";
  assert.deepEqual(packageBoundaryOffenders(mixedAllowlisted), [mixedAllowlisted]);
  process.stdout.write('package-boundary negative controls passed\n');
  process.exit(0);
}

const search = spawnSync('rg', ['-n', "from\\s+['\"](?:.*?/)?eval/|import\\s*[(]\\s*['\"](?:.*?/)?eval/", 'packages', '-g', '*.{ts,tsx,js,mjs}'], { encoding: 'utf8' });
if (search.error) throw new Error('package-boundary: could not run ripgrep (rg)', { cause: search.error });
if (![0, 1].includes(search.status)) throw new Error(search.stderr || 'rg failed');
const output = search.stdout.trim();
const offenders = packageBoundaryOffenders(output);
if (offenders.length) {
  process.stderr.write(`package-boundary: production package imports eval implementation:\n${offenders.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write('package-boundary: workspace package boundary holds\n');
