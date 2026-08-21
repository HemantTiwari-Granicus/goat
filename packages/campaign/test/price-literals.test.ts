import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(TEST_DIR, '..', '..', '..');
const SOURCE_DIR = join(REPO_ROOT, 'packages', 'campaign', 'src');
const PRICE_SCHEDULE_FILE = join(SOURCE_DIR, 'price-schedule.ts');
const SCRIPT_FILE = join(REPO_ROOT, 'scripts', 'campaign-tier-selection.mjs');

const PRICE_LITERALS = ['0.1', '1.0', '2.0', '3.0', '5.0', '15.0', '25.0'];
const PRICE_LITERAL_PATTERN = new RegExp(
  `\\b(?:${PRICE_LITERALS.map((value) => value.replace('.', '\\.')).join('|')})\\b`,
  'g',
);

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      files.push(...collectSourceFiles(full));
      continue;
    }
    if (full.endsWith('.ts')) files.push(full);
  }
  return files;
}

describe('price schedule literals', () => {
  it('keeps all rate literals in price-schedule.ts only', () => {
    const filesToScan = collectSourceFiles(SOURCE_DIR).filter((file) => file !== PRICE_SCHEDULE_FILE);
    if (existsSync(SCRIPT_FILE)) filesToScan.push(SCRIPT_FILE);

    const offenders: string[] = [];
    for (const file of filesToScan) {
      const content = readFileSync(file, 'utf8');
      if (PRICE_LITERAL_PATTERN.test(content)) offenders.push(file);
      PRICE_LITERAL_PATTERN.lastIndex = 0;
    }

    expect(offenders).toEqual([]);
  });
});
