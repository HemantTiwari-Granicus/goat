#!/usr/bin/env node
/**
 * Emit the `wcag-prepare-pr --outcome` envelope from run output + ticket fragment.
 *
 * No defaults on ticket identity or base ref. Missing inputs refuse.
 *
 * Usage:
 *   node eval/e2e/make-pr-envelope.mjs --result <file> --ticket <file> \
 *     [--wcag-sc <id>] [--base-ref <ref>] [--out <file>]
 */
import {
  parseArgs,
  readJsonFile,
  refuse,
  writeOutput,
} from './_lib.mjs';

const { flags } = parseArgs(process.argv.slice(2));

const missing = [];
if (!flags['result']) missing.push('--result <file>');
if (!flags['ticket']) missing.push('--ticket <file>');
if (missing.length > 0) {
  refuse(`refused: missing required flag(s): ${missing.join(', ')}`);
}

const result = readJsonFile(flags['result'], '--result');
if (typeof result !== 'object' || result === null) {
  refuse('refused: --result file must contain a JSON object');
}
const outcome = result.outcome;
if (
  typeof outcome !== 'object' ||
  outcome === null ||
  typeof outcome.kind !== 'string'
) {
  refuse(
    'refused: --result must carry an "outcome" object with a string "kind" (the wcag run --json shape)',
  );
}

const ticketFragment = readJsonFile(flags['ticket'], '--ticket');
if (typeof ticketFragment !== 'object' || ticketFragment === null) {
  refuse('refused: --ticket file must contain a JSON object with a "ticket" field');
}
const ticketRaw = ticketFragment.ticket;
if (typeof ticketRaw !== 'object' || ticketRaw === null) {
  refuse('refused: --ticket file must contain a "ticket" object (the jira-pull fragment shape)');
}
if (typeof ticketRaw.key !== 'string' || ticketRaw.key.trim() === '') {
  refuse('refused: ticket.key must be a non-empty string');
}

const ticket = { key: ticketRaw.key };
if (typeof ticketRaw.title === 'string') ticket.title = ticketRaw.title;
if (typeof ticketRaw.url === 'string') ticket.url = ticketRaw.url;

const wcagScFlag = flags['wcag-sc'];
if (wcagScFlag !== undefined) {
  if (wcagScFlag.trim() === '') {
    refuse('refused: --wcag-sc must not be empty when supplied');
  }
  ticket.wcagSc = wcagScFlag;
} else if (typeof ticketRaw.wcagSc === 'string' && ticketRaw.wcagSc.trim() !== '') {
  ticket.wcagSc = ticketRaw.wcagSc;
}

const envelope = { outcome, ticket };
if (flags['base-ref'] !== undefined) {
  if (flags['base-ref'].trim() === '') {
    refuse('refused: --base-ref must not be empty when supplied');
  }
  envelope.baseRef = flags['base-ref'];
}

if (flags['out'] !== undefined) {
  if (flags['out'].trim() === '') {
    refuse('refused: --out must not be empty when supplied');
  }
}

const text = `${JSON.stringify(envelope, null, 2)}\n`;
writeOutput(text, flags['out']);
