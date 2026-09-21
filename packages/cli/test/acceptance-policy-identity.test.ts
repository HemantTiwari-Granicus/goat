import { describe, expect, it } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import {
  ACCEPTANCE_POLICY_FILES,
  ACCEPTANCE_POLICY_TREE_ROOTS,
  readAcceptanceHarnessIdentity,
} from '@wcag-bot/assertion-spec';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

async function clonePolicyInputs(destination: string): Promise<void> {
  const paths = [...new Set([...ACCEPTANCE_POLICY_FILES, ...ACCEPTANCE_POLICY_TREE_ROOTS])];
  for (const path of paths) {
    const source = join(repository, path);
    const target = join(destination, path);
    await mkdir(dirname(target), { recursive: true });
    await cp(source, target, { recursive: true });
  }
}

describe('acceptance policy identity', () => {
  it('covers each acceptance front end, source and emitted runtime, and tree additions/deletions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'acceptance-policy-identity-'));
    try {
      await clonePolicyInputs(directory);
      const original = readAcceptanceHarnessIdentity(directory);
      for (const path of [
        'eval/mosaic/lib.mjs',
        'packages/cli/src/drive.ts',
        'packages/driver/src/driver.ts',
        'packages/driver/dist/driver.js',
        'packages/mcp-server/src/operations.ts',
        'packages/assertion-spec/src/coverage.ts',
      ]) {
        const target = join(directory, path);
        await writeFile(target, `${await readFile(target, 'utf8')}\npolicy identity mutation`);
        expect(readAcceptanceHarnessIdentity(directory), path).not.toBe(original);
        await cp(join(repository, path), target);
      }

      const added = join(directory, 'packages/mcp-server/src/added-policy-module.ts');
      await writeFile(added, 'export const policyAddition = true;');
      expect(readAcceptanceHarnessIdentity(directory)).not.toBe(original);
      await unlink(added);
      expect(readAcceptanceHarnessIdentity(directory)).toBe(original);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('fails closed when a required acceptance input is missing', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'acceptance-policy-identity-'));
    try {
      await clonePolicyInputs(directory);
      await unlink(join(directory, 'packages/driver/package.json'));
      expect(() => readAcceptanceHarnessIdentity(directory)).toThrow(/missing file/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
