/**
 * Parse and validate — the only enforcement that exists for these two shapes.
 *
 * Both functions return a `ParseResult`, never throw and never coerce.
 * `JSON.parse` on garbage throws; a caller who forgets a `try`/`catch` around
 * that would crash a driver loop over one bad report. `safeParse` avoids that
 * class entirely, and the discriminated `ParseResult` return type forces every
 * call site to check `.ok` before touching `.value` — there is no accidental
 * "assume it parsed" path through the type system.
 *
 * **"Never throws" is enforced, not just documented (Advisory 4).** Both
 * entry points run their whole body through {@link safely}. The parameter
 * type is `unknown`, not "a JSON string or a plain object" — a caller can
 * legally hand this a Proxy with a throwing `get`/`has` trap, a revoked
 * Proxy, or a plain object with a throwing getter on a field zod reads while
 * walking the shape. None of those arise from `JSON.parse`'s own output, but
 * all of them are legal `unknown` values, and none of them are hypothetical:
 * `zod`'s `safeParse` does not guard against a hostile input object reading
 * its own properties — it throws synchronously, uncaught, exactly like
 * `JSON.parse` on garbage text does. Without the wrapper that throw would
 * come out of `parseJobReport`/`parseRefuteReport` themselves, which is the
 * same "crash a driver loop over one bad report" failure this module exists
 * to prevent, just from a source other than `JSON.parse`. See
 * `test/job-report.test.ts` and `test/refute-report.test.ts`'s "never
 * throws — even for a hostile object" blocks.
 */
import {
  EvidenceReportSchema,
  JobReportSchema,
  RefuteReportSchema,
  type EvidenceReport,
  type JobReport,
  type RefuteReport,
} from './schema.js';
import type { ParseFailure, ParseResult } from './errors.js';

/**
 * Run a parse body and convert any thrown error into a typed
 * {@link ParseFailure} instead of letting it escape. See the file header —
 * this is what makes "never throws" true for hostile `unknown` input, not
 * just for the `JSON.parse`-on-garbage-text case `coerceToUnknownRecord`
 * already handled on its own.
 */
function safely<T>(run: () => ParseResult<T>): ParseResult<T> {
  try {
    return run();
  } catch (err) {
    return {
      ok: false,
      issues: [{ path: '', message: `threw during validation: ${err instanceof Error ? err.message : String(err)}` }],
    };
  }
}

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
  return safely(() => {
    const parsed = coerceToUnknownRecord(input);
    if (!parsed.ok) return parsed.failure;
    return toResult(JobReportSchema.safeParse(parsed.value));
  });
}

/** Validate a refuter's report. Same contract as {@link parseJobReport}. */
export function parseRefuteReport(input: unknown): ParseResult<RefuteReport> {
  return safely(() => {
    const parsed = coerceToUnknownRecord(input);
    if (!parsed.ok) return parsed.failure;
    return toResult(RefuteReportSchema.safeParse(parsed.value));
  });
}

/**
 * Validate a local browser/reader evidence handoff. The envelope is kept
 * separate from {@link JobReport}: legacy job reports can remain useful while
 * an observation task still requires all five explicitly labelled lanes.
 */
export function parseEvidenceReport(input: unknown): ParseResult<EvidenceReport> {
  return safely(() => {
    const parsed = coerceToUnknownRecord(input);
    if (!parsed.ok) return parsed.failure;
    return toResult(EvidenceReportSchema.safeParse(parsed.value));
  });
}

/** Alias for callers that name the envelope an observation report. */
export const parseObservationReport = parseEvidenceReport;

/**
 * Turns a JSON string into a value for zod to judge, without ever guessing at
 * what a non-string, non-JSON input "probably meant". A string that is not
 * valid JSON is a typed failure with the parse error attached; anything that
 * is already an object/array/primitive passes through untouched.
 *
 * **Known gap, deliberately not closed here (Advisory 7).** This uses the
 * platform `JSON.parse`, which resolves duplicate object keys last-write-wins
 * with no signal that a collision happened:
 * `'{"leftOpen":["a real gap"],"leftOpen":[]}'` parses to `{ leftOpen: [] }`,
 * silently discarding the first value. A report that states the honest
 * answer once and an empty `[]` a second time for the same key — accidental
 * duplication, or not — has that overwrite happen invisibly, upstream of
 * every check in `schema.ts`/`verdict.ts`. Closing this needs a
 * duplicate-key-aware parse: a custom tokenizer, or a library. `JSON.parse`'s
 * `reviver` cannot help, since it runs per-key on the already-collapsed
 * object, after duplicates are gone, not during tokenization. Judged not
 * worth the added parsing surface for this repair pass — see the
 * accompanying report doc for the reasoning — but the gap is real, tested (see
 * `test/job-report.test.ts`'s "duplicate JSON keys" block, which pins today's
 * last-write-wins behaviour), and now on the record instead of a silent
 * absence.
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
