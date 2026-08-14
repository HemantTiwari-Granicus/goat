/**
 * Shared helpers for eval/e2e generators. No defaults, no guessing.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Normalize CRLF before JSON.parse — cross-platform fixture safety. */
export function normalizeEol(text) {
  return text.replace(/\r\n|\r/g, '\n');
}

export function parseArgs(argv) {
  const flags = {};
  const repeated = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq > 0) {
      const name = arg.slice(2, eq);
      const value = arg.slice(eq + 1);
      if (name === 'fix-param') {
        if (!repeated['fix-param']) repeated['fix-param'] = [];
        repeated['fix-param'].push(value);
      } else {
        flags[name] = value;
      }
      continue;
    }
    const name = arg.slice(2);
    if (name === 'fix-param') {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        if (!repeated['fix-param']) repeated['fix-param'] = [];
        repeated['fix-param'].push(next);
        i++;
      }
      continue;
    }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[name] = next;
      i++;
    } else {
      flags[name] = 'true';
    }
  }
  return { flags, repeated };
}

export function readJsonFile(path, label = path) {
  const abs = resolve(path);
  if (!existsSync(abs)) {
    refuse(`refused: ${label} does not exist: ${abs}`);
  }
  const raw = normalizeEol(readFileSync(abs, 'utf8'));
  try {
    return JSON.parse(raw);
  } catch (err) {
    refuse(
      `refused: ${label} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * `--selectors` may be inline JSON or a path to a JSON file.
 * A path wins when the string names an existing file.
 */
export function readJsonOrFile(value, label = '--selectors') {
  if (value === undefined || value === '') {
    refuse(`refused: missing required ${label}`);
  }
  const trimmed = value.trim();
  if (existsSync(resolve(trimmed))) {
    return readJsonFile(trimmed, label);
  }
  try {
    return JSON.parse(normalizeEol(trimmed));
  } catch (err) {
    refuse(
      `refused: ${label} is neither a readable file nor valid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export function refuse(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

export function writeOutput(text, outPath) {
  if (outPath) {
    writeFileSync(resolve(outPath), text, 'utf8');
  } else {
    process.stdout.write(text);
  }
}
