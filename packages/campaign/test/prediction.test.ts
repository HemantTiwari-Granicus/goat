import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { InvalidFieldError, MissingFieldError, RejectedFieldError } from '../src/errors.js';
import { parseFrozenPrediction } from '../src/prediction.js';

const GOOD = {
  classifyVerdict: 'NOT_COVERED',
  difficulty: 'easy',
  planes: ['ARIA', 'keyboard'],
  fixLocation: 'src/components/Dialog.tsx',
};

const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url));

describe('the frozen prediction block cannot be filled from anything but itself', () => {
  it('parses a complete block', () => {
    expect(parseFrozenPrediction('p', GOOD)).toEqual({
      classifyVerdict: 'NOT_COVERED',
      difficulty: 'easy',
      planes: ['ARIA', 'keyboard'],
      fixLocation: 'src/components/Dialog.tsx',
    });
  });

  it('refuses a missing difficulty rather than borrowing one from a sibling field', () => {
    // Finding 5: `predictionRecord['difficulty'] ?? raw['tier']` filled the frozen
    // prediction from the operator's own tier choice, so prediction-versus-outcome
    // graded the operator against themselves and looked accurate.
    const { difficulty: _dropped, ...withoutDifficulty } = GOOD;
    expect(() => parseFrozenPrediction('p', withoutDifficulty)).toThrow(MissingFieldError);
    try {
      parseFrozenPrediction('p', withoutDifficulty);
    } catch (err) {
      expect((err as Error).message).toContain('p.difficulty');
    }
  });

  it('refuses an absent block rather than falling back to the enclosing record', () => {
    expect(() => parseFrozenPrediction('p', undefined)).toThrow(MissingFieldError);
    expect(() => parseFrozenPrediction('p', null)).toThrow(MissingFieldError);
    expect(() => parseFrozenPrediction('p', 'easy')).toThrow(InvalidFieldError);
    expect(() => parseFrozenPrediction('p', [GOOD])).toThrow(InvalidFieldError);
  });

  it('cannot see an enclosing record at all \u2014 the signature is the guarantee', () => {
    // The structural fix, and the reason there is nothing to fall back *to*: the
    // parser takes the prediction object, not the ticket. Passing the ticket
    // refuses, because a ticket is not a prediction.
    const ticket = { ticketKey: 'MOS-1', outcome: 'NOT_COVERED', planes: ['ARIA'], fixLocation: 'src/A.tsx' };
    expect(() => parseFrozenPrediction('p', ticket)).toThrow(MissingFieldError);
  });

  it('refuses a missing classify verdict rather than reading an `outcome` neighbour', () => {
    const { classifyVerdict: _dropped, ...rest } = GOOD;
    expect(() => parseFrozenPrediction('p', { ...rest, outcome: 'NOT_COVERED' })).toThrow(MissingFieldError);
  });

  it('has no `??` fall-through anywhere in the prediction parser', () => {
    // The mechanism, asserted on the source: every fall-through in finding 5 was
    // a `??`, and a reviewer cannot see the absence of one from a passing test.
    const source = readFileSync(`${SRC_DIR}prediction.ts`, 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    expect(code).not.toContain('??');
  });
});

describe('tier is not a field', () => {
  it('refuses a tier key on the prediction block, and says where to move it', () => {
    expect(() => parseFrozenPrediction('p', { ...GOOD, tier: 'hard' })).toThrow(RejectedFieldError);
    try {
      parseFrozenPrediction('p', { ...GOOD, tier: 'hard' });
    } catch (err) {
      expect((err as Error).message).toContain('prediction.difficulty');
      expect((err as Error).message).toContain('one concept');
    }
  });

  it('refuses it even when it agrees with the difficulty \u2014 silence would be the defect', () => {
    expect(() => parseFrozenPrediction('p', { ...GOOD, tier: 'easy' })).toThrow(RejectedFieldError);
  });

  it('is nowhere in the package source as a schema field', () => {
    // Requirement 6: the field disappears from the schema entirely. This catches a
    // reintroduction as a type member or an object key, not the word in prose.
    const offenders: string[] = [];
    for (const name of readdirSync(SRC_DIR).filter((f) => f.endsWith('.ts'))) {
      const code = readFileSync(SRC_DIR + name, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
      if (/(^|[^\w])tier\s*[?:]/.test(code) || /\btier['"]?\s*:/.test(code) || /\['tier'\]/.test(code)) {
        // `Object.hasOwn(raw, 'tier')` in the rejector is the one legitimate
        // mention, and it is not any of these shapes.
        offenders.push(name);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('planes', () => {
  it('refuses an empty list, which reads as "considered" and asserts nothing', () => {
    expect(() => parseFrozenPrediction('p', { ...GOOD, planes: [] })).toThrow(InvalidFieldError);
  });

  it('refuses a plane outside the four, and a duplicate', () => {
    expect(() => parseFrozenPrediction('p', { ...GOOD, planes: ['ARIA', 'colour'] })).toThrow(InvalidFieldError);
    expect(() => parseFrozenPrediction('p', { ...GOOD, planes: ['ARIA', 'ARIA'] })).toThrow(InvalidFieldError);
  });

  it('accepts all four', () => {
    const planes = ['ARIA', 'keyboard', 'VoiceOver', 'functionality'];
    expect(parseFrozenPrediction('p', { ...GOOD, planes }).planes).toEqual(planes);
  });
});

describe('fixLocation', () => {
  it('refuses a blank one, including a zero-width space', () => {
    expect(() => parseFrozenPrediction('p', { ...GOOD, fixLocation: '  ' })).toThrow();
    expect(() => parseFrozenPrediction('p', { ...GOOD, fixLocation: '\u200b' })).toThrow();
  });

  it('returns the trimmed value, so two spellings of one path are one path', () => {
    expect(parseFrozenPrediction('p', { ...GOOD, fixLocation: ' src/A.tsx ' }).fixLocation).toBe('src/A.tsx');
  });
});
