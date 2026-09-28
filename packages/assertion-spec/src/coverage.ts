import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  AcceptanceTrustSchema,
  CallerInventoryArtifactSchema,
  ReaderReceiptArtifactSchema,
  VoiceOverCursorArtifactSchema,
  VoiceOverPhraseArtifactSchema,
  loadAcceptanceArtifact,
  type AcceptanceTrust,
  type ReaderReceiptArtifact,
} from './acceptance-evidence.js';

const text = z.string().trim().min(1).regex(/[^\s\p{Cf}\p{Cc}]/u, 'must contain visible text');
const identities = z.array(text).min(1);
export const RequirementCoverageSchema = z.object({ quote: text, covered: z.boolean() }).strict();
export const RequirementCoverageListSchema = z.array(RequirementCoverageSchema);
export type RequirementCoverage = z.infer<typeof RequirementCoverageSchema>;
export const VerificationMethodSchema = z.enum(['browser', 'host-test', 'source-review', 'real-reader']);
export const AcceptanceManifestSchema = z.object({
  version: z.literal(1),
  ticketKey: text,
  requirements: z.array(z.object({
    id: text,
    source: z.enum(['ticket', 'review-finding', 'regression']),
    quote: text,
    assertionIds: identities,
    scenarioIds: identities,
  }).strict()).min(1),
  scenarios: z.array(z.object({
    id: text,
    caller: text,
    initialState: text,
    setup: z.array(text),
    actions: identities,
    readerAction: text.optional(),
    expectedResult: text,
    verificationMethod: VerificationMethodSchema,
    evidenceIdentity: text,
    assertionIds: identities,
  }).strict()).min(1),
  affectedCallers: identities,
  coverageGaps: z.array(text),
  requiredProjectChecks: identities,
}).strict().superRefine((manifest, ctx) => {
  const unique = (values: string[], field: string): void => {
    if (new Set(values).size !== values.length) ctx.addIssue({ code: 'custom', path: [field], message: 'duplicate identities' });
  };
  unique(manifest.requirements.map(r => r.id), 'requirements');
  unique(manifest.scenarios.map(s => s.id), 'scenarios');
  unique(manifest.affectedCallers, 'affectedCallers');
  unique(manifest.requiredProjectChecks, 'requiredProjectChecks');
  const scenarios = new Map(manifest.scenarios.map(s => [s.id, s]));
  for (const requirement of manifest.requirements) {
    unique(requirement.scenarioIds, `requirements.${requirement.id}.scenarioIds`);
    unique(requirement.assertionIds, `requirements.${requirement.id}.assertionIds`);
    for (const id of requirement.scenarioIds) {
      const scenario = scenarios.get(id);
      if (!scenario) ctx.addIssue({ code: 'custom', message: `requirement ${requirement.id} names unknown scenario ${id}` });
      else for (const assertionId of requirement.assertionIds) {
        if (!scenario.assertionIds.includes(assertionId)) ctx.addIssue({ code: 'custom', message: `requirement ${requirement.id} assertion ${assertionId} missing from scenario ${id}` });
      }
    }
    for (const id of requirement.assertionIds) {
      if (!requirement.scenarioIds.some(s => scenarios.get(s)?.assertionIds.includes(id)))
        ctx.addIssue({ code: 'custom', message: `requirement ${requirement.id} assertion ${id} has no matching scenario` });
    }
  }
  for (const scenario of manifest.scenarios) {
    unique(scenario.assertionIds, `scenarios.${scenario.id}.assertionIds`);
    if (scenario.readerAction !== undefined && !scenario.actions.includes(scenario.readerAction)) {
      ctx.addIssue({ code: 'custom', message: `scenario ${scenario.id} readerAction is not present in actions` });
    }
    if (!manifest.affectedCallers.includes(scenario.caller)) ctx.addIssue({ code: 'custom', message: `scenario ${scenario.id} names an unlisted caller` });
    if (!manifest.requirements.some(r => r.scenarioIds.includes(scenario.id))) ctx.addIssue({ code: 'custom', message: `scenario ${scenario.id} has no requirement` });
  }
  for (const caller of manifest.affectedCallers) {
    if (!manifest.scenarios.some(s => s.caller === caller)) ctx.addIssue({ code: 'custom', message: `required caller ${caller} has no scenario` });
  }
});
export type AcceptanceManifest = z.infer<typeof AcceptanceManifestSchema>;
const policyHash = z.string().regex(/^[a-f0-9]{64}$/);
export const CandidateIdentitySchema = z.object({ candidateCommit: text, verifierVersion: text, acceptancePolicyHash: policyHash.optional() }).strict();
export type CandidateIdentity = z.infer<typeof CandidateIdentitySchema>;
const verdict = z.enum(['PASS', 'FAIL', 'INCONCLUSIVE', 'SKIPPED', 'UNSUPPORTED']);
export const ScenarioResultSchema = z.object({
  phase: z.literal('candidate'),
  identity: CandidateIdentitySchema,
  manifestId: text,
  scenarioId: text,
  caller: text,
  evidenceIdentity: text,
  verificationMethod: VerificationMethodSchema,
  evidence: text,
  assertions: z.array(z.object({ assertionId: text, verdict, evidence: text }).strict()).min(1),
  readerReceipt: z.object({ path: text, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict().optional(),
}).strict();
export type ScenarioResult = z.infer<typeof ScenarioResultSchema>;
export const AcceptanceCheckSchema = z.object({ phase: z.literal('candidate'), identity: CandidateIdentitySchema, id: text, verdict, evidence: text }).strict();
export type AcceptanceCheck = z.infer<typeof AcceptanceCheckSchema>;
export interface AcceptanceInput {
  readonly candidateIdentity?: unknown;
  readonly manifest?: unknown;
  readonly scenarioResults?: unknown;
  readonly projectChecks?: unknown;
  readonly nonRegression?: unknown;
}
export const ACCEPTANCE_ISSUE_CODES = [
  'MANIFEST_INVALID', 'COVERAGE_GAP', 'CANDIDATE_IDENTITY_INVALID',
  'CANDIDATE_POLICY_MISMATCH', 'TRUST_INVALID', 'TRUST_INCOMPLETE',
  'CALLER_INVENTORY_TICKET_MISMATCH', 'CALLER_INVENTORY_CANDIDATE_MISMATCH',
  'CALLER_INVENTORY_POLICY_MISMATCH', 'CALLER_UNCOVERED_BY_MANIFEST',
  'MANIFEST_CALLER_ABSENT_FROM_INVENTORY', 'CALLER_INVENTORY_UNRESOLVED_EDGE',
  'CALLER_INVENTORY_UNVERIFIABLE', 'READER_ACTION_MISSING', 'READER_TRUST_MISSING',
  'READER_RECEIPT_MISSING', 'READER_RECEIPT_UNVERIFIABLE',
  'READER_RECEIPT_IDENTITY_MISMATCH', 'READER_OBSERVED_FAILURE',
  'READER_OBSERVATION_INCOMPLETE', 'READER_RAW_PHRASE_MISMATCH',
  'READER_RAW_CURSOR_MISMATCH', 'READER_RAW_ARTIFACT_UNVERIFIABLE',
  'SCENARIO_RESULTS_INVALID', 'SCENARIO_RESULT_DUPLICATE', 'SCENARIO_RESULT_UNKNOWN',
  'SCENARIO_UNTESTED', 'SCENARIO_CANDIDATE_IDENTITY_MISMATCH',
  'SCENARIO_EVIDENCE_IDENTITY_MISMATCH', 'ASSERTION_RESULT_DUPLICATE',
  'ASSERTION_UNTESTED', 'ASSERTION_NOT_PASS', 'PROJECT_CHECKS_INVALID',
  'PROJECT_CHECK_DUPLICATE', 'PROJECT_CHECK_UNTESTED',
  'PROJECT_CHECK_CANDIDATE_IDENTITY_MISMATCH', 'PROJECT_CHECK_NOT_PASS',
  'NON_REGRESSION_INVALID', 'NON_REGRESSION_IDENTITY_MISMATCH',
  'NON_REGRESSION_NOT_PASS',
  'HOST_CONTEXT_REQUIRED', 'HOST_CONTEXT_FORGED', 'HOST_PROFILE_INVALID',
  'HOST_MANIFEST_INVALID', 'HOST_MANIFEST_AUTHORITY_INVALID', 'HOST_TRUST_INVALID',
  'HOST_TRUST_INCOMPLETE', 'HOST_ARTIFACT_UNVERIFIABLE', 'HOST_POLICY_MISMATCH',
  'HOST_VERIFIER_UNAVAILABLE', 'HOST_VERIFIER_MISMATCH', 'HOST_CANDIDATE_MISMATCH', 'HOST_MANIFEST_MISMATCH',
  'HOST_CONTEXT_STALE', 'PIPELINE_INCOMPLETE', 'PIPELINE_OBSERVED_FAILURE',
] as const;
export type AcceptanceIssueCode = typeof ACCEPTANCE_ISSUE_CODES[number];
export interface AcceptanceIssue {
  readonly code: AcceptanceIssueCode;
  /** Existing human-readable explanation, retained for compatibility. */
  readonly message: string;
  /** Stable case/scenario/assertion/check identity when one exists. */
  readonly subject?: string;
}
export interface AcceptanceDecision {
  readonly disposition: 'READY' | 'PARTIAL' | 'BLOCKED';
  readonly ready: boolean;
  readonly manifestId: string | null;
  readonly reasons: readonly string[];
  /** Machine-readable causes emitted at the calculation site. */
  readonly issues: readonly AcceptanceIssue[];
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
  return JSON.stringify(value);
}
export function acceptanceManifestId(manifest: AcceptanceManifest): string {
  return createHash('sha256').update(canonical(AcceptanceManifestSchema.parse(manifest))).digest('hex');
}
/** Copy before freezing: neither the author nor a collaborator retains a writable reference. */
export function freezeAcceptanceManifest(raw: unknown): AcceptanceManifest {
  const manifest = AcceptanceManifestSchema.parse(raw);
  const freeze = (value: unknown): void => {
    if (value !== null && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  };
  freeze(manifest);
  return manifest;
}
/** Shared task readiness. A narrow oracle PASS is separate evidence, never a default here. */
export function calculateAcceptance(input: AcceptanceInput, trustInput?: AcceptanceTrust): AcceptanceDecision {
  const parsed = AcceptanceManifestSchema.safeParse(input.manifest);
  if (!parsed.success) {
    const message = `required acceptance manifest missing or malformed: ${parsed.error.message}`;
    return { disposition: 'PARTIAL', ready: false, manifestId: null, reasons: [message], issues: [{ code: 'MANIFEST_INVALID', message }] };
  }
  const manifest = parsed.data;
  const manifestId = acceptanceManifestId(manifest);
  const reasons: string[] = [];
  const issues: AcceptanceIssue[] = [];
  const issue = (code: AcceptanceIssueCode, message: string, subject?: string): void => {
    reasons.push(message);
    issues.push({ code, message, ...(subject === undefined ? {} : { subject }) });
  };
  for (const gap of manifest.coverageGaps) issue('COVERAGE_GAP', `coverage gap: ${gap}`, gap);
  let failed = false;
  const candidate = CandidateIdentitySchema.safeParse(input.candidateIdentity);
  if (!candidate.success) issue('CANDIDATE_IDENTITY_INVALID', 'expected candidate source/verifier identity missing or malformed');
  const trust = AcceptanceTrustSchema.safeParse(trustInput);
  const expectedPolicyHash = trust.success ? trust.data.expectedAcceptancePolicyHash : undefined;
  const identityMatches = (identity: CandidateIdentity): boolean => candidate.success
    && identity.candidateCommit === candidate.data.candidateCommit
    && identity.verifierVersion === candidate.data.verifierVersion
    && (expectedPolicyHash === undefined || identity.acceptancePolicyHash === expectedPolicyHash);
  if (expectedPolicyHash !== undefined && (!candidate.success || candidate.data.acceptancePolicyHash !== expectedPolicyHash)) {
    issue('CANDIDATE_POLICY_MISMATCH', 'candidate acceptance-policy identity missing or mismatched');
  }
  if (!trust.success) issue('TRUST_INVALID', 'trusted acceptance context missing or malformed');
  else if (!trust.data.artifactRoot || !trust.data.callerInventory || !trust.data.expectedAcceptancePolicyHash) {
    issue('TRUST_INCOMPLETE', 'trusted caller inventory root, pin, or acceptance-policy identity missing');
  } else {
    try {
      const inventory = loadAcceptanceArtifact(
        trust.data.artifactRoot,
        trust.data.callerInventory,
        CallerInventoryArtifactSchema,
      ).value;
      if (inventory.ticketKey !== manifest.ticketKey) issue('CALLER_INVENTORY_TICKET_MISMATCH', 'caller inventory ticket identity mismatch', inventory.ticketKey);
      if (!candidate.success || inventory.candidateCommit !== candidate.data.candidateCommit || inventory.verifierVersion !== candidate.data.verifierVersion) {
        issue('CALLER_INVENTORY_CANDIDATE_MISMATCH', 'caller inventory candidate identity mismatch', inventory.candidateCommit);
      }
      if (inventory.acceptancePolicyHash !== trust.data.expectedAcceptancePolicyHash) issue('CALLER_INVENTORY_POLICY_MISMATCH', 'caller inventory acceptance-policy identity mismatch');
      for (const caller of inventory.discoveredCallers) {
        if (!manifest.affectedCallers.includes(caller)) issue('CALLER_UNCOVERED_BY_MANIFEST', `caller inventory uncovered by manifest: ${caller}`, caller);
      }
      for (const caller of manifest.affectedCallers) {
        if (!inventory.discoveredCallers.includes(caller)) issue('MANIFEST_CALLER_ABSENT_FROM_INVENTORY', `manifest caller absent from independent inventory: ${caller}`, caller);
      }
      for (const edge of inventory.unresolvedEdges) issue('CALLER_INVENTORY_UNRESOLVED_EDGE', `caller inventory unresolved edge: ${edge.from}: ${edge.reason}`, edge.from);
    } catch (error) {
      issue('CALLER_INVENTORY_UNVERIFIABLE', `trusted caller inventory could not be verified: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const verifyReaderReceipt = (scenario: AcceptanceManifest['scenarios'][number], result: ScenarioResult): void => {
    if (!scenario.readerAction) {
      issue('READER_ACTION_MISSING', `real-reader consequential action missing: ${scenario.id}`, scenario.id);
      return;
    }
    if (!trust.success || !trust.data.artifactRoot || !trust.data.expectedBuildFingerprint || !trust.data.expectedAcceptancePolicyHash) {
      issue('READER_TRUST_MISSING', `real-reader receipt trust missing: ${scenario.id}`, scenario.id);
      return;
    }
    if (!result.readerReceipt) {
      issue('READER_RECEIPT_MISSING', `real-reader receipt missing: ${scenario.id}`, scenario.id);
      return;
    }
    let receipt: ReaderReceiptArtifact;
    try {
      receipt = loadAcceptanceArtifact(
        trust.data.artifactRoot,
        result.readerReceipt,
        ReaderReceiptArtifactSchema,
      ).value;
    } catch (error) {
      issue('READER_RECEIPT_UNVERIFIABLE', `real-reader receipt could not be verified: ${scenario.id}: ${error instanceof Error ? error.message : String(error)}`, scenario.id);
      return;
    }
    const receiptIdentityMatches = candidate.success
      && receipt.candidateCommit === candidate.data.candidateCommit
      && receipt.verifierVersion === candidate.data.verifierVersion;
    const expectedAssertions = [...scenario.assertionIds].sort();
    const receiptAssertions = [...receipt.assertionIds].sort();
    if (
      receipt.ticketKey !== manifest.ticketKey
      || receipt.dirty !== false
      || !receiptIdentityMatches
      || receipt.acceptancePolicyHash !== trust.data.expectedAcceptancePolicyHash
      || receipt.buildFingerprint !== trust.data.expectedBuildFingerprint
      || receipt.manifestId !== manifestId
      || receipt.scenarioId !== scenario.id
      || receipt.evidenceIdentity !== scenario.evidenceIdentity
      || JSON.stringify(receiptAssertions) !== JSON.stringify(expectedAssertions)
      || receipt.action !== scenario.readerAction
    ) {
      issue('READER_RECEIPT_IDENTITY_MISMATCH', `real-reader receipt identity mismatch: ${scenario.id}`, scenario.id);
      return;
    }

    for (const observation of [receipt.phraseObservation, receipt.cursorObservation]) {
      if (observation.status === 'fail') {
        failed = true;
        issue('READER_OBSERVED_FAILURE', `real-reader observed failure: ${scenario.id}/${observation.kind}`, `${scenario.id}/${observation.kind}`);
      } else if (observation.status !== 'pass') {
        issue('READER_OBSERVATION_INCOMPLETE', `real-reader ${observation.status}: ${scenario.id}/${observation.kind}`, `${scenario.id}/${observation.kind}`);
      }
    }

    try {
      const phrase = loadAcceptanceArtifact(
        trust.data.artifactRoot,
        receipt.rawArtifacts.phrase,
        VoiceOverPhraseArtifactSchema,
      ).value;
      const cursor = loadAcceptanceArtifact(
        trust.data.artifactRoot,
        receipt.rawArtifacts.cursor,
        VoiceOverCursorArtifactSchema,
      ).value;
      const rawIdentityMatches = (raw: typeof phrase | typeof cursor): boolean => raw.ticketKey === manifest.ticketKey
        && candidate.success
        && raw.candidateCommit === candidate.data.candidateCommit
        && raw.verifierVersion === candidate.data.verifierVersion
        && raw.dirty === false
        && raw.acceptancePolicyHash === trust.data.expectedAcceptancePolicyHash
        && raw.buildFingerprint === trust.data.expectedBuildFingerprint
        && raw.manifestId === manifestId
        && raw.scenarioId === scenario.id;
      if (!rawIdentityMatches(phrase) || canonical(phrase.observation) !== canonical(receipt.phraseObservation)) {
        issue('READER_RAW_PHRASE_MISMATCH', `real-reader raw phrase mismatch: ${scenario.id}`, scenario.id);
      }
      if (!rawIdentityMatches(cursor) || canonical(cursor.observation) !== canonical(receipt.cursorObservation)) {
        issue('READER_RAW_CURSOR_MISMATCH', `real-reader raw cursor mismatch: ${scenario.id}`, scenario.id);
      }
    } catch (error) {
      issue('READER_RAW_ARTIFACT_UNVERIFIABLE', `real-reader raw artifact could not be verified: ${scenario.id}: ${error instanceof Error ? error.message : String(error)}`, scenario.id);
    }
  };

  const results = z.array(ScenarioResultSchema).safeParse(input.scenarioResults);
  if (!results.success) issue('SCENARIO_RESULTS_INVALID', 'required scenario results missing or malformed');
  else {
    const seen = new Set<string>();
    for (const result of results.data) {
      if (seen.has(result.scenarioId)) issue('SCENARIO_RESULT_DUPLICATE', `duplicate scenario result: ${result.scenarioId}`, result.scenarioId);
      seen.add(result.scenarioId);
      if (!manifest.scenarios.some(s => s.id === result.scenarioId)) issue('SCENARIO_RESULT_UNKNOWN', `unknown scenario result: ${result.scenarioId}`, result.scenarioId);
    }
    for (const scenario of manifest.scenarios) {
      const result = results.data.find(r => r.scenarioId === scenario.id);
      if (!result) { issue('SCENARIO_UNTESTED', `required scenario untested: ${scenario.id} (${scenario.caller})`, scenario.id); continue; }
      if (!identityMatches(result.identity)) { issue('SCENARIO_CANDIDATE_IDENTITY_MISMATCH', `candidate evidence identity mismatch: ${scenario.id}`, scenario.id); continue; }
      if (result.manifestId !== manifestId || result.caller !== scenario.caller || result.evidenceIdentity !== scenario.evidenceIdentity || result.verificationMethod !== scenario.verificationMethod) {
        issue('SCENARIO_EVIDENCE_IDENTITY_MISMATCH', `scenario evidence identity mismatch: ${scenario.id}`, scenario.id); continue;
      }
      const ids = result.assertions.map(a => a.assertionId);
      if (new Set(ids).size !== ids.length) issue('ASSERTION_RESULT_DUPLICATE', `duplicate assertion result: ${scenario.id}`, scenario.id);
      for (const assertionId of scenario.assertionIds) {
        const assertion = result.assertions.find(a => a.assertionId === assertionId);
        if (!assertion) issue('ASSERTION_UNTESTED', `required assertion untested: ${scenario.id}/${assertionId}`, `${scenario.id}/${assertionId}`);
        else if (assertion.verdict !== 'PASS') {
          issue('ASSERTION_NOT_PASS', `required assertion ${assertion.verdict}: ${scenario.id}/${assertionId}`, `${scenario.id}/${assertionId}`);
          failed ||= assertion.verdict === 'FAIL';
        }
      }
      if (scenario.verificationMethod === 'real-reader') verifyReaderReceipt(scenario, result);
    }
  }
  const checks = z.array(AcceptanceCheckSchema).safeParse(input.projectChecks);
  if (!checks.success) issue('PROJECT_CHECKS_INVALID', 'required project check evidence missing or malformed');
  else {
    if (new Set(checks.data.map(c => c.id)).size !== checks.data.length) issue('PROJECT_CHECK_DUPLICATE', 'duplicate project check evidence');
    for (const id of manifest.requiredProjectChecks) {
      const check = checks.data.find(c => c.id === id);
      if (!check) issue('PROJECT_CHECK_UNTESTED', `required project check untested: ${id}`, id);
      else if (!identityMatches(check.identity)) issue('PROJECT_CHECK_CANDIDATE_IDENTITY_MISMATCH', `candidate project check identity mismatch: ${id}`, id);
      else if (check.verdict !== 'PASS') { issue('PROJECT_CHECK_NOT_PASS', `required project check ${check.verdict}: ${id}`, id); failed ||= check.verdict === 'FAIL'; }
    }
  }
  const regression = AcceptanceCheckSchema.safeParse(input.nonRegression);
  if (!regression.success) issue('NON_REGRESSION_INVALID', 'non-regression evidence missing or malformed');
  else if (regression.data.id !== 'non-regression' || !identityMatches(regression.data.identity)) issue('NON_REGRESSION_IDENTITY_MISMATCH', 'non-regression evidence identity mismatch', regression.data.id);
  else if (regression.data.verdict !== 'PASS') { issue('NON_REGRESSION_NOT_PASS', `non-regression ${regression.data.verdict}`, regression.data.id); failed ||= regression.data.verdict === 'FAIL'; }
  return { disposition: reasons.length === 0 ? 'READY' : failed ? 'BLOCKED' : 'PARTIAL', ready: reasons.length === 0, manifestId, reasons, issues };
}
