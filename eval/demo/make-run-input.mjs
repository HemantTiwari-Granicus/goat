#!/usr/bin/env node
/**
 * Resolve `run-input.example.json` into a REAL, working `RunTicketInput` for
 * the checkout this runs in, and print it to stdout.
 *
 * DMSMVR-4569 — the "+"-button ticket CLAUDE.md and `eval/phase5/run.mjs` both
 * use — mined from `eval/phase5/run.mjs`'s `TICKETS` construction: a
 * component-kind substrate, `act:97a4e1`, and the `name-card-icon-buttons`
 * codemod (it has a bounded transform, so this reaches PR-READY without a
 * model call).
 *
 * ## Why the example file has two placeholders, not real values
 *
 * `harnessUrl` and `fixHint.repoRoot` must be ABSOLUTE. A checked-in JSON file
 * cannot hold an absolute path that is correct on every machine, so
 * `run-input.example.json` ships clearly-marked prose in both fields — not a
 * plausible-looking fake path — and this script is the one place that fills
 * them in for real, via `pathToFileURL(...).href`, never a hand-built
 * `file://` string and never a `.pathname` round-trip. (This checkout's own
 * path contained a space ("Wcag bot", until 2026-08-15); `.pathname` percent-encodes it and
 * double-encodes on the way back — the exact bug this session already found
 * once in a different test. `pathToFileURL(...).href` is the only safe
 * direction.)
 *
 * ## Why this also stages a file, not just resolves two strings
 *
 * `harnessUrl` (what the baseline reads) and `fixHint.repoRoot` (what the
 * fixer actually patches) must be TWO DIFFERENT files. `wcag run` has no flag
 * to inject `deps.revertPatch` — `FixerDeps` (`packages/mcp-server/src/
 * runner-binding.ts`) carries only `fix` / `applyPatch` / `findTestReferences`
 * — so without two instances, step 10's vacuity guard would read
 * `VACUOUS-PASS` on what looks like a live single-instance substrate: the fix
 * would have overwritten the very baseline the guard re-checks. This is the
 * same reason `eval/phase5/fixer.mjs` stages a fresh repo copy per ticket.
 * This script stages one fresh copy under `eval/demo/.work/repo/` on every
 * run — fresh, so a second run starts from the pristine fixture rather than
 * whatever the first run's codemod already changed — and points `harnessUrl`
 * at the real, never-written fixture in `eval/phase2/fixtures/`.
 *
 * Usage — see README.md in this directory for the full copy-pasteable
 * command; this script alone:
 *
 *   node eval/demo/make-run-input.mjs > /tmp/run-input.json
 */
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const TEMPLATE_PATH = join(HERE, 'run-input.example.json');
const PRISTINE_FIXTURE = join(REPO_ROOT, 'eval', 'phase2', 'fixtures', 'tickets.html');

// Apex's own layout (containers/react/src/…), matching eval/phase5/run.mjs's
// SOURCE_REL exactly — the codemod's write-boundary scope (containers/**)
// and the fixture's own baked-in section ids assume this shape.
const SOURCE_REL = join('containers', 'react', 'src', 'fixtures', 'tickets.html');
const STAGED_ROOT = join(HERE, '.work', 'repo');
const STAGED_FILE = join(STAGED_ROOT, SOURCE_REL);

mkdirSync(dirname(STAGED_FILE), { recursive: true });
copyFileSync(PRISTINE_FIXTURE, STAGED_FILE);

const template = JSON.parse(readFileSync(TEMPLATE_PATH, 'utf8'));

const resolved = {
  ...template,
  substrate: {
    ...template.substrate,
    harnessUrl: pathToFileURL(PRISTINE_FIXTURE).href,
  },
  fixHint: {
    ...template.fixHint,
    repoRoot: STAGED_ROOT,
  },
};

process.stdout.write(`${JSON.stringify(resolved, null, 2)}\n`);

// The fixer path a caller needs next, computed the same safe way — printed to
// stderr so it never contaminates stdout's JSON. See README.md for the full
// command this assembles into.
const fixerPath = pathToFileURL(join(REPO_ROOT, 'packages', 'fix-agent', 'dist', 'loadable.js')).href;
process.stderr.write(
  `\nStaged a fresh copy of the fixture at:\n  ${STAGED_FILE}\n\n` +
    `Fixer module (the fix-agent fallback: codemod primary, cursor-agent secondary):\n  ${fixerPath}\n\n` +
    `Full command (see README.md for the same thing spelled out):\n` +
    `  node eval/demo/make-run-input.mjs > /tmp/run-input.json && \\\n` +
    `  node packages/cli/dist/cli.js run --input /tmp/run-input.json --fixer "${fixerPath}"\n`,
);
