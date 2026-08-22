import { requireDifficulty, type Difficulty } from './difficulty.js';
import { InvalidFieldError, MissingFieldError, RejectedFieldError } from './errors.js';
import { requireVisibleText } from './text.js';

/**
 * The classify verdict the scorecard freezes.
 *
 * These three words are the **plans'** vocabulary, not a type imported from
 * gate 0: gate 0 emits a key from the 34-key namespace (`act:*`, `pattern:*`,
 * `abstain:*`), and `NOT_COVERED` is what the batch-two plan calls a ticket whose
 * defect that namespace does not cover — the deliberately-uncovered seat that
 * keeps a batch from being cherry-picked (batch-two §2 step 3). Saying so here
 * rather than pretending the set was imported.
 */
export type ClassifyVerdict = 'COVERED' | 'NOT_COVERED' | 'ABSTAIN';

export const CLASSIFY_VERDICTS: readonly ClassifyVerdict[] = ['COVERED', 'NOT_COVERED', 'ABSTAIN'];

/** The four verification planes (CLAUDE.md standing rule 1 — Shri's own list). */
export type VerifierPlane = 'ARIA' | 'keyboard' | 'VoiceOver' | 'functionality';

export const VERIFIER_PLANES: readonly VerifierPlane[] = ['ARIA', 'keyboard', 'VoiceOver', 'functionality'];

/**
 * The frozen §3.2 prediction block: written before any fix work, graded after
 * (batch-two §5 step 3).
 */
export interface FrozenPrediction {
  readonly classifyVerdict: ClassifyVerdict;
  readonly difficulty: Difficulty;
  readonly planes: readonly VerifierPlane[];
  readonly fixLocation: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse the frozen prediction, and **only** the frozen prediction.
 *
 * Finding 5 of the refutation was two silent fall-throughs —
 * `isRecord(predictionRaw) ? predictionRaw : raw` and
 * `predictionRecord['difficulty'] ?? raw['tier']` — which filled the frozen
 * prediction from the operator's own input. Prediction-versus-outcome then grades
 * the operator against themselves and looks accurate.
 *
 * The structural fix is the signature: this function receives the prediction
 * object and nothing else, so there is no enclosing record for a fallback to
 * reach into. There is no `??` below, and a missing field is a refusal that names
 * the field.
 */
export function parseFrozenPrediction(path: string, raw: unknown): FrozenPrediction {
  if (raw === undefined || raw === null) {
    throw new MissingFieldError(
      path,
      'the frozen prediction block is the whole point of the scorecard row; it is never inferred',
    );
  }
  if (!isRecord(raw)) {
    throw new InvalidFieldError(path, raw, 'expected an object with classifyVerdict, difficulty, planes, fixLocation');
  }

  rejectTier(path, raw);

  const verdictRaw = raw['classifyVerdict'];
  if (verdictRaw === undefined || verdictRaw === null) {
    throw new MissingFieldError(`${path}.classifyVerdict`, `expected one of ${CLASSIFY_VERDICTS.join(', ')}`);
  }
  if (typeof verdictRaw !== 'string' || !(CLASSIFY_VERDICTS as readonly string[]).includes(verdictRaw)) {
    throw new InvalidFieldError(
      `${path}.classifyVerdict`,
      verdictRaw,
      `expected one of ${CLASSIFY_VERDICTS.join(', ')}`,
    );
  }

  return {
    classifyVerdict: verdictRaw as ClassifyVerdict,
    difficulty: requireDifficulty(`${path}.difficulty`, raw['difficulty']),
    planes: parsePlanes(`${path}.planes`, raw['planes']),
    fixLocation: requireVisibleText(`${path}.fixLocation`, raw['fixLocation']),
  };
}

/**
 * `tier` is not a synonym for `difficulty` to absorb quietly — it is a field to
 * reject with the move instruction attached.
 *
 * Shri's decision, 2026-08-22: difficulty and tier are one concept, so the field
 * disappears from the schema. Silently ignoring it re-creates finding 5 from the
 * other side: the operator sets `tier`, sees no complaint, and believes the run
 * read the value it in fact discarded.
 */
export function rejectTier(path: string, raw: Record<string, unknown>): void {
  if (Object.hasOwn(raw, 'tier')) {
    throw new RejectedFieldError(
      `${path}.tier`,
      'Difficulty and tier are one concept (Shri, 2026-08-22) and there is no separate campaign ' +
        'tier. Move the value to prediction.difficulty and delete this key.',
    );
  }
}

function parsePlanes(path: string, raw: unknown): readonly VerifierPlane[] {
  if (raw === undefined || raw === null) {
    throw new MissingFieldError(path, `expected a non-empty array drawn from ${VERIFIER_PLANES.join(', ')}`);
  }
  if (!Array.isArray(raw)) {
    throw new InvalidFieldError(path, raw, `expected an array drawn from ${VERIFIER_PLANES.join(', ')}`);
  }
  // An empty planes list is the `expectedAssertionIds: []` shape: it reads as
  // "the planes were considered" while asserting nothing about any of them.
  if (raw.length === 0) {
    throw new InvalidFieldError(path, raw, 'an empty plane list claims nothing was applicable, which is a claim');
  }
  const planes: VerifierPlane[] = [];
  for (const [i, entry] of raw.entries()) {
    if (typeof entry !== 'string' || !(VERIFIER_PLANES as readonly string[]).includes(entry)) {
      throw new InvalidFieldError(`${path}[${i}]`, entry, `expected one of ${VERIFIER_PLANES.join(', ')}`);
    }
    if (planes.includes(entry as VerifierPlane)) {
      throw new InvalidFieldError(`${path}[${i}]`, entry, 'listed twice; a duplicated plane is a typo, not emphasis');
    }
    planes.push(entry as VerifierPlane);
  }
  return planes;
}
