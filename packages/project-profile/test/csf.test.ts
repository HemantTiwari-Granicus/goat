import { describe, expect, it } from 'vitest';
import {
  fileComponent,
  readLibraryComponents,
  readStoryExports,
  readStoryFile,
  readTitle,
  sanitize,
  titleComponent,
  toStoryId,
} from '../src/csf.js';

// The two ids the 2026-08-25 acceptance oracle actually loaded. If the id
// arithmetic ever drifts, the index sends the oracle to a page that does not
// exist and the resulting error reads as a page defect — which is exactly the
// misdiagnosis round 2 of that run produced. These are ground truth, not
// examples.
describe('toStoryId — measured against ids the oracle really loaded', () => {
  it('Components/Checkbox + Playground', () => {
    expect(toStoryId('Components/Checkbox', 'Playground')).toBe('components-checkbox--playground');
  });

  it('FormFields/FormFieldCheckbox + Playground', () => {
    expect(toStoryId('FormFields/FormFieldCheckbox', 'Playground')).toBe(
      'formfields-formfieldcheckbox--playground',
    );
  });

  it('splits a camel-cased export the way Storybook does not — it lowercases whole', () => {
    expect(toStoryId('Components/Checkbox', 'KitchenSink')).toBe('components-checkbox--kitchensink');
  });
});

describe('sanitize', () => {
  it('collapses runs of punctuation into one hyphen', () => {
    expect(sanitize('Form Fields / Checkbox')).toBe('form-fields-checkbox');
  });

  it('trims leading and trailing hyphens', () => {
    expect(sanitize('/Checkbox/')).toBe('checkbox');
  });

  it('returns empty for a title with no alphanumerics', () => {
    expect(sanitize('///')).toBe('');
  });
});

describe('readTitle', () => {
  it('reads a title from an object default export', () => {
    expect(readTitle('export default {\n\ttitle : "Components/Checkbox",\n};')).toBe(
      'Components/Checkbox',
    );
  });

  it('reads a title through a satisfies default export', () => {
    const text = 'const meta = {} as never;\nexport default meta satisfies Meta;\ntitle: "X/Y"';
    // The pattern only looks after the default export, so a `title` before it
    // is not picked up.
    expect(readTitle(text)).toBe('X/Y');
  });

  it('returns null when there is no default export', () => {
    expect(readTitle('export const Playground = () => null;')).toBeNull();
  });

  it('returns null for a computed title rather than guessing one', () => {
    expect(readTitle('export default {\n\ttitle: makeTitle("Checkbox"),\n};')).toBeNull();
  });
});

describe('readStoryExports', () => {
  it('reads exported consts', () => {
    const text = 'export const Playground = () => null;\nexport const KitchenSink = () => null;';
    expect(readStoryExports(text)).toEqual(['Playground', 'KitchenSink']);
  });

  it('reads an exported function', () => {
    expect(readStoryExports('export function Basic() { return null; }')).toEqual(['Basic']);
  });

  it('reads an export list', () => {
    expect(readStoryExports('const A = 1;\nexport { A };')).toEqual(['A']);
  });

  it('takes the alias from an aliased re-export', () => {
    expect(readStoryExports('export { Internal as Playground };')).toEqual(['Playground']);
  });

  it('excludes the conventional non-story exports', () => {
    const text = 'export const parameters = {};\nexport const decorators = [];\nexport const Playground = () => null;';
    expect(readStoryExports(text)).toEqual(['Playground']);
  });

  it('does not read a story twice when it is also re-exported', () => {
    expect(readStoryExports('export const A = 1;\nexport { A };')).toEqual(['A']);
  });

  it('does not read `export default` as a story', () => {
    expect(readStoryExports('export default { title: "X" };')).toEqual([]);
  });
});

describe('readLibraryComponents', () => {
  const prefixes = ['#mosaic', '@simpleview/sv-mosaic'];

  it('reads the path tail of a component import', () => {
    expect(readLibraryComponents('import Checkbox from "#mosaic/components/Checkbox";', prefixes)).toEqual([
      'Checkbox',
    ]);
  });

  it('reads named bindings from a barrel', () => {
    const got = readLibraryComponents(
      'import { FormFieldCheckbox, FieldDef } from "#mosaic/components/Field";',
      prefixes,
    );
    expect(got).toContain('FormFieldCheckbox');
    expect(got).toContain('Field');
  });

  it('reads a default import alongside named ones', () => {
    const got = readLibraryComponents('import Form, { useForm } from "#mosaic/components/Form";', prefixes);
    expect(got).toContain('Form');
    // `useForm` is lowercase-initial, so it is a hook, not a component.
    expect(got).not.toContain('useForm');
  });

  it('reads a type-only named binding', () => {
    const got = readLibraryComponents(
      'import type { FormFieldCheckboxInputSettings } from "#mosaic/components/Field";',
      prefixes,
    );
    expect(got).toContain('FormFieldCheckboxInputSettings');
  });

  it('ignores imports outside the library prefixes', () => {
    expect(readLibraryComponents('import React from "react";', prefixes)).toEqual([]);
    expect(readLibraryComponents('import { Delete } from "@mui/icons-material";', prefixes)).toEqual([]);
  });

  it('ignores a prefix that is only a string prefix of another package', () => {
    // `#mosaicplus` is a different package; `startsWith` alone would match it.
    expect(readLibraryComponents('import X from "#mosaicplus/Thing";', prefixes)).toEqual([]);
  });

  it('reads a bare library import with no subpath', () => {
    // `#mosaic` itself — tail is `#mosaic`, not capitalised, so nothing from
    // the path; the named bindings are the signal.
    expect(readLibraryComponents('import { Button } from "#mosaic";', prefixes)).toEqual(['Button']);
  });
});

describe('readStoryFile', () => {
  it('returns one entry per story with the id resolved', () => {
    const text = 'export default { title: "Components/Checkbox" };\nexport const Playground = () => null;';
    const got = readStoryFile('stories/components/Checkbox/Checkbox.stories.tsx', text);
    expect(got.skipped).toBeNull();
    expect(got.stories).toEqual([
      {
        id: 'components-checkbox--playground',
        title: 'Components/Checkbox',
        name: 'Playground',
        file: 'stories/components/Checkbox/Checkbox.stories.tsx',
      },
    ]);
  });

  it('reports a missing title as a skip with a reason, not as zero stories', () => {
    const got = readStoryFile('a.stories.tsx', 'export const Playground = () => null;');
    expect(got.stories).toEqual([]);
    expect(got.skipped).toMatch(/title/);
  });

  it('reports a title with no story as a skip naming the title', () => {
    const got = readStoryFile('a.stories.tsx', 'export default { title: "X/Y" };');
    expect(got.skipped).toMatch(/X\/Y/);
  });
});

describe('titleComponent and fileComponent', () => {
  it('takes the last title segment', () => {
    expect(titleComponent('FormFields/FormFieldCheckbox')).toBe('FormFieldCheckbox');
  });

  it('handles a single-segment title', () => {
    expect(titleComponent('Checkbox')).toBe('Checkbox');
  });

  it('takes the component name from the file name', () => {
    expect(fileComponent('stories/components/Checkbox/Checkbox.stories.tsx')).toBe('Checkbox');
  });

  it('ignores a lowercase file name, which is not a component', () => {
    expect(fileComponent('stories/misc/utils.stories.tsx')).toBeNull();
  });

  it('returns null for a file that is not a story file', () => {
    expect(fileComponent('stories/components/Checkbox/Checkbox.tsx')).toBeNull();
  });
});
