#!/usr/bin/env node
/**
 * Skills A/B comparison entry point (LEARNING.md §4 / §6 / §7 S1).
 *
 * Renders the fix prompt for the standing hard-tier tickets with skills on vs
 * off, and reports **per skill** (not only overall). Live model deltas require
 * cursor-agent and stay pending — this harness proves the toggle and reports
 * prompt byte sizes so a later live run has a stable instrument.
 *
 * Usage:
 *   node eval/skills/ab.mjs
 *   WCAG_BOT_SKILLS=off node eval/skills/ab.mjs   # still prints both sides
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureHouseStyle } from '@wcag-bot/codemod';
import { buildPromptWithSkills, MAX_PROMPT_BYTES } from '@wcag-bot/fix-agent';
import { withSpecId } from '@wcag-bot/assertion-spec';
import {
  skillIdsForRuleKey,
  skillsForRuleKey,
  loadSkillCatalog,
  defaultSkillsDir,
  renderSkillsSection,
} from '@wcag-bot/skills';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'results');

const TICKETS = [
  {
    key: 'DMSMVR-4584',
    compileKey: 'pattern:dialog-focus-management',
    title: 'Dialog does not trap focus / Escape does not close',
    body: 'While the dialog is open you can tab out behind it and Escape does not close it.',
  },
  {
    key: 'DMSMVR-5192',
    compileKey: 'pattern:composite-arrow-boundary',
    title: 'ArrowDown on last nav item escapes the nav',
    body: 'Arrow Down on the last main nav item moves focus to the page content.',
  },
  {
    key: 'DMSMVR-5071',
    compileKey: 'pattern:pointer-activation-reaches-target',
    title: 'Mouse click on result closes overlay first',
    body: 'Clicking a search result closes the overlay before the click lands.',
  },
];

const SOURCE_REL = 'containers/react/src/fixtures/tickets.html';
const SOURCE_TEXT = [
  '<div id="fixture">placeholder for prompt-size A/B</div>',
  '',
].join('\n');

function makeReq(t) {
  const scenario =
    t.compileKey === 'pattern:dialog-focus-management'
      ? 'focus-trapped-in-dialog'
      : t.compileKey === 'pattern:pointer-activation-reaches-target'
        ? 'pointer-activation-reaches-target'
        : 'arrow-key-stays-within-composite';
  const params =
    t.compileKey === 'pattern:dialog-focus-management'
      ? { within: '#fixture' }
      : t.compileKey === 'pattern:pointer-activation-reaches-target'
        ? { item: '#fixture' }
        : { composite: '#fixture' };
  const spec = withSpecId({
    specVersion: 1,
    ticket: {
      key: t.key,
      url: `https://jira.example.test/browse/${t.key}`,
      title: t.title,
      body: t.body,
    },
    criterion: { wcagSc: '2.4.3', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: 'file:///harness.html',
      component: t.key,
      fixture: 'default',
    },
    target: { selector: '#fixture' },
    assertions: [
      {
        kind: 'behavior',
        id: 'a',
        scenario,
        params,
      },
    ],
    scope: {
      allowedWritePaths: ['containers/**'],
      maxFilesChanged: 2,
      maxLinesChanged: 40,
    },
  });
  return {
    ticket: {
      key: t.key,
      url: `https://jira.example.test/browse/${t.key}`,
      title: t.title,
      body: t.body,
      wcagSc: '2.4.3',
    },
    spec,
    compileKey: t.compileKey,
    params: {},
    baseline: {
      verdict: 'FAIL',
      specId: spec.specId,
      url: 'file:///harness.html',
      assertions: [{ id: 'a', status: 'fail', reason: 'reproduced' }],
      reasons: ['baseline FAIL'],
      gates: {},
      durationMs: 0,
    },
  };
}

const catalog = loadSkillCatalog(defaultSkillsDir());
const sources = [{ path: SOURCE_REL, text: SOURCE_TEXT }];
const houseStyle = measureHouseStyle(sources);

const rows = [];
for (const t of TICKETS) {
  const req = makeReq(t);
  const on = buildPromptWithSkills(req, sources, houseStyle, 'on');
  const off = buildPromptWithSkills(req, sources, houseStyle, 'off');
  const matched = skillsForRuleKey(t.compileKey, catalog);
  const perSkill = matched.map((skill) => {
    const alone = renderSkillsSection([skill], 120_000);
    return {
      skillId: skill.id,
      guidanceBytes: Buffer.byteLength(skill.guidance, 'utf8'),
      sectionBytesAlone: alone.bytes,
      reviewStatus: skill.reviewStatus,
    };
  });
  const combined = renderSkillsSection(matched, 120_000);
  rows.push({
    ticket: t.key,
    compileKey: t.compileKey,
    skillIds: [...skillIdsForRuleKey(t.compileKey, catalog)],
    promptBytesOn: Buffer.byteLength(on.prompt, 'utf8'),
    promptBytesOff: Buffer.byteLength(off.prompt, 'utf8'),
    skillIdsInPrompt: [...on.skillIds],
    deltaBytes: Buffer.byteLength(on.prompt, 'utf8') - Buffer.byteLength(off.prompt, 'utf8'),
    underBudget: Buffer.byteLength(on.prompt, 'utf8') <= MAX_PROMPT_BYTES,
    skillsSectionBytes: combined.bytes,
    perSkill,
    liveModelDelta: 'pending',
  });
}

/** One row per skill id across the catalogue (S1 exit: per-skill A/B report). */
const bySkill = {};
for (const skill of catalog.skills) {
  const tickets = rows.filter((r) => r.skillIds.includes(skill.id));
  bySkill[skill.id] = {
    skillId: skill.id,
    reviewStatus: skill.reviewStatus,
    guidanceBytes: Buffer.byteLength(skill.guidance, 'utf8'),
    appliesTo: [...skill.appliesTo.ruleKeys],
    tickets: tickets.map((r) => ({
      ticket: r.ticket,
      compileKey: r.compileKey,
      promptDeltaBytes: r.deltaBytes,
      skillsSectionBytes: r.skillsSectionBytes,
      coLoadedSkillIds: r.skillIds,
      underBudget: r.underBudget,
    })),
    liveModelDelta: 'pending',
  };
}

mkdirSync(outDir, { recursive: true });
const report = {
  generatedNote:
    'Prompt-only A/B with per-skill breakdown (S1). Live model first-attempt / wall-clock deltas require cursor-agent — live A/B pending.',
  maxPromptBytes: MAX_PROMPT_BYTES,
  catalogSize: catalog.skills.length,
  rows,
  bySkill,
};
const outPath = join(outDir, 'ab.json');
writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');

console.log(JSON.stringify(report, null, 2));
console.log(`\nwrote ${outPath}`);
console.log('live A/B pending: run the same tickets through the model fixer with skills on vs off');
