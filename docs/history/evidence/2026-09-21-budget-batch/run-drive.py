import json, os, subprocess, sys
from pathlib import Path

root = Path(__file__).resolve().parent
key = sys.argv[1]
out = root / key
config = json.loads((out / 'config.json').read_text())
ticket = json.loads((out / 'ticket.json').read_text())
repo = '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/' + key + '-budget'
env = dict(os.environ,
    WCAG_DRIVE_TARGET_REPO=repo,
    WCAG_DRIVE_SPEC_PATH=str(out / 'spec.json'),
    WCAG_DRIVE_ACCEPTED_PATH=str(out / 'accepted.json'),
    WCAG_DRIVE_BASELINE_REF='bf402e0e7c023d0a5e1a820635d3337e3c7c5f96',
    WCAG_DRIVE_STORY=config['story'], WCAG_DRIVE_ARGS=config['args'],
    WCAG_DRIVE_RUN_DIR=str(out / 'drive'),
    WCAG_DRIVE_TICKET_TITLE=ticket['title'],
    WCAG_DRIVE_TICKET_BODY=ticket['body'], WCAG_DRIVE_TICKET_URL=ticket['url'])
args = ['pnpm', 'exec', 'wcag', 'drive', '--ticket', key, '--ledger', str(out / 'ledger'),
        '--profile', 'sv-mosaic', '--provider', 'codex-cli', '--model', 'gpt-5.6-luna',
        '--timeout-ms', '900000', '--max-oracle-runs', '1', '--max-fix-calls', '1',
        '--budget-cap-tokens', '3000000', '--max-budget-usd', '0.75']
with (out / 'drive.log').open('w') as log:
    result = subprocess.run(args, env=env, stdout=log, stderr=subprocess.STDOUT)
(out / 'drive.exit').write_text(str(result.returncode) + '\n')
raise SystemExit(result.returncode)
