import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { renderArtifact, writePrArtifact } from '../src/artifact.js';
import { preparePullRequest } from '../src/render.js';
import { makePrReady } from './fixtures.js';

const TICKET = { key: 'DMSMVR-4569', title: 'Notes "+" button has no label' };
const META = { ticket: TICKET, compileKey: 'act:97a4e1', specId: 'a1b2c3', provenance: 'not recorded (treated as model-authored)' };

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'wcag-scm-artifact-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

const prepared = preparePullRequest(makePrReady(), { ticket: TICKET });

describe('renderArtifact — pure', () => {
  it('is deterministic across two calls', () => {
    expect(renderArtifact(prepared, META)).toBe(renderArtifact(prepared, META));
  });

  it('front-matter carries title/branch/ticket/rule/specId/provenance as quoted scalars', () => {
    const text = renderArtifact(prepared, META);
    const front = text.slice(0, text.indexOf('\n---', 4) + 4);
    expect(front).toContain(`title: ${JSON.stringify(prepared.title)}`);
    expect(front).toContain(`branch: ${JSON.stringify(prepared.branchName)}`);
    expect(front).toContain(`ticket: ${JSON.stringify('DMSMVR-4569')}`);
    expect(front).toContain(`rule: ${JSON.stringify('act:97a4e1')}`);
    expect(front).toContain(`specId: ${JSON.stringify('a1b2c3')}`);
    expect(front).toContain(`provenance: ${JSON.stringify(META.provenance)}`);
    expect(front.startsWith('---\n')).toBe(true);
  });

  it('includes the full rendered body', () => {
    const text = renderArtifact(prepared, META);
    expect(text).toContain(prepared.body.trim());
  });

  it('includes the commit message in its own fenced section', () => {
    const text = renderArtifact(prepared, META);
    expect(text).toContain('## Commit message');
    expect(text).toContain(prepared.commitMessage);
  });

  it('widens the fence when the commit message itself contains a backtick run', () => {
    const hostile = { ...prepared, commitMessage: 'fix(a11y): x\n\nsee ```danger``` in code' };
    const text = renderArtifact(hostile, META);
    // The fence must be longer than the longest backtick run already inside the content
    // (3 backticks here), or the content would prematurely close the block.
    expect(text).toMatch(/`{4,}\nfix\(a11y\): x/);
  });
});

describe('writePrArtifact — the writer reports what it wrote', () => {
  it('writes the file at the resolved path and reports matching byte length', async () => {
    const dir = tmp();
    const outPath = join(dir, 'pr.md');
    const result = await writePrArtifact(prepared, outPath, META);
    expect(result.path).toBe(outPath);
    expect(existsSync(outPath)).toBe(true);
    const onDisk = readFileSync(outPath, 'utf8');
    expect(Buffer.byteLength(onDisk, 'utf8')).toBe(result.bytesWritten);
    expect(onDisk).toBe(renderArtifact(prepared, META));
  });

  it('creates parent directories that do not exist yet', async () => {
    const dir = tmp();
    const outPath = join(dir, 'nested', 'deeper', 'pr.md');
    const result = await writePrArtifact(prepared, outPath, META);
    expect(existsSync(outPath)).toBe(true);
    expect(result.bytesWritten).toBeGreaterThan(0);
  });

  it('two writes of the same input produce byte-identical files', async () => {
    const dir = tmp();
    const outA = join(dir, 'a.md');
    const outB = join(dir, 'b.md');
    await writePrArtifact(prepared, outA, META);
    await writePrArtifact(preparePullRequest(makePrReady(), { ticket: TICKET }), outB, META);
    expect(readFileSync(outA, 'utf8')).toBe(readFileSync(outB, 'utf8'));
  });
});
