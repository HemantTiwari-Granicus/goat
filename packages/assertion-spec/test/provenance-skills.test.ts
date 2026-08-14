import { describe, it, expect } from 'vitest';
import {
  skillIdsFromProvenance,
  withSkillIds,
  withRecallTickets,
  recallTicketsFromProvenance,
  SKILLS_PROVENANCE_MARKER,
  RECALL_PROVENANCE_MARKER,
} from '../src/scope.js';

describe('skill ids ride PatchProvenance', () => {
  it('stamps sorted unique ids onto a model provenance', () => {
    expect(withSkillIds('model:cursor-agent', ['dialog-modal-focus', 'aaa'])).toBe(
      `model:cursor-agent${SKILLS_PROVENANCE_MARKER}aaa,dialog-modal-focus`,
    );
  });

  it('is a no-op when no skill ids are given', () => {
    expect(withSkillIds('model:cursor-agent', [])).toBe('model:cursor-agent');
    expect(withSkillIds('model:cursor-agent', ['', '  '])).toBe('model:cursor-agent');
  });

  it('replaces a prior skills suffix rather than stacking', () => {
    const once = withSkillIds('model:cursor-agent', ['dialog-modal-focus']);
    expect(withSkillIds(once, ['other'])).toBe(
      `model:cursor-agent${SKILLS_PROVENANCE_MARKER}other`,
    );
  });

  it('reads ids back, and returns empty when absent', () => {
    expect(skillIdsFromProvenance(undefined)).toEqual([]);
    expect(skillIdsFromProvenance('model:cursor-agent')).toEqual([]);
    expect(
      skillIdsFromProvenance(
        withSkillIds('model:cursor-agent', ['dialog-modal-focus']),
      ),
    ).toEqual(['dialog-modal-focus']);
  });

  it('keeps the codemod/model prefix intact for SCM classification', () => {
    const stamped = withSkillIds('model:cursor-agent', ['dialog-modal-focus']);
    expect(stamped.startsWith('codemod:')).toBe(false);
    expect(stamped.startsWith('model:')).toBe(true);
  });
});

describe('recall tickets ride PatchProvenance', () => {
  it('stamps alongside skills without clobbering either', () => {
    const withSkills = withSkillIds('model:cursor-agent', ['dialog-modal-focus']);
    const both = withRecallTickets(withSkills, ['DMSMVR-4584', 'DMSMVR-5192']);
    expect(skillIdsFromProvenance(both)).toEqual(['dialog-modal-focus']);
    expect(recallTicketsFromProvenance(both)).toEqual(['DMSMVR-4584', 'DMSMVR-5192']);
    expect(both).toContain(SKILLS_PROVENANCE_MARKER);
    expect(both).toContain(RECALL_PROVENANCE_MARKER);
    expect(both.startsWith('model:')).toBe(true);
  });

  it('is a no-op when no tickets are given', () => {
    expect(withRecallTickets('model:cursor-agent', [])).toBe('model:cursor-agent');
  });
});

describe('replay provenance', () => {
  it('is a valid PatchProvenance prefix and stays off the codemod auto-merge side', () => {
    const replay = 'replay:DMSMVR-5192@abc123def456' as const;
    expect(replay.startsWith('replay:')).toBe(true);
    expect(replay.startsWith('codemod:')).toBe(false);
    // SCM treats anything not codemod: as model-authored (human PR).
    const stamped = withRecallTickets(replay, ['DMSMVR-4195']);
    expect(stamped.startsWith('replay:')).toBe(true);
    expect(recallTicketsFromProvenance(stamped)).toEqual(['DMSMVR-4195']);
  });
});
