/**
 * Skill injection into the fix prompt + provenance stamping.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { skillIdsFromProvenance } from '@wcag-bot/assertion-spec';
import { measureHouseStyle } from '@wcag-bot/codemod';
import { createCursorFixProvider, buildPromptWithSkills } from '../src/provider.js';
import { renderFixPrompt } from '../src/prompt.js';
import { fixedSources } from '../src/sources.js';
import type { ModelInvocation, ModelInvokeResult } from '../src/types.js';
import {
  FIXED_TEXT,
  SOURCE_REL,
  SOURCE_TEXT,
  makeRequest,
  replyFixing,
} from './fixture.js';

let root: string;
let repoRoot: string;
let scratchRoot: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'fix-agent-skills-'));
  repoRoot = join(root, 'repo');
  scratchRoot = join(root, 'scratch');
  await mkdir(join(repoRoot, dirname(SOURCE_REL)), { recursive: true });
  await mkdir(scratchRoot, { recursive: true });
  await writeFile(join(repoRoot, SOURCE_REL), SOURCE_TEXT, 'utf8');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('skills in the fix prompt', () => {
  it('injects fenced skill DATA for dialog/composite keys when skills are on', () => {
    const req = makeRequest({ compileKey: 'pattern:dialog-focus-management' });
    const sources = [{ path: SOURCE_REL, text: SOURCE_TEXT }];
    const houseStyle = measureHouseStyle(sources);
    const { prompt, skillIds } = buildPromptWithSkills(req, sources, houseStyle, 'on');
    expect(skillIds).toEqual(['dialog-modal-focus']);
    expect(prompt).toContain('<<<SKILL');
    expect(prompt).toMatch(/reference DATA/);
    expect(prompt).toContain('second-keyboard-handler');
    // Ticket fence still present; skills do not replace it.
    expect(prompt).toContain('<<<TICKET');
  });

  it('omits skills when the A/B toggle is off', () => {
    const req = makeRequest({ compileKey: 'pattern:dialog-focus-management' });
    const sources = [{ path: SOURCE_REL, text: SOURCE_TEXT }];
    const houseStyle = measureHouseStyle(sources);
    const off = buildPromptWithSkills(req, sources, houseStyle, 'off');
    const bare = renderFixPrompt({ req, sources, houseStyle });
    expect(off.prompt).toBe(bare);
    expect(off.skillIds).toEqual([]);
    expect(off.prompt).not.toContain('<<<SKILL');
  });

  it('is byte-reproducible for the same request', () => {
    const req = makeRequest({ compileKey: 'pattern:composite-arrow-boundary' });
    const sources = [{ path: SOURCE_REL, text: SOURCE_TEXT }];
    const houseStyle = measureHouseStyle(sources);
    const a = buildPromptWithSkills(req, sources, houseStyle, 'on');
    const b = buildPromptWithSkills(req, sources, houseStyle, 'on');
    expect(a.prompt).toBe(b.prompt);
    expect(a.skillIds).toEqual(b.skillIds);
  });

  it('stamps skill ids on patch provenance', async () => {
    const seen: string[] = [];
    const provider = createCursorFixProvider({
      sources: fixedSources({ repoRoot, files: [SOURCE_REL] }),
      scratchRoot,
      skills: 'on',
      invoke: async (invocation: ModelInvocation): Promise<ModelInvokeResult> => {
        seen.push(invocation.prompt);
        return { ok: true, stdout: replyFixing(FIXED_TEXT), stderr: '' };
      },
    });
    const outcome = await provider(
      makeRequest({ compileKey: 'pattern:composite-arrow-boundary' }),
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(skillIdsFromProvenance(outcome.patch.provenance)).toEqual([
      'composite-widget-keyboard',
      'dialog-modal-focus',
    ]);
    expect(outcome.patch.provenance).toBe(
      'model:cursor-agent+skills:composite-widget-keyboard,dialog-modal-focus',
    );
    expect(seen[0]).toContain('<<<SKILL');
    expect(seen[0]).toContain('composite-widget-keyboard');
    expect(seen[0]).toContain('dialog-modal-focus');
  });
});
