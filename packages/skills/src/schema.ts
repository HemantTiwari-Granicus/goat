/**
 * Skill file format — one curated knowledge pack per hard interactive class.
 *
 * Anatomy matches LEARNING.md §4. Skills are human-reviewed like code; the
 * `reviewStatus` header marks DRAFT until a human signs off. Verification never
 * reads these files (§0): a wrong skill can waste a model attempt and must be
 * structurally unable to cause a false PASS.
 */
import { z } from 'zod';

/** Soft ceiling on `guidance` alone (LEARNING §4: ≤8 KB). */
export const MAX_GUIDANCE_BYTES = 8 * 1024;

export const SkillReviewStatusSchema = z.enum(['DRAFT', 'REVIEWED']);
export type SkillReviewStatus = z.infer<typeof SkillReviewStatusSchema>;

/**
 * Every object schema in this file is `.strict()`. Zod's default `z.object()`
 * silently *strips* a key it does not recognise rather than rejecting it — so
 * a typo'd field name (`testableClaim` for `testableClaims`) used to parse
 * cleanly, with the typo'd content discarded and the real field fall back to
 * empty. `.strict()` turns any unrecognised key, at any nesting level, into a
 * hard parse failure instead. Checked on every nested object here, not just
 * the top level — the same silent-strip is reachable through `sources[]`,
 * `antiPatterns[]`, `testableClaims[]`/`lore[]`, and `appliesTo`.
 */
export const SkillSourceSchema = z
  .object({
    /** Normative first: WAI-ARIA, APG, HTML-AAM, ARIA-AT. */
    title: z.string().min(1),
    url: z.string().url().optional(),
    /** ISO date the claim was checked against this source. */
    retrieved: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Optional: which package/corpus pins the source (e.g. aria-at-data pattern). */
    vendorRef: z.string().min(1).optional(),
  })
  .strict();
export type SkillSource = z.infer<typeof SkillSourceSchema>;

export const SkillClaimSchema = z
  .object({
    id: z.string().min(1),
    claim: z.string().min(1),
    /** How the oracle can decide this, when testable. */
    oracle: z.string().min(1).optional(),
  })
  .strict();
export type SkillClaim = z.infer<typeof SkillClaimSchema>;

export const SkillAntiPatternSchema = z
  .object({
    id: z.string().min(1),
    summary: z.string().min(1),
    /** Ticket or measured case that proved it, when known. */
    evidence: z.string().min(1).optional(),
  })
  .strict();
export type SkillAntiPattern = z.infer<typeof SkillAntiPatternSchema>;

export const SkillAppliesToSchema = z
  .object({
    ruleKeys: z.array(z.string().min(1)).min(1),
    /** Optional §1 fingerprint glob patterns; unused in S0 beyond the field. */
    fingerprintPatterns: z.array(z.string().min(1)).optional(),
  })
  .strict();
export type SkillAppliesTo = z.infer<typeof SkillAppliesToSchema>;

export const SkillSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .regex(/^[a-z][a-z0-9-]*$/, 'skill id: kebab-case starting with a letter'),
    /**
     * Review bar (LEARNING §8 decision 4): DRAFT until a human reviews at the
     * same bar as a codemod promotion. User review window: 2026-08-14/15.
     */
    reviewStatus: SkillReviewStatusSchema,
    reviewNote: z.string().min(1).optional(),
    appliesTo: SkillAppliesToSchema,
    sources: z.array(SkillSourceSchema).min(1),
    guidance: z.string().min(1),
    antiPatterns: z.array(SkillAntiPatternSchema).min(1),
    /**
     * `atNotes`, `testableClaims` and `lore` are REQUIRED arrays, not
     * `.default([])`. A defaulted field makes "the author wrote none" and
     * "the key is absent" produce the identical `[]` in the parsed object —
     * indistinguishable whether the absence was a typo, a plain omission, or
     * a deliberate choice. Requiring the key forces every skill file to spell
     * an empty list out explicitly (`"testableClaims": []`), so the only way
     * to reach `[]` here is to have written it: a reviewable, greppable fact
     * in the JSON, matching LEARNING.md §8 decision 4's "rare and justified"
     * bar for a skill with zero testable claims rather than a silent gap.
     */
    atNotes: z.array(z.string().min(1)),
    /** Claims the oracle can decide; each gets a fixture calibration. */
    testableClaims: z.array(SkillClaimSchema),
    /** Kept knowledge that cannot be calibrated yet; never silently promoted. */
    lore: z.array(SkillClaimSchema),
  })
  .strict()
  .superRefine((skill, ctx) => {
    const bytes = Buffer.byteLength(skill.guidance, 'utf8');
    if (bytes > MAX_GUIDANCE_BYTES) {
      ctx.addIssue({
        code: 'custom',
        path: ['guidance'],
        message: `guidance is ${bytes} bytes; ceiling is ${MAX_GUIDANCE_BYTES}`,
      });
    }
  });

export type Skill = z.infer<typeof SkillSchema>;

export class SkillValidationError extends Error {
  constructor(
    message: string,
    readonly issues: readonly { path: string; message: string }[],
  ) {
    super(message);
    this.name = 'SkillValidationError';
  }
}

export function parseSkill(input: unknown): Skill {
  const result = SkillSchema.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues.map((i) => ({
      path: i.path.join('.') || '<root>',
      message: i.message,
    }));
    throw new SkillValidationError(
      `invalid skill: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`,
      issues,
    );
  }
  return result.data;
}
