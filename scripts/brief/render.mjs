import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = join(__dirname, 'template.md');

/**
 * @typedef {object} BriefInput
 * @property {string} id
 * @property {string} title
 * @property {string} situation
 * @property {string | string[]} whatToBuild
 * @property {string | string[]} whatNotToDo
 * @property {string} failureMode
 * @property {string | string[]} gates
 * @property {string} deliverable
 */

/**
 * @param {string | string[]} items
 * @returns {string}
 */
function formatList(items) {
  const list = Array.isArray(items) ? items : items.split('\n').filter((l) => l.trim());
  return list
    .map((item, index) => {
      const trimmed = item.trim();
      if (/^\d+\.\s/.test(trimmed)) return trimmed;
      return `${index + 1}. ${trimmed}`;
    })
    .join('\n');
}

/**
 * @param {string} template
 * @param {Record<string, string>} values
 * @returns {string}
 */
function applyPlaceholders(template, values) {
  let out = template;
  for (const [key, value] of Object.entries(values)) {
    out = out.replaceAll(`{{${key}}}`, value);
  }
  return out;
}

/**
 * @param {BriefInput} input
 * @param {{ template?: string }} [options]
 * @returns {string}
 */
export function renderBrief(input, options = {}) {
  const template = options.template ?? readFileSync(TEMPLATE_PATH, 'utf8');

  const values = {
    id: input.id,
    title: input.title,
    situation: input.situation.trim(),
    whatToBuild: formatList(input.whatToBuild),
    whatNotToDo: formatList(input.whatNotToDo),
    failureMode: input.failureMode.trim(),
    gates: formatList(input.gates),
    deliverable: input.deliverable.trim(),
  };

  return applyPlaceholders(template, values);
}
