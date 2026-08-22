import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { runCampaignCli } from '../src/cli.js';

/**
 * Every refusal here is reached the way an operator reaches it: a backlog file,
 * through the CLI.
 *
 * Finding 4 of the refutation: the difficulty refusal could never fire from a
 * backlog file, and the test that claimed to cover it called `predictCost({})`
 * at the module boundary — not the seam a ticket enters through. Every eval in
 * this repository enters through the real seam.
 */

const SCRIPT = fileURLToPath(new URL('../../../scripts/campaign-select.mjs', import.meta.url));

function tempBacklog(body: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'campaign-seam-'));
  const file = join(dir, 'backlog.json');
  writeFileSync(file, JSON.stringify(body, null, 2), 'utf8');
  return file;
}

function ticket(key: string, difficulty: unknown, verdict = 'COVERED', extra: Record<string, unknown> = {}) {
  return {
    ticketKey: key,
    prediction: { classifyVerdict: verdict, difficulty, planes: ['ARIA'], fixLocation: `src/${key}.tsx` },
    measuredPrior: null,
    ...extra,
  };
}

let out: string[] = [];
let err: string[] = [];
const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l) };

afterEach(() => {
  out = [];
  err = [];
});

describe('through the CLI, with a backlog file', () => {
  it('selects a well-formed backlog and prints the predicted-dollar column', async () => {
    const file = tempBacklog({ tickets: [ticket('MOS-1', 'easy', 'NOT_COVERED'), ticket('MOS-2', 'hard')] });
    expect(await runCampaignCli(['select', '--backlog', file], io)).toBe(0);
    const printed = out.join('\n');
    expect(printed).toContain('| Predicted $ |');
    expect(printed).toContain('MOS-1');
    expect(printed).toContain('Campaign scorecard');
    // Nothing has run, so every stage is unrecorded and the row is INCOMPLETE.
    expect(printed).toContain('INCOMPLETE');
    expect(printed).toContain('NOT RECORDED');
    expect(printed).toContain('not available');
  });

  it('refuses a difficulty outside the closed set \u2014 the refusal fires from a file', async () => {
    const file = tempBacklog({ tickets: [ticket('MOS-1', 'catastrophic', 'NOT_COVERED')] });
    expect(await runCampaignCli(['select', '--backlog', file], io)).toBe(1);
    expect(err.join('\n')).toContain('prediction.difficulty');
    expect(err.join('\n')).toContain('easy, medium, hard');
  });

  it.each([[null], [''], [0], [{}], [[]]])('refuses a difficulty of %j from a file', async (difficulty) => {
    const file = tempBacklog({ tickets: [ticket('MOS-1', difficulty, 'NOT_COVERED')] });
    expect(await runCampaignCli(['select', '--backlog', file], io)).toBe(1);
    expect(err.join('\n')).toContain('difficulty');
  });

  it('refuses a backlog carrying a tier key, and tells the operator where to move it', async () => {
    const file = tempBacklog({ tickets: [ticket('MOS-1', 'easy', 'NOT_COVERED', { tier: 'easy' })] });
    expect(await runCampaignCli(['select', '--backlog', file], io)).toBe(1);
    const message = err.join('\n');
    expect(message).toContain('tier');
    expect(message).toContain('prediction.difficulty');
    expect(message).toContain('one concept');
  });

  it('refuses when a prediction block is absent, rather than assembling one from the ticket', async () => {
    const file = tempBacklog({ tickets: [{ ticketKey: 'MOS-1', measuredPrior: null }] });
    expect(await runCampaignCli(['select', '--backlog', file], io)).toBe(1);
    expect(err.join('\n')).toContain('tickets[0].prediction');
  });

  it('distinguishes the two NOT_COVERED refusals from a file', async () => {
    const unmarked = tempBacklog({ tickets: [ticket('MOS-1', 'easy'), ticket('MOS-2', 'easy')] });
    expect(await runCampaignCli(['select', '--backlog', unmarked, '--max-tickets', '2'], io)).toBe(1);
    expect(err.join('\n')).toContain('Mark the deliberately-uncovered candidate');

    err = [];
    const outsideWindow = tempBacklog({
      tickets: [ticket('MOS-1', 'easy'), ticket('MOS-2', 'hard', 'NOT_COVERED')],
    });
    expect(await runCampaignCli(['select', '--backlog', outsideWindow, '--max-tickets', '1'], io)).toBe(1);
    expect(err.join('\n')).toContain('the marking is not the problem');
    expect(err.join('\n')).not.toContain('Mark the deliberately-uncovered candidate');
  });

  it('writes the selection and the scorecard when asked, and nothing when not', async () => {
    const file = tempBacklog({ tickets: [ticket('MOS-1', 'easy', 'NOT_COVERED')] });
    const dir = mkdtempSync(join(tmpdir(), 'campaign-out-'));
    expect(await runCampaignCli(['select', '--backlog', file, '--out', dir], io)).toBe(0);
    expect(readFileSync(join(dir, 'selection.md'), 'utf8')).toContain('MOS-1');
    expect(readFileSync(join(dir, 'scorecard.md'), 'utf8')).toContain('No difficulty-prediction accuracy');
  });

  it('renders a per-ticket checklist with --ledger on', async () => {
    const file = tempBacklog({ tickets: [ticket('MOS-1909', 'easy', 'NOT_COVERED')] });
    expect(
      await runCampaignCli(
        ['checklist', '--backlog', file, '--ticket', 'MOS-1909', '--ledger', 'ledger/mosaic', '--target-repo', 'sv-mosaic'],
        io,
      ),
    ).toBe(0);
    expect(out.join('\n')).toContain('--ledger ledger/mosaic');
  });

  it('matches --ticket through the SAME blank check the backlog key went through', async () => {
    /*
     * Intra-family refutation, 2026-08-22, finding 2. The backlog side of this
     * comparison is normalised at parse time; the flag side was not, so
     * `--ticket "MOS-1909 "` reported "not in the selected window" for a ticket
     * that is in it. It fails closed — a false refusal, not a wrong match — but
     * this was the one call site in a package that goes to unusual lengths to
     * keep exactly one blank check.
     */
    const file = tempBacklog({ tickets: [ticket('MOS-1909', 'easy', 'NOT_COVERED')] });
    for (const typed of ['MOS-1909 ', ' MOS-1909', '\tMOS-1909\n']) {
      out.length = 0;
      err.length = 0;
      expect(
        await runCampaignCli(
          ['checklist', '--backlog', file, '--ticket', typed, '--ledger', 'ledger/mosaic', '--target-repo', 'sv-mosaic'],
          io,
        ),
      ).toBe(0);
      expect(out.join('\n')).toContain('MOS-1909');
    }

    /*
     * And an all-invisible key is refused **by the blank check**, not by failing
     * to match.
     *
     * The second intra-family round caught this assertion being vacuous in its
     * first form: `\u200b` produces exit 1 and the word REFUSED either way — with
     * the fix because `requireVisibleText` throws, without it because nothing in
     * the window has that key. Same observable, so it pinned nothing.
     *
     * The discriminating fact is WHICH refusal fires. With the fix the message
     * names the field; without it, the message is the not-in-window list. So
     * assert the message, not the exit code.
     */
    out.length = 0;
    err.length = 0;
    expect(
      await runCampaignCli(
        ['checklist', '--backlog', file, '--ticket', '\u200b', '--ledger', 'ledger/mosaic', '--target-repo', 'sv-mosaic'],
        io,
      ),
    ).toBe(1);
    expect(err.join('\n')).toContain('--ticket');
    expect(err.join('\n')).not.toContain('is not in the selected window');
  });

  it('answers usage with 2, not with a guess', async () => {
    expect(await runCampaignCli([], io)).toBe(2);
    expect(await runCampaignCli(['select'], io)).toBe(2);
    expect(await runCampaignCli(['select', '--backlog', 'x.json', '--max-tickets', 'lots'], io)).toBe(2);
  });
});

describe('through the script an operator actually runs', () => {
  /**
   * `scripts/campaign-select.mjs` over the built package. This is the outermost
   * seam and the one the plan names; the in-process tests above share the same
   * entry function, and this proves the delegate reaches it.
   */
  function run(args: readonly string[]): { status: number; stderr: string; stdout: string } {
    try {
      const stdout = execFileSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', stdio: 'pipe' });
      return { status: 0, stdout, stderr: '' };
    } catch (err) {
      const e = err as { status: number; stdout: string; stderr: string };
      return { status: e.status, stdout: e.stdout, stderr: e.stderr };
    }
  }

  it('selects, and refuses an unresolvable difficulty, from the command line', () => {
    const good = tempBacklog({ tickets: [ticket('MOS-1', 'easy', 'NOT_COVERED')] });
    const ok = run(['select', '--backlog', good]);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('| Predicted $ |');

    const bad = tempBacklog({ tickets: [ticket('MOS-1', 'catastrophic', 'NOT_COVERED')] });
    const refused = run(['select', '--backlog', bad]);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('REFUSED');
    expect(refused.stderr).toContain('prediction.difficulty');
  });
});

describe('the package reaches no network', () => {
  it('imports no HTTP client and no Jira adapter', () => {
    const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
    const files = ['cli.ts', 'select.ts', 'scorecard.ts', 'predicted-cost.ts', 'price-schedule.ts', 'checklist.ts'];
    for (const f of files) {
      const source = readFileSync(srcDir + f, 'utf8');
      for (const forbidden of ['node:http', 'node:https', 'jira-adapter', 'fetch(', 'undici']) {
        expect(source, `${f} / ${forbidden}`).not.toContain(forbidden);
      }
    }
    const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(Object.keys(manifest.dependencies).sort()).toEqual([
      '@wcag-bot/cli',
      '@wcag-bot/driver',
      '@wcag-bot/fix-agent',
    ]);
  });
});
