/**
 * Typed refusals. Standing rule 3: fail closed on anything unverifiable, with a
 * typed refusal carrying evidence. Every error here carries the evidence a human
 * needs to act, because every one of them ends a headless run — there is no
 * operator watching a log line.
 */

/** Base class so a caller can distinguish "the driver refused" from "the driver crashed". */
export class DriverError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** A (state, trigger) pair that the ARCHITECTURE §6 table does not contain. */
export class IllegalTransitionError extends DriverError {
  constructor(
    readonly from: string,
    readonly trigger: string,
    readonly legalTriggers: readonly string[],
  ) {
    super(
      `illegal transition: no edge leaves ${from} on trigger '${trigger}'. ` +
        `Legal triggers from ${from}: ${legalTriggers.length ? legalTriggers.join(', ') : '(none — terminal state)'}`,
    );
  }
}

/**
 * A checkpoint written by a schema version this build does not know. Never
 * best-effort parsed: a driver that guesses at a foreign checkpoint resumes a
 * ticket into a state nobody wrote.
 */
export class UnknownCheckpointVersionError extends DriverError {
  constructor(
    readonly found: unknown,
    readonly expected: number,
  ) {
    super(
      `checkpoint schemaVersion ${JSON.stringify(found)} is not ${expected}; refusing to parse. ` +
        `Migrate the checkpoint or start the ticket from INTAKE.`,
    );
  }
}

/** A checkpoint of the right version whose contents do not validate. */
export class MalformedCheckpointError extends DriverError {
  constructor(readonly detail: string) {
    super(`malformed checkpoint: ${detail}`);
  }
}

/** A stage asked for a slot that has not been populated yet. */
export class SlotNotReadyError extends DriverError {
  constructor(
    readonly role: string,
    readonly slot: string,
  ) {
    super(`stage '${role}' contracts for slot '${slot}', which has not been populated`);
  }
}

/**
 * Something that is not plain JSON was placed in a slot. This is a security
 * property, not a serialisation nicety: a live object (closure, class instance,
 * accessor bound to the run state) is a reference by which a stage could reach
 * data outside its contract. Slots carry data, never references.
 */
export class NonSerializableSlotError extends DriverError {
  constructor(
    readonly path: string,
    readonly typeName: string,
  ) {
    super(
      `slot value at '${path}' is a ${typeName}, which is not plain JSON. ` +
        `Slots are the only inter-stage channel and they carry data, never live references.`,
    );
  }
}

/** The campaign is halted. Nothing runs until a human clears the line by hand. */
export class CampaignHaltedError extends DriverError {
  constructor(
    readonly haltedAt: string,
    readonly reason: string,
    readonly evidence: string,
  ) {
    super(
      `STOP THE LINE — campaign halted at ${haltedAt}: ${reason}\n${evidence}\n` +
        `This is not recoverable in code. A human must review the false pass and remove the halt record.`,
    );
  }
}

/** The per-ticket budget cap would be crossed by the call that is about to be made. */
export interface BudgetExceededContext {
  readonly dimension: 'tokens' | 'usd';
  readonly capTokens: number;
  readonly committedTokens: number;
  readonly reservedTokens: number;
  readonly requestedTokens: number;
  readonly capUsd: number;
  readonly committedUsd: number;
  readonly reservedUsd: number;
  readonly requestedUsd: number;
}

export class BudgetExceededError extends DriverError {
  readonly dimension: 'tokens' | 'usd';
  readonly capTokens: number;
  readonly committedTokens: number;
  readonly reservedTokens: number;
  readonly requestedTokens: number;
  readonly capUsd: number;
  readonly committedUsd: number;
  readonly reservedUsd: number;
  readonly requestedUsd: number;

  constructor(context: BudgetExceededContext) {
    const dimensionLabel = context.dimension === 'tokens' ? 'token' : 'dollar';
    super(
      `per-ticket ${dimensionLabel} budget exceeded: ` +
        `tokens cap ${context.capTokens}, committed ${context.committedTokens}, reserved ${context.reservedTokens}, ` +
        `request ${context.requestedTokens}; ` +
        `dollars cap ${context.capUsd}, committed ${context.committedUsd}, reserved ${context.reservedUsd}, ` +
        `request ${context.requestedUsd}. ` +
        `The ticket escalates; work is never silently truncated and verification is never degraded.`,
    );
    this.dimension = context.dimension;
    this.capTokens = context.capTokens;
    this.committedTokens = context.committedTokens;
    this.reservedTokens = context.reservedTokens;
    this.requestedTokens = context.requestedTokens;
    this.capUsd = context.capUsd;
    this.committedUsd = context.committedUsd;
    this.reservedUsd = context.reservedUsd;
    this.requestedUsd = context.requestedUsd;
  }
}

/** A judgment verdict that does not demonstrate engagement with the packet. */
export class VacuousJudgmentError extends DriverError {
  constructor(readonly detail: string) {
    super(`judgment verdict rejected as vacuous: ${detail}`);
  }
}

/** The same rationale text came back for two structurally different packets. */
export class ConstantRationaleError extends DriverError {
  constructor(readonly rationale: string) {
    super(
      `two different adjudication packets produced a byte-identical rationale: ` +
        `${JSON.stringify(rationale.slice(0, 120))}. That is the signature of a caller that is not ` +
        `reading the packet. Escalating rather than trusting the verdict.`,
    );
  }
}

/** A config object carrying a key this build does not define. */
export class UnknownConfigKeyError extends DriverError {
  constructor(readonly keys: readonly string[]) {
    super(
      `unknown driver config key(s): ${keys.join(', ')}. ` +
        `Config is a closed set; an unrecognised key is rejected rather than ignored, because an ` +
        `ignored key reads like a setting that took effect.`,
    );
  }
}

/** A config value outside its legal range. */
export class InvalidConfigError extends DriverError {
  constructor(readonly detail: string) {
    super(`invalid driver config: ${detail}`);
  }
}

/**
 * NORTH-STAR §9: nothing is pushed and no PR is opened without the user's
 * authorization. The shipped publication port is this refusal.
 */
export class GovernanceRefusalError extends DriverError {
  constructor(readonly operation: string) {
    super(
      `'${operation}' is not implemented. NORTH-STAR §9: nothing is pushed and no PR is opened ` +
        `without the user's authorization. Wiring a real implementation is a separate, reviewed change.`,
    );
  }
}

/** A stage produced an outcome the driver cannot act on. */
export class StageContractViolationError extends DriverError {
  constructor(
    readonly stage: string,
    readonly detail: string,
  ) {
    super(`stage '${stage}' violated its contract: ${detail}`);
  }
}
