#!/usr/bin/env node
// Fails (non-zero exit) if:
//   1. A root-level *.md file exists other than README.md or CLAUDE.md.
//   2. Any docs/**/*.md file is not mentioned in docs/INDEX.md.
//
// This is the guardrail from the reorg plan §7: conventions only hold in this
// repo when a gate enforces them, so "the root stays clean" and "every doc is
// indexed" are checked here rather than trusted to hold on their own.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const ALLOWED_ROOT_MD = new Set(['README.md', 'CLAUDE.md']);
const EXCLUDED_DIRS = new Set(['node_modules', '.git', '.worktrees']);

function toPosix(p) {
  return p.split(sep).join('/');
}

function findRootMarkdownFiles() {
  return readdirSync(REPO_ROOT).filter(
    (name) => name.endsWith('.md') && statSync(join(REPO_ROOT, name)).isFile(),
  );
}

function findDocsMarkdownFiles() {
  const docsDir = join(REPO_ROOT, 'docs');
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (EXCLUDED_DIRS.has(name)) continue;
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (name.endsWith('.md')) out.push(toPosix(relative(REPO_ROOT, full)));
    }
  };
  walk(docsDir);
  return out;
}

function main() {
  const problems = [];

  const rootMd = findRootMarkdownFiles();
  const strayRootMd = rootMd.filter((f) => !ALLOWED_ROOT_MD.has(f));
  if (strayRootMd.length > 0) {
    problems.push(
      `${strayRootMd.length} stray root markdown file(s) (only README.md and CLAUDE.md belong at root):\n` +
        strayRootMd.map((f) => `  ${f}`).join('\n'),
    );
  }

  const indexPath = join(REPO_ROOT, 'docs', 'INDEX.md');
  const indexContent = readFileSync(indexPath, 'utf8');
  const docFiles = findDocsMarkdownFiles().filter((f) => f !== 'docs/INDEX.md');
  const missing = docFiles.filter((f) => !indexContent.includes(f));
  if (missing.length > 0) {
    problems.push(
      `${missing.length} doc(s) under docs/ missing from docs/INDEX.md:\n` +
        missing.map((f) => `  ${f}`).join('\n'),
    );
  }

  if (problems.length > 0) {
    console.log(problems.join('\n\n'));
    process.exit(1);
  }

  console.log(
    `repo shape OK — root has exactly ${rootMd.length} markdown file(s) (${rootMd.sort().join(', ')}), ` +
      `and all ${docFiles.length} docs/**/*.md files are indexed in docs/INDEX.md`,
  );
  process.exit(0);
}

main();
