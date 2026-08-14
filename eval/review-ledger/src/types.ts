/**
 * The review-verdict record: what a human decided about one bot-authored PR.
 *
 * This is the schema from the ticket, verbatim — field names are decided, not
 * open for redesign. This package records; it never infers, predicts, or
 * scores a verdict, and it never auto-populates `verdict`, `failureMode`, or
 * `reviewer`.
 *
 * Sibling of `packages/ledger` (which records run outcomes), not an extension
 * of it — a run outcome and a human verdict are different claims, and
 * conflating them would make both harder to reason about.
 */
import { z } from 'zod';

export const VERDICTS = ['accepted', 'accepted-with-changes', 'rejected'] as const;
export type Verdict = (typeof VERDICTS)[number];

/**
 * The seven failure modes this repo has actually observed (ticket table).
 * Do not add, rename, or "improve" these — report a missing one as a finding.
 */
export const FAILURE_MODES = [
  'wrong-fix',
  'incomplete',
  'out-of-scope',
  'style-violation',
  'regression',
  'wrong-layer',
  'unnecessary',
] as const;
export type FailureMode = (typeof FAILURE_MODES)[number];

const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const IsoUtcTimestamp = z.string().refine(
  (s) => ISO_UTC_RE.test(s) && !Number.isNaN(Date.parse(s)),
  { message: 'must be an ISO 8601 timestamp in UTC, e.g. 2026-08-14T12:00:00.000Z' },
);

export const TicketRefSchema = z
  .object({
    key: z.string().min(1),
    url: z.string().url(),
  })
  .strict();
export type TicketRef = z.infer<typeof TicketRefSchema>;

export const RunRefSchema = z
  .object({
    specId: z.string().min(1),
    compileKey: z.string().min(1),
    verifierVersion: z.string().min(1),
    provenance: z.string().min(1),
  })
  .strict();
export type RunRef = z.infer<typeof RunRefSchema>;

export const PrRefSchema = z
  .object({
    url: z.string().url(),
    draft: z.boolean(),
  })
  .strict();
export type PrRef = z.infer<typeof PrRefSchema>;

/** An identifier, not free prose: no line breaks, no leading/trailing space. */
const ReviewerId = z
  .string()
  .min(1)
  .refine((s) => !/[\r\n]/.test(s), { message: 'reviewer must be a single-line identifier' })
  .refine((s) => s === s.trim(), { message: 'reviewer must not have leading/trailing whitespace' });

const ReviewVerdictShape = z
  .object({
    schemaVersion: z.literal(1),
    verdictId: z.string().min(1),
    recordedAt: IsoUtcTimestamp,
    ticket: TicketRefSchema,
    run: RunRefSchema,
    pr: PrRefSchema,
    verdict: z.enum(VERDICTS),
    failureMode: z.enum(FAILURE_MODES).nullable(),
    reviewer: ReviewerId,
    notes: z.string(),
  })
  .strict();

/**
 * `failureMode` is required and non-null exactly when `verdict` is
 * `"rejected"` or `"accepted-with-changes"`, and must be `null` when
 * `verdict` is `"accepted"`. Enforced here, not left to callers, so both
 * directions of the mistake are refused the same way `record` refuses
 * everything else — before a single byte is written.
 */
export const ReviewVerdictSchema = ReviewVerdictShape.superRefine((v, ctx) => {
  if (v.verdict === 'accepted') {
    if (v.failureMode !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['failureMode'],
        message: 'failureMode must be null when verdict is "accepted"',
      });
    }
  } else if (v.failureMode === null) {
    ctx.addIssue({
      code: 'custom',
      path: ['failureMode'],
      message: `failureMode is required (non-null) when verdict is "${v.verdict}"`,
    });
  }
});

export type ReviewVerdict = z.infer<typeof ReviewVerdictShape>;

export class InvalidReviewVerdictError extends Error {
  constructor(
    message: string,
    readonly issues: readonly { readonly path: string; readonly message: string }[],
  ) {
    super(message);
    this.name = 'InvalidReviewVerdictError';
  }
}

/** Validate a candidate record. Throws `InvalidReviewVerdictError`; never coerces. */
export function parseReviewVerdict(raw: unknown): ReviewVerdict {
  const result = ReviewVerdictSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((i) => ({
      path: i.path.join('.') || '(root)',
      message: i.message,
    }));
    throw new InvalidReviewVerdictError(
      `refused: malformed review verdict — ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`,
      issues,
    );
  }
  return result.data as ReviewVerdict;
}
