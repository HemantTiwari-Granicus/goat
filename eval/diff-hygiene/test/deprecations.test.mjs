import { describe, expect, it } from 'vitest';
import {
  findDeprecatedUsage,
  importedPackages,
  namesAMigration,
  namesUsed,
  parseDeprecated,
  relativeImports,
} from '../../../scripts/diff-hygiene/deprecations.mjs';

// The real declaration this check was built against, trimmed to the shape
// that matters. Keeping it verbatim means a future MUI change that alters the
// shape shows up here rather than silently emptying the index.
const MUI_CHECKBOX_DTS = `
export interface CheckboxProps {
  /**
   * The props used for each slot inside.
   */
  slotProps?: object;
  /**
   * [Attributes](https://developer.mozilla.org/docs/Web/HTML/Element/input#Attributes) applied to the \`input\` element.
   * @deprecated Use \`slotProps.input\` instead. This prop will be removed in a future major release. See [Migrating from deprecated APIs](https://mui.com/material-ui/migration/migrating-from-deprecated-apis/) for more details.
   */
  inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
}
`;

// The noise that drowned the real hit on the first attempt.
const DOM_LEGACY_DTS = `
interface HTMLAnchorElement {
  /**
   * @deprecated
   * [MDN Reference](https://developer.mozilla.org/docs/Web/API/HTMLAnchorElement/name)
   */
  name: string;
}
`;

describe('parseDeprecated', () => {
  it('finds a deprecated member and keeps its replacement text', () => {
    const found = parseDeprecated(MUI_CHECKBOX_DTS, '@mui/material');
    expect(found).toHaveLength(1);
    expect(found[0].name).toBe('inputProps');
    expect(found[0].source).toBe('@mui/material');
    expect(found[0].note).toContain('slotProps.input');
  });

  it('does not report a member whose doc block has no @deprecated tag', () => {
    const found = parseDeprecated(MUI_CHECKBOX_DTS, '@mui/material');
    expect(found.map((f) => f.name)).not.toContain('slotProps');
  });

  it('finds nothing in a file with no doc blocks', () => {
    expect(parseDeprecated('export const x = 1;\n', 'pkg')).toEqual([]);
  });
});

describe('namesAMigration', () => {
  it('keeps a note that names a replacement', () => {
    expect(namesAMigration('Use `slotProps.input` instead. This prop will be removed.')).toBe(true);
  });

  it('keeps a note that only says it is going away', () => {
    expect(namesAMigration('This prop will be removed in a future major release.')).toBe(true);
  });

  it('drops a legacy DOM marker that only links to MDN', () => {
    const [legacy] = parseDeprecated(DOM_LEGACY_DTS, 'typescript');
    expect(legacy.name).toBe('name');
    expect(namesAMigration(legacy.note)).toBe(false);
  });

  it('drops a note with no replacement stated', () => {
    expect(namesAMigration('(no replacement stated)')).toBe(false);
  });
});

describe('namesUsed', () => {
  it('finds a JSX prop written with a brace value', () => {
    expect(namesUsed('\t\t\t\t\tinputProps={{')).toContain('inputProps');
  });

  it('finds a JSX prop written with a string value', () => {
    expect(namesUsed('<X inputProps="a" />')).toContain('inputProps');
  });

  it('finds an object key', () => {
    expect(namesUsed('  inputProps: { "aria-label": x },')).toContain('inputProps');
  });

  it('does not invent a name from a bare identifier', () => {
    expect(namesUsed('const inputProps = 1;')).not.toContain('inputProps');
  });
});

describe('importedPackages', () => {
  it('reduces a deep import to its package', () => {
    expect(importedPackages('import Checkbox from "@mui/material/Checkbox";')).toEqual(['@mui/material']);
  });

  it('reads an unscoped package', () => {
    expect(importedPackages('import React from "react";')).toEqual(['react']);
  });

  it('reads a side-effect import and a require', () => {
    expect(importedPackages('import "modern-normalize";')).toEqual(['modern-normalize']);
    expect(importedPackages('const x = require("lodash");')).toEqual(['lodash']);
  });

  it('ignores relative and alias imports, which carry no dependency deprecations', () => {
    const text = 'import a from "./a";\nimport b from "../b";\nimport c from "@root/utils/c";\n';
    expect(importedPackages(text)).toEqual([]);
  });

  it('does not double-count a package imported twice', () => {
    const text = 'import A from "@mui/material/A";\nimport B from "@mui/material/B";\n';
    expect(importedPackages(text)).toEqual(['@mui/material']);
  });
});

describe('findDeprecatedUsage', () => {
  const index = parseDeprecated(MUI_CHECKBOX_DTS, '@mui/material');

  it('reports the MOS-1850 line, which is the case this check exists for', () => {
    const { hits } = findDeprecatedUsage([{ path: 'Checkbox.tsx', line: '\t\t\t\t\tinputProps={{' }], index);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ path: 'Checkbox.tsx', name: 'inputProps', source: '@mui/material' });
  });

  it('reports nothing for a line using the current API', () => {
    const { hits } = findDeprecatedUsage([{ path: 'Checkbox.tsx', line: '\t\t\t\t\tslotProps={{' }], index);
    expect(hits).toEqual([]);
  });

  it('reports the index size so an empty index cannot read as a clean result', () => {
    // Zero rules checked and zero hits found are different answers, and the
    // caller needs to be able to tell them apart.
    const empty = findDeprecatedUsage([{ path: 'a.tsx', line: 'inputProps={{' }], []);
    expect(empty).toEqual({ hits: [], indexSize: 0 });
    expect(findDeprecatedUsage([], index).indexSize).toBe(1);
  });
});

describe('relativeImports', () => {
  it('reads a sibling import', () => {
    expect(relativeImports('import { StyledCheckbox } from "./Checkbox.styled";')).toEqual([
      './Checkbox.styled',
    ]);
  });

  it('reads a parent-directory import', () => {
    expect(relativeImports('import { X } from "../common/X";')).toEqual(['../common/X']);
  });

  it('reads a re-export, which is the shape the hop exists for', () => {
    expect(relativeImports('export { default } from "./CheckboxIcon";')).toEqual([
      './CheckboxIcon',
    ]);
  });

  it('reads a relative require', () => {
    expect(relativeImports('const x = require("./x");')).toEqual(['./x']);
  });

  it('ignores bare package specifiers — those are importedPackages’ job', () => {
    expect(relativeImports('import MUI from "@mui/material/Checkbox";')).toEqual([]);
  });

  it('ignores an aliased root import, which is not a filesystem-relative path', () => {
    expect(relativeImports('import theme from "@root/theme";')).toEqual([]);
  });

  it('deduplicates a specifier imported twice', () => {
    const text = 'import { A } from "./x";\nimport { B } from "./x";';
    expect(relativeImports(text)).toEqual(['./x']);
  });
});
