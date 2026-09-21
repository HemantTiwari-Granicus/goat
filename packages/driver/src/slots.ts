import { SlotNotReadyError } from './errors.js';
import { cloneJson, deepFreeze, type JsonValue } from './json.js';

/**
 * Stage-scoped context contracts — the mechanism that keeps the re-reading tax
 * dead (TICKET-CALIBRATION §9, "Adopted from the critique beyond the levers";
 * SESSION-REPORT-cost-critique §2.1).
 *
 * The run's data lives in named *slots*. A stage never receives the run; it
 * receives a projection containing exactly the slots its role contracts for,
 * deep-copied to plain data and frozen. State files are the only inter-stage
 * channel, and **nobody sees the batch history**.
 *
 * The enforcement is structural in three independent ways, because any one of
 * them alone is a convention:
 *
 *  1. `batchHistory` is excluded from `ContractableSlot` at the type level, so a
 *     contract cannot even name it.
 *  2. `projectStageView` builds a *new* null-prototype object holding only the
 *     contracted slots. The data outside the contract is not hidden behind a
 *     guard — it is absent. There is no reference to reach it by.
 *  3. Slot values are deep-copied through `cloneJson`, which refuses anything
 *     that is not plain JSON. A closure, a class instance or a getter bound to
 *     the run state cannot travel through a slot, so a view cannot be widened by
 *     smuggling a live object into one.
 */
export interface RunSlots {
  /** Frozen before authoring, checked against config on every resume. */
  acceptanceContract: JsonValue;
  /** Preserved independent observation reports; absence is explicit unmeasured data. */
  readerEvidence: JsonValue;
  /** The ticket record: key, url, title, body. */
  ticket: JsonValue;
  /** The rule/pattern catalogue triage classifies against. */
  catalogue: JsonValue;
  /** What triage concluded. Carried between stages; contracted for by none of them. */
  triageOutcome: JsonValue;
  /** The rendered brief the fix job runs on. */
  brief: JsonValue;
  /** The frozen AssertionSpec, as opaque JSON — the driver never interprets it. */
  spec: JsonValue;
  /** ARCHITECTURE §5's feedback contract: the failing assertions, never a count. */
  failingAssertions: JsonValue;
  /** Baseline oracle outcome, captured for evidence output. */
  baselineOracle: JsonValue;
  /** Verify oracle outcome, captured for evidence output. */
  verifyOracle: JsonValue;
  /** The unified diff under review. */
  diff: JsonValue;
  /** The fixer's job summary, including the files it reported writing. */
  fixJob: JsonValue;
  /** The refutation charter (CURSOR-PLAYBOOK §3). */
  charter: JsonValue;
  /** The refuter's typed output. */
  refutation: JsonValue;
  /** `git diff --stat`, verbatim. */
  diffStat: JsonValue;
  /** Gate names and exit codes. */
  gateExitCodes: JsonValue;
  /** Evidence write receipt (directory + files), once written. */
  evidenceReceipt: JsonValue;
  /**
   * Campaign-wide history across tickets. Present in the run so that "no stage
   * can reach it" is a claim with teeth, and excluded from `ContractableSlot`
   * so that no stage contract can list it. This is the slot the quadratic
   * re-read tax was made of.
   */
  batchHistory: JsonValue;
}

export type SlotName = keyof RunSlots;

/** Every slot a stage contract may name. `batchHistory` is not one of them. */
export type ContractableSlot = Exclude<SlotName, 'batchHistory'>;

export type StageRole = 'triage' | 'fixer' | 'refuter' | 'adjudicator';

/**
 * Per-role reads, verbatim from TICKET-CALIBRATION §9: triage sees
 * ticket+catalogue; fixer sees brief+spec+failing assertions; refuter sees
 * diff+charter; adjudicator sees refutation+diff-stat+exit codes.
 */
export const STAGE_CONTRACTS = {
  triage: ['ticket', 'catalogue'],
  fixer: ['brief', 'spec', 'failingAssertions'],
  refuter: ['diff', 'charter'],
  adjudicator: ['refutation', 'diffStat', 'gateExitCodes'],
} as const satisfies Record<StageRole, readonly ContractableSlot[]>;

export type StageView<R extends StageRole> = Readonly<
  Pick<RunSlots, (typeof STAGE_CONTRACTS)[R][number]>
>;

/** The run's slot store. Only the driver holds one; a stage never sees it. */
export type SlotStore = Partial<Record<SlotName, JsonValue>>;

/**
 * Build a stage's view. This is the only function that turns run data into
 * something a stage can read, and it copies rather than exposes.
 *
 * A caller who tries to widen the view finds nothing to widen: the returned
 * object has a null prototype, exactly the contracted own keys and no others,
 * is deeply frozen, and shares no object identity with the store.
 */
export function projectStageView<R extends StageRole>(role: R, store: SlotStore): StageView<R> {
  const contract: readonly ContractableSlot[] = STAGE_CONTRACTS[role];
  const view = Object.create(null) as Record<string, JsonValue>;
  for (const slot of contract) {
    if (!Object.prototype.hasOwnProperty.call(store, slot) || store[slot] === undefined) {
      throw new SlotNotReadyError(role, slot);
    }
    view[slot] = cloneJson(store[slot], `${role}.${slot}`);
  }
  return deepFreeze(view) as StageView<R>;
}

/**
 * Write a slot. Values are validated as plain JSON *on the way in*, so a
 * non-serialisable value is rejected at the site that produced it rather than
 * later, at the projection, where the blame is harder to place.
 */
export function putSlot(store: SlotStore, slot: SlotName, value: unknown): void {
  store[slot] = cloneJson(value, `slot.${slot}`);
}
