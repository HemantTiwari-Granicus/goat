import { InvalidFieldError, MissingFieldError } from './errors.js';

/**
 * Difficulty. **There is no separate campaign tier** — Shri's decision,
 * 2026-08-22, closing the open question the 2026-08-21 refutation ended on.
 *
 * Gate 0's `prediction.difficulty` and what the ten-ticket plan calls the
 * ticket's "tier" are one concept, so there is one field. The consequence is
 * stated where it lands: the scorecard cannot grade a difficulty prediction
 * against a difficulty outcome, because the operator supplies both. See
 * `scorecard.ts`.
 */
export type Difficulty = 'easy' | 'medium' | 'hard';

/** Selection order, and the order the batch runs in (batch-two §2 step 3). */
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

/**
 * The closed set, enforced.
 *
 * Finding 3 of the refutation: the guard was `if (input.tier === undefined)`, so
 * `'catastrophic'`, `''`, `null`, `0` and `{}` each came back with a confident
 * dollar figure labelled as derived from the difficulty. Absent and inadmissible
 * are separate refusals because they need different operator actions.
 */
export function requireDifficulty(path: string, value: unknown): Difficulty {
  if (value === undefined || value === null) {
    throw new MissingFieldError(path, `expected one of ${DIFFICULTIES.join(', ')}`);
  }
  if (typeof value !== 'string' || !(DIFFICULTIES as readonly string[]).includes(value)) {
    throw new InvalidFieldError(path, value, `expected one of ${DIFFICULTIES.join(', ')}`);
  }
  return value as Difficulty;
}
