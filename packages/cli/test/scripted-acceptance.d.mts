export const SCRIPTED_ACCEPTANCE_PROFILE_PATH: string;
export function scriptedAcceptanceManifest(ticketKey: string): Record<string, unknown>;
export function scriptedAcceptanceEvidence(manifest: Record<string, unknown>): Record<string, unknown>;
export function writeScriptedAcceptanceTrust(artifactRoot: string, ticketKey: string): string;
