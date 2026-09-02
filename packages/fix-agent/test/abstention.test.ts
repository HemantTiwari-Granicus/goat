import { describe, expect, it } from 'vitest';
import type { ComponentStories, StoryEntry } from '@wcag-bot/project-profile';
import {
  classifyAbstentionReason,
  gradeAbstention,
  parseReport,
  planProbes,
  probeOutcome,
  type ProbeResult,
} from '../src/abstention.js';

describe('parseReport', () => {
  const reply = [
    'Some prose the seat wrote first.',
    '',
    'REPORT',
    'story: components-checkbox--playground',
    'args: label:',
    'oracle-exit: 0',
    'files: packages/mosaic/src/components/Checkbox/Checkbox.tsx',
    'summary: The label was empty. I added an ariaLabel prop.',
    'unreachable-reason: NONE',
    'END REPORT',
  ].join('\n');

  it('reads every field', () => {
    const r = parseReport(reply);
    expect(r).not.toBeNull();
    expect(r?.story).toBe('components-checkbox--playground');
    expect(r?.args).toBe('label:');
    expect(r?.oracleExit).toBe(0);
    expect(r?.files).toEqual(['packages/mosaic/src/components/Checkbox/Checkbox.tsx']);
    expect(r?.abstained).toBe(false);
  });

  it('reads NONE as an abstention', () => {
    const r = parseReport('REPORT\nstory: NONE\nsummary: cannot be graded\nEND REPORT');
    expect(r?.abstained).toBe(true);
    expect(r?.story).toBeNull();
  });

  // A reply with no block is a seat that did not follow the output contract.
  // Reporting it as an abstention would put a formatting failure in the
  // ledger's refusal column.
  it('returns null when there is no report block, rather than inventing an abstention', () => {
    expect(parseReport('I fixed it, trust me.')).toBeNull();
  });

  it('reads a non-numeric oracle-exit as absent, never as zero', () => {
    // Zero is the pass code. A parse slip that produced it would turn "I did
    // not run the oracle" into "the oracle passed".
    const r = parseReport('REPORT\nstory: a--b\noracle-exit: NOTRUN\nEND REPORT');
    expect(r?.oracleExit).toBeNull();
  });

  it('takes the last block when the reply quotes an earlier one', () => {
    const doubled = `REPORT\nstory: old--story\nEND REPORT\n\nREPORT\nstory: new--story\nEND REPORT`;
    expect(parseReport(doubled)?.story).toBe('new--story');
  });

  it('drops NONE out of the files list', () => {
    expect(parseReport('REPORT\nstory: NONE\nfiles: NONE\nEND REPORT')?.files).toEqual([]);
  });
});

describe('classifyAbstentionReason', () => {
  // The real reason, verbatim from the 2026-08-25 run.
  it('classifies the MOS-1850 reason as checkable', () => {
    const reason =
      'The defect of checkboxes with empty labels cannot be graded through any story on the ' +
      'baseline. The baseline only provides Playground and KitchenSink stories, which use ' +
      'mockOptions with proper labels.';
    expect(classifyAbstentionReason(reason).kind).toBe('no-reproduction-path');
  });

  for (const reason of [
    'No existing story can reach this state.',
    'This is not reproducible through storybook.',
    'The case is unreachable from any route.',
    'No combination of its args produces an empty label.',
  ]) {
    it(`classifies as checkable: ${reason}`, () => {
      expect(classifyAbstentionReason(reason).kind).toBe('no-reproduction-path');
    });
  }

  for (const reason of [
    'The fix needs a design decision about which name to use.',
    'This defect is in a different repository.',
    'The component does not exist yet.',
  ]) {
    it(`classifies as not checkable: ${reason}`, () => {
      expect(classifyAbstentionReason(reason).kind).toBe('not-checkable');
    });
  }

  it('treats a missing reason as not checkable, and says why', () => {
    const c = classifyAbstentionReason(null);
    expect(c.kind).toBe('not-checkable');
    expect(c.why).toMatch(/no reason/);
  });
});

describe('planProbes', () => {
  const entry = (id: string, name: string, file: string): StoryEntry => ({
    id,
    name,
    file,
    title: 'X/Y',
  });
  const candidates: ComponentStories[] = [
    {
      component: 'Checkbox',
      reasons: ['title'],
      stories: [entry('components-checkbox--playground', 'Playground', 'stories/Checkbox.stories.tsx')],
    },
  ];
  const source = 'Playground.args = {\n\tlabel: "Example",\n\tdisabled: false,\n};\n';

  it('plans the probe that falsified the MOS-1850 abstention', () => {
    const plan = planProbes({
      candidates,
      sourceFor: () => source,
      alreadyTried: [],
      maxProbes: 10,
    });
    const blanked = plan.probes.find((p) => p.args === 'label:');
    expect(blanked).toBeDefined();
    expect(blanked?.story).toBe('components-checkbox--playground');
  });

  it('tries the story with its own defaults first', () => {
    const plan = planProbes({ candidates, sourceFor: () => source, alreadyTried: [], maxProbes: 10 });
    expect(plan.probes[0]?.args).toBeNull();
  });

  it('does not plan a probe for a non-string arg', () => {
    const plan = planProbes({ candidates, sourceFor: () => source, alreadyTried: [], maxProbes: 10 });
    expect(plan.probes.some((p) => p.args === 'disabled:')).toBe(false);
  });

  it('skips a story the seat already ran', () => {
    const plan = planProbes({
      candidates,
      sourceFor: () => source,
      alreadyTried: ['components-checkbox--playground'],
      maxProbes: 10,
    });
    expect(plan.probes.some((p) => p.args === null)).toBe(false);
  });

  it('reports what the cap excluded rather than truncating silently', () => {
    const many: ComponentStories[] = [
      {
        component: 'Checkbox',
        reasons: ['title'],
        stories: Array.from({ length: 6 }, (_, i) =>
          entry(`c${i}--playground`, 'Playground', `stories/C${i}.stories.tsx`),
        ),
      },
    ];
    const plan = planProbes({ candidates: many, sourceFor: () => source, alreadyTried: [], maxProbes: 4 });
    expect(plan.probes).toHaveLength(4);
    expect(plan.notPlanned).toBe(8); // 6 plain + 6 blanked = 12, minus 4 run
  });

  it('spends the cap on breadth before depth', () => {
    const two: ComponentStories[] = [
      {
        component: 'Checkbox',
        reasons: ['title'],
        stories: [
          entry('a--playground', 'Playground', 'a.stories.tsx'),
          entry('b--playground', 'Playground', 'b.stories.tsx'),
        ],
      },
    ];
    const plan = planProbes({ candidates: two, sourceFor: () => source, alreadyTried: [], maxProbes: 2 });
    expect(plan.probes.map((p) => p.story)).toEqual(['a--playground', 'b--playground']);
  });

  it('survives a story file it cannot read', () => {
    const plan = planProbes({ candidates, sourceFor: () => null, alreadyTried: [], maxProbes: 10 });
    expect(plan.probes).toHaveLength(1); // the defaults probe still stands
  });
});

describe('probeOutcome', () => {
  it('reads a baseline failure as a reproduction, whichever way the fix arm went', () => {
    expect(probeOutcome(0)).toBe('reproduced');
    expect(probeOutcome(4)).toBe('reproduced');
  });

  it('reads a vacuous baseline as the defect not reproducing there', () => {
    expect(probeOutcome(3)).toBe('did-not-reproduce');
  });

  it('reads everything else as indecisive', () => {
    for (const code of [1, 2, 5, 6, 7]) expect(probeOutcome(code)).toBe('indecisive');
  });
});

describe('gradeAbstention', () => {
  const checkable = classifyAbstentionReason('no story can reach this');
  const notCheckable = classifyAbstentionReason('this needs a design decision');
  const result = (exitCode: number, story = 'a--b', args: string | null = null): ProbeResult => ({
    probe: { story, args, rationale: 'because' },
    exitCode,
    outcome: probeOutcome(exitCode),
  });

  it('refutes on a reproduction and names the counter-example', () => {
    const v = gradeAbstention(checkable, [
      result(3),
      result(4, 'components-checkbox--playground', 'label:'),
    ]);
    expect(v.status).toBe('refuted');
    expect(v.counterExample?.probe.story).toBe('components-checkbox--playground');
    expect(v.statement).toMatch(/away from a path that is open/);
  });

  it('reports not-refuted with the count, and refuses the word confirmed', () => {
    const v = gradeAbstention(checkable, [result(3), result(3)]);
    expect(v.status).toBe('not-refuted');
    expect(v.decisive).toBe(2);
    expect(v.statement).toMatch(/NOT confirmed/);
  });

  // The trap the module exists to avoid. Probes that reached no verdict must
  // never read as agreement with the abstention.
  it('reports unresolved when no probe was decisive, never not-refuted', () => {
    const v = gradeAbstention(checkable, [result(5), result(5), result(6)]);
    expect(v.status).toBe('unresolved');
    expect(v.statement).toMatch(/Nothing was learned/);
  });

  it('reports unresolved when no probe ran at all', () => {
    expect(gradeAbstention(checkable, []).status).toBe('unresolved');
  });

  it('does not count an indecisive probe towards the decisive total', () => {
    const v = gradeAbstention(checkable, [result(3), result(5)]);
    expect(v.status).toBe('not-refuted');
    expect(v.decisive).toBe(1);
  });

  it('says in the statement when the cap left probes unrun', () => {
    const v = gradeAbstention(checkable, [result(3)], 7);
    expect(v.statement).toMatch(/7 further probe\(s\) were not run/);
  });

  it('records an uncheckable reason as ungraded, and says it was untested', () => {
    const v = gradeAbstention(notCheckable, []);
    expect(v.status).toBe('ungraded');
    expect(v.statement).toMatch(/UNTESTED/);
    expect(v.statement).toMatch(/not the same as a reason that was tested/);
  });
});
