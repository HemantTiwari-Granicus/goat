/**
 * The prompt, rendered deterministically from the `FixRequest`.
 *
 * Model output is nondeterministic; **the two ends around it do not have to
 * be.** Given the same request and the same sources this function returns the
 * same bytes, and `parse.ts` turns the same reply into the same patch. That is
 * the containment: one nondeterministic step, bracketed by two reproducible
 * ones, and every claim the model makes still has to survive steps 8–12.
 *
 * What goes in, and why each part:
 *
 * - **the ticket prose** — the only statement of what a human actually wants
 * - **the compiled spec's assertions** — ARCHITECTURE §4: *"Gate 0 produces it;
 *   the fix agent consumes it as a goal."* The IR is the goal, not the prose.
 * - **the failing assertions only** — ARCHITECTURE's feedback contract is
 *   literally `result.target.filter(t => t.status === 'fail')`, never a
 *   violation count. The measured null result of a fix→re-scan loop came from
 *   feedback that said *"still N violations"*.
 * - **the exact file contents**, full text, repo-relative paths
 * - **the write boundary**, so the model is told the shape of the refusal it
 *   will hit rather than discovering it
 * - **the house style**, measured by `@wcag-bot/codemod` over the same files —
 *   a technically-correct `aria-label` in a repo that uses `<VisuallyHidden>`
 *   everywhere passes every gate and is rejected in review
 *
 * What deliberately stays out: **absolute paths.** The model is given
 * repo-relative paths and nothing else, so the prompt does not vary by machine
 * (a `mkdtemp` root would change every run and make two prompts incomparable)
 * and the reply cannot name a location outside the checkout because it was never
 * told where the checkout is.
 */
import type { AssertionEvidence, FixRequest } from '@wcag-bot/runner';
import type { HouseStyle } from '@wcag-bot/codemod';
import type { SourceFile } from './types.js';

/** The fence the reply's single patch block must carry. */
export const PATCH_FENCE = 'wcag-patch';

/**
 * Sorted-key JSON, so a rendered spec cannot change because an upstream builder
 * assembled the same object in a different order.
 */
export function stableJson(value: unknown, indent = 2): string {
  return JSON.stringify(sortKeys(value), null, indent);
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) out[key] = sortKeys(v);
  }
  return out;
}

/**
 * The output contract, verbatim in the prompt and enforced by `parse.ts`.
 *
 * **Full replacement content per file, never a diff.** Unified-diff line maths
 * is the single most common way a model-authored patch fails to apply — an
 * off-by-one hunk header is unrecoverable and indistinguishable from a bad fix —
 * whereas a whole file either parses or does not. `@wcag-bot/codemod`'s
 * `applyPatch` consumes exactly this shape (`before`/`after` text per file), so
 * matching it means the existing applier, reverter and staleness check work on a
 * model's patch with no new write path anywhere.
 */
export const OUTPUT_CONTRACT = [
  '## OUTPUT — read this twice',
  '',
  'Reply with **exactly one** fenced block and nothing else. No prose before it, no prose after',
  'it, no second block, no explanation outside it. The block is fenced with three backticks and',
  `the info string \`${PATCH_FENCE}\`, and contains a single JSON object:`,
  '',
  '```' + PATCH_FENCE,
  '{',
  '  "changes": ["one short line per thing you changed, in plain English"],',
  '  "files": [',
  '    { "path": "<a path copied exactly from FILES IN SCOPE>", "content": "<the COMPLETE new file>" }',
  '  ]',
  '}',
  '```',
  '',
  'Rules, all of them enforced by code that will refuse your patch:',
  '',
  '1. `content` is the **entire file after your change**, not a diff, not a fragment, not an',
  '   excerpt with elisions. Every byte you leave out is a byte you delete.',
  '2. You may only list paths that appear under FILES IN SCOPE. You cannot create a file, rename',
  '   one, or delete one.',
  '3. Change as little as possible. Everything outside the defect must come back byte-identical —',
  '   a formatting sweep, a reordered import or a rewritten comment elsewhere in the file is a',
  '   regression, and the gate that diffs the rest of the page will report it as one.',
  '4. `changes` must be non-empty and must describe what you actually did.',
  '5. Do not modify tests, snapshots, or anything that defines the success criteria.',
  '6. Do not write any file, run any command, or touch the filesystem. You are producing DATA.',
  '   Your working directory is an empty scratch directory that is checked afterwards; anything',
  '   you write there refuses the whole patch.',
  '',
  '**If no correct fix is available to you** — the defect is elsewhere, the fix needs a component',
  'that does not exist, the source in scope does not contain the problem — return the same block',
  'with `"files": []` and put the reason in `changes`. That is a first-class answer and it is',
  'reported as a refusal with your reason attached. It is strictly better than a guess: a wrong',
  'patch that passes the gates is the worst output this system can produce.',
].join('\n');

export interface PromptInput {
  readonly req: FixRequest;
  readonly sources: readonly SourceFile[];
  readonly houseStyle: HouseStyle;
}

export function renderFixPrompt({ req, sources, houseStyle }: PromptInput): string {
  const spec = req.spec;
  const failing = req.baseline.assertions.filter((a) => a.status === 'fail');
  const out: string[] = [];

  out.push('# WCAG fix request');
  out.push('');
  out.push(
    'You are the fix agent of an accessibility bot. A deterministic transform layer was offered',
    'this ticket first and refused it, so it is here because it needs judgement — most often',
    'because the defect is *wrong existing logic* rather than *missing markup*, which is the one',
    'thing an additive codemod provably cannot repair.',
    '',
    'Your patch is not trusted. After you answer, the patch is checked against a write boundary,',
    'written, and the page is re-verified against the assertions below; then the fix is taken away',
    'and the defect is required to come back, and the rest of the page is diffed for anything you',
    'broke. Any of those failing hands the ticket to a human with your patch attached. Nothing you',
    'say here is a verdict — you author a change, you do not judge it.',
  );
  out.push('');

  out.push('## TICKET');
  out.push('');
  out.push(`${req.ticket.key} — ${req.ticket.title}`);
  out.push(`url: ${req.ticket.url}`);
  if (req.ticket.wcagSc) out.push(`filed under WCAG ${req.ticket.wcagSc}`);
  out.push('');
  out.push(req.ticket.body.trim() === '' ? '(the tracker recorded no description)' : req.ticket.body.trim());
  out.push('');

  out.push('## THE GOAL — the compiled spec');
  out.push('');
  out.push(
    'This is the intermediate representation the whole system agrees on: Gate 0 compiled it from',
    `the classification \`${req.compileKey}\`, the oracle verifies against it, and it is frozen —`,
    'the assertions are the definition of done and you may not change them. Fix the code until',
    'they hold.',
  );
  out.push('');
  out.push('```json');
  out.push(
    stableJson({
      specId: spec.specId,
      criterion: spec.criterion,
      target: spec.target,
      assertions: spec.assertions,
    }),
  );
  out.push('```');
  out.push('');

  if (Object.keys(req.params).length > 0) {
    out.push('## RESOLVED PARAMS — prose the runner already turned into selectors');
    out.push('');
    for (const slot of Object.keys(req.params).sort()) {
      const p = req.params[slot];
      if (!p) continue;
      out.push(
        `- \`${p.slot}\` = ${JSON.stringify(p.value)} (${p.source}${p.phrase ? `, from "${p.phrase}"` : ''})`,
      );
    }
    out.push('');
  }

  out.push('## WHAT THE ORACLE SAW — the reproduced defect');
  out.push('');
  out.push(`baseline verdict: ${req.baseline.verdict}`);
  out.push('');
  if (failing.length === 0) {
    // Never reached through the runner — step 5 escalates a baseline that did
    // not reproduce — but the projection is stated rather than assumed, because
    // a fix agent given no failing assertion has no goal and must say so.
    out.push(
      'No assertion is listed as failing. Do not guess at a defect: return the empty-files answer',
      'and say that the baseline evidence carried no failure.',
    );
  } else {
    out.push('These assertions FAIL right now, and are the exact thing your patch must flip:');
    out.push('');
    for (const a of failing) out.push(renderFailure(a));
  }
  out.push('');
  if (req.baseline.reasons.length > 0) {
    out.push("The oracle's own words:");
    for (const reason of req.baseline.reasons) out.push(`- ${reason}`);
    out.push('');
  }

  out.push('## FILES IN SCOPE');
  out.push('');
  out.push(
    'Paths are repo-relative; copy them into your answer exactly as written. Reproduce each file',
    'in full when you change it — including the parts you did not touch.',
  );
  out.push('');
  for (const file of sources) {
    out.push(`### ${file.path}`);
    out.push('');
    out.push('```');
    out.push(file.text);
    out.push('```');
    out.push('');
  }

  out.push('## HOUSE STYLE — measured over those files, not guessed');
  out.push('');
  out.push(`- ${houseStyle.note}`);
  out.push(
    `- emit screen-reader-only text as: ${
      houseStyle.mechanism === 'aria-label'
        ? '`aria-label`'
        : `\`${houseStyle.token?.name ?? 'visually hidden'}\` (${houseStyle.token?.kind ?? 'unknown'})`
    }`,
  );
  out.push('');

  out.push('## WRITE BOUNDARY — checked after you answer, and it refuses');
  out.push('');
  out.push(`- may write: ${spec.scope.allowedWritePaths.join(', ')}`);
  if (spec.scope.deniedWritePaths?.length) {
    out.push(`- never write: ${spec.scope.deniedWritePaths.join(', ')}`);
  }
  out.push(`- at most ${spec.scope.maxFilesChanged} file(s) and ${spec.scope.maxLinesChanged} changed line(s)`);
  out.push(
    '- lines changed counts added **plus** removed, so re-indenting a file you barely touched can',
    '  exhaust the budget on its own',
  );
  out.push('');

  out.push(OUTPUT_CONTRACT);
  return out.join('\n');
}

function renderFailure(a: AssertionEvidence): string {
  const parts = [`- **${a.id}** — FAIL`];
  if (a.expected !== undefined) parts.push(`  expected: ${stableJson(a.expected, 0)}`);
  if (a.actual !== undefined) parts.push(`  actual:   ${stableJson(a.actual, 0)}`);
  if (a.reason) parts.push(`  reason:   ${a.reason}`);
  return parts.join('\n');
}

/**
 * The one re-ask the budget allows, prepended to the unchanged prompt.
 *
 * Modelled on `@wcag-bot/inference`'s `RETRY_INSTRUCTION`, including the part
 * that looks like politeness and is not: it asks for the **same answer in the
 * right shape** and explicitly tells the model not to reconsider. A model told
 * "your answer was rejected" substitutes a more confident one, and this retry is
 * spent on a formatting failure — the answer was never read, so there is nothing
 * to talk it out of. In particular, an empty-files refusal must survive the
 * re-ask.
 */
export function renderRetryPrompt(basePrompt: string, parseError: string): string {
  return [
    'Your previous response could not be read as the required patch block.',
    '',
    `The reader said: ${parseError}`,
    '',
    'Return the SAME answer again, unchanged in substance, in the required shape: exactly one',
    `\`${PATCH_FENCE}\` fenced block containing one JSON object, and nothing else. Do not`,
    'reconsider the fix. If your answer was the empty-files refusal, keep it — it was not',
    'rejected, it was unreadable.',
    '',
    '---',
    '',
    basePrompt,
  ].join('\n');
}
