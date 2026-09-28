import {
  acceptanceManifestId,
  freezeAcceptanceManifest,
  freezeAcceptanceTrust,
  parseSpecStrict,
  withReadinessSetup,
} from '@wcag-bot/assertion-spec';
import { acceptWithoutHostContext, adjudicateAcceptance } from '@wcag-bot/acceptance';

/** Validate and copy the complete recipe before either checkout can execute code. */
export function prepareScenarios(opts) {
  if (opts.acceptanceManifest === undefined) return null;
  const manifest = freezeAcceptanceManifest(opts.acceptanceManifest);
  const bindings = opts.acceptanceScenarios;
  if (!Array.isArray(bindings)) throw new Error('acceptanceScenarios must bind the frozen manifest');
  const seen = new Set();
  const specs = bindings.map(binding => {
    const scenario = manifest.scenarios.find(s => s.id === binding.scenarioId);
    if (!scenario || seen.has(binding.scenarioId)) throw new Error('unknown or duplicate scenario binding');
    seen.add(binding.scenarioId);
    const original = parseSpecStrict(binding.spec);
    if (original.specId !== scenario.evidenceIdentity || original.ticket.key !== manifest.ticketKey)
      throw new Error(`scenario recipe identity mismatch: ${scenario.id}`);
    if (!scenario.assertionIds.every(id => original.assertions.some(a => a.id === id)))
      throw new Error(`scenario recipe omits required assertions: ${scenario.id}`);
    if (original.substrate.kind !== 'component') throw new Error('Mosaic scenarios require component substrates');
    const url = new URL(original.substrate.harnessUrl);
    if (url.origin !== `http://localhost:${opts.port}` || url.pathname !== '/iframe.html')
      throw new Error(`scenario must use the pinned local Storybook: ${scenario.id}`);
    const ready = withReadinessSetup(original);
    if (ready.specId !== original.specId)
      throw new Error(`scenario must include readiness setup before freezing its recipe: ${scenario.id}`);
    return { scenario, spec: original };
  });
  // Missing bindings are retained as untested outcomes, never removed from the manifest.
  return { manifest, manifestId: acceptanceManifestId(manifest), specs,
    trust: opts.acceptanceTrust === undefined ? undefined : freezeAcceptanceTrust(opts.acceptanceTrust),
    hostAcceptanceContext: opts.hostAcceptanceContext };
}

export async function runScenarios(prepared, deps, context) {
  if (!prepared) return [];
  const results = [];
  for (const { scenario, spec } of prepared.specs) {
    if (scenario.verificationMethod !== 'browser') continue;
    try {
      await deps.waitForHttp200(spec.substrate.harnessUrl, context.timeoutMs);
      const result = await deps.runGate(spec);
      results.push({ scenarioId: scenario.id, specId: spec.specId, ...result });
    } catch (error) {
      results.push({ scenarioId: scenario.id, specId: spec.specId, verdict: 'INCONCLUSIVE',
        evidence: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}

/** Aggregate browser outcomes without treating absent execution as a successful scenario. */
export function scenarioArmVerdict(arm, prepared) {
  if (!arm.ok || !prepared) return arm;
  const verdicts = [arm.verdict];
  for (const scenario of prepared.manifest.scenarios) {
    const result = arm.scenarios?.find(r => r.scenarioId === scenario.id);
    verdicts.push(result?.verdict ?? 'INCONCLUSIVE');
  }
  return { ...arm, verdict: verdicts.includes('INCONCLUSIVE') ? 'INCONCLUSIVE'
    : verdicts.every(v => v === 'PASS') ? 'PASS'
    : verdicts.some(v => v === 'FAIL') ? 'FAIL' : 'INCONCLUSIVE' };
}

/** Shared acceptance consumes measured results, not the fixer's claim about what passed. */
export async function scenarioAcceptance(prepared, baseline, fix, primaryRegression, compare) {
  if (!prepared) return { acceptance: acceptWithoutHostContext({}) };
  const scenarioResults = [];
  const identity = fix.candidateIdentity;
  const regressions = [{ id: 'primary', result: primaryRegression }];
  for (const scenario of prepared.manifest.scenarios) {
    const result = fix.scenarios?.find(r => r.scenarioId === scenario.id);
    const before = baseline.scenarios?.find(r => r.scenarioId === scenario.id);
    if (result) {
      const raw = result.raw;
      const binding = prepared.specs.find(s => s.scenario.id === scenario.id);
      const identityMatches = raw?.specId === binding?.spec.specId && raw?.verifierVersion === identity?.verifierVersion;
      scenarioResults.push({ manifestId: prepared.manifestId, scenarioId: scenario.id, phase: 'candidate', identity,
        caller: scenario.caller, evidenceIdentity: scenario.evidenceIdentity,
        verificationMethod: 'browser', evidence: result.evidence || 'no observation detail',
        assertions: scenario.assertionIds.map(id => {
          const observations = raw?.target?.filter(a => a.assertionId === id) ?? [];
          const observation = observations.length === 1 ? observations[0] : undefined;
          const status = identityMatches && observation ? observation.status : 'inconclusive';
          return { assertionId: id,
            verdict: status === 'pass' && result.verdict === 'PASS' ? 'PASS'
              : status === 'fail' ? 'FAIL' : 'INCONCLUSIVE',
            evidence: identityMatches ? JSON.stringify(observation ?? 'assertion not measured')
              : 'raw verifier recipe identity missing or mismatched' };
        }) });
    }
    regressions.push({ id: scenario.id, result: await compare({ baseline: before, fix: result }) });
  }
  const failed = regressions.filter(r => r.result?.regressed);
  const gaps = regressions.filter(r => !r.result?.measured || r.result?.newIncomplete?.length);
  const nonRegression = { id: 'non-regression', phase: 'candidate', identity,
    verdict: failed.length ? 'FAIL' : gaps.length ? 'INCONCLUSIVE' : 'PASS',
    evidence: JSON.stringify(regressions) };
  const acceptanceEvidence = { candidateIdentity: identity, scenarioResults,
    projectChecks: (fix.projectChecks ?? []).map(check => ({ ...check, phase: 'candidate', identity })), nonRegression };
  const observations = { ...acceptanceEvidence };
  const acceptance = prepared.hostAcceptanceContext === undefined
    ? acceptWithoutHostContext({ manifest: prepared.manifest, ...observations }, prepared.trust)
    : adjudicateAcceptance(prepared.hostAcceptanceContext, observations, [prepared.manifest]);
  return { acceptance, acceptanceEvidence };
}
