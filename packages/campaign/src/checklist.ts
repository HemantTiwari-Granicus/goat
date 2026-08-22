import { renderCliCommand, type CommandCheck } from './cli-commands.js';
import type { FrozenPrediction } from './prediction.js';
import type { PredictedCost } from './predicted-cost.js';
import { requireVisibleText } from './text.js';

export interface ChecklistInput {
  readonly ticketKey: string;
  /** Never defaulted on. batch-two §5 step 7: `--ledger` explicitly ON. */
  readonly ledgerDir: string;
  readonly targetRepo: string;
  readonly prediction: FrozenPrediction;
  readonly predictedCost: PredictedCost;
}

/**
 * The command the driver run is meant to be started with, once B3 lands it
 * (batch-two §4: *"surfaced as a CLI entry (`wcag drive --ticket <KEY> --ledger
 * <dir>`)"*). Neither the name nor the flags are asserted to exist here — that is
 * `renderCliCommand`'s job, and today the honest answer is that they do not.
 */
const DRIVE_COMMAND = 'drive';

/** The ledger write, which *is* a registered command today. */
const RUN_COMMAND = 'run';

function commandLine(check: CommandCheck): string {
  return check.registered
    ? `  \`\`\`bash\n  ${check.rendered}\n  \`\`\``
    : `  **No command to run yet.** ${check.reason}`;
}

/**
 * The per-ticket checklist, batch-two §5, rendered with `--ledger` explicitly on.
 *
 * Nothing here hardcodes a command string. Both command lines are produced by
 * `renderCliCommand`, which reads the CLI's own table, so a checklist can never
 * again tell an operator to run something the CLI does not register.
 */
export function renderTicketChecklist(input: ChecklistInput, usage?: string): string {
  const ticketKey = requireVisibleText('ticketKey', input.ticketKey);
  const ledgerDir = requireVisibleText('ledgerDir', input.ledgerDir);
  const targetRepo = requireVisibleText('targetRepo', input.targetRepo);

  const drive = renderCliCommand(DRIVE_COMMAND, ['--ticket', ticketKey, '--ledger', ledgerDir], usage);
  const ledgerRun = renderCliCommand(
    RUN_COMMAND,
    ['--input', `<${ticketKey}-run-input.json>`, '--ledger', ledgerDir, '--target-repo', targetRepo, '--json'],
    usage,
  );

  return [
    `# ${ticketKey} — per-ticket checklist (batch-two §5)`,
    '',
    `Predicted cost: $${input.predictedCost.usd.toFixed(4)} (${input.predictedCost.provenance}, ` +
      `schedule \`${input.predictedCost.priceScheduleId}\`). A list-price-equivalent dollar, not an invoiced one.`,
    '',
    '1. **Intake** — full ticket from Jira, read-only pull, as a RunnerTicket JSON. A human authorises',
    '   that pull; nothing in `@wcag-bot/campaign` reaches the network.',
    '2. **Triage gate, cheap, first** — classify through the real seam plus one baseline reproduction.',
    '   An abstention here is a complete, honest outcome and costs cents.',
    '3. **Predict, then freeze** — already done, and it is the block below. It is not rewritten after the run.',
    '',
    '   | Field | Frozen value |',
    '   |---|---|',
    `   | classify verdict | ${input.prediction.classifyVerdict} |`,
    `   | difficulty | ${input.prediction.difficulty} |`,
    `   | planes | ${input.prediction.planes.join(' + ')} |`,
    `   | fix location | \`${input.prediction.fixLocation}\` |`,
    '',
    '4. **Fix** — headless Claude seat in a fresh sv-mosaic worktree. Budget breach or stop-the-line is a',
    '   hard abort, never a logged warning.',
    commandLine(drive),
    '5. **Verify** — `acceptance.mjs` FAIL(baseline) → PASS(fix) on live Storybook, the target repo\u2019s own',
    '   suite green, revert-proof, every applicable plane. Abstain and unknown can never reach success.',
    '6. **Refute** — different model family, read-only, to convergence. The findings and the fix round are',
    '   part of this ticket\u2019s cost, not overhead to trim.',
    `7. **Evidence, and the ledger row with \`--ledger\` explicitly ON** — \`${ledgerDir}\`, never defaulted.`,
    '   Absent means off, and a run that meant to record and did not is indistinguishable from one that',
    '   chose not to.',
    commandLine(ledgerRun),
    '8. **Learn, then commit** — dossier update, skill material, any standing rule. The next ticket does not',
    '   start until the lessons land.',
    '',
    '## Ceilings on the predicted cost above',
    '',
    ...input.predictedCost.ceilings.map((c) => `- ${c}`),
    '',
  ].join('\n');
}
