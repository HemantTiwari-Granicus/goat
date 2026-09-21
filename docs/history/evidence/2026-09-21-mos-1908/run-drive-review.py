import os, subprocess
from pathlib import Path
p = Path(__file__).resolve().parent
repo = '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1908-focus-on-open'
env = dict(os.environ, WCAG_DRIVE_TARGET_REPO=repo, WCAG_DRIVE_SPEC_PATH=str(p/'spec.json'), WCAG_DRIVE_ACCEPTED_PATH=str(p/'accepted-review.json'), WCAG_DRIVE_BASELINE_REF='bf402e0e7c023d0a5e1a820635d3337e3c7c5f96', WCAG_DRIVE_STORY='components-drawers--playground', WCAG_DRIVE_RUN_DIR=str(p/'drive-review'), WCAG_DRIVE_TICKET_TITLE='Drawers: move focus into drawer panel on open', WCAG_DRIVE_TICKET_BODY=(p/'ticket-body.txt').read_text(), WCAG_DRIVE_TICKET_URL='https://jira.granicus.com/browse/MOS-1908')
args = ['pnpm','exec','wcag','drive','--ticket','MOS-1908','--ledger',str(p/'ledger-review'),'--profile','sv-mosaic','--provider','codex-cli','--model','gpt-5.6-sol','--timeout-ms','900000','--max-oracle-runs','3','--max-fix-calls','2','--budget-cap-tokens','3000000','--max-budget-usd','5']
with (p/'drive-review.log').open('w') as log:
    result = subprocess.run(args, env=env, stdout=log, stderr=subprocess.STDOUT)
(p/'drive-review.exit').write_text(str(result.returncode)+'\n')
raise SystemExit(result.returncode)
