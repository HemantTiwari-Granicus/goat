/**
 * The 13 targets: 10 classification tickets (Phase 3 in-scope) and 3 model-fix
 * tickets (5192 / 5071 / 4584). Everything else held fixed.
 *
 * Classification condition is `prose`: that is the condition under which the
 * standing "100% precision / 0 wrong keys" number was reported (PHASE3.md).
 * Holding `prose` fixed is the measurement; it is not a tuning choice mid-run.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conditionText } from '../phase3/strip.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LABELS_PATH = join(HERE, '../phase3/labels.json');

/** Fixed for the whole study. Do not change between runs. */
export const CLASSIFY_CONDITION = 'prose';

export const CLASSIFY_TICKET_KEYS = [
  'DMSMVR-4569',
  'DMSMVR-4913',
  'DMSMVR-4209',
  'DMSMVR-4196',
  'DMSMVR-4195',
  'DMSMVR-5055',
  'DMSMVR-5110',
  'DMSMVR-5192',
  'DMSMVR-5071',
  'DMSMVR-4584',
];

/** The three tickets the codemods refuse; the model-fix path is what is resampled. */
export const MODEL_FIX_TICKET_KEYS = ['DMSMVR-5192', 'DMSMVR-5071', 'DMSMVR-4584'];

/**
 * Same ticket defs as `eval/fix-agent/phase5-fallback.mjs`, filtered to the
 * three model-fix targets. Kept here so the fix arm does not re-import that
 * script's side-effecting top level.
 */
export const MODEL_FIX_TICKETS = [
  {
    key: 'DMSMVR-5192',
    sc: '2.4.3',
    title: 'ArrowDown on last nav item escapes the nav',
    body: [
      'Arrow Down on the last main nav item (Menu Display) moves focus to the page main content',
      'instead of staying on Menu Display.',
      '',
      'Actual Result: focus escapes the main nav.',
      'Expected Result: focus stays on the last nav item. No movement outside the main nav.',
    ].join('\n'),
    compileKey: 'pattern:composite-arrow-boundary',
    selectors: { composite: '#t5192-nav' },
    targetSelector: '#t5192-nav',
    intendedScope: '#t5192',
    fixHint: { codemod: 'apply-roving-tabindex', params: { composite: 't5192-nav' } },
  },
  {
    key: 'DMSMVR-5071',
    sc: '2.1.1',
    title: 'Mouse click on result closes overlay first',
    body: 'Clicking a search result does nothing: mousedown tears the overlay down before the click lands.',
    compileKey: 'pattern:pointer-activation-reaches-target',
    selectors: { item: '#t5071-result' },
    targetSelector: '#t5071-result',
    intendedScope: '#t5071',
  },
  {
    key: 'DMSMVR-4584',
    sc: '2.4.3',
    title: 'Native browser dialog cannot be focus-managed',
    body: 'The confirmation dialog does not take focus and cannot be dismissed with Escape.',
    compileKey: 'pattern:dialog-focus-management',
    selectors: { within: '#t4584-dialog', dialog: '#t4584-dialog', invoker: '#t4584-open' },
    targetSelector: '#t4584',
    intendedScope: '#t4584',
    setup: [{ do: 'click', selector: '#t4584-open' }],
  },
];

export function loadLabels() {
  return JSON.parse(readFileSync(LABELS_PATH, 'utf8'));
}

/** Ground-truth compile key for a classification ticket. */
export function expectedClassifyKey(ticketKey, labels = loadLabels()) {
  const t = labels.tickets[ticketKey];
  if (!t || !t.inScope) {
    throw new Error(`${ticketKey} is not an in-scope Phase 3 classification ticket`);
  }
  return t.key;
}

/**
 * Ticket text exactly as the Phase 3 inference runner builds it: summary then
 * description, joined by a blank line, under the frozen condition.
 */
export function classifyTicketText(ticketKey, condition = CLASSIFY_CONDITION) {
  const t = conditionText(ticketKey, condition);
  return [t.summary, t.description].filter(Boolean).join('\n\n');
}
