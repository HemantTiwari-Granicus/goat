/**
 * Brief lint.
 *
 * Three independent channels guard the two mandatory-bespoke fields that
 * TICKET-CALIBRATION §9 lever 4 requires to stay bespoke:
 *
 *  1. echo      — token-set Jaccard against the playbook's own guidance text,
 *                 whole-section and in a sliding window so padding cannot
 *                 dilute a verbatim echo (boilerplate.mjs);
 *  2. grounding — does the section name concrete things from *this* ticket, at
 *                 a rate proportional to its length (grounding.mjs);
 *  3. placeholder — did an unsubstituted template slot survive rendering
 *                 (placeholders.mjs).
 *
 * The echo channel alone was measured to be insufficient: 14 of 14 plausible
 * lazy lines passed it, most scoring below the real briefs' own ceiling,
 * because a lazy driver's realistic output is fluent generic filler that echoes
 * nothing. The grounding channel exists for exactly that input.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BOILERPLATE_EXEMPLARS,
  BOILERPLATE_JACCARD_THRESHOLD,
  similarityToBoilerplate,
} from './boilerplate.mjs';
import {
  BESPOKE_MIN_WORDS,
  buildGenericVocabulary,
  contentWords,
  extractAnchors,
  measureGrounding,
  namesAFile,
  wordCount,
} from './grounding.mjs';
import { findPlaceholders, hasSurvivingPlaceholder } from './placeholders.mjs';

/** @typedef {{ ok: true } | { ok: false, errors: string[] }} LintResult */

/**
 * Required sections, keyed by their canonical (case/punctuation-insensitive)
 * heading. `label` is only for error messages.
 */
export const REQUIRED_SECTIONS = [
  { key: 'situation', label: '## Situation', minWords: 5 },
  { key: 'what to build', label: '## What to build', minWords: 5 },
  { key: 'what not to do', label: '## What NOT to do', minWords: 1 },
  {
    key: 'the failure mode i am most worried about',
    label: '## The failure mode I am most worried about',
    minWords: 1,
  },
  { key: 'gates', label: '## Gates — all must pass', minWords: 1 },
  { key: 'standing rules', label: '## Standing rules', minWords: 1 },
  { key: 'deliverable', label: '## Deliverable', minWords: 1 },
];

/** Kept for callers that want the canonical spelling of each heading. */
export const REQUIRED_SECTION_HEADINGS = REQUIRED_SECTIONS.map((s) => s.label);

const scriptDir = dirname(fileURLToPath(import.meta.url));

/**
 * @param {string} text
 * @returns {string}
 */
export function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Canonical form of a heading: case-, spacing- and qualifier-insensitive, so
 * `## situation`, `##  SITUATION`, `## Gates`, `## Gates - all must pass` and
 * `## Gates: all must pass` all name the same section. The trailing qualifier
 * is dropped, never the head, so `## What NOT to skip` stays a different
 * section from `## What NOT to do`.
 * @param {string} heading
 * @returns {string}
 */
export function sectionKey(heading) {
  const stripped = heading
    .replace(/^\s*#+\s*/, '')
    .replace(/[*_`]/g, '')
    .trim();
  const head = stripped.split(/\s+[—–‒-]+\s+|\s*:\s+/)[0];
  return head
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.:;,]+$/, '');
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
  let currentKey = null;
  /** @type {string[]} */
  let body = [];
  let inFence = false;

  const flush = () => {
    if (currentKey !== null) sections.set(currentKey, body.join('\n').trim());
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence && /^\s*##\s+\S/.test(line)) {
      flush();
      currentKey = sectionKey(line);
      body = [];
      continue;
    }
    if (currentKey !== null) body.push(line);
  }
  flush();
  return sections;
}

/**
 * Text the format supplies for free: the template's fixed blocks and the
 * playbook guidance. Words and paths from here are not ticket knowledge.
 * @returns {string[]}
 */
function templateGenericTexts() {
  /** @type {string[]} */
  const texts = [];
  try {
    texts.push(readFileSync(join(scriptDir, 'template.md'), 'utf8').replace(/\{\{[^}]*\}\}/g, ' '));
  } catch {
    // template is optional at lint time
  }
  for (const list of Object.values(BOILERPLATE_EXEMPLARS)) texts.push(list.join('\n'));
  return texts;
}

const GENERIC_VOCABULARY = buildGenericVocabulary(templateGenericTexts());

/**
 * @param {Map<string, string>} sections
 * @returns {import('./grounding.mjs').GroundingContext}
 */
export function buildContext(sections) {
  const ticketText = [sections.get('situation') ?? '', sections.get('what to build') ?? ''].join(
    '\n\n',
  );
  const standingRules = sections.get('standing rules') ?? '';

  const genericWords = new Set(GENERIC_VOCABULARY.words);
  const genericAnchors = new Set(GENERIC_VOCABULARY.anchors);
  for (const word of contentWords(standingRules)) genericWords.add(word);
  for (const anchor of extractAnchors(standingRules)) genericAnchors.add(anchor);

  return {
    ticketWords: contentWords(ticketText),
    ticketAnchors: extractAnchors(ticketText),
    genericWords,
    genericAnchors,
  };
}

/**
 * @param {string} sectionBody
 * @param {'failureMode' | 'whatNotToDo'} kind
 * @param {import('./grounding.mjs').GroundingContext} context
 * @returns {string[]}
 */
export function checkBespokeSection(sectionBody, kind, context) {
  const label =
    kind === 'failureMode'
      ? '## The failure mode I am most worried about'
      : '## What NOT to do';
  /** @type {string[]} */
  const errors = [];

  if (!sectionBody || sectionBody.trim().length === 0) {
    return [`${label} is missing or empty`];
  }

  const placeholders = findPlaceholders(sectionBody);
  if (placeholders.length > 0) {
    errors.push(`${label} contains an unsubstituted placeholder: ${placeholders[0].text}`);
  }

  const { boilerplate, bestScore, mode } = similarityToBoilerplate(
    sectionBody,
    BOILERPLATE_EXEMPLARS[kind],
    BOILERPLATE_JACCARD_THRESHOLD,
  );
  if (boilerplate) {
    errors.push(
      `${label} matches template boilerplate (Jaccard ${bestScore.toFixed(2)} ≥ ${BOILERPLATE_JACCARD_THRESHOLD}, ${mode === 'window' ? 'inside padding' : 'whole section'})`,
    );
  }

  const grounding = measureGrounding(sectionBody, context);
  const minWords = BESPOKE_MIN_WORDS[kind];
  if (grounding.words < minWords) {
    errors.push(
      `${label} is ${grounding.words} words; this field must be at least ${minWords}. It is the highest-leverage line in the brief — name the specific mechanism, not a generic risk.`,
    );
  } else if (!grounding.ok) {
    errors.push(
      `${label} is not grounded in this ticket: ${grounding.grounded} concrete reference(s) over ${grounding.words} words, needs ${grounding.required}. Name files, symbols, commands or numbers from this ticket.`,
    );
  }

  if (kind === 'whatNotToDo' && !namesAFile(sectionBody)) {
    errors.push(
      `${label} names no file, path or code reference — the playbook's rule for this field is "include the files another job owns right now — name them"`,
    );
  }

  return errors;
}

/**
 * @param {string} markdown
 * @returns {LintResult}
 */
export function lintBrief(markdown) {
  /** @type {string[]} */
  const errors = [];
  const text = normalizeEol(markdown);

  if (!/^#\s+\S.*\S\s*(?:[—–‒-]|:)\s*\S.*$/m.test(text)) {
    errors.push('Title line must match "# <id> — <title>"');
  }

  const documentPlaceholders = findPlaceholders(text);
  if (documentPlaceholders.length > 0) {
    errors.push(
      `Unsubstituted placeholder token found: ${documentPlaceholders[0].text} (${documentPlaceholders[0].kind})`,
    );
  }

  const sections = parseSections(text);

  for (const { key, label, minWords } of REQUIRED_SECTIONS) {
    if (!sections.has(key)) {
      errors.push(`Required section heading absent: ${label}`);
      continue;
    }
    const body = sections.get(key) ?? '';
    if (!/[\p{L}\p{N}]/u.test(body)) {
      errors.push(`${label} has no content`);
      continue;
    }
    const words = wordCount(body);
    if (words < minWords) {
      errors.push(`${label} has only ${words} word(s) of content, needs at least ${minWords}`);
    }
  }

  const context = buildContext(sections);
  errors.push(...checkBespokeSection(sections.get('what not to do') ?? '', 'whatNotToDo', context));
  errors.push(
    ...checkBespokeSection(
      sections.get('the failure mode i am most worried about') ?? '',
      'failureMode',
      context,
    ),
  );

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true };
}

export {
  BOILERPLATE_JACCARD_THRESHOLD,
  BOILERPLATE_EXEMPLARS,
  similarityToBoilerplate,
  hasSurvivingPlaceholder,
};
