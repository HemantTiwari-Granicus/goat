import { scriptedAcceptanceEvidence } from './scripted-acceptance.mjs';
/**
 * A stand-in for Track A's runner that calls `deps.ledger` once with the
 * completed result, the way `packages/runner/src/run.ts` does — so these
 * tests can exercise the CLI's handling of a ledger write outcome without
 * needing a real browser substrate.
 */
export const PIPELINE_STEPS = ['classify', 'outcome'];

const empty = { assertions: [], reasons: [], gates: {}, durationMs: 1 };

export async function runTicket(input, deps) {
  const result = {
    ...(input.acceptanceManifest ? { acceptanceEvidence: scriptedAcceptanceEvidence(input.acceptanceManifest) } : {}),
    ticket: input?.ticket?.key ?? null,
    compileKey: input?.classification?.key ?? null,
    specId: 'stub-spec-id',
    outcome: {
      kind: 'PR-READY',
      compileKey: input?.classification?.key ?? null,
      specId: 'stub-spec-id',
      params: {},
      patch: { files: [{ path: 'containers/react/src/Stub.tsx', linesChanged: 1 }], changes: ['stub change'] },
      baseline: { verdict: 'FAIL', specId: 'stub-spec-id', url: 'https://example.test/', ...empty },
      fixed: { verdict: 'PASS', specId: 'stub-spec-id', url: 'https://example.test/', ...empty },
      vacuity: { verdict: 'FAIL', specId: 'stub-spec-id', url: 'https://example.test/', ...empty },
      regression: { measured: true, status: 'pass', intendedScope: null, assertions: [], detail: {}, regression: null },
      scope: { ok: true, files: [], violations: [], reasons: [], allowedWritePaths: ['**'], maxFilesChanged: 10, maxLinesChanged: 100 },
      testHooks: { checked: false, references: [], note: 'stub' },
      warnings: [],
    },
    steps: [],
    durationMs: 1,
  };
  if (typeof deps?.ledger === 'function') {
    await deps.ledger(result);
  }
  return result;
}
