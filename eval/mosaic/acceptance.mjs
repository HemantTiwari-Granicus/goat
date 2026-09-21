#!/usr/bin/env node
/**
 * The scripted FAIL-before/PASS-after acceptance harness for component-library
 * tickets — see eval/mosaic/README.md for the full contract and REPORT.md for
 * what this was built against and how it was measured.
 *
 * Usage:
 *   node eval/mosaic/acceptance.mjs --target-repo <abs path> --story <storybook id> \
 *     (--key <catalogue key> | --spec <path to compiled spec json>) \
 *     --baseline-ref <git ref> [--fix-ref <git ref>] [--port <int=10021>] \
 *     [--args <storybook args string>]
 *
 * Exit codes:
 *   0  baseline FAILed and the fix arm PASSed — the only success case
 *   2  usage error (bad flags, or --key did not compile standalone)
 *   3  baseline arm PASSed — vacuous, the defect never reproduced
 *   4  baseline FAILed but the fix arm FAILs too
 *   5  either arm abstained (oracle INCONCLUSIVE) or hit a harness error
 *      (worktree/build/storybook/timeout failure) — never counted as a PASS
 *   6  teardown failed — Storybook, a temp worktree, or the port was not
 *      cleaned up; stderr names what leaked and how to remove it manually
 *   8  the fix arm PASSed its target but introduced a NEW accessibility
 *      violation outside the target subtree (a cross-arm regression) — never a
 *      PASS. stderr names the new findings. (7 is skipped: scripts/fix-oracle.mjs
 *      passes this code through and reserves 7 for its own CAP_SPENT.)
 */
import {
  EXIT_CODES,
  SpecRefusalError,
  UsageError,
  createDefaultDeps,
  parseCliArgs,
  performEmergencyCleanup,
  runAcceptance,
} from './lib.mjs';

const USAGE = `Usage:
  node eval/mosaic/acceptance.mjs --target-repo <abs path> --story <storybook id> \\
    (--key <catalogue key> | --spec <path to compiled spec json>) \\
    --baseline-ref <git ref> [--fix-ref <git ref>] [--port <int=10021>] \\
    [--args <storybook args string>]`;

let shuttingDown = false;

function installShutdownHandlers(deps) {
  const log = (m) => process.stderr.write(`${m}\n`);

  const onShutdown = async (reason) => {
    if (shuttingDown) return;
    shuttingDown = true;
    process.stderr.write(`\nreceived ${reason} — running emergency cleanup...\n`);
    const { failures } = await performEmergencyCleanup({ log, deps });
    if (failures.length === 0) {
      process.stderr.write('emergency cleanup completed\n');
    }
    process.exit(EXIT_CODES.CLEANUP_FAILED);
  };

  process.once('SIGINT', () => {
    void onShutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void onShutdown('SIGTERM');
  });
  process.on('uncaughtException', (err) => {
    process.stderr.write(`uncaught exception: ${err instanceof Error ? err.stack : String(err)}\n`);
    void onShutdown('uncaughtException');
  });
  process.on('unhandledRejection', (reason) => {
    process.stderr.write(`unhandled rejection: ${reason instanceof Error ? reason.stack : String(reason)}\n`);
    void onShutdown('unhandledRejection');
  });
}

function printArm(name, arm) {
  if (!arm) {
    process.stderr.write(`${name}: did not run\n`);
    return;
  }
  if (!arm.ok) {
    process.stderr.write(`${name}: ERROR — ${arm.error}\n`);
  } else {
    process.stderr.write(`${name}: ${arm.verdict} — ${arm.evidence}\n`);
  }
  for (const f of arm.teardownFailures ?? []) {
    process.stderr.write(`${name}: TEARDOWN — ${f}\n`);
  }
}

async function main() {
  let opts;
  try {
    opts = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    if (err instanceof UsageError) {
      process.stderr.write(`usage error: ${err.message}\n\n${USAGE}\n`);
      process.exitCode = EXIT_CODES.USAGE;
      return;
    }
    throw err;
  }

  const deps = createDefaultDeps({ log: (m) => process.stderr.write(`${m}\n`) });
  installShutdownHandlers(deps);

  let result;
  try {
    result = await runAcceptance(opts, deps);
  } catch (err) {
    if (err instanceof UsageError || err instanceof SpecRefusalError) {
      process.stderr.write(`usage error: ${err.message}\n`);
      process.exitCode = EXIT_CODES.USAGE;
      return;
    }
    process.stderr.write(`harness error: ${err instanceof Error ? err.stack : String(err)}\n`);
    const { failures } = await performEmergencyCleanup({
      log: (m) => process.stderr.write(`${m}\n`),
      deps,
    });
    if (failures.length > 0) {
      process.exitCode = EXIT_CODES.CLEANUP_FAILED;
      return;
    }
    process.exitCode = EXIT_CODES.INCONCLUSIVE;
    return;
  }

  process.stderr.write('\n' + '='.repeat(100) + '\n');
  process.stderr.write(`spec ${result.spec.specId}  target ${result.spec.target.selector}\n`);
  printArm('baseline', result.baseline);
  printArm('fix     ', result.fix);
  process.stderr.write('-'.repeat(100) + '\n');
  process.stderr.write(`${result.message}\n`);
  process.stderr.write(`task acceptance: ${result.acceptance.disposition}\n`);
  for (const reason of result.acceptance.reasons) process.stderr.write(`  ${reason}\n`);
  if (!result.acceptance.ready && result.code === EXIT_CODES.SUCCESS)
    process.stderr.write('Exit 0 describes the narrow baseline/candidate instrument only; whole-ticket readiness is unproven.\n');
  process.stderr.write('='.repeat(100) + '\n');

  process.exitCode = result.code;
}

main().catch(async (err) => {
  process.stderr.write(`unexpected error: ${err instanceof Error ? err.stack : String(err)}\n`);
  const { failures } = await performEmergencyCleanup({
    log: (m) => process.stderr.write(`${m}\n`),
  });
  process.exitCode = failures.length > 0 ? EXIT_CODES.CLEANUP_FAILED : EXIT_CODES.INCONCLUSIVE;
});
