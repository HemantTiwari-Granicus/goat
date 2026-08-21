/**
 * `@wcag-bot/watcher` — the comment + state watcher of TICKET-CALIBRATION §7.
 *
 * It reads the two surfaces a human verdict arrives on (the PR thread and the
 * Jira ticket, plus the Phase-A notes channel that stands in for the first), and
 * turns what it finds into exactly one of the driver's documented human-driven
 * transitions. §3b says why it has to exist before the first PR opens: *"no
 * interactive session can sit at a QE gate that fires days after merge."*
 *
 * Three things it never does, each enforced by shape rather than by discipline:
 *
 *  - **It never writes to a surface.** `WatchSource` has one method and it reads.
 *    Replying on a PR or a ticket is publication, needs a `HumanAuthorization`,
 *    and lives on the driver's `PublicationPort`.
 *  - **It never holds a credential** (NORTH-STAR §9). The GitHub source starts
 *    `gh`; the Jira source takes a reader port supplied by the wiring.
 *  - **It never guesses.** A comment it cannot read parks the ticket, and a
 *    parked ticket stops polling until a human settles it.
 */

export * from './errors.js';
export * from './observation.js';
export * from './directive.js';
export * from './decide.js';
export * from './journal.js';
export * from './gateway.js';
export * from './adapter.js';
export * from './watcher.js';
export * from './process.js';
export * from './sources/notes.js';
export * from './sources/github.js';
export * from './sources/jira.js';
