import { spawn } from 'node:child_process';
import { createWriteStream, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const evidence = dirname(fileURLToPath(import.meta.url));
const goat = resolve(evidence, '../../../../..');
const target = '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1906-goat-2026-09-28';
const stdout = createWriteStream(resolve(evidence, 'drive-02.stdout.log'));
const stderr = createWriteStream(resolve(evidence, 'drive-02.stderr.log'));
const args = [
  'exec', 'wcag', 'drive', '--ticket', 'MOS-1906',
  '--ledger', resolve(evidence, 'ledger-02'),
  '--profile', 'sv-mosaic', '--provider', 'codex-cli', '--model', 'gpt-6-sol',
  '--timeout-ms', '900000', '--max-oracle-runs', '3', '--max-fix-calls', '3',
  '--budget-cap-tokens', '2000000', '--max-budget-usd', '5',
];
const child = spawn('pnpm', args, {
  cwd: goat,
  env: {
    ...process.env,
    WCAG_BOT_PROVIDER: 'codex-cli',
    WCAG_BOT_CODEX_MODEL: 'gpt-6-sol',
    WCAG_DRIVE_SPEC_PATH: resolve(evidence, 'driver-spec-v2.json'),
    WCAG_DRIVE_TARGET_REPO: target,
    WCAG_DRIVE_STORY: 'components-checkboxlist--playground',
    WCAG_DRIVE_BASELINE_REF: 'd4fc3a766d6f722659847575b7c1d9ae26cb3030',
    WCAG_DRIVE_ACCEPTED_PATH: resolve(evidence, 'operator-selected-partial-v2.json'),
    WCAG_DRIVE_RUN_DIR: resolve(evidence, 'drive-run-02'),
    WCAG_DRIVE_TICKET_TITLE: 'Fix Checkbox duplicate screen reader announcement',
    WCAG_DRIVE_TICKET_BODY: readFileSync(resolve(evidence, 'drive-ticket-body-v2.txt'), 'utf8'),
    WCAG_DRIVE_TICKET_URL: 'https://jira.granicus.com/browse/MOS-1906',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.pipe(stdout);
child.stderr.pipe(stderr);
child.on('error', error => {
  stderr.write(`spawn failed: ${error.message}\n`);
  process.exitCode = 3;
});
child.on('close', code => { process.exitCode = code ?? 3; });
