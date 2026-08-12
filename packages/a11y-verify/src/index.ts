import { parseSpec, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  EMPTY_REGRESSION,
  type Gate,
  type GateId,
  type GateResult,
  type Regression,
  type VerifyResult,
} from './types.js';
import { computeVerdict, mergeOutcomes } from './verdict.js';

export * from './types.js';
export * from './verdict.js';
export * from './feedback.js';
export * from './ax/node.js';
export * from './substrate/playwright.js';
export * from './gates/aria-snapshot.js';
export * from './gates/cdp-ax-tree.js';
export * from './gates/rules.js';
export * from './gates/collapse.js';
export * from './gates/behavior.js';
export * from './gates/contrast.js';
export * from './gates/simulator.js';
export * from './gates/aria-at.js';
export * from './gates/dom.js';
export * from './gates/regression.js';
export * from './ax/identity.js';
export * from './ax/read.js';

/** Bumped on any change that could move a verdict. Recorded on every result. */
export const VERIFIER_VERSION = '0.0.1';

export interface RunOptions {
  readonly spec: AssertionSpec;
  readonly gates: readonly Gate[];
  readonly baseline?: VerifyResult;
  /** Regression evidence, supplied by G5. Defaults to empty on a baseline run. */
  readonly regression?: Regression;
  readonly now?: () => number;
}

/**
 * Run the applicable gates and decide a verdict.
 *
 * Gates are isolated: one throwing yields an `inconclusive` gate result rather
 * than taking down the run, so an integration bug surfaces as "could not verify"
 * instead of a spurious FAIL that burns a loop iteration.
 */
export async function verify(opts: RunOptions): Promise<VerifyResult> {
  const clock = opts.now ?? (() => Date.now());
  const started = clock();
  const gates: Partial<Record<GateId, GateResult>> = {};

  // Validate here, not only in Gate 0.
  //
  // `parseSpec` rejects vacuous assertions — a `namePattern` matching the empty
  // string, an expectation asserting no property — but it was called ONLY by
  // `compileFromRule`. Every other caller (the eval harness, the tests, any
  // future CLI or MCP entry point) reached the gates unvalidated, and an
  // expectation asserting nothing came back PASS. The guard existed and simply
  // was not on the path.
  //
  // A malformed spec is a caller bug, so it throws rather than returning
  // INCONCLUSIVE: a verdict implies the spec was checkable, and manufacturing
  // one here would hide the defect at exactly the layer meant to catch it.
  let validated: AssertionSpec;
  try {
    // Use the VALIDATED value, not the original. Running the gates against the
    // input object is harmless only while the schema neither defaults nor
    // transforms anything — a guarantee nobody was maintaining, and one that
    // broke the moment a `.default()` was added during this very review.
    validated = parseSpec(opts.spec);
  } catch (err) {
    const issues =
      err && typeof err === 'object' && 'issues' in err
        ? (err as { issues?: readonly { path: string; message: string }[] }).issues ?? []
        : [];
    throw new Error(
      `verify() was given an invalid AssertionSpec — ` +
        (issues.length > 0
          ? issues.map((i) => `${i.path}: ${i.message}`).join('; ')
          : String(err instanceof Error ? err.message : err)),
    );
  }

  // Results are keyed by gate id, so two gates sharing one would silently
  // overwrite each other — and the loser's FAIL would be erased before
  // `mergeOutcomes` ever saw it. Running G2a across several browser engines is
  // an intended use, so this is reachable, not theoretical.
  const ids = opts.gates.map((g) => g.id);
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (duplicates.length > 0) {
    throw new Error(
      `duplicate gate ids: ${[...new Set(duplicates)].join(', ')} — ` +
        `give each instance a distinct id or results will be silently dropped`,
    );
  }

  // Read-only gates run first, unconditionally, regardless of the order the
  // caller supplied. A mutating gate running first can put the page into the
  // state a later gate is asked to verify, turning the oracle into the source of
  // its own evidence. Ordering is too important to leave to the caller.
  const ordered = [
    ...opts.gates.filter((g) => !g.mutatesPage),
    ...opts.gates.filter((g) => g.mutatesPage),
  ];

  for (const gate of ordered) {
    if (!gate.appliesTo(validated)) {
      gates[gate.id] = {
        gate: gate.id,
        status: 'skipped',
        assertions: [],
        durationMs: 0,
        detail: { reason: 'no assertions of a kind this gate can decide' },
      };
      continue;
    }
    const gateStarted = clock();
    try {
      const result = await gate.run({
        spec: validated,
        ...(opts.baseline ? { baseline: opts.baseline } : {}),
      });
      // Validate the shape here rather than trusting it downstream: a gate that
      // returns a malformed result would otherwise throw outside this try block
      // and produce no VerifyResult at all — failing precisely when the
      // "surfaces as could-not-verify" promise matters most.
      if (!result || !Array.isArray(result.assertions)) {
        throw new Error(`gate ${gate.id} returned a malformed result`);
      }
      gates[gate.id] = result;
    } catch (err) {
      gates[gate.id] = {
        gate: gate.id,
        status: 'inconclusive',
        assertions: [],
        durationMs: clock() - gateStarted,
        detail: { error: err instanceof Error ? err.message : String(err) },
      };
    }
  }

  // Merge before deciding: G2a abstaining on what only G2b can see must not sit
  // alongside G2b's answer and block the verdict.
  const target = mergeOutcomes(Object.values(gates).flatMap((g) => g.assertions));
  const regression = opts.regression ?? EMPTY_REGRESSION;
  const { verdict, reasons } = computeVerdict({
    gates,
    target,
    regression,
    // Reconciling against the spec is what stops an uncovered assertion from
    // disappearing into a PASS.
    expectedAssertionIds: validated.assertions.map((a) => a.id),
  });

  return {
    verdict,
    specId: validated.specId,
    verifierVersion: VERIFIER_VERSION,
    target,
    regression,
    gates,
    reasons,
    durationMs: clock() - started,
  };
}
