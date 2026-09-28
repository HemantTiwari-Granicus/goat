import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ASSERTION_KIND_DECIDED_BY,
  STANDARD_VERIFY_GATE_IDS,
  VERIFIER_VERSION,
  createStandardGates,
  gateCoverageGaps,
  type GateId,
} from '../src/index.js';
import type { AssertionSpec } from '@wcag-bot/assertion-spec';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '../../..');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '.git') continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\.(ts|mjs|js)$/.test(name) && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

/** A product call site that builds its own gate array instead of createStandardGates. */
const INLINE_GATE_ARRAY =
  /gates\s*:\s*\[\s*(?:create(?:Rules|AriaSnapshot|CdpAxTree|Dom|Contrast|AriaAt|Behavior|Simulator|Regression)Gate)/;

const ALLOWED_INLINE = new Set([
  // The single authoritative definition.
  'packages/a11y-verify/src/standard-gates.ts',
  // Unit/integration tests intentionally compose partial sets.
]);

function isUnderTest(rel: string): boolean {
  return (
    rel.includes('/test/') ||
    rel.includes('/tests/') ||
    /\.test\.(ts|js|mjs)$/.test(rel) ||
    rel.includes('/scripts/') // calibration probes may pin subsets; product path is runner+mcp
  );
}

function minimalSpec(assertions: AssertionSpec['assertions']): AssertionSpec {
  return {
    specId: 'test-spec',
    // @ts-expect-error malformed fixture deliberately exercises parser rejection.
    version: 1,
    criterion: { wcagSc: '4.1.2', level: 'A' },
    target: { selector: 'body' },
    substrate: {
      kind: 'page',
      url: 'https://example.test/',
    },
    assertions,
    scope: {
      allowedWritePaths: ['src/**'],
      maxFilesChanged: 5,
      maxLinesChanged: 200,
    },
  };
}

describe('standard gate set', () => {
  it('createStandardGates returns exactly STANDARD_VERIFY_GATE_IDS, once each', () => {
    const session = {
      page: {} as never,
      engine: 'chromium' as const,
      supportsCdp: true,
      close: async () => {},
    };
    const gates = createStandardGates(session as never, { reset: async () => {} });
    expect(gates.map((g) => g.id)).toEqual([...STANDARD_VERIFY_GATE_IDS]);
    expect(new Set(gates.map((g) => g.id)).size).toBe(STANDARD_VERIFY_GATE_IDS.length);
  });

  it('every AssertionKind maps to a gate that is in the standard set', () => {
    for (const [kind, gate] of Object.entries(ASSERTION_KIND_DECIDED_BY)) {
      expect(
        STANDARD_VERIFY_GATE_IDS.includes(gate as (typeof STANDARD_VERIFY_GATE_IDS)[number]),
        `${kind} → ${gate} missing from STANDARD_VERIFY_GATE_IDS`,
      ).toBe(true);
    }
  });

  it('VERIFIER_VERSION is derived (oracle- + content hash), not the frozen 0.0.1', () => {
    expect(VERIFIER_VERSION).toMatch(/^oracle-[0-9a-f]{12}$/);
    expect(VERIFIER_VERSION).not.toBe('0.0.1');
  });

  it('a rule assertion against the old 4-gate set names the missing G1', () => {
    const spec = minimalSpec([
      { kind: 'rule', id: 'aria-valid-attr', engine: 'axe', ruleId: 'aria-valid-attr' },
    ]);
    const oldFour: GateId[] = ['G2a', 'G2b', 'G8', 'G6'];
    const gaps = gateCoverageGaps(spec, oldFour);
    expect(gaps).toEqual([
      {
        assertionId: 'aria-valid-attr',
        assertionKind: 'rule',
        missingGate: 'G1',
      },
    ]);
  });

  it('the standard set covers every kind Gate 0 can emit', () => {
    const kinds = Object.keys(ASSERTION_KIND_DECIDED_BY) as AssertionSpec['assertions'][number]['kind'][];
    const assertions = kinds.map((kind) => {
      switch (kind) {
        case 'rule':
          return { kind, id: 'r', engine: 'axe' as const, ruleId: 'button-name' };
        case 'ax-node':
          return { kind, id: 'a', selector: 'button', expect: { namePattern: '.+' } };
        case 'announcement':
          return {
            kind,
            id: 'n',
            steps: [] as const,
            expectPhrases: ['x'],
          };
        case 'aria-at':
          return {
            kind,
            id: 'at',
            pattern: 'checkbox',
            assertionId: 'roleCheckbox',
            priority: 1 as const,
          };
        case 'behavior':
          return { kind, id: 'b', scenario: 'no-keyboard-trap' as const };
        case 'contrast':
          return { kind, id: 'c', selector: 'p', minRatio: 4.5 };
        case 'dom':
          return { kind, id: 'd', selector: 'div', expect: { attributeAbsent: ['aria-label'] } };
        default: {
          const _exhaustive: never = kind;
          return _exhaustive;
        }
      }
    });
    const gaps = gateCoverageGaps(minimalSpec(assertions as AssertionSpec['assertions']), [
      ...STANDARD_VERIFY_GATE_IDS,
    ]);
    expect(gaps).toEqual([]);
  });
});

describe('one gate set — product call sites may not invent a second', () => {
  it('runner and mcp-server call createStandardGates; no inline gates: [ create*Gate', () => {
    const offenders: string[] = [];
    for (const dir of ['packages/runner', 'packages/mcp-server']) {
      for (const file of walk(join(ROOT, dir))) {
        const rel = relative(ROOT, file).replaceAll('\\', '/');
        if (isUnderTest(rel) || ALLOWED_INLINE.has(rel)) continue;
        const src = readFileSync(file, 'utf8');
        if (INLINE_GATE_ARRAY.test(src)) {
          offenders.push(rel);
        }
        // Local helper that rebuilds the set is the same defect.
        if (
          /function\s+gatesFor\s*\(/.test(src) &&
          /createRulesGate|createAriaSnapshotGate/.test(src)
        ) {
          offenders.push(`${rel} (local gatesFor)`);
        }
      }
    }
    expect(offenders, `second gate-set literal at:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('runner and mcp-server both import createStandardGates', () => {
    for (const rel of [
      'packages/runner/src/run.ts',
      'packages/mcp-server/src/operations.ts',
    ]) {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      expect(src, rel).toMatch(/createStandardGates/);
    }
  });
});
