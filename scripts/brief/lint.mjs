import {
  BOILERPLATE_EXEMPLARS,
  BOILERPLATE_JACCARD_THRESHOLD,
  similarityToBoilerplate,
} from './boilerplate.mjs';

/** @typedef {{ ok: true } | { ok: false, errors: string[] }} LintResult */

export const REQUIRED_SECTION_HEADINGS = [
  '## Situation',
  '## What to build',
  '## What NOT to do',
  '## The failure mode I am most worried about',
  '## Gates — all must pass',
  '## Standing rules',
  '## Deliverable',
];

const TITLE_PATTERN = /^#\s+\S.+—.+$/m;

/** Template placeholders: {{key}} or <identifier> (playbook style). */
const BRACE_PLACEHOLDER_PATTERN = /\{\{[^}]+\}\}/g;
const ANGLE_PLACEHOLDER_PATTERN = /<[a-z][a-z0-9_-]*>/gi;

/**
 * Normalize CRLF to LF for parsing.
 * @param {string} text
 * @returns {string}
 */
export function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Remove fenced and inline code so prose mentions of `<...>` do not false-positive.
 * @param {string} text
 * @returns {string}
 */
export function stripCodeForPlaceholderScan(text) {
  return text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '');
}

/**
 * @param {string} text
 * @returns {boolean}
 */
export function hasSurvivingPlaceholder(text) {
  const prose = stripCodeForPlaceholderScan(text);
  if (BRACE_PLACEHOLDER_PATTERN.test(prose)) return true;
  BRACE_PLACEHOLDER_PATTERN.lastIndex = 0;
  return ANGLE_PLACEHOLDER_PATTERN.test(prose);
}

/**
 * @param {string} markdown
 * @returns {Map<string, string>}
 */
export function parseSections(markdown) {
  const normalized = normalizeEol(markdown);
  const lines = normalized.split('\n');
  /** @type {Map<string, string>} */
  const sections = new Map();
  let currentHeading = null;
  /** @type {string[]} */
  let body = [];

  const flush = () => {
    if (currentHeading !== null) {
      sections.set(currentHeading, body.join('\n').trim());
    }
  };

  for (const line of lines) {
    if (line.startsWith('## ')) {
      flush();
      currentHeading = line.trimEnd();
      body = [];
      continue;
    }
    if (currentHeading !== null) {
      body.push(line);
    }
  }
  flush();
  return sections;
}

/**
 * @param {string} sectionBody
 * @param {'failureMode' | 'whatNotToDo'} kind
 * @returns {string | null}
 */
function checkBespokeSection(sectionBody, kind) {
  const label =
    kind === 'failureMode'
      ? '## The failure mode I am most worried about'
      : '## What NOT to do';

  if (!sectionBody || sectionBody.trim().length === 0) {
    return `${label} is missing or empty`;
  }

  if (hasSurvivingPlaceholder(sectionBody)) {
    return `${label} contains an unsubstituted placeholder`;
  }

  const { boilerplate, bestScore } = similarityToBoilerplate(
    sectionBody,
    BOILERPLATE_EXEMPLARS[kind],
    BOILERPLATE_JACCARD_THRESHOLD,
  );

  if (boilerplate) {
    return `${label} matches template boilerplate (Jaccard ${bestScore.toFixed(2)} ≥ ${BOILERPLATE_JACCARD_THRESHOLD})`;
  }

  return null;
}

/**
 * @param {string} markdown
 * @returns {LintResult}
 */
export function lintBrief(markdown) {
  /** @type {string[]} */
  const errors = [];
  const text = normalizeEol(markdown);

  if (!TITLE_PATTERN.test(text)) {
    errors.push('Title line must match "# <id> — <title>"');
  }

  if (hasSurvivingPlaceholder(text)) {
    errors.push('Unsubstituted placeholder token found (<...> or {{...}})');
  }

  const sections = parseSections(text);

  for (const heading of REQUIRED_SECTION_HEADINGS) {
    if (!sections.has(heading)) {
      errors.push(`Required section heading absent: ${heading}`);
    }
  }

  const whatNotToDoError = checkBespokeSection(sections.get('## What NOT to do') ?? '', 'whatNotToDo');
  if (whatNotToDoError) errors.push(whatNotToDoError);

  const failureModeError = checkBespokeSection(
    sections.get('## The failure mode I am most worried about') ?? '',
    'failureMode',
  );
  if (failureModeError) errors.push(failureModeError);

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true };
}

export { BOILERPLATE_JACCARD_THRESHOLD, BOILERPLATE_EXEMPLARS, similarityToBoilerplate };
