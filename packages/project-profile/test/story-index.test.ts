import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildStoryIndex, componentsMatching, storiesForComponent } from '../src/story-index.js';
import { loadProfile } from '../src/profile.js';
import type { StoryIndex } from '../src/types.js';

let root: string;

const write = (rel: string, text: string): void => {
  const full = join(root, rel);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, text, 'utf8');
};

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'wcag-story-index-'));

  // The two real shapes from sv-mosaic, reduced. `Checkbox.stories.tsx`
  // imports the component directly; `FormFieldCheckbox.stories.tsx` does NOT —
  // it renders a Form with a field def, and only its title and file name say
  // what it is about. An index built on imports alone would miss it, and an
  // index built on titles alone would miss every story that merely uses a
  // component. Both signals are needed and both are recorded.
  write(
    'stories/components/Checkbox/Checkbox.stories.tsx',
    [
      'import React from "react";',
      'import Checkbox from "#mosaic/components/Checkbox";',
      'export default { title : "Components/Checkbox" };',
      'export const Playground = () => null;',
      'export const KitchenSink = () => null;',
    ].join('\n'),
  );
  write(
    'stories/components/Field/FormFieldCheckbox/FormFieldCheckbox.stories.tsx',
    [
      'import React from "react";',
      'import Form, { useForm } from "#mosaic/components/Form";',
      'export default { title: "FormFields/FormFieldCheckbox" };',
      'export const Playground = () => null;',
    ].join('\n'),
  );
  write(
    'stories/components/Broken/Broken.stories.tsx',
    'export const Playground = () => null;', // no title
  );
  write('stories/components/Checkbox/Checkbox.mdx', '# not a story file');
  write('stories/node_modules/Ignored/Ignored.stories.tsx', 'export default { title: "X/Y" };');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const build = (): StoryIndex =>
  buildStoryIndex({ repoRoot: root, storiesRoot: 'stories', libraryPrefixes: ['#mosaic'] });

describe('buildStoryIndex', () => {
  it('reads every story file and no other file', () => {
    const index = build();
    expect(index.filesRead).toBe(3); // two good, one broken; the .mdx is not a story
  });

  it('derives the ids the oracle loads', () => {
    const ids = build().stories.map((s) => s.id);
    expect(ids).toContain('components-checkbox--playground');
    expect(ids).toContain('components-checkbox--kitchensink');
    expect(ids).toContain('formfields-formfieldcheckbox--playground');
  });

  it('skips node_modules', () => {
    expect(build().stories.some((s) => s.file.includes('node_modules'))).toBe(false);
  });

  it('reports an unparsable story file rather than dropping it', () => {
    const index = build();
    expect(index.skipped).toHaveLength(1);
    expect(index.skipped[0]?.file).toMatch(/Broken\.stories\.tsx$/);
    expect(index.skipped[0]?.reason).toMatch(/title/);
  });

  it('associates a component reached through its title and file name', () => {
    const index = build();
    const entry = index.byComponent.find((c) => c.component === 'FormFieldCheckbox');
    expect(entry?.stories.map((s) => s.id)).toEqual(['formfields-formfieldcheckbox--playground']);
    expect(entry?.reasons).toEqual(['filename', 'title']);
  });

  it('associates a component reached through an import as well', () => {
    const index = build();
    const entry = index.byComponent.find((c) => c.component === 'Form');
    expect(entry?.reasons).toEqual(['import']);
    expect(entry?.stories.map((s) => s.id)).toEqual(['formfields-formfieldcheckbox--playground']);
  });

  it('records one story once even when three signals reach it', () => {
    const index = build();
    const entry = index.byComponent.find((c) => c.component === 'Checkbox');
    expect(entry?.reasons).toEqual(['filename', 'import', 'title']);
    expect(entry?.stories.map((s) => s.id)).toEqual([
      'components-checkbox--kitchensink',
      'components-checkbox--playground',
    ]);
  });
});

describe('storiesForComponent', () => {
  it('answers the question the 2026-08-25 seat could not ask', () => {
    const got = storiesForComponent(build(), 'Checkbox');
    expect(got.map((s) => s.id)).toContain('components-checkbox--playground');
  });

  it('matches case-insensitively, because a ticket says "the checkbox"', () => {
    expect(storiesForComponent(build(), 'checkbox')).toHaveLength(2);
  });

  it('returns an empty list for an unknown component', () => {
    expect(storiesForComponent(build(), 'Nonexistent')).toEqual([]);
  });
});

describe('componentsMatching', () => {
  // The failure in one assertion. The MOS-1850 seat had the phrase
  // "FormFieldCheckbox" from the ticket title and stopped there. Both
  // components match "checkbox", and the standalone `Checkbox` is the one whose
  // story reaches the defect on the unmodified baseline.
  it('returns both Checkbox and FormFieldCheckbox for the phrase "checkbox"', () => {
    const got = componentsMatching(build(), 'checkbox').map((c) => c.component);
    expect(got).toContain('Checkbox');
    expect(got).toContain('FormFieldCheckbox');
  });
});

// Ground truth. Skipped when the checkout is absent so this suite still runs on
// a machine that has no sv-mosaic — but when the checkout IS there, these are
// the assertions that say the derivation works on the real thing rather than on
// a fixture shaped to pass.
const MOSAIC = '/Users/Shared/sv-kubernetes/containers/sv-mosaic';
const haveMosaic = existsSync(join(MOSAIC, 'packages/storybook/stories'));

describe.skipIf(!haveMosaic)('against the real sv-mosaic checkout', () => {
  const realIndex = (): StoryIndex => {
    const profile = loadProfile('sv-mosaic');
    return buildStoryIndex({
      repoRoot: MOSAIC,
      storiesRoot: profile.ui.storiesRoot,
      libraryPrefixes: profile.ui.libraryPrefixes,
    });
  };

  it('finds the story that falsifies the 2026-08-25 abstention', () => {
    // The abstention said: "The defect ... cannot be graded through any story on
    // the baseline. The baseline only provides Playground and KitchenSink
    // stories, which use mockOptions with proper labels." Running the oracle on
    // `components-checkbox--playground --args "label:"` produced
    // `baseline: FAIL` in 61 seconds. The index names that story.
    const ids = realIndex().stories.map((s) => s.id);
    expect(ids).toContain('components-checkbox--playground');
  });

  it('lists both checkbox components for the ticket-title phrase', () => {
    const got = componentsMatching(realIndex(), 'checkbox').map((c) => c.component);
    expect(got).toContain('Checkbox');
    expect(got).toContain('FormFieldCheckbox');
  });

  it('parses the great majority of the real story files', () => {
    // Not "all": a computed title is legitimately unreadable from source, and
    // this asserts the derivation is not quietly failing wholesale. The number
    // is a floor, and a drop below it is a finding about the parser.
    const index = realIndex();
    expect(index.filesRead).toBeGreaterThan(50);
    expect(index.skipped.length).toBeLessThan(index.filesRead / 4);
  });
});
