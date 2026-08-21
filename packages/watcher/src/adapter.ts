import { parseCheckpoint, type Campaign, type CheckpointStore, type TicketDriver, type TicketState } from '@wcag-bot/driver';
import { InvalidWatchConfigError } from './errors.js';
import type { TicketGateway } from './gateway.js';

/**
 * The one place `@wcag-bot/watcher` and `@wcag-bot/driver` are joined.
 *
 * This function is also the **compile-time proof** that the two agree. Every
 * method below forwards to a `TicketDriver` method of the same name and
 * signature, so if the driver ever renames one, changes an argument or widens
 * `recordHumanFalsePass` away from `Promise<never>`, this file stops compiling —
 * `pnpm typecheck` catches it, rather than a timer discovering it at three in
 * the morning against a real PR.
 */
export function driverGateway(
  driver: TicketDriver,
  campaign: Campaign,
  currentState: () => Promise<TicketState>,
): TicketGateway {
  return {
    // The campaign, not the driver, owns the latch — and it has to be asked
    // directly, because the watcher's other read (`currentState`) goes to the
    // checkpoint store and never passes through a driver method.
    async assertRunnable() {
      campaign.assertRunnable();
    },
    currentState,
    // Arrow wrappers rather than bare method references: `TicketDriver` keeps
    // its collaborators in `#private` fields, so a detached method loses `this`
    // and throws on the first field access.
    prCommentRework: () => driver.prCommentRework(),
    qeFailsRework: () => driver.qeFailsRework(),
    humanApproves: () => driver.humanApproves(),
    humanRejects: (label: string) => driver.humanRejects(label),
    qePasses: () => driver.qePasses(),
    recordHumanFalsePass: (detectedBy, finding) => driver.recordHumanFalsePass(detectedBy, finding),
  };
}

/**
 * Read a ticket's state from its checkpoint.
 *
 * The watcher needs the durable answer, not a live object's. `TicketDriver.state`
 * is a synchronous getter over in-memory state and a freshly constructed driver
 * reads `INTAKE` until one of its methods loads the checkpoint — and the whole
 * reason this component exists is that the driver process which last touched
 * this ticket exited days ago.
 *
 * **A ticket with no checkpoint throws.** It has never run, so a watcher polling
 * it is a wiring mistake; answering `INTAKE` would let the mistake look like a
 * ticket quietly waiting its turn.
 */
export function checkpointState(checkpoints: CheckpointStore, ticketKey: string): () => Promise<TicketState> {
  return async () => {
    const raw = await checkpoints.read(ticketKey);
    if (raw === null) {
      throw new InvalidWatchConfigError(`no checkpoint for ${ticketKey}: a watcher cannot poll a ticket that has never run`);
    }
    return parseCheckpoint(raw).state;
  };
}
