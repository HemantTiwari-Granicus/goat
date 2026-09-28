import {
  AcceptanceManifestSchema,
  AcceptanceTrustSchema,
  CallerInventoryArtifactSchema,
  CandidateIdentitySchema,
  acceptanceManifestId,
  calculateAcceptance,
  freezeAcceptanceManifest,
  freezeAcceptanceTrust,
  loadAcceptanceArtifact,
  readAcceptanceHarnessIdentity,
  type AcceptanceDecision,
  type AcceptanceInput,
  type AcceptanceIssue,
  type AcceptanceManifest,
  type AcceptanceTrust,
  type CandidateIdentity,
} from '@wcag-bot/assertion-spec';
import { readVerifierVersion } from '@wcag-bot/a11y-verify';
import {
  parseProfile,
  type ProfileDocument,
  type ProjectProfile,
} from '@wcag-bot/project-profile';

export const HOST_ACCEPTANCE_CONTEXT_SCHEMA_VERSION = 1 as const;
/** Public plan terminology; host context is the sole trusted construction path. */
export const TRUSTED_ACCEPTANCE_CONTEXT_SCHEMA_VERSION = HOST_ACCEPTANCE_CONTEXT_SCHEMA_VERSION;

export interface HostManifestAuthority {
  readonly kind: 'host-config' | 'accepted-checkpoint';
  /** Host-controlled file, checkpoint, or configuration identity. */
  readonly identity: string;
}

export interface CreateHostAcceptanceContextInput {
  /** wcag-bot repository whose installed acceptance policy is executing. */
  readonly goatRepo: string;
  /** Raw profile is parsed here; a caller cannot bless a partial profile. */
  readonly profile: unknown;
  readonly profileSource: string;
  /** Manifest selected by host configuration or a pre-fixer checkpoint. */
  readonly manifest: unknown;
  readonly manifestAuthority: HostManifestAuthority;
  /** Operator-owned artifact root and content pins. */
  readonly trust: unknown;
  /** Optional independent SCM/head pin already held by an adapter. */
  readonly expectedCandidateCommit?: string;
}

export interface HostAcceptanceContext {
  readonly schemaVersion: typeof HOST_ACCEPTANCE_CONTEXT_SCHEMA_VERSION;
  readonly profile: Readonly<ProjectProfile & ProfileDocument>;
  readonly manifest: AcceptanceManifest;
  readonly manifestId: string;
  readonly candidateIdentity: CandidateIdentity;
  readonly verifierVersion: string;
  readonly acceptancePolicyHash: string;
  readonly trust: AcceptanceTrust;
  /** Runtime-only location used to remeasure the same installed policy. */
  readonly policyRepository: string;
  readonly provenance: {
    readonly profileSource: string;
    readonly manifest: HostManifestAuthority;
    readonly candidate: {
      readonly kind: 'hash-pinned-caller-inventory';
      readonly artifact: NonNullable<AcceptanceTrust['callerInventory']>;
      readonly scmCommit?: string;
    };
  };
}

export type TrustedAcceptanceContext = HostAcceptanceContext;

export interface HostAcceptanceContextSuccess {
  readonly ok: true;
  readonly context: HostAcceptanceContext;
}

export interface HostAcceptanceContextFailure {
  readonly ok: false;
  readonly decision: AcceptanceDecision;
  /** Host validation failures, without evidence-calculation issues. */
  readonly issues: readonly AcceptanceIssue[];
  /** Parsed values retained only so observed failures remain BLOCKED. */
  readonly manifest?: AcceptanceManifest;
  readonly trust?: AcceptanceTrust;
}

export type HostAcceptanceContextResult =
  | HostAcceptanceContextSuccess
  | HostAcceptanceContextFailure;

export type AcceptanceObservations = Omit<AcceptanceInput, 'manifest'>;

const trustedContexts = new WeakSet<object>();
const trustedBuildResults = new WeakSet<object>();

/** Safely expose authority metadata to adapters without dereferencing forged input. */
export function getTrustedAcceptanceContext(value: unknown): HostAcceptanceContext | null {
  if (value === null || typeof value !== 'object' || !trustedBuildResults.has(value)) return null;
  const result = value as { readonly ok?: unknown; readonly context?: unknown };
  if (result.ok !== true || result.context === null || typeof result.context !== 'object' || !trustedContexts.has(result.context)) return null;
  return result.context as HostAcceptanceContext;
}

function visible(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Add structured blockers without allowing an adapter to reimplement disposition rules. */
export function capAcceptanceDecision(
  calculated: AcceptanceDecision,
  additional: readonly AcceptanceIssue[],
  severity: 'incomplete' | 'failed' = 'incomplete',
): AcceptanceDecision {
  if (additional.length === 0) return calculated;
  const reasons = [...calculated.reasons, ...additional.map((entry) => entry.message)];
  return {
    ...calculated,
    ready: false,
    disposition: calculated.disposition === 'BLOCKED' || severity === 'failed' ? 'BLOCKED' : 'PARTIAL',
    reasons,
    issues: [...calculated.issues, ...additional],
  };
}

function failure(
  issues: readonly AcceptanceIssue[],
  manifest?: AcceptanceManifest,
  trust?: AcceptanceTrust,
): HostAcceptanceContextFailure {
  const calculated = calculateAcceptance({ manifest }, trust);
  const result: HostAcceptanceContextFailure = deepFreeze({
    ok: false,
    decision: capAcceptanceDecision(calculated, issues),
    issues: [...issues],
    ...(manifest === undefined ? {} : { manifest }),
    ...(trust === undefined ? {} : { trust }),
  });
  trustedBuildResults.add(result);
  return result;
}

/**
 * Build the authority that raw observations deliberately do not carry.
 * Candidate identity comes from the independently content-pinned inventory;
 * the verifier and policy identities are measured from the installed runtime.
 */
export function createHostAcceptanceContext(
  input: CreateHostAcceptanceContextInput,
): HostAcceptanceContextResult {
  let manifest: AcceptanceManifest | undefined;
  let trust: AcceptanceTrust | undefined;
  const issues: AcceptanceIssue[] = [];

  let profile: ProjectProfile & ProfileDocument | undefined;
  if (!visible(input.goatRepo)) {
    issues.push({ code: 'HOST_POLICY_MISMATCH', message: 'host acceptance policy repository is missing or blank' });
  }
  try {
    profile = parseProfile(input.profile, visible(input.profileSource) ? input.profileSource : 'acceptance host profile');
  } catch (error) {
    issues.push({ code: 'HOST_PROFILE_INVALID', message: `host project profile is invalid: ${error instanceof Error ? error.message : String(error)}` });
  }
  if (!visible(input.profileSource)) {
    issues.push({ code: 'HOST_PROFILE_INVALID', message: 'host project profile source is missing or blank' });
  }

  const parsedManifest = AcceptanceManifestSchema.safeParse(input.manifest);
  if (parsedManifest.success) manifest = freezeAcceptanceManifest(parsedManifest.data);
  else issues.push({ code: 'HOST_MANIFEST_INVALID', message: `host acceptance manifest is invalid: ${parsedManifest.error.message}` });

  if (
    !input.manifestAuthority
    || !['host-config', 'accepted-checkpoint'].includes(input.manifestAuthority.kind)
    || !visible(input.manifestAuthority.identity)
  ) {
    issues.push({ code: 'HOST_MANIFEST_AUTHORITY_INVALID', message: 'host manifest authority is missing or malformed' });
  }

  const parsedTrust = AcceptanceTrustSchema.safeParse(input.trust);
  if (parsedTrust.success) trust = freezeAcceptanceTrust(parsedTrust.data);
  else issues.push({ code: 'HOST_TRUST_INVALID', message: `host acceptance trust is invalid: ${parsedTrust.error.message}` });
  if (trust && (!trust.artifactRoot || !trust.callerInventory || !trust.expectedAcceptancePolicyHash)) {
    issues.push({ code: 'HOST_TRUST_INCOMPLETE', message: 'host trust requires artifactRoot, callerInventory, and expectedAcceptancePolicyHash' });
  }

  if (issues.length || !profile || !manifest || !trust?.artifactRoot || !trust.callerInventory || !trust.expectedAcceptancePolicyHash) {
    return failure(issues, manifest, trust);
  }

  let policyHash: string;
  try {
    policyHash = readAcceptanceHarnessIdentity(input.goatRepo, profile);
  } catch (error) {
    return failure([{ code: 'HOST_POLICY_MISMATCH', message: `installed acceptance policy identity is unavailable: ${error instanceof Error ? error.message : String(error)}` }], manifest, trust);
  }
  if (trust.expectedAcceptancePolicyHash !== policyHash) {
    return failure([{ code: 'HOST_POLICY_MISMATCH', message: 'installed profile acceptance policy differs from the trusted pin' }], manifest, trust);
  }

  let inventory;
  try {
    inventory = loadAcceptanceArtifact(
      trust.artifactRoot,
      trust.callerInventory,
      CallerInventoryArtifactSchema,
    ).value;
  } catch (error) {
    return failure([{ code: 'HOST_ARTIFACT_UNVERIFIABLE', message: `host caller inventory could not be verified: ${error instanceof Error ? error.message : String(error)}` }], manifest, trust);
  }

  let installedVerifier: string;
  try {
    installedVerifier = readVerifierVersion();
  } catch (error) {
    return failure([{ code: 'HOST_VERIFIER_UNAVAILABLE', message: `installed verifier identity is unavailable: ${error instanceof Error ? error.message : String(error)}` }], manifest, trust);
  }
  if (inventory.ticketKey !== manifest.ticketKey) {
    return failure([{ code: 'HOST_MANIFEST_MISMATCH', message: 'host caller inventory ticket differs from the frozen manifest', subject: inventory.ticketKey }], manifest, trust);
  }
  if (inventory.verifierVersion !== installedVerifier) {
    return failure([{ code: 'HOST_VERIFIER_MISMATCH', message: 'host caller inventory verifier differs from the installed verifier', subject: inventory.verifierVersion }], manifest, trust);
  }
  if (inventory.acceptancePolicyHash !== policyHash) {
    return failure([{ code: 'HOST_POLICY_MISMATCH', message: 'host caller inventory policy differs from the installed profile policy' }], manifest, trust);
  }
  if (input.expectedCandidateCommit !== undefined && (
    !visible(input.expectedCandidateCommit)
    || inventory.candidateCommit !== input.expectedCandidateCommit
  )) {
    return failure([{ code: 'HOST_CANDIDATE_MISMATCH', message: 'host SCM candidate pin differs from the pinned caller inventory', subject: inventory.candidateCommit }], manifest, trust);
  }

  const candidateIdentity = CandidateIdentitySchema.parse({
    candidateCommit: inventory.candidateCommit,
    verifierVersion: installedVerifier,
    acceptancePolicyHash: policyHash,
  });
  const context: HostAcceptanceContext = deepFreeze({
    schemaVersion: HOST_ACCEPTANCE_CONTEXT_SCHEMA_VERSION,
    profile,
    manifest,
    manifestId: acceptanceManifestId(manifest),
    candidateIdentity,
    verifierVersion: installedVerifier,
    acceptancePolicyHash: policyHash,
    trust,
    policyRepository: input.goatRepo,
    provenance: {
      profileSource: input.profileSource,
      manifest: { ...input.manifestAuthority },
      candidate: {
        kind: 'hash-pinned-caller-inventory',
        artifact: { ...trust.callerInventory },
        ...(input.expectedCandidateCommit === undefined ? {} : { scmCommit: input.expectedCandidateCommit }),
      },
    },
  });
  trustedContexts.add(context);
  const result: HostAcceptanceContextSuccess = deepFreeze({ ok: true, context });
  trustedBuildResults.add(result);
  return result;
}

/** Legacy/narrow entry points share one conservative result instead of prose checks. */
export function acceptWithoutHostContext(
  input: AcceptanceInput,
  trust?: AcceptanceTrust,
): AcceptanceDecision {
  const calculated = calculateAcceptance(input, trust);
  return capAcceptanceDecision(calculated, [{
    code: 'HOST_CONTEXT_REQUIRED',
    message: 'complete trusted host acceptance context is required for whole-task readiness',
  }]);
}

/**
 * Adjudicate raw observations against host-owned authority. The installed
 * verifier and profile-sensitive policy are re-read here, so a valid context
 * cannot survive an in-process policy change and bless stale evidence.
 */
export function adjudicateAcceptance(
  built: HostAcceptanceContextResult | undefined,
  observations: AcceptanceObservations,
  additionalManifestClaims: readonly unknown[] = [],
): AcceptanceDecision {
  if (!built) return acceptWithoutHostContext(observations);
  if (!trustedBuildResults.has(built)) {
    return capAcceptanceDecision(
      calculateAcceptance(observations),
      [{ code: 'HOST_CONTEXT_FORGED', message: 'host acceptance context result was not created by this runtime' }],
    );
  }
  if (!built.ok) {
    const calculated = calculateAcceptance(
      { ...observations, manifest: built.manifest },
      built.trust,
    );
    return capAcceptanceDecision(calculated, built.issues);
  }
  const context = getTrustedAcceptanceContext(built);
  if (context === null) {
    return capAcceptanceDecision(
      calculateAcceptance(observations),
      [{ code: 'HOST_CONTEXT_FORGED', message: 'host acceptance context was not created by this runtime' }],
    );
  }

  let currentVerifier: string | null = null;
  try { currentVerifier = readVerifierVersion(); } catch { /* issue below */ }
  let currentPolicy: string | null = null;
  try { currentPolicy = readAcceptanceHarnessIdentity(context.policyRepository, context.profile); } catch { /* issue below */ }
  const stale: AcceptanceIssue[] = [];
  if (currentVerifier === null) stale.push({ code: 'HOST_VERIFIER_UNAVAILABLE', message: 'installed verifier identity is unavailable during adjudication' });
  else if (currentVerifier !== context.verifierVersion) stale.push({ code: 'HOST_CONTEXT_STALE', message: 'installed verifier changed after host context creation' });
  if (currentPolicy !== context.acceptancePolicyHash) stale.push({ code: 'HOST_CONTEXT_STALE', message: 'installed profile acceptance policy changed after host context creation' });

  const calculated = calculateAcceptance(
    { ...observations, manifest: context.manifest },
    context.trust,
  );
  const manifestClaims = [
    ...(Object.prototype.hasOwnProperty.call(observations, 'manifest')
      ? [(observations as AcceptanceInput).manifest]
      : []),
    ...additionalManifestClaims,
  ];
  if (manifestClaims.some(claim => {
    const parsed = AcceptanceManifestSchema.safeParse(claim);
    return !parsed.success || acceptanceManifestId(parsed.data) !== context.manifestId;
  })) {
    stale.push({ code: 'HOST_MANIFEST_MISMATCH', message: 'raw manifest differs from the trusted host context' });
  }
  const observedCandidate = CandidateIdentitySchema.safeParse(observations.candidateIdentity);
  if (!observedCandidate.success
    || observedCandidate.data.candidateCommit !== context.candidateIdentity.candidateCommit
    || observedCandidate.data.verifierVersion !== context.candidateIdentity.verifierVersion
    || observedCandidate.data.acceptancePolicyHash !== context.candidateIdentity.acceptancePolicyHash) {
    stale.push({ code: 'HOST_CANDIDATE_MISMATCH', message: 'observed candidate identity differs from the trusted host context' });
  }
  return capAcceptanceDecision(calculated, stale);
}
