export interface TicketChecklistInput {
  readonly ticketKey: string;
  readonly ledgerDir: string;
  readonly scorecardPath: string;
}

function assertNonBlank(label: string, value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return trimmed;
}

export function renderTicketChecklist(input: TicketChecklistInput): string {
  const ticketKey = assertNonBlank('ticketKey', input.ticketKey);
  const ledgerDir = assertNonBlank('ledgerDir', input.ledgerDir);
  const scorecardPath = assertNonBlank('scorecardPath', input.scorecardPath);

  return [
    `# ${ticketKey} campaign checklist`,
    '',
    '- [ ] Intake: confirm this ticket is present in the frozen backlog pull.',
    `- [ ] Prediction block: freeze classify verdict, difficulty, planes, and fix location in \`${scorecardPath}\` before fix work starts.`,
    '- [ ] Fix loop: run the ticket on a fresh worktree until verifier-gated convergence or typed refusal.',
    '- [ ] Verify: baseline FAIL then fix PASS, plus target-repo tests.',
    '- [ ] Refute: run cross-family refutation and resolve findings.',
    '- [ ] Evidence: attach scorecard row, patch summary, and verification notes.',
    `- [ ] Ledger: run with explicit ledger ON (\`--ledger ${ledgerDir}\`) and append the row.`,
    `  - Command: \`pnpm exec wcag drive --ticket ${ticketKey} --ledger "${ledgerDir}"\``,
  ].join('\n');
}
