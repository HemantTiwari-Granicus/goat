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
 */
import {
  EXIT_CODES,
  SpecRefusalError,
  UsageError,
  createDefaultDeps,
  parseCliArgs,
  runAcceptance,
} from './lib.mjs';

const USAGE = `Usage:
  node eval/mosaic/acceptance.mjs --target-repo <abs path> --story <storybook id> \\
    (--key <catalogue key> | --spec <path to compiled spec json>) \\
    --baseline-ref <git ref> [--fix-ref <git ref>] [--port <int=10021>] \\
    [--args <storybook args string>]`;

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
  for (const w of arm.warnings ?? []) {
    process.stderr.write(`${name}: WARNING — ${w}\n`);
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
    process.exitCode = EXIT_CODES.INCONCLUSIVE;
    return;
  }

  process.stderr.write('\n' + '='.repeat(100) + '\n');
  process.stderr.write(`spec ${result.spec.specId}  target ${result.spec.target.selector}\n`);
  printArm('baseline', result.baseline);
  printArm('fix     ', result.fix);
  process.stderr.write('-'.repeat(100) + '\n');
  process.stderr.write(`${result.message}\n`);
  process.stderr.write('='.repeat(100) + '\n');

  process.exitCode = result.code;
}

main().catch((err) => {
  process.stderr.write(`unexpected error: ${err instanceof Error ? err.stack : String(err)}\n`);
  process.exitCode = EXIT_CODES.INCONCLUSIVE;
});
