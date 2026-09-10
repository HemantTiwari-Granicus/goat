import { createHash } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import axe from 'axe-core';
import type { AxeResults } from 'axe-core';
import type { Page } from 'playwright';

export interface AxeEngineIdentity {
  readonly name: 'axe-core';
  readonly version: string;
  readonly sourceSha256: string;
}

export function validateAxeEngine(source: unknown, version: unknown): AxeEngineIdentity {
  if (typeof source !== 'string' || source.length < 100_000) {
    throw new Error('axe engine source is unavailable or malformed');
  }
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error('axe engine version is unavailable or malformed');
  }
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!new RegExp(`\\baxe\\.version\\s*=\\s*['\"]${escapedVersion}['\"]`).test(source)) {
    throw new Error('axe engine source does not declare the supplied version');
  }
  return {
    name: 'axe-core',
    version,
    sourceSha256: createHash('sha256').update(source).digest('hex'),
  };
}

export const AXE_SOURCE = axe.source;
export const AXE_ENGINE = Object.freeze(validateAxeEngine(AXE_SOURCE, axe.version));

/** One explicit injection seam shared by G1 and G5. */
export function createPinnedAxeBuilder(page: Page): AxeBuilder {
  return new AxeBuilder({ page, axeSource: AXE_SOURCE });
}

/** Refuse evidence produced by bytes that report a different engine version. */
export function assertPinnedAxeResult(results: Pick<AxeResults, 'testEngine'>): void {
  if (results.testEngine.name !== AXE_ENGINE.name || results.testEngine.version !== AXE_ENGINE.version) {
    throw new Error(
      `axe engine mismatch: injected ${AXE_ENGINE.name} ${AXE_ENGINE.version} ` +
        `(${AXE_ENGINE.sourceSha256}), result reported ${results.testEngine.name} ${results.testEngine.version}`,
    );
  }
}
