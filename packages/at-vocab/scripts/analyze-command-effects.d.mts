interface Count {
  automationRows: number; eligibleRows: number; excludedIdentityRows: number;
  groups: number; multipleCommandGroups: number; differentOutputGroups: number;
  sameCommandVariationGroups: number;
}
interface Observation { commands: string[]; outputs: Array<{ output: string; rowIndexes: number[] }>; }
interface Candidate {
  id: string; reader: string; report: string; test?: string;
  differentOutputs: boolean; sameCommandVariation: boolean;
  observations: Observation[];
}
interface Analysis {
  counts: { nvda: Count; jaws: Count; voiceover: Count } & Record<string, Count>;
  candidates: Candidate[]; humanRowsExcluded: number;
  exclusions: Array<{ rowIndex: number; missing: string[] }>;
  [key: string]: unknown;
}
export function analyzeCommandEffects(snapshot: {
  rows: readonly Record<string, unknown>[];
  reports?: Readonly<Record<string, Record<string, unknown>>>;
}): Analysis;
