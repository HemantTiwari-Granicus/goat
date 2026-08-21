import type { TicketState } from '@wcag-bot/driver';

/**
 * The driver, as the watcher needs it.
 *
 * Six of these seven methods are `TicketDriver`'s own human-driven transitions,
 * named and shaped identically, so a real driver satisfies this interface
 * structurally — `test/gateway-conformance.test.ts` proves that at compile time
 * rather than leaving it to a comment. The watcher takes a narrow port anyway
 * instead of importing the class, because a port is what keeps it honest about
 * scope: there is no `run()` here, no `openPullRequest`, no publication. The
 * watcher observes and reports a verdict; it never fixes and it never publishes.
 *
 * The seventh, `currentState`, is the one method the driver does not offer in a
 * form the watcher can use. `TicketDriver.state` is a synchronous getter over
 * in-memory state, and a freshly constructed driver reads `INTAKE` until one of
 * its methods loads the checkpoint. The watcher polls a ticket whose driver
 * process exited days ago, so it needs the durable answer — the checkpoint file
 * — and the adapter that wires the two together supplies it.
 */
export interface TicketGateway {
  /**
   * Refuse if the campaign is halted.
   *
   * `stopline.ts`: *"Every public driver entry point calls `assertRunnable()`
   * first, so swallowing the abort buys nothing."* A polling watcher is a public
   * entry point to the driver, and it is the one that runs unattended — so it
   * needs the same first line. Without it the watcher reads state straight off
   * the checkpoint, walks past the latch, and reports a halted campaign as
   * quiet on every tick.
   */
  assertRunnable(): Promise<void>;

  /** The state as the ticket's checkpoint records it, not as any live object holds it. */
  currentState(): Promise<TicketState>;

  /** TICKET-CALIBRATION §3a — a PR review comment re-enters the fix loop. */
  prCommentRework(): Promise<void>;
  /** TICKET-CALIBRATION §3b — QE failed; the bot picks the ticket up again. */
  qeFailsRework(): Promise<void>;
  /** ARCHITECTURE §6 — a human approved and merged. */
  humanApproves(): Promise<void>;
  /** ARCHITECTURE §6 — a human rejected, recorded with a failure-mode label. */
  humanRejects(failureModeLabel: string): Promise<void>;
  /** TICKET-CALIBRATION §3b — QE passed; the ledger row finalizes here. */
  qePasses(): Promise<void>;
  /**
   * NORTH-STAR rule 4. Never returns: it halts the campaign.
   *
   * The return type is `Promise<never>` because that is the driver's, and
   * widening it here would let a caller write code after the halt that looks
   * reachable.
   */
  recordHumanFalsePass(detectedBy: 'human' | 'qe-gate' | 'independent-sweep', finding: string): Promise<never>;
}
