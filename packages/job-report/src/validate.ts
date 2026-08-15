/**
 * Parse and validate — the only enforcement that exists for these two shapes.
 *
 * Both functions return a `ParseResult`, never throw and never coerce.
 * `JSON.parse` on garbage throws; a caller who forgets a `try`/`catch` around
 * that would crash a driver loop over one bad report. `safeParse` avoids that
 * class entirely, and the discriminated `ParseResult` return type forces every
 * call site to check `.ok` before touching `.value` — there is no accidental
 * "assume it parsed" path through the type system.
 */
import { JobReportSchema, RefuteReportSchema, type JobReport, type RefuteReport } from './schema.js';
import type { ParseFailure, ParseResult } from './errors.js';

/** Shape of `ZodType#safeParse`'s return value — named locally so this file does not pin a zod internal type name. */
type SafeParseLike<T> =
  | { readonly success: true; readonly data: T }
  | {
      readonly success: false;
      readonly error: { readonly issues: ReadonlyArray<{ readonly path: readonly PropertyKey[]; readonly message: string }> };
    };

function toResult<T>(result: SafeParseLike<T>): ParseResult<T> {
  if (result.success) return { ok: true, value: result.data };
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    })),
  };
}

/**
 * Validate a build job's report. `input` may be a parsed object OR a JSON
 * string — a job's stdout is text, and forcing every caller to `JSON.parse`
 * first just moves the "what if it's not JSON" failure mode outside this
 * function's typed handling.
 */
export function parseJobReport(input: unknown): ParseResult<JobReport> {
  const parsed = coerceToUnknownRecord(input);
  if (!parsed.ok) return parsed.failure;
  return toResult(JobReportSchema.safeParse(parsed.value));
}

/** Validate a refuter's report. Same contract as {@link parseJobReport}. */
export function parseRefuteReport(input: unknown): ParseResult<RefuteReport> {
  const parsed = coerceToUnknownRecord(input);
  if (!parsed.ok) return parsed.failure;
  return toResult(RefuteReportSchema.safeParse(parsed.value));
}

/**
 * Turns a JSON string into a value for zod to judge, without ever guessing at
 * what a non-string, non-JSON input "probably meant". A string that is not
 * valid JSON is a typed failure with the parse error attached; anything that
 * is already an object/array/primitive passes through untouched.
 */
function coerceToUnknownRecord(input: unknown): { ok: true; value: unknown } | { ok: false; failure: ParseFailure } {
  if (typeof input !== 'string') return { ok: true, value: input };
  try {
    return { ok: true, value: JSON.parse(input) };
  } catch (err) {
    return {
      ok: false,
      failure: {
        ok: false,
        issues: [{ path: '', message: `not valid JSON: ${err instanceof Error ? err.message : String(err)}` }],
      },
    };
  }
}
