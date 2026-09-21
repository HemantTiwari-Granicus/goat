import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import {
  VoiceOverCursorObservationSchema,
  VoiceOverPhraseObservationSchema,
} from '@wcag-bot/job-report';
import { z } from 'zod';

const visibleText = z.string().trim().min(1).regex(/[^\s\p{Cf}\p{Cc}]/u, 'must contain visible text');
const sha256 = z.string().regex(/^[a-f0-9]{64}$/, 'must be a lowercase SHA-256 digest');
const relativeArtifactPath = visibleText.superRefine((value, ctx) => {
  if (isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value) || value.includes('\\')) {
    ctx.addIssue({ code: 'custom', message: 'must be a portable path relative to artifactRoot' });
  }
  if (value.split('/').some(part => part === '..' || part === '')) {
    ctx.addIssue({ code: 'custom', message: 'must not contain traversal or empty path segments' });
  }
});

/** A content-addressed file selected by the trusted acceptance runner. */
export const AcceptanceArtifactPinSchema = z.object({
  path: relativeArtifactPath,
  sha256,
}).strict();
export type AcceptanceArtifactPin = z.infer<typeof AcceptanceArtifactPinSchema>;

/**
 * Source-graph inventory produced outside the fixer-controlled manifest.
 * The pin in AcceptanceTrust is the approval boundary; provenance remains
 * explicit here so an operator can inspect how the inventory was obtained.
 */
export const CallerInventoryArtifactSchema = z.object({
  schemaVersion: z.literal(1),
  ticketKey: visibleText,
  candidateCommit: visibleText,
  verifierVersion: visibleText,
  acceptancePolicyHash: sha256,
  capturedAt: z.string().datetime({ offset: true }),
  sourceGraph: z.object({
    scope: visibleText,
    method: visibleText,
    methodVersion: visibleText,
  }).strict(),
  review: z.object({
    reviewer: visibleText,
    reviewedAt: z.string().datetime({ offset: true }),
  }).strict(),
  discoveredCallers: z.array(visibleText).min(1),
  unresolvedEdges: z.array(z.object({
    from: visibleText,
    reason: visibleText,
  }).strict()),
}).strict().superRefine((inventory, ctx) => {
  if (new Set(inventory.discoveredCallers).size !== inventory.discoveredCallers.length) {
    ctx.addIssue({ code: 'custom', path: ['discoveredCallers'], message: 'duplicate caller identities' });
  }
  if (Date.parse(inventory.review.reviewedAt) < Date.parse(inventory.capturedAt)) {
    ctx.addIssue({ code: 'custom', path: ['review', 'reviewedAt'], message: 'review cannot precede inventory capture' });
  }
});
export type CallerInventoryArtifact = z.infer<typeof CallerInventoryArtifactSchema>;

const RawVoiceOverIdentity = {
  schemaVersion: z.literal(1),
  ticketKey: visibleText,
  candidateCommit: visibleText,
  verifierVersion: visibleText,
  dirty: z.literal(false),
  acceptancePolicyHash: sha256,
  buildFingerprint: visibleText,
  manifestId: sha256,
  scenarioId: visibleText,
} as const;

/** Raw captures retain the full run identity, not only the observed words. */
export const VoiceOverPhraseArtifactSchema = z.object({
  ...RawVoiceOverIdentity,
  observation: VoiceOverPhraseObservationSchema,
}).strict();
export const VoiceOverCursorArtifactSchema = z.object({
  ...RawVoiceOverIdentity,
  observation: VoiceOverCursorObservationSchema,
}).strict();

/**
 * A native-reader receipt binds the raw captures to the exact acceptance
 * obligation. `sampledReviewRequired: false` deliberately excludes legacy
 * receipts which still need a later human sampling step.
 */
export const ReaderReceiptArtifactSchema = z.object({
  schemaVersion: z.literal(1),
  ticketKey: visibleText,
  candidateCommit: visibleText,
  dirty: z.literal(false),
  verifierVersion: visibleText,
  acceptancePolicyHash: sha256,
  buildFingerprint: visibleText,
  manifestId: sha256,
  scenarioId: visibleText,
  evidenceIdentity: visibleText,
  assertionIds: z.array(visibleText).min(1),
  action: visibleText,
  sampledReviewRequired: z.literal(false),
  phraseObservation: VoiceOverPhraseObservationSchema,
  cursorObservation: VoiceOverCursorObservationSchema,
  rawArtifacts: z.object({
    phrase: AcceptanceArtifactPinSchema,
    cursor: AcceptanceArtifactPinSchema,
  }).strict(),
}).strict().superRefine((receipt, ctx) => {
  if (new Set(receipt.assertionIds).size !== receipt.assertionIds.length) {
    ctx.addIssue({ code: 'custom', path: ['assertionIds'], message: 'duplicate assertion identities' });
  }
  if (receipt.phraseObservation.action !== receipt.action) {
    ctx.addIssue({ code: 'custom', path: ['phraseObservation', 'action'], message: 'must match receipt action' });
  }
  if (receipt.cursorObservation.action !== receipt.action) {
    ctx.addIssue({ code: 'custom', path: ['cursorObservation', 'action'], message: 'must match receipt action' });
  }
  if (!receipt.phraseObservation.artifactRefs.includes(receipt.rawArtifacts.phrase.path)) {
    ctx.addIssue({ code: 'custom', path: ['phraseObservation', 'artifactRefs'], message: 'must reference the pinned raw phrase artifact' });
  }
  if (!receipt.cursorObservation.artifactRefs.includes(receipt.rawArtifacts.cursor.path)) {
    ctx.addIssue({ code: 'custom', path: ['cursorObservation', 'artifactRefs'], message: 'must reference the pinned raw cursor artifact' });
  }
});
export type ReaderReceiptArtifact = z.infer<typeof ReaderReceiptArtifactSchema>;

/** Trusted runner configuration. It is intentionally separate from AcceptanceInput. */
export const AcceptanceTrustSchema = z.object({
  artifactRoot: visibleText.optional(),
  callerInventory: AcceptanceArtifactPinSchema.optional(),
  expectedAcceptancePolicyHash: sha256.optional(),
  expectedBuildFingerprint: visibleText.optional(),
}).strict();
export type AcceptanceTrust = z.infer<typeof AcceptanceTrustSchema>;

function deepFreeze(value: unknown): void {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
}

/** Parse, copy, and freeze operator-owned trust before handing it to acceptance. */
export function freezeAcceptanceTrust(raw: unknown): AcceptanceTrust {
  const trust = AcceptanceTrustSchema.parse(raw);
  deepFreeze(trust);
  return trust;
}

export interface LoadedAcceptanceArtifact<T> {
  readonly value: T;
  /** Exact bytes which were hashed and parsed. */
  readonly bytes: Uint8Array;
}

/**
 * Resolve a pin under its trusted root, prevent lexical and symlink escape,
 * verify the exact bytes, then parse typed JSON.
 */
export function loadAcceptanceArtifact<T>(
  artifactRoot: string,
  pinInput: AcceptanceArtifactPin,
  schema: z.ZodType<T>,
): LoadedAcceptanceArtifact<T> {
  const pin = AcceptanceArtifactPinSchema.parse(pinInput);
  const root = realpathSync(artifactRoot);
  const candidate = realpathSync(resolve(root, pin.path));
  const fromRoot = relative(root, candidate);
  if (fromRoot === '..' || fromRoot.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) || isAbsolute(fromRoot)) {
    throw new Error(`acceptance artifact escapes artifactRoot: ${pin.path}`);
  }
  const bytes = readFileSync(candidate);
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== pin.sha256) throw new Error(`acceptance artifact SHA-256 mismatch: ${pin.path}`);
  let json: unknown;
  try {
    json = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error(`acceptance artifact is not JSON: ${pin.path}`);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new Error(`acceptance artifact is malformed: ${pin.path}: ${parsed.error.message}`);
  return { value: parsed.data, bytes };
}
