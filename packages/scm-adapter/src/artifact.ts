/**
 * The default output: one local, deterministic markdown file. No network, no
 * push, no `git` at all — this is the path every run takes unless a caller
 * opts into `publishDraft`. DECISIONS (this session): publishing to a real
 * remote is a decision nobody has made for this repo, so writing everything
 * locally and pushing nothing is the default, not an afterthought.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve as resolvePath } from 'node:path';
import type { ArtifactMeta, PreparedPullRequest, WriteArtifactResult } from './types.js';

/**
 * Write `prepared` to `outPath` as a front-matter-ish markdown file. A writer
 * that reports success says what it wrote (CLAUDE.md's own rule, applied to
 * this package's own output): the returned path is always the resolved
 * absolute path actually written, and `bytesWritten` is measured from the
 * bytes handed to `writeFile`, not assumed from the string's `.length`.
 */
export async function writePrArtifact(
  prepared: PreparedPullRequest,
  outPath: string,
  meta: ArtifactMeta,
): Promise<WriteArtifactResult> {
  const absPath = resolvePath(outPath);
  const content = renderArtifact(prepared, meta);
  await mkdir(dirname(absPath), { recursive: true });
  await writeFile(absPath, content, 'utf8');
  return { path: absPath, bytesWritten: Buffer.byteLength(content, 'utf8') };
}

/** Pure — same `(prepared, meta)` renders the same bytes every time. */
export function renderArtifact(prepared: PreparedPullRequest, meta: ArtifactMeta): string {
  const front = [
    '---',
    'mode: "local"',
    `title: ${JSON.stringify(prepared.title)}`,
    `branch: ${JSON.stringify(prepared.branchName)}`,
    `ticket: ${JSON.stringify(meta.ticket.key)}`,
    `rule: ${JSON.stringify(meta.compileKey)}`,
    `specId: ${JSON.stringify(meta.specId)}`,
    `provenance: ${JSON.stringify(meta.provenance)}`,
    '---',
    '',
  ].join('\n');
  const commitSection = `\n\n## Commit message\n\n${fencedBlock(prepared.commitMessage)}\n`;
  return `${front}\n${prepared.body}${commitSection}`;
}

/** A fenced code block whose fence is always longer than any backtick run already inside `text`. */
function fencedBlock(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const longest = runs.reduce((max, r) => Math.max(max, r.length), 0);
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}\n${text}\n${fence}`;
}
