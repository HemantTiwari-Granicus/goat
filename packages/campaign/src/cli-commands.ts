import { USAGE } from '@wcag-bot/cli';

/**
 * What `wcag` actually offers, read off the CLI package at runtime.
 *
 * Finding 10 of the refutation: every rendered checklist told the operator to run
 * `pnpm exec wcag drive --ticket MOS-1909 --ledger "ledger/mosaic"`, and
 * `packages/cli` registers no `drive` and no `--ticket`. The test asserted the
 * exact string the template emits, so it was a copy of the source and could never
 * catch it — to make it fail you would have had to edit the template and the test
 * in the same commit, which is what a mirror test means.
 *
 * So the checklist does not hold a command string; it asks this module, and
 * renders a refusal when the answer is no. A `drive` subcommand is being added on
 * another branch: when it lands, the refusal stops appearing on its own, and that
 * is the correct behaviour rather than a change here.
 *
 * **What this reads, exactly.** `USAGE` is the CLI's own exported command table.
 * It is not the `switch` inside `run()` — that is not exported and this package
 * may not edit `packages/cli` to export it. `test/cli-commands.test.ts` closes
 * that gap in the direction that matters: it reads the switch out of
 * `packages/cli/src/commands.ts` and asserts every command this parser finds is
 * really registered there. A command in the switch but missing from `USAGE` makes
 * this module answer "absent", which fails closed.
 */
export interface RegisteredCommand {
  readonly name: string;
  /** Every `--flag` the usage text lists for this command. */
  readonly flags: ReadonlySet<string>;
}

/**
 * Commands whose absence means the parser has stopped matching the text it reads.
 *
 * Without this, a regex that matches nothing returns an empty table, every
 * command reads as unregistered, and the checklist quietly renders refusals
 * forever. A check that cannot say yes is not a check.
 */
const PARSER_ANCHORS = ['classify', 'verify', 'run', 'telemetry'] as const;

const SYNOPSIS = /^ {2}wcag (\S+)(.*)$/;
const CONTINUATION = /^ {7,}\[?--/;
const FLAG = /--[a-z][a-z0-9-]*/g;

export function registeredCommands(usage: string = USAGE): ReadonlyMap<string, RegisteredCommand> {
  const found = new Map<string, Set<string>>();
  let open: Set<string> | null = null;

  // Split on \r?\n: a CRLF checkout must parse identically.
  for (const line of usage.split(/\r?\n/)) {
    const m = SYNOPSIS.exec(line);
    if (m !== null) {
      const name = m[1] as string;
      let flags = found.get(name);
      if (flags === undefined) {
        flags = new Set<string>();
        found.set(name, flags);
      }
      for (const f of (m[2] as string).match(FLAG) ?? []) flags.add(f);
      open = flags;
      continue;
    }
    if (open !== null && CONTINUATION.test(line)) {
      for (const f of line.match(FLAG) ?? []) open.add(f);
      continue;
    }
    open = null;
  }

  const missing = PARSER_ANCHORS.filter((a) => !found.has(a));
  if (missing.length > 0) {
    throw new Error(
      `the wcag usage parser found no entry for ${missing.join(', ')}, so it has stopped matching the ` +
        `text it reads. Refusing to report a command table that would mark every command absent.`,
    );
  }

  return new Map([...found].map(([name, flags]) => [name, { name, flags }]));
}

export type CommandCheck =
  | { readonly registered: true; readonly rendered: string }
  | { readonly registered: false; readonly reason: string };

/**
 * Render `pnpm exec wcag <command> <args...>`, or refuse.
 *
 * `args` is the full argument list as it should be typed. Every `--flag` in it is
 * checked against the flags the usage text lists for that command, because
 * finding 10 was two defects in one line: a command that does not exist *and* a
 * flag no command takes.
 */
export function renderCliCommand(command: string, args: readonly string[], usage: string = USAGE): CommandCheck {
  const table = registeredCommands(usage);
  const entry = table.get(command);
  if (entry === undefined) {
    return {
      registered: false,
      reason:
        `\`wcag ${command}\` is not a registered command — the CLI offers ` +
        `${[...table.keys()].sort().join(', ')}. Emitting it anyway is how an operator is told to run ` +
        `something that does not exist. This line reappears as a command when \`${command}\` is registered.`,
    };
  }
  const unknownFlags = args.filter((a) => a.startsWith('--') && !entry.flags.has(a));
  if (unknownFlags.length > 0) {
    return {
      registered: false,
      reason:
        `\`wcag ${command}\` does not take ${unknownFlags.join(', ')} — it takes ` +
        `${[...entry.flags].sort().join(', ')}.`,
    };
  }
  return { registered: true, rendered: ['pnpm', 'exec', 'wcag', command, ...args].join(' ') };
}
