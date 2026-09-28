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
    if (!outcome.patch.provenance) throw new Error('fixture patch has no provenance');
    expect(skillIdsFromProvenance(outcome.patch.provenance)).toEqual(['dialog-modal-focus']);
    expect(outcome.patch.provenance).toBe('model:cursor-agent+skills:dialog-modal-focus');
    expect(seen[0]).toContain('<<<SKILL');
  });

  /**
   * **The merge seam between S0 (skills) and D1 (provenance follows the
   * resolved provider), pinned.**
   *
   * Both landed in `finishPatch`, and the two obvious wrong resolutions are
   * both GREEN against every other test in this repository:
   *
   * - keep D1's `provenance` and drop the skill suffix → the sibling test above
   *   catches it, but nothing else does;
   * - keep S0's suffix over a hardcoded `model:cursor-agent` base → the sibling
   *   test above still passes (its provider IS `cursor-agent`), and D1's own
   *   provenance tests still pass (they pin `skills: 'off'`, and `withSkillIds`
   *   is a no-op on an empty id list). The provider id would be silently
   *   discarded for exactly the runs that used a skill.
   *
   * Only a non-default provider id WITH skills on distinguishes them, so that
   * is what this requirements: [{ quote: "fixture ticket outcome", covered: true }], asserts: `withSkillIds(<resolved provenance>, ids)`, both
   * facts present in one string.
   */
  it('composes with the resolved provider id — the skill suffix rides the real provider, not a cursor-agent literal', async () => {
    const provider = createCursorFixProvider({
      sources: fixedSources({ repoRoot, files: [SOURCE_REL] }),
      scratchRoot,
      skills: 'on',
      providerId: 'bedrock',
      invoke: async (): Promise<ModelInvokeResult> => ({
        ok: true,
        stdout: replyFixing(FIXED_TEXT),
        stderr: '',
      }),
    });
    const outcome = await provider(
      makeRequest({ compileKey: 'pattern:composite-arrow-boundary' }),
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    if (!outcome.patch.provenance) throw new Error('fixture patch has no provenance');
    expect(outcome.patch.provenance).toBe('model:bedrock+skills:dialog-modal-focus');
    // Both halves stay independently readable: the classifier's `model:` prefix
    // and provider id on one side, the skill ids on the other.
    expect(skillIdsFromProvenance(outcome.patch.provenance)).toEqual(['dialog-modal-focus']);
    expect(outcome.patch.provenance.startsWith('model:bedrock')).toBe(true);
  });
});
