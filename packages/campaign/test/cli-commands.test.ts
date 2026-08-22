import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { USAGE } from '@wcag-bot/cli';
import { registeredCommands, renderCliCommand } from '../src/cli-commands.js';
import { renderTicketChecklist } from '../src/checklist.js';
import { predictCost } from '../src/predicted-cost.js';
import { parseFrozenPrediction } from '../src/prediction.js';

/**
 * The command table, read out of `packages/cli/src/commands.ts` itself.
 *
 * This is the half `registeredCommands` cannot reach: `run()`'s dispatch is not
 * exported and this package may not edit `packages/cli` to export it. Reading the
 * source closes the gap in the direction that matters — every command the usage
 * parser reports must really be dispatched — so the package can never render a
 * command that does not exist.
 */
function dispatchedCommands(): ReadonlySet<string> {
  const source = readFileSync(
    fileURLToPath(new URL('../../cli/src/commands.ts', import.meta.url)),
    'utf8',
  );
  const names = new Set<string>();
  for (const m of source.matchAll(/case '([a-z][a-z0-9-]*)':/g)) names.add(m[1] as string);
  for (const m of source.matchAll(/command === '([a-z][a-z0-9-]*)'/g)) names.add(m[1] as string);
  if (names.size === 0) throw new Error('found no dispatched command in packages/cli/src/commands.ts');
  return names;
}

describe('the registered-command table', () => {
  it('reports only commands the CLI really dispatches', () => {
    const dispatched = dispatchedCommands();
    const claimed = [...registeredCommands().keys()];
    expect(claimed.filter((c) => !dispatched.has(c))).toEqual([]);
    expect(claimed.length).toBeGreaterThan(5);
  });

  it('refuses to report a table when its own parser has stopped matching', () => {
    // Without this the regex could match nothing, every command would read as
    // absent, and the checklist would render refusals forever with nobody the
    // wiser. A check that cannot say yes is not a check.
    expect(() => registeredCommands('wcag — nothing here looks like a synopsis')).toThrow(/stopped matching/);
  });

  it('reads a CRLF usage text identically', () => {
    expect([...registeredCommands(USAGE.replace(/\n/g, '\r\n')).keys()].sort()).toEqual(
      [...registeredCommands(USAGE).keys()].sort(),
    );
  });

  it('collects a command\u2019s flags, including from continuation lines', () => {
    expect(registeredCommands().get('run')?.flags.has('--ledger')).toBe(true);
    expect(registeredCommands().get('compile')?.flags.has('--ticket-url')).toBe(true);
  });
});

describe('rendering a command', () => {
  it('renders a registered command with flags it takes', () => {
    const check = renderCliCommand('run', ['--input', 'x.json', '--ledger', 'ledger/mosaic']);
    expect(check.registered).toBe(true);
    if (check.registered) expect(check.rendered).toBe('pnpm exec wcag run --input x.json --ledger ledger/mosaic');
  });

  it('refuses an unregistered command and lists what exists', () => {
    const check = renderCliCommand('drive', ['--ticket', 'MOS-1909']);
    // Not asserted as unconditionally absent: `drive` is being added on another
    // branch, and when it lands this flips on its own. What is asserted is that
    // the answer agrees with the CLI's real dispatch table.
    expect(check.registered).toBe(dispatchedCommands().has('drive'));
    if (!check.registered) expect(check.reason).toContain('not a registered command');
  });

  it('refuses a flag the command does not take', () => {
    const check = renderCliCommand('run', ['--ticket', 'MOS-1909']);
    expect(check.registered).toBe(false);
    if (!check.registered) expect(check.reason).toContain('--ticket');
  });
});

describe('the per-ticket checklist', () => {
  const prediction = parseFrozenPrediction('p', {
    classifyVerdict: 'NOT_COVERED',
    difficulty: 'easy',
    planes: ['ARIA', 'keyboard'],
    fixLocation: 'src/A.tsx',
  });
  const body = renderTicketChecklist({
    ticketKey: 'MOS-1909',
    ledgerDir: 'ledger/mosaic',
    targetRepo: 'sv-mosaic',
    prediction,
    predictedCost: predictCost({ difficulty: 'easy', measuredPrior: null }),
  });

  it('emits no command string of its own \u2014 every one comes from the table', () => {
    // Finding 10: the checklist hardcoded `wcag drive --ticket ... --ledger ...`,
    // and its test asserted the exact string the template emits, so the test was a
    // copy of the source and could never catch it.
    // Comments are stripped first: the file quotes batch-two §4's `wcag drive
    // --ticket <KEY>` line as its rationale, and citing a plan is not emitting a
    // command. What must not exist is a command string in the code.
    const code = readFileSync(fileURLToPath(new URL('../src/checklist.ts', import.meta.url)), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    expect(code).not.toContain('wcag drive');
    expect(code).not.toContain('pnpm exec wcag');
  });

  it('agrees with the CLI about whether the drive command exists', () => {
    const driveExists = dispatchedCommands().has('drive');
    expect(body.includes('pnpm exec wcag drive')).toBe(driveExists);
    if (!driveExists) expect(body).toContain('No command to run yet');
  });

  it('wires --ledger explicitly on, and says it is never defaulted', () => {
    expect(body).toContain('pnpm exec wcag run');
    expect(body).toContain('--ledger ledger/mosaic');
    expect(body).toContain('never defaulted');
  });

  it('carries the frozen prediction block and the predicted cost\u2019s ceilings', () => {
    expect(body).toContain('| difficulty | easy |');
    expect(body).toContain('NOT_COVERED');
    expect(body).toContain('ARIA + keyboard');
    expect(body).toContain('Ceilings on the predicted cost');
  });
});
