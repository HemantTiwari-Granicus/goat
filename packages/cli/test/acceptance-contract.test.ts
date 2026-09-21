import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compileSpec } from '@wcag-bot/mcp-server';
import { type AcceptanceManifest } from '@wcag-bot/assertion-spec';
import { loadProfile } from '@wcag-bot/project-profile';
import { acceptanceControlPathViolation, parseAccepted, readAcceptanceHarnessIdentity } from '../src/drive.js';
const ticket = { key: 'MOS-1929', url: 'https://jira.invalid/MOS-1929', title: 'Escape cancels', body: 'Escape cancels without deleting data' };
const compiled = compileSpec({ key: 'pattern:dialog-cancellation-preserves-state', params: { dialog: '#dialog', invoker: '#open', data: '#edited-data', navigation: '#navigation-state' }, ticket, substrate: { kind: 'page', url: 'http://localhost/dialog' } });
if (compiled.status !== 'compiled') throw new Error(compiled.reason);
const manifest: AcceptanceManifest = { version: 1, ticketKey: ticket.key, requirements: [{ id: 'cancel', source: 'ticket', quote: ticket.body, assertionIds: compiled.spec.assertions.map(a => a.id), scenarioIds: ['form'] }], scenarios: [{ id: 'form', caller: 'Form.tsx', initialState: 'edits present', setup: ['populate form'], actions: ['request departure', 'Escape'], expectedResult: 'edits retained, navigation cancelled, focus restored', verificationMethod: 'browser', evidenceIdentity: compiled.spec.specId, assertionIds: compiled.spec.assertions.map(a => a.id) }], affectedCallers: ['Form.tsx'], coverageGaps: [], requiredProjectChecks: ['test'] };
const accepted = { key: 'pattern:dialog-cancellation-preserves-state', target: 'dialog', asserts: 'Escape closes and returns focus', requirements: [{ quote: ticket.body, covered: true }], acceptanceManifest: manifest, acceptanceScenarios: [{ scenarioId: 'form', spec: compiled.spec }] };
describe('accepted drive contract public boundary', () => {
  it('rejects absent requirement scope even when the selected oracle is valid', () => {
    expect(parseAccepted({ key: accepted.key, target: 'dialog', asserts: accepted.asserts }).ok).toBe(false);
  });
  it('accepts and freezes the manifest with compiled scenario recipes', () => {
    const parsed = parseAccepted(accepted);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(Object.isFrozen(parsed.value.acceptanceManifest)).toBe(true);
  });
  it('refuses omitted caller recipes and modified compiled specs before authoring', () => {
    expect(parseAccepted({ ...accepted, acceptanceScenarios: [] }).ok).toBe(false);
    const spec = structuredClone(compiled.spec); spec.assertions.pop();
    expect(parseAccepted({ ...accepted, acceptanceScenarios: [{ scenarioId: 'form', spec }] }).ok).toBe(false);
  });
  it('refuses a manifest dropping one of the classifier ticket outcomes', () => {
    expect(parseAccepted({ ...accepted, requirements: [...accepted.requirements, { quote: 'another ticket outcome', covered: false }] }).ok).toBe(false);
  });
  it('keeps checkpoint controls outside writable target, including symlinked new paths', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'acceptance-controls-'));
    try {
      const target = join(dir, 'target'); await mkdir(target);
      await symlink(target, join(dir, 'alias'));
      expect(await acceptanceControlPathViolation(target, { checkpoints: join(target, 'new', 'checkpoints') })).toContain('outside');
      expect(await acceptanceControlPathViolation(target, { checkpoints: join(dir, 'alias', 'new', 'checkpoints') })).toContain('outside');
      expect(await acceptanceControlPathViolation(target, { checkpoints: join(dir, 'controls', 'checkpoints') })).toBeNull();
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it('pins the acceptance policy and canonicalizes the project profile', () => {
    const profile = loadProfile('sv-mosaic');
    const pinned = readAcceptanceHarnessIdentity(undefined, profile);
    expect(readAcceptanceHarnessIdentity(undefined, { ...profile, commands: { ...profile.commands, test: 'true' } })).not.toBe(pinned);
    expect(readAcceptanceHarnessIdentity(undefined, structuredClone(profile))).toBe(pinned);
  });
});
