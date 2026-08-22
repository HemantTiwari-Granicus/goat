#!/usr/bin/env node
// scripts/campaign-select.mjs — the tier/selection script of batch-two §4 B5.
//
// backlog file -> difficulty grouping (easy -> medium -> hard) -> the NOT_COVERED
// seat pick -> the predicted-dollar column, plus a scorecard whose every row is
// INCOMPLETE because nothing has run yet.
//
// It reads a FILE. It does not call Jira: the intake pull is a separate,
// human-authorised step, and @wcag-bot/campaign contains no network client.
//
// Usage:
//   node scripts/campaign-select.mjs select --backlog <file> [--max-tickets <n>] [--out <dir>]
//   node scripts/campaign-select.mjs checklist --backlog <file> --ticket <KEY>
//                                              --ledger <dir> --target-repo <slug> [--out <dir>]
//
// Exit codes: 0 done, 1 refusal, 2 usage.
//
// This file is deliberately a delegate and nothing else. It is the seam an
// operator reaches the package through, so every refusal has to be reachable from
// here — on the branch this replaced, the difficulty refusal was not, and the test
// that claimed to cover it called the predictor directly instead.

import { runCampaignCli } from '@wcag-bot/campaign';

process.exitCode = await runCampaignCli(process.argv.slice(2), {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
