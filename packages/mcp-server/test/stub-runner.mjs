/**
 * A stand-in for Track A's runner.
 *
 * It exists to prove the BINDING — that the runner is resolved, that the input
 * and the injected fixer arrive, and that whatever comes back is rendered
 * unchanged. It deliberately implements none of the 12 steps: this track does
 * not own the pipeline, and a plausible local copy of it is how two tracks end
 * up shipping two pipelines.
 */
export const PIPELINE_STEPS = ['classify', 'outcome'];

export async function runTicket(input, deps) {
  return {
    ticket: input?.ticket?.key ?? null,
    compileKey: input?.classification?.key ?? null,
    specId: null,
    receivedKey: input?.classification?.key ?? null,
    sawFixer: typeof deps?.fix === 'function',
    sawApplyPatch: typeof deps?.applyPatch === 'function',
    sawTestScanner: typeof deps?.findTestReferences === 'function',
    fixerSaid: (await deps?.fix?.({}))?.reason ?? null,
    intendedScope: input?.intendedScope ?? 'MISSING',
    outcome: {
      kind: 'ESCALATE-STUB',
      summary: 'stub runner: the real pipeline is packages/runner',
      action: 'install @wcag-bot/runner',
    },
    steps: [{ step: 'classify', index: 1, status: 'ok', detail: 'supplied by the caller', durationMs: 0 }],
    durationMs: 0,
  };
}
