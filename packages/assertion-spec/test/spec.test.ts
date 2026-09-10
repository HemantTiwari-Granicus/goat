import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  parseSpec,
  parseSpecStrict,
  withSpecId,
  computeSpecId,
  verifySpecId,
  assertionsOfKind,
  isLoopEligible,
  SpecValidationError,
  normalizeHarnessPath,
  type AssertionSpec,
} from '../src/index.js';

const base: Omit<AssertionSpec, 'specId'> = {
  specVersion: 1,
  ticket: {
    key: 'DEMO-1',
    url: 'https://tracker.example.com/DEMO-1',
    title: 'Ribbon buttons have no labels',
    body: 'Icon-only buttons in the ribbon expose no accessible name.',
  },
  criterion: { wcagSc: '4.1.2', level: 'A', actRuleId: '97a4e1' },
  substrate: {
    kind: 'component',
    harnessUrl: 'http://localhost:6006/iframe.html?id=ribbon--default',
    component: 'RibbonButton',
    fixture: 'default',
  },
  target: { componentPath: 'src/components/RibbonButton.tsx', selector: '.ribbon' },
  assertions: [
    {
      kind: 'ax-node',
      id: 'nameNotEmpty',
      selector: '.ribbon button',
      expect: { role: 'button', namePattern: '.+' },
    },
  ],
  scope: {
    allowedWritePaths: ['src/components/**'],
    maxFilesChanged: 3,
    maxLinesChanged: 60,
  },
};

describe('validation', () => {
  it('accepts a well-formed spec', () => {
    expect(() => parseSpec(withSpecId(base))).not.toThrow();
  });

  it('accepts deterministic fill setup for a later-field validation state', () => {
    const spec = withSpecId({
      ...base,
      substrate: {
        kind: 'component' as const,
        harnessUrl: 'http://localhost:6006/iframe.html?id=ribbon--default',
        component: 'RibbonButton',
        fixture: 'default',
        setup: [{ do: 'fill' as const, selector: '#required', value: 'ok' }],
      },
    });
    expect(() => parseSpec(spec)).not.toThrow();
  });

  it('binds a fill value into the frozen spec identity', () => {
    const build = (value: string) => withSpecId({
      ...base,
      substrate: {
        kind: 'component' as const,
        harnessUrl: 'http://localhost:6006/iframe.html?id=ribbon--default',
        component: 'RibbonButton',
        fixture: 'default',
        setup: [{ do: 'fill' as const, selector: '#required', value }],
      },
    });
    expect(build('ok').specId).not.toBe(build('bad').specId);
  });

  it('rejects an empty assertion set — a spec that asserts nothing cannot fail', () => {
    expect(() => parseSpec(withSpecId({ ...base, assertions: [] }))).toThrow(SpecValidationError);
  });

  it('rejects duplicate assertion ids', () => {
    const spec = withSpecId({
      ...base,
      assertions: [base.assertions[0]!, { ...base.assertions[0]! }],
    });
    expect(() => parseSpec(spec)).toThrow(/duplicate assertion ids/);
  });

  it('rejects an expectation that asserts nothing', () => {
    const spec = withSpecId({
      ...base,
      assertions: [{ kind: 'ax-node', id: 'empty', selector: 'button', expect: {} }],
    });
    expect(() => parseSpec(spec)).toThrow(/at least one property/);
  });

  it('requires apgPattern when an aria-at assertion is present', () => {
    const spec = withSpecId({
      ...base,
      assertions: [
        { kind: 'aria-at', id: 'a1', pattern: 'checkbox', assertionId: 'roleCheckbox', priority: 1 },
      ],
    });
    expect(() => parseSpec(spec)).toThrow(/apgPattern/);
  });

  it('rejects announcement assertions on a page substrate', () => {
    const spec = withSpecId({
      ...base,
      substrate: { kind: 'page', url: 'https://app.example.com/settings' },
      assertions: [
        { kind: 'announcement', id: 'a1', steps: [], expectPhrases: ['button, Save'] },
      ],
    });
    expect(() => parseSpec(spec)).toThrow(/component substrate/);
  });

  it('rejects a malformed WCAG success criterion', () => {
    const spec = withSpecId({ ...base, criterion: { wcagSc: '4.1', level: 'A' } });
    expect(() => parseSpec(spec)).toThrow(/WCAG SC/);
  });

  it('reports every issue with a path, not just the first', () => {
    try {
      parseSpec({ specVersion: 1, specId: 'x' });
      expect.unreachable('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(SpecValidationError);
      const err = e as SpecValidationError;
      expect(err.issues.length).toBeGreaterThan(1);
      expect(err.issues.every((i) => typeof i.path === 'string')).toBe(true);
    }
  });
});

describe('tamper evidence', () => {
  it('round-trips a spec with a matching hash', () => {
    const spec = withSpecId(base);
    expect(verifySpecId(spec)).toBe(true);
    expect(() => parseSpecStrict(spec)).not.toThrow();
  });

  it('detects a spec edited after freezing', () => {
    // The exact attack the filesystem permission is the primary defence against:
    // weakening the assertion so the fixer's patch passes.
    const spec = withSpecId(base);
    const tampered: AssertionSpec = {
      ...spec,
      assertions: [
        { kind: 'ax-node', id: 'nameNotEmpty', selector: '.ribbon button', expect: { role: 'button' } },
      ],
    };
    expect(verifySpecId(tampered)).toBe(false);
    expect(() => parseSpecStrict(tampered)).toThrow(/was modified/);
  });

  it('hashes independently of key order', () => {
    const a = computeSpecId(base);
    const reordered = {
      scope: base.scope,
      assertions: base.assertions,
      target: base.target,
      substrate: base.substrate,
      criterion: base.criterion,
      ticket: base.ticket,
      specVersion: base.specVersion,
    } as Omit<AssertionSpec, 'specId'>;
    expect(computeSpecId(reordered)).toBe(a);
  });

  it('changes the hash when scope limits change', () => {
    const widened = { ...base, scope: { ...base.scope, maxFilesChanged: 999 } };
    expect(computeSpecId(widened)).not.toBe(computeSpecId(base));
  });

  it('is stable across checkout paths when harnessPath is set', () => {
    const shared = {
      ...base,
      substrate: {
        kind: 'component' as const,
        harnessPath: 'eval/phase2/fixtures/tickets.html',
        component: 'RibbonButton',
        fixture: 'default',
      },
    };
    expect(computeSpecId(shared)).toBe(computeSpecId({ ...shared }));
  });

  it('derives harnessUrl from harnessPath at parse time', () => {
    const root = mkdtempSync(join(tmpdir(), 'wcag-harness-'));
    const rel = 'fixtures/tickets.html';
    mkdirSync(join(root, 'fixtures'), { recursive: true });
    writeFileSync(join(root, rel), '<html></html>');
    const spec = withSpecId({
      ...base,
      substrate: {
        kind: 'component',
        harnessPath: rel,
        component: 'RibbonButton',
        fixture: 'default',
      },
    });
    const parsed = parseSpec(spec, { repoRoot: root });
    expect(parsed.substrate.kind).toBe('component');
    if (parsed.substrate.kind === 'component') {
      expect(parsed.substrate.harnessUrl).toBe(pathToFileURL(join(root, rel)).href);
    }
  });

  it('rejects harnessPath and harnessUrl together', () => {
    const root = mkdtempSync(join(tmpdir(), 'wcag-harness-'));
    const rel = 'fixtures/a.html';
    mkdirSync(join(root, 'fixtures'), { recursive: true });
    writeFileSync(join(root, rel), '<html></html>');
    const spec = withSpecId({
      ...base,
      substrate: {
        kind: 'component',
        harnessPath: rel,
        harnessUrl: 'file:///wrong/other.html',
        component: 'RibbonButton',
        fixture: 'default',
      },
    });
    expect(() => parseSpec(spec, { repoRoot: root })).toThrow(/not both/);
  });

  it('differs when harnessPath differs', () => {
    const a = computeSpecId({
      ...base,
      substrate: {
        kind: 'component',
        harnessUrl: 'file:///a/eval/phase2/fixtures/tickets.html',
        harnessPath: 'eval/phase2/fixtures/tickets.html',
        component: 'X',
        fixture: 'default',
      },
    });
    const b = computeSpecId({
      ...base,
      substrate: {
        kind: 'component',
        harnessUrl: 'file:///a/eval/phase2/fixtures/other.html',
        harnessPath: 'eval/phase2/fixtures/other.html',
        component: 'X',
        fixture: 'default',
      },
    });
    expect(a).not.toBe(b);
  });

  it('still hashes file:// harnessUrl when harnessPath is absent', () => {
    const a = computeSpecId({
      ...base,
      substrate: {
        kind: 'component',
        harnessUrl: 'file:///checkout-a/fixture.html',
        component: 'X',
        fixture: 'default',
      },
    });
    const b = computeSpecId({
      ...base,
      substrate: {
        kind: 'component',
        harnessUrl: 'file:///checkout-b/fixture.html',
        component: 'X',
        fixture: 'default',
      },
    });
    expect(a).not.toBe(b);
  });
});

describe('harnessPath validation', () => {
  function specWithHarnessPath(harnessPath: string): AssertionSpec {
    return withSpecId({
      ...base,
      substrate: {
        kind: 'component',
        harnessPath,
        component: 'RibbonButton',
        fixture: 'default',
      },
    });
  }

  it('accepts a normalized repo-relative path', () => {
    expect(normalizeHarnessPath('eval/phase2/fixtures/tickets.html')).toBe(
      'eval/phase2/fixtures/tickets.html',
    );
  });

  it.each([
    [' ', /whitespace/],
    ['../outside.html', /\.\./],
    ['C:/tmp/x.html', /drive letter/i],
    ['eval\\phase2\\x.html', /backslashes/i],
    ['/eval/x.html', /start with/i],
    ['eval/./x.html', /"\."|empty/i],
    ['eval//x.html', /empty/i],
  ] as const)('rejects %j', (harnessPath, pattern) => {
    expect(() => parseSpec(specWithHarnessPath(harnessPath), { repoRoot: '/tmp/repo' })).toThrow(
      pattern,
    );
  });

  it('requires repoRoot when harnessPath is set and harnessUrl is absent', () => {
    expect(() => parseSpec(specWithHarnessPath('eval/x.html'))).toThrow(/repoRoot is required/);
  });

  it('rejects harnessPath and harnessUrl together at the schema boundary', () => {
    const root = mkdtempSync(join(tmpdir(), 'wcag-harness-'));
    const rel = 'fixtures/tickets.html';
    mkdirSync(join(root, 'fixtures'), { recursive: true });
    writeFileSync(join(root, rel), '<html></html>');
    const spec = withSpecId({
      ...base,
      substrate: {
        kind: 'component',
        harnessPath: rel,
        harnessUrl: pathToFileURL(join(root, rel)).href,
        component: 'RibbonButton',
        fixture: 'default',
      },
    });
    expect(() => parseSpec(spec, { repoRoot: root })).toThrow(/not both/);
  });

  it('rejects empty repoRoot when harnessPath is set', () => {
    expect(() => parseSpec(specWithHarnessPath('eval/x.html'), { repoRoot: '' })).toThrow(
      /repoRoot must not be empty or whitespace/,
    );
  });

  it('rejects whitespace repoRoot when harnessPath is set', () => {
    expect(() => parseSpec(specWithHarnessPath('eval/x.html'), { repoRoot: '   ' })).toThrow(
      /repoRoot must not be empty or whitespace/,
    );
  });

  it('pins the legacy URL-only specId so identity cannot silently move', () => {
    expect(computeSpecId(base)).toBe('cb49bedf88782277e88765054c6bf589');
  });
});

describe('helpers', () => {
  it('narrows assertions by kind', () => {
    const spec = withSpecId({
      ...base,
      criterion: { ...base.criterion, apgPattern: 'checkbox' },
      assertions: [
        base.assertions[0]!,
        { kind: 'aria-at', id: 'a2', pattern: 'checkbox', assertionId: 'roleCheckbox', priority: 1 },
      ],
    });
    const ariaAt = assertionsOfKind(parseSpec(spec), 'aria-at');
    expect(ariaAt).toHaveLength(1);
    expect(ariaAt[0]!.assertionId).toBe('roleCheckbox');
  });

  it('marks page substrates as loop-ineligible', () => {
    expect(isLoopEligible(parseSpec(withSpecId(base)))).toBe(true);
    const pageSpec = withSpecId({
      ...base,
      substrate: { kind: 'page', url: 'https://app.example.com/settings' },
    });
    expect(isLoopEligible(parseSpec(pageSpec))).toBe(false);
  });
});
