import { describe, expect, it } from 'vitest';
import {
  AXE_ENGINE,
  AXE_SOURCE,
  assertPinnedAxeResult,
  validateAxeEngine,
} from '../src/axe-engine.js';

describe('pinned axe engine', () => {
  it('uses the direct 4.13.0 source and binds its exact bytes', () => {
    expect(AXE_ENGINE.version).toBe('4.13.0');
    expect(AXE_ENGINE.sourceSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(validateAxeEngine(AXE_SOURCE, '4.13.0')).toEqual(AXE_ENGINE);
    expect(Object.isFrozen(AXE_ENGINE)).toBe(true);
  });

  it.each([
    ['', '4.13.0'],
    ['not axe', '4.13.0'],
    ['x'.repeat(100_000), ''],
    ['x'.repeat(100_000), 'latest'],
    ['x'.repeat(100_000), '4.13.0'],
    [AXE_SOURCE, '4.12.1'],
  ])('refuses unavailable or malformed source/version', (source, version) => {
    expect(() => validateAxeEngine(source, version)).toThrow(/unavailable|malformed|does not declare/);
  });

  it('refuses a result that reports a different engine name or version', () => {
    expect(() => assertPinnedAxeResult({
      testEngine: { name: 'axe-core', version: '4.12.1' },
    })).toThrow(/axe engine mismatch/);
    expect(() => assertPinnedAxeResult({
      testEngine: { name: 'other-engine', version: AXE_ENGINE.version },
    })).toThrow(/axe engine mismatch/);
  });
});
