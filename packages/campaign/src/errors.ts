/**
 * Typed refusals. Standing rule 3: fail closed on anything unverifiable, with a
 * typed refusal carrying evidence.
 *
 * Every refusal here ends with what the operator has to change, because the
 * operator is holding a backlog file and nothing else. A refusal that says only
 * "invalid" costs a round trip to the source.
 */

/** Base class so a caller can distinguish "the campaign refused" from "it crashed". */
export class CampaignError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/**
 * A required field is absent. The field is named because the alternative — a
 * value borrowed from a neighbouring field — is how a frozen prediction ends up
 * being the operator's own input handed back to them.
 */
export class MissingFieldError extends CampaignError {
  constructor(
    readonly path: string,
    readonly detail: string,
  ) {
    super(`'${path}' is required and absent: ${detail}`);
  }
}

/**
 * A field is present but its value is outside the closed set it names.
 *
 * Separate from {@link MissingFieldError} on purpose: an absent difficulty and a
 * difficulty reading `catastrophic` need different operator actions, and a
 * single "bad difficulty" refusal makes the second look like the first.
 */
export class InvalidFieldError extends CampaignError {
  constructor(
    readonly path: string,
    readonly found: unknown,
    readonly detail: string,
  ) {
    super(`'${path}' is ${JSON.stringify(found)}, which is not admissible: ${detail}`);
  }
}

/**
 * A field the schema deliberately does not accept.
 *
 * Ignoring it silently is the defect: an operator who wrote `tier: "hard"` and
 * saw no complaint believes the run read it. Difficulty and tier are one
 * concept (Shri, 2026-08-22), so `tier` is not a synonym to absorb — it is a
 * field to reject with the move instruction attached.
 */
export class RejectedFieldError extends CampaignError {
  constructor(
    readonly path: string,
    readonly instruction: string,
  ) {
    super(`'${path}' is not part of this schema. ${instruction}`);
  }
}

/** A string field whose value renders as nothing. See `requireVisibleText`. */
export class BlankFieldError extends CampaignError {
  constructor(
    readonly path: string,
    readonly found: unknown,
  ) {
    super(
      `'${path}' is ${JSON.stringify(found)}, which renders as nothing. ` +
        `A field made of whitespace or invisible codepoints looks filled in and asserts nothing; ` +
        `it is worse than an absent field, because nothing downstream can tell it was never written.`,
    );
  }
}

/**
 * A model id the active price schedule has no rate for.
 *
 * Guessing a rate from a neighbouring model is the shape of finding 7: an
 * unmeasured number filed beside measured ones with nothing marking it apart.
 */
export class UnpricedModelError extends CampaignError {
  constructor(
    readonly model: string,
    readonly scheduleId: string,
    readonly priced: readonly string[],
  ) {
    super(
      `price schedule '${scheduleId}' has no rate for model '${model}'. ` +
        `Priced models: ${priced.join(', ')}. A rate is never inferred from a neighbouring model — ` +
        `add the row with its own provenance, or the dollar is not accounted.`,
    );
  }
}

/** A measured prior that cannot be a measurement of a run that happened. */
export class InadmissiblePriorError extends CampaignError {
  constructor(readonly detail: string) {
    super(`measured prior rejected: ${detail}`);
  }
}

/** The selection could not be made. Carries which of the two causes it was. */
export class SelectionRefusedError extends CampaignError {
  constructor(
    // Not named `cause`: `Error.cause` already exists and shadowing it makes the
    // refusal's own reason and an underlying error indistinguishable.
    readonly refusalCause: 'no-candidate-marked' | 'marked-candidate-outside-window' | 'empty-backlog',
    readonly detail: string,
  ) {
    super(`selection refused (${refusalCause}): ${detail}`);
  }
}

/** The backlog file is not the shape the selector reads. */
export class BacklogFormatError extends CampaignError {
  constructor(readonly detail: string) {
    super(`backlog file is not readable as a campaign backlog: ${detail}`);
  }
}
