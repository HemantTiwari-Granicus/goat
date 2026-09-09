import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AT_VOCAB_VERSION } from '@wcag-bot/at-vocab';
import type { Assertion, AssertionKind, AssertionSpec } from '@wcag-bot/assertion-spec';
import type { Gate, GateId } from './types.js';
import type { PageSession } from './substrate/playwright.js';
import { createRulesGate } from './gates/rules.js';
import { createAriaSnapshotGate } from './gates/aria-snapshot.js';
import { createCdpAxTreeGate, needsCdp } from './gates/cdp-ax-tree.js';
import { createDomGate } from './gates/dom.js';
import { createContrastGate } from './gates/contrast.js';
import { createAriaAtGate } from './gates/aria-at.js';
import { createBehaviorGate } from './gates/behavior.js';
import { createSimulatorGate } from './gates/simulator.js';
import { hashModuleTree } from './verifier-version.js';

/**
 * Which gate decides each assertion kind.
 *
 * G5 is not here: it measures a before/after delta and belongs to the pipeline,
 * not to a one-state `verify()` call. G2b assists G2a on CDP-only ax-node
 * fields; every `ax-node` still requires G2a, and CDP-needing ones also require
 * G2b (see `requiredGatesFor`).
 */
export const ASSERTION_KIND_DECIDED_BY: Readonly<Record<AssertionKind, GateId>> = {
  rule: 'G1',
  'ax-node': 'G2a',
  announcement: 'G3',
  'aria-at': 'G4',
  behavior: 'G6',
  contrast: 'G7',
  dom: 'G8',
};

/**
 * The authoritative verify composition. One oracle, every call site.
 *
 * Order matches `createStandardGates` (documentation only for `verify()`, which
 * reorders by `mutatesPage`). G5 is deliberately absent.
 */
export const STANDARD_VERIFY_GATE_IDS = [
  'G1',
  'G2a',
  'G2b',
  'G8',
  'G7',
  'G4',
  'G6',
  'G3',
] as const satisfies readonly GateId[];

export type StandardVerifyGateId = (typeof STANDARD_VERIFY_GATE_IDS)[number];

/**
 * Stable input the version hash is taken over. A change here, or to the kind→gate
 * map, or to the standard id list, must move `VERIFIER_VERSION`.
 */
const VERIFIER_COMPOSITION = {
  gates: STANDARD_VERIFY_GATE_IDS,
  kindToGate: ASSERTION_KIND_DECIDED_BY,
  // G5 stays pipeline-owned; naming it keeps a silent re-introduction visible.
  pipelineOnly: ['G5'] as const,
} as const;

/**
 * B14: `VERIFIER_COMPOSITION` alone names the oracle's *shape* — which gates
 * exist and which kind each one decides — but not its *behavior*. Editing the
 * logic inside a gate (a threshold, a selector, a scoring rule) changed what
 * the oracle decided and moved `VERIFIER_VERSION` not at all, so two runs
 * could report the same version while being graded by two different oracles.
 *
 * The fix folds in a content hash over every emitted module this package
 * ships, discovered by walking `moduleRootDir()` — `dist/` in production,
 * `src/` under vitest (different bytes, both correct: see `hashModuleTree`).
 * `AT_VOCAB_VERSION` is folded in too, since the modelled-reader plane is
 * part of what a run is graded by.
 */
function moduleRootDir(): string {
  // `standard-gates.ts` sits at this package's own root (not in a
  // subdirectory), so its own directory *is* the tree to walk — it already
  // contains every gate under `gates/`, every substrate module, etc.
  return dirname(fileURLToPath(import.meta.url));
}

function deriveVerifierVersion(): string {
  const moduleHash = hashModuleTree(moduleRootDir());
  const payload = JSON.stringify({
    composition: VERIFIER_COMPOSITION,
    atVocabVersion: AT_VOCAB_VERSION,
    moduleHash,
  });
  const hash = createHash('sha256').update(payload).digest('hex').slice(0, 12);
  return `oracle-${hash}`;
}

/**
 * Derived from the oracle's composition AND the built bytes of every module
 * it ships (B14). Was frozen at `'0.0.1'` across 122 commits and 60+ gate
 * fixes, which made re-measurement illegible; the composition-only successor
 * fixed that for shape changes but stayed blind to in-place gate edits — the
 * single most common kind of change. This value is expected to move when the
 * toolchain re-emits `dist/` (a TypeScript bump, say) — that is legitimate,
 * not a regression.
 */
export const VERIFIER_VERSION = deriveVerifierVersion();

export interface StandardGatesOptions {
  /** Restore the page between mutating-gate assertions (G3, G6). */
  readonly reset: () => Promise<void>;
}

/**
 * Build the standard gate set for a one-state verify.
 *
 * Not included: **G5**. A single `verify` call has one page state and therefore
 * no delta. The runner holds the before-scan and runs G5 as its own step 11.
 */
export function createStandardGates(
  session: PageSession,
  opts: StandardGatesOptions,
): Gate[] {
  return [
    createRulesGate(session),
    createAriaSnapshotGate(session),
    createCdpAxTreeGate(session),
    createDomGate(session),
    createContrastGate(session),
    createAriaAtGate(session),
    createBehaviorGate(session, { reset: opts.reset }),
    createSimulatorGate(session, { reset: opts.reset }),
  ];
}

/** One assertion the composed gate set cannot decide. */
export interface GateCoverageGap {
  readonly assertionId: string;
  readonly assertionKind: AssertionKind;
  /** The gate that would decide this assertion, and is missing from the set. */
  readonly missingGate: GateId;
}

function requiredGatesFor(assertion: Assertion): readonly GateId[] {
  const primary = ASSERTION_KIND_DECIDED_BY[assertion.kind];
  if (assertion.kind === 'ax-node' && needsCdp(assertion.expect)) {
    return [primary, 'G2b'];
  }
  return [primary];
}

/**
 * Assertions in `spec` that no gate in `gateIds` can decide.
 *
 * Call this before a product run starts. An undecidable assertion used to reach
 * step 5 as INCONCLUSIVE and be mislabelled `BASELINE-DID-NOT-REPRODUCE`.
 */
export function gateCoverageGaps(
  spec: AssertionSpec,
  gateIds: readonly GateId[],
): GateCoverageGap[] {
  const present = new Set<GateId>(gateIds);
  const gaps: GateCoverageGap[] = [];
  for (const assertion of spec.assertions) {
    for (const required of requiredGatesFor(assertion)) {
      if (!present.has(required)) {
        gaps.push({
          assertionId: assertion.id,
          assertionKind: assertion.kind,
          missingGate: required,
        });
      }
    }
  }
  return gaps;
}

/** True when every assertion kind in the spec is covered by the gate ids. */
export function gateSetCoversSpec(
  spec: AssertionSpec,
  gateIds: readonly GateId[],
): boolean {
  return gateCoverageGaps(spec, gateIds).length === 0;
}
