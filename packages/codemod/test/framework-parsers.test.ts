/**
 * Per-framework re-parse guard: disposition table, parsers, Vue script trap,
 * and buildPatch end-to-end for formats the bot can now verify.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { buildPatch } from '../src/patch.js';
import {
  checkScriptParses,
  dispositionForPath,
  parserForPath,
  refuseIfUnparseable,
} from '../src/parse-guard.js';
import { PLAIN_FORM } from '../src/house-style.js';
const PLAIN_STYLE = { mechanism: PLAIN_FORM, measured: false, counts: { ariaLabel: 0, visuallyHidden: 0 }, filesScanned: 0, note: 'test fixture' } as const;

const PACKAGE_JSON = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');

/** Exact pins the guard depends on. A range here is the axe-core hazard class. */
const PINNED_PARSERS = [
  '@vue/compiler-sfc',
  'svelte',
  'postcss',
  'postcss-scss',
  'parse5',
] as const;

describe('parser dependency pins', () => {
  it('keeps every framework parser on an exact version (no ^ or ~)', () => {
    const pkg = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as {
      dependencies: Record<string, string>;
    };
    for (const name of PINNED_PARSERS) {
      const version = pkg.dependencies[name];
      expect(version, `${name} must be listed`).toBeTypeOf('string');
      expect(version, `${name} must not use a range`).not.toMatch(/^[\^~]/);
      expect(version, `${name} must be exact semver`).toMatch(/^\d+\.\d+\.\d+/);
    }
  });
});

describe('dispositionForPath — exhaustive table', () => {
  const table: ReadonlyArray<readonly [string, 'parse' | 'skip' | 'refuse']> = [
    ['x.ts', 'parse'],
    ['x.tsx', 'parse'],
    ['x.js', 'parse'],
    ['x.jsx', 'parse'],
    ['x.mjs', 'parse'],
    ['x.cjs', 'parse'],
    ['Card.vue', 'parse'],
    ['Widget.svelte', 'parse'],
    ['theme.scss', 'parse'],
    ['app.css', 'parse'],
    ['page.html', 'parse'],
    ['page.htm', 'parse'],
    // Astro: sync entry exists but does not verify (see SESSION-REPORT).
    ['Page.astro', 'refuse'],
    ['theme.less', 'refuse'],
    ['form.erb', 'refuse'],
    ['script.py', 'refuse'],
    ['notes.txt', 'refuse'],
    ['Makefile', 'refuse'],
  ];

  it('matches the registry for every extension the guard has an opinion about', () => {
    for (const [path, expected] of table) {
      expect(dispositionForPath(path), path).toBe(expected);
    }
  });

  it('exposes a parser exactly when disposition is parse', () => {
    for (const [path, expected] of table) {
      const parser = parserForPath(path);
      if (expected === 'parse') {
        expect(parser, path).not.toBeNull();
      } else {
        expect(parser, path).toBeNull();
      }
    }
  });
});

const VALID_VUE = `<template>
  <section class="card">
    <button type="button" @click="go">Add note</button>
  </section>
</template>

<script setup lang="ts">
const label: string = 'Add note';
function go(): void {
  console.log(label);
}
</script>

<style scoped>
.card button {
  color: #111;
}
</style>
`;

const VALID_SVELTE = `<script lang="ts">
  let count: number = 0;
  function inc(): void {
    count += 1;
  }
</script>

<button type="button" on:click={inc}>
  clicks: {count}
</button>

<style>
  button {
    font-weight: 600;
  }
</style>
`;

const VALID_SCSS = `.toolbar {
  display: flex;
  gap: 0.5rem;

  &__btn {
    &:focus-visible {
      outline: 2px solid #06c;
    }
  }
}
`;

const VALID_CSS = `.toolbar:focus-visible {
  outline: 2px solid #06c;
}
`;

describe('framework parsers — valid sources', () => {
  it('parses a realistic Vue SFC (template + script setup lang=ts + style)', () => {
    const check = checkScriptParses('src/Card.vue', VALID_VUE);
    expect(check).toEqual({ ok: true });
  });

  it('parses a realistic Svelte component', () => {
    expect(checkScriptParses('src/Counter.svelte', VALID_SVELTE)).toEqual({ ok: true });
  });

  it('parses nested SCSS', () => {
    expect(checkScriptParses('src/toolbar.scss', VALID_SCSS)).toEqual({ ok: true });
  });

  it('parses plain CSS', () => {
    expect(checkScriptParses('src/toolbar.css', VALID_CSS)).toEqual({ ok: true });
  });
});

describe('framework parsers — corrupted sources refuse', () => {
  it('refuses a Vue SFC truncated on `>` inside a script expression', () => {
    // Tag-truncation class: cut at the `>` inside `=>`, leaving broken script.
    const after = `<template><button>ok</button></template>
<script setup lang="ts">
const go = () => { if (n > 0) save(); };
</script>`.replace('() => { if (n > 0) save(); }', '() =>');
    const check = checkScriptParses('src/Card.vue', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics.some((d) => d.includes('src/Card.vue:') && /:\d+:/.test(d))).toBe(true);
    const refusal = refuseIfUnparseable([{ path: 'src/Card.vue', after }], 'test-vue-corrupt');
    expect(refusal?.kind).toBe('unparseable-output');
  });

  it('refuses a Svelte file with a truncated markup expression', () => {
    const after = `<script>let n = 1;</script>
<button on:click={() => n++}>x</button>`.replace('={() => n++}', '={() =>');
    const check = checkScriptParses('src/W.svelte', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics[0]).toMatch(/src\/W\.svelte:\d+:\d+:/);
  });

  it('refuses SCSS with an unclosed block', () => {
    const after = `.a { .b { color: red; `;
    const check = checkScriptParses('theme.scss', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics[0]).toMatch(/theme\.scss:\d+:\d+:/);
  });

  it('refuses CSS with an unclosed block', () => {
    const after = `.a { color: `;
    const check = checkScriptParses('app.css', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics[0]).toMatch(/app\.css:\d+:\d+:/);
  });
});

describe('Vue script-block trap (fail-open class the guard exists to prevent)', () => {
  // @vue/compiler-sfc parse() reports template errors but stores <script>
  // content as raw text. An SFC with a perfect template and a broken
  // <script setup> must refuse — otherwise the guard is fail-open one layer down.
  it('refuses when template is valid but script setup lang=ts is not', () => {
    const after = `<template>
  <button type="button">Save</button>
</template>

<script setup lang="ts">
const go = () => { if (n > 
</script>
`;
    const check = checkScriptParses('Card.vue', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics.length).toBeGreaterThan(0);
    expect(check.diagnostics.some((d) => d.includes('Card.vue:'))).toBe(true);
  });

  it('reports the script diagnostic line as counted in the .vue file', () => {
    const after = `<template>
  <button type="button">Save</button>
</template>

<script setup lang="ts">
const go = () => { if (n > 
</script>
`;
    // Line 6 is the truncated script body (asserted exactly).
    const check = checkScriptParses('Card.vue', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics.some((d) => d.startsWith('Card.vue:6:'))).toBe(true);
  });
});

describe('buildPatch end-to-end', () => {
  it('returns a patch for a valid .vue edit (capability this task adds)', () => {
    const before = VALID_VUE;
    const after = VALID_VUE.replace('Add note', 'Add Note');
    const built = buildPatch({
      codemod: 'test-vue-ok',
      specId: 'spec-test',
      edits: [{ path: 'src/Card.vue', before, after }],
      changes: ['rename label'],
      houseStyle: PLAIN_STYLE,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.patch.files[0]!.path).toBe('src/Card.vue');
  });

  it('refuses a corrupted .vue edit instead of emitting a patch', () => {
    const before = VALID_VUE;
    const after = `<template><button>ok</button></template>
<script setup lang="ts">
const go = () => { if (n > 
</script>
`;
    const built = buildPatch({
      codemod: 'test-vue-bad',
      specId: 'spec-test',
      edits: [{ path: 'src/Card.vue', before, after }],
      changes: ['would truncate'],
      houseStyle: PLAIN_STYLE,
    });
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.kind).toBe('unparseable-output');
    expect(built.reason).toMatch(/does not parse/);
    expect(built.evidence.some((e) => e.includes('src/Card.vue:'))).toBe(true);
  });

  it('still refuses .erb (default remains closed)', () => {
    const built = buildPatch({
      codemod: 'test-erb',
      specId: 'spec-test',
      edits: [
        {
          path: 'app/views/x.erb',
          before: '<button>x</button>',
          after: '<button aria-label="x">x</button>',
        },
      ],
      changes: ['name'],
      houseStyle: PLAIN_STYLE,
    });
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.kind).toBe('unparseable-output');
    expect(built.reason).toMatch(/cannot verify/i);
  });
});
