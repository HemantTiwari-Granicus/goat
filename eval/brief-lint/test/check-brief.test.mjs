import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BOILERPLATE_EXEMPLARS } from '../../scripts/brief/boilerplate.mjs';
import { lintBrief } from '../../scripts/brief/lint.mjs';
import { renderBrief } from '../../scripts/brief/render.mjs';
import { main as checkBriefMain } from '../../scripts/check-brief.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(__dirname, '..', 'fixtures');

const GOOD_BRIEF = `# T1 — Example ticket

## Situation
Ground the entry point in \`packages/foo/src/index.ts\`.

## What to build
1. Add a counter that cannot pass at zero inputs.

## What NOT to do
- Do not touch \`packages/bar/**\` — another job owns it.
- Do not add dependencies.

## The failure mode I am most worried about
**A counter that passes at zero.** If the test fixture hardcodes the count, the gate looks green while measuring nothing. Prove the test fails when the instrument is blind.

## Gates — all must pass
\`\`\`
pnpm test
\`\`\`

## Standing rules

1. Tests assert measured numbers exactly. A moved number is a finding, never a test to relax.
2. An admitted gap beats a fake pass. A check that cannot fail is worse than no check.
3. Fail closed on anything unverifiable, with a typed refusal carrying evidence.
4. Do not weaken an existing test to make a new one pass.
5. Cross-platform: no \`.pathname\`-as-path, no Unix-only shell tools, handle CRLF.
6. \`git diff --check\` must be clean before you commit — no trailing whitespace. Verify it.
7. No \`git stash\`, no rebasing, no touching other branches. Commit on the current branch. Do not push.
8. State what you could not verify. An unverified claim presented as fact is the worst outcome.

## Deliverable
Code + report at \`docs/history/sessions/2026-08-15-example.md\`. Commit on the current branch. Do not push.
`;

function withSection(brief, heading, body) {
  const marker = `## ${heading}`;
  const start = brief.indexOf(marker);
  if (start < 0) throw new Error(`missing ${marker}`);
  const afterHeading = brief.indexOf('\n', start) + 1;
  const next = brief.indexOf('\n## ', afterHeading);
  const end = next < 0 ? brief.length : next;
  return brief.slice(0, afterHeading) + `${body}\n` + brief.slice(end);
}

describe('check-brief lint', () => {
  it('passes a bespoke brief', () => {
    expect(lintBrief(GOOD_BRIEF)).toEqual({ ok: true });
  });

  it('fails on boilerplate failure-mode line', () => {
    const bad = withSection(
      GOOD_BRIEF,
      'The failure mode I am most worried about',
      BOILERPLATE_EXEMPLARS.failureMode[0],
    );
    const result = lintBrief(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes('failure mode'))).toBe(true);
    }
  });

  it('fails on one-word-changed boilerplate failure-mode line', () => {
    const bad = withSection(
      GOOD_BRIEF,
      'The failure mode I am most worried about',
      'Name the specific way this can quietly pass while being wrong. A pin that passes because it measured nothing. State that an admitted gap beats a fake pass.',
    );
    const result = lintBrief(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes('failure mode'))).toBe(true);
    }
  });

  it('fails on unsubstituted placeholder', () => {
    const bad = GOOD_BRIEF.replace('Example ticket', '{{title}}');
    const result = lintBrief(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes('placeholder'))).toBe(true);
    }
  });

  it('fails when What NOT to do section is missing', () => {
    const bad = GOOD_BRIEF.replace('## What NOT to do\n- Do not touch', '## What NOT to skip\n- Do not touch');
    const result = lintBrief(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes('## What NOT to do'))).toBe(true);
    }
  });

  it('passes CRLF briefs', () => {
    expect(lintBrief(GOOD_BRIEF.replace(/\n/g, '\r\n'))).toEqual({ ok: true });
  });
});

describe('renderBrief', () => {
  it('substitutes mechanical fields', () => {
    const rendered = renderBrief({
      id: 'C5',
      title: 'Brief template',
      situation: 'Situation text.',
      whatToBuild: ['First item.', 'Second item.'],
      whatNotToDo: ['Do not touch packages.'],
      failureMode: 'Unique failure fear.',
      gates: ['pnpm test'],
      deliverable: 'Files + report.',
    });
    expect(rendered).toContain('# C5 — Brief template');
    expect(rendered).toContain('1. First item.');
    expect(rendered).not.toMatch(/\{\{/);
  });
});

describe('real session briefs', () => {
  const realDir =
    '/private/tmp/claude-502/-Users-Shared-sv-kubernetes/00145909-4c7d-4278-bc8b-6c9205e86a9a/scratchpad/briefs';

  for (const name of ['C1-telemetry.md', 'C5-brief-template.md', 'C6-structured-outputs.md', 'R1-root-sweep.md']) {
    it(`passes hand-written brief ${name}`, () => {
      const content = readFileSync(join(realDir, name), 'utf8');
      expect(lintBrief(content)).toEqual({ ok: true });
    });
  }
});

describe('check-brief CLI', () => {
  it('exits 0 on good fixture', () => {
    const path = join(FIXTURES, 'good-brief.md');
    expect(checkBriefMain([path])).toBe(0);
  });
});
