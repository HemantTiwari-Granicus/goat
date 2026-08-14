#!/usr/bin/env node
/**
 * Emit a complete `RunTicketInput` from explicitly supplied fragments.
 *
 * No defaults, no inferred selectors, no guessed paths. Every required field
 * must be passed on the command line or this script refuses.
 *
 * Usage:
 *   node eval/e2e/make-run-input.mjs --ticket <file> --classification <file> \
 *     --selectors <json|file> --kind page|component [--url <url>] \
 *     [--harness-url <url>] [--component <name>] [--fixture <name>] \
 *     --intended-scope <selector|null> --repo-root <dir> --scope <file> \
 *     [--target-selector <selector>] [--codemod <name>] [--fix-files <a,b,c>] \
 *     [--fix-param k=v ...] [--out <file>]
 */
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  parseArgs,
  readJsonFile,
  readJsonOrFile,
  refuse,
  writeOutput,
} from './_lib.mjs';

function requireNonEmptyOptional(value, flagName) {
  if (value.trim() === '') {
    refuse(`refused: ${flagName} must not be empty when supplied`);
  }
}

function requireAbsoluteUrl(value, flagName) {
  if (value.startsWith('http://') || value.startsWith('https://')) {
    try {
      new URL(value);
    } catch {
      refuse(`refused: ${flagName} must be a valid absolute URL, not "${value}"`);
    }
    return;
  }
  if (value.startsWith('file:')) {
    if (!value.startsWith('file:///')) {
      refuse(
        `refused: ${flagName} must be an absolute file URL (file:///…), not "${value}"`,
      );
    }
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      refuse(`refused: ${flagName} must be a valid absolute file URL, not "${value}"`);
    }
    if (parsed.protocol !== 'file:') {
      refuse(`refused: ${flagName} must use the file: protocol, not "${value}"`);
    }
    let pathname;
    try {
      pathname = fileURLToPath(parsed);
    } catch {
      refuse(`refused: ${flagName} must be an absolute file URL, not "${value}"`);
    }
    if (!isAbsolute(pathname)) {
      refuse(
        `refused: ${flagName} must be an absolute file URL (file:///…), not "${value}"`,
      );
    }
    if (pathToFileURL(pathname).href !== parsed.href) {
      refuse(
        `refused: ${flagName} must be an absolute file URL that round-trips, not "${value}"`,
      );
    }
    return;
  }
  refuse(
    `refused: ${flagName} must be an absolute URL (http(s):// or file:///), not "${value}"`,
  );
}

const { flags, repeated } = parseArgs(process.argv.slice(2));

const missing = [];
if (!flags['ticket']) missing.push('--ticket <file>');
if (!flags['classification']) missing.push('--classification <file>');
if (!flags['selectors']) missing.push('--selectors <json|file>');
if (!flags['kind']) missing.push('--kind page|component');
if (!flags['intended-scope']) missing.push('--intended-scope <selector|null>');
if (!flags['repo-root']) missing.push('--repo-root <dir>');
if (!flags['scope']) missing.push('--scope <file>');
if (missing.length > 0) {
  refuse(`refused: missing required flag(s): ${missing.join(', ')}`);
}

const kind = flags['kind'];
if (kind !== 'page' && kind !== 'component') {
  refuse(`refused: --kind must be "page" or "component", not "${kind}"`);
}

if (kind === 'page' && !flags['url']) {
  refuse('refused: missing required --url <url> for substrate kind "page"');
}
if (kind === 'component') {
  if (!flags['harness-url']) {
    refuse('refused: missing required --harness-url <url> for substrate kind "component"');
  }
  if (!flags['component']) {
    refuse('refused: missing required --component <name> for substrate kind "component"');
  }
  if (!flags['fixture']) {
    refuse('refused: missing required --fixture <name> for substrate kind "component"');
  }
}

const ticketFragment = readJsonFile(flags['ticket'], '--ticket');
if (typeof ticketFragment !== 'object' || ticketFragment === null) {
  refuse('refused: --ticket file must contain a JSON object with a "ticket" field');
}
const ticket = ticketFragment.ticket;
if (typeof ticket !== 'object' || ticket === null) {
  refuse('refused: --ticket file must contain a "ticket" object (the jira-pull fragment shape)');
}
if (typeof ticket.key !== 'string' || ticket.key.trim() === '') {
  refuse('refused: ticket.key must be a non-empty string');
}
if (typeof ticket.url !== 'string' || ticket.url.trim() === '') {
  refuse('refused: ticket.url must be a non-empty string');
}
if (typeof ticket.title !== 'string') {
  refuse('refused: ticket.title must be a string');
}
if (typeof ticket.body !== 'string') {
  refuse('refused: ticket.body must be a string');
}

const classificationRaw = readJsonFile(flags['classification'], '--classification');
let classification;
if (
  typeof classificationRaw === 'object' &&
  classificationRaw !== null &&
  'prediction' in classificationRaw &&
  classificationRaw.prediction !== null &&
  typeof classificationRaw.prediction === 'object'
) {
  classification = classificationRaw.prediction;
} else if (
  typeof classificationRaw === 'object' &&
  classificationRaw !== null &&
  typeof classificationRaw.key === 'string'
) {
  classification = classificationRaw;
} else {
  refuse(
    'refused: --classification must be {key, params} or a classify envelope with a .prediction object',
  );
}
if (typeof classification.key !== 'string' || classification.key.trim() === '') {
  refuse('refused: classification.key must be a non-empty string');
}
if (!('params' in classification)) {
  refuse(
    'refused: classification.params must be present (use {} when a key takes none)',
  );
}
const params = classification.params;
if (typeof params !== 'object' || params === null || Array.isArray(params)) {
  refuse('refused: classification.params must be an object');
}
for (const [paramKey, paramValue] of Object.entries(params)) {
  if (typeof paramValue !== 'string') {
    refuse(
      `refused: classification.params.${paramKey} must be a string, not ${typeof paramValue}`,
    );
  }
}
const classificationOut = {
  key: classification.key,
  params,
};

const selectors = readJsonOrFile(flags['selectors'], '--selectors');
if (typeof selectors !== 'object' || selectors === null || Array.isArray(selectors)) {
  refuse('refused: --selectors must be a JSON object');
}
if (Object.keys(selectors).length === 0) {
  refuse(
    'refused: --selectors must not be empty — an empty object passes shape checks but resolves nothing',
  );
}

const scope = readJsonFile(flags['scope'], '--scope');
if (typeof scope !== 'object' || scope === null) {
  refuse('refused: --scope file must contain a JSON object');
}

const repoRootRaw = flags['repo-root'];
if (!isAbsolute(repoRootRaw)) {
  refuse(
    `refused: --repo-root must be an absolute path, not "${repoRootRaw}" — relative roots are ambiguous across callers`,
  );
}
const repoRoot = resolve(repoRootRaw);

const intendedRaw = flags['intended-scope'];
if (intendedRaw === '') {
  refuse('refused: --intended-scope must not be empty');
}
const intendedScope = intendedRaw === 'null' ? null : intendedRaw;

let substrate;
if (kind === 'page') {
  const pageUrl = flags['url'];
  requireAbsoluteUrl(pageUrl, '--url');
  substrate = { kind: 'page', url: pageUrl };
} else {
  const harnessUrl = flags['harness-url'];
  requireAbsoluteUrl(harnessUrl, '--harness-url');
  substrate = {
    kind: 'component',
    harnessUrl,
    component: flags['component'],
    fixture: flags['fixture'],
  };
}

const fixHint = { repoRoot };
if (flags['codemod'] !== undefined) {
  requireNonEmptyOptional(flags['codemod'], '--codemod');
  fixHint.codemod = flags['codemod'];
}
if (flags['fix-files'] !== undefined) {
  requireNonEmptyOptional(flags['fix-files'], '--fix-files');
  const files = flags['fix-files']
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (files.length === 0) {
    refuse('refused: --fix-files must name at least one path when supplied');
  }
  fixHint.files = files;
}
const fixParams = repeated['fix-param'];
if (fixParams?.length) {
  const params = {};
  for (const pair of fixParams) {
    const eq = pair.indexOf('=');
    if (eq <= 0) {
      refuse(`refused: --fix-param must be k=v, not "${pair}"`);
    }
    params[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  fixHint.params = params;
}

const input = {
  ticket,
  substrate,
  classification: classificationOut,
  selectors,
  intendedScope,
  scope,
  fixHint,
};

if (flags['target-selector'] !== undefined) {
  requireNonEmptyOptional(flags['target-selector'], '--target-selector');
  input.targetSelector = flags['target-selector'];
}

if (flags['out'] !== undefined) {
  requireNonEmptyOptional(flags['out'], '--out');
}

const text = `${JSON.stringify(input, null, 2)}\n`;
writeOutput(text, flags['out']);
