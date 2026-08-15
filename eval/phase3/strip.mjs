/**
 * The contamination control for Phase 3 (docs/plans/phase3.md section 2).
 *
 * 5 of the 11 ticket descriptions carry a `Technical Requirements` block that
 * names the WCAG criterion, the owning repo, the affected files and sometimes
 * the code change. That block IS the answer the classifier is being asked to
 * produce. Provenance is not recoverable from git - the eval set landed in one
 * commit - so it cannot be established whether Jira had those blocks originally
 * or whether triage added them. Every Phase 3 number is therefore reported
 * twice, `full` and `prose`, and this file defines `prose`.
 *
 * Design rules this file holds itself to:
 *
 *   1. DETERMINISTIC. Line-based, no model, no heuristics that could drift.
 *      Same input, same output, forever.
 *   2. DOCUMENTED. Every rule states what it removes and why that text is the
 *      answer rather than the question.
 *   3. UNDER-STRIP AND DISCLOSE, never over-strip. Removing the defect
 *      description would make `prose` unsolvable by construction, and a 0%
 *      that was engineered is as useless as a 100% that was leaked. Where a
 *      leak survives, `scanResidual()` names it and the report prints it.
 *
 * Run `node eval/phase3/strip.mjs` for the full per-ticket report.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const TICKETS_DIR = join(HERE, '../phase1/tickets');

// ---------------------------------------------------------------------------
// N0. Normalisation, applied to BOTH conditions
// ---------------------------------------------------------------------------
/**
 * Jira serves CRLF, and its editor emits U+00A0 (non-breaking space) in places
 * a reader sees an ordinary space - `Reference: ` in DMSMVR-4569 is one.
 * Both conditions get this treatment, so the ONLY difference between `full` and
 * `prose` is the spans the rules remove. It is deliberately not a "strip" step:
 * it changes no meaning and hides nothing.
 *
 * It is also load-bearing. A rule written as /^Reference:\s*$/ happens to match
 * the NBSP form in JS, but a rule written with a literal space would not, and
 * that failure is silent - the reference line survives and the `prose` number
 * quietly measures a contaminated condition.
 */
export function normalise(text) {
  return String(text).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
}

/**
 * Whitespace tidy, applied to BOTH conditions for one reason: removing a span
 * leaves behind blank-line rubble, and if only `prose` were tidied then a
 * ticket with nothing to strip would still come out different from its `full`.
 * The invariant that has to hold is
 *
 *     no removals  =>  prose is byte-identical to full
 *
 * and `strip()` asserts it. Measured across all 11 tickets, this is a no-op on
 * ten of them and removes two trailing newlines and a space from DMSMVR-5192,
 * so no removal line number reported below is shifted by it.
 */
function tidy(text) {
  return text.replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
}

const HEADING = /^h([1-6])\.\s*(.*?)\s*$/;

/**
 * A Jira heading block: the heading line, through everything under it, up to
 * the next heading at the SAME OR HIGHER level (h2 ends an h3 block; h3 does
 * not end an h2 block), or end of description.
 *
 * The "same or higher" bound matters even though every Technical Requirements
 * block in this set happens to run to the end - see `blockRanToEnd` in the
 * report. Without it, DMSMVR-4913's `h2. Technical notes` would swallow
 * `h2. Suggested labels / components` and the trailing PR link, and any future
 * ticket with prose after its block would lose that prose.
 */
function headingBlock(lines, startIdx) {
  const m = HEADING.exec(lines[startIdx]);
  const level = Number(m[1]);
  for (let i = startIdx + 1; i < lines.length; i++) {
    const h = HEADING.exec(lines[i]);
    if (h && Number(h[1]) <= level) return { start: startIdx, end: i - 1, ranToEnd: false };
  }
  return { start: startIdx, end: lines.length - 1, ranToEnd: true };
}

/** Every rule returns zero or more inclusive line ranges. */
const headingBlockRule = (id, titleRe, why, note) => ({
  id,
  why,
  note,
  find(lines) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const h = HEADING.exec(lines[i]);
      if (h && titleRe.test(h[2])) out.push({ ...headingBlock(lines, i), title: lines[i].trim() });
    }
    return out;
  },
});

export const RULES = [
  headingBlockRule(
    'technical-requirements-block',
    /^Technical Requirements$/i,
    'docs/plans/phase3.md section 2: the block names the WCAG criterion, the owning repo, the affected files and sometimes the code change. It is the answer, not the question.',
    'Matches h1..h6, NOT just h2. DMSMVR-4195 writes its block as `h1. Technical Requirements` - it is the one ticket whose block is an attached Cursor plan, and it is 103 of the description\'s 112 lines. A rule keyed to `h2.` (the wording docs/plans/phase3.md section 2 uses) leaves the entire plan standing and the `prose` condition would be a lie for the most heavily contaminated ticket in the set.',
  ),
  headingBlockRule(
    'technical-notes-block',
    /^Technical notes?$/i,
    'Same class of content under a different heading. DMSMVR-4913 carries `h2. Technical notes` describing the type-level enforcement and where the default icon colour moved.',
    'EXTENSION beyond docs/plans/phase3.md section 2\'s enumeration of five tickets. Called out here rather than folded in silently: this rule fires only on DMSMVR-4913, which is a post-hoc PR write-up filed as a ticket rather than a defect report.',
  ),
  headingBlockRule(
    'change-list-block',
    /^Changes( required)?$/i,
    'A heading whose body is the diff in prose. DMSMVR-4913\'s `h3. Changes` says `Added label: "Restore" on the summary Restore action; added missing tooltip values on Approve, Request Approval, and Rework` - which is the fix, the files and the parameter values.',
    'Also fires inside DMSMVR-4195\'s `h2. Changes required`, already inside its Technical Requirements block; overlapping ranges are merged, so the double hit costs nothing. DMSMVR-4913\'s `h3. Context` sits ABOVE this heading and is NOT removed - it carries the defect description (`Restore showed icon only while other actions showed label text`), which is what `prose` has to keep to stay solvable.',
  ),
  {
    id: 'wcag-reference-link',
    why: 'A line reading `Reference: [https://www.w3.org/WAI/WCAG21/Understanding/name-role-value.html]` names the success criterion as directly as the criterion number does - the URL slug IS the criterion name. Two of these sit OUTSIDE any Technical Requirements block (DMSMVR-4569 line 5-6, DMSMVR-4584 line 4), so the block rule alone does not catch them.',
    note: 'Removes the URL line, plus an immediately preceding bare `Reference:` label line when the URL sits on its own line (DMSMVR-4569 splits it across two). It does NOT remove a prose sentence that merely happens to contain a link.',
    find(lines) {
      const out = [];
      for (let i = 0; i < lines.length; i++) {
        if (!/w3\.org\/WAI\/WCAG/i.test(lines[i])) continue;
        // Only whole lines that are just the reference. A sentence citing a URL
        // mid-argument is the reporter arguing, not triage answering.
        if (!/^\s*\*?\s*(Reference\s*:)?\s*\*?\s*\[?https?:\/\/[^\s\]]+\]?\s*\*?\s*$/i.test(lines[i])) continue;
        const start = i > 0 && /^\s*\*?\s*Reference\s*:\s*\*?\s*$/i.test(lines[i - 1]) ? i - 1 : i;
        out.push({ start, end: i, ranToEnd: false, title: lines[i].trim() });
      }
      return out;
    },
  },
  {
    id: 'merged-pr-link',
    why: 'A link to the merged PR that fixed the ticket is the answer one click away. DMSMVR-4913 ends with `*PR Already Complete: [https://github.com/simpleviewinc/apex/pull/1506]*`.',
    note: 'Line-scoped. Removes only the line carrying the pull-request URL.',
    find(lines) {
      const out = [];
      for (let i = 0; i < lines.length; i++) {
        if (/github\.com\/[^\s]+\/pull\/\d+/i.test(lines[i])) {
          out.push({ start: i, end: i, ranToEnd: false, title: lines[i].trim() });
        }
      }
      return out;
    },
  },
];

export const RULE_IDS = RULES.map((r) => r.id);

/**
 * Deliberately NOT stripped, and each one is a disclosed leak rather than an
 * oversight. Printed by the report so no reader has to take it on trust.
 */
export const KNOWN_UNSTRIPPED = [
  {
    what: 'The ticket summary',
    where: 'all 11',
    why: 'A summary is not a triage artefact - it is the first thing the reporter typed, and it is present on every raw ticket the production path will ever see. Stripping it would measure a condition that does not exist. See the report\'s SUMMARY LEAK column: 9 of 10 in-scope summaries name the answer on their own.',
  },
  {
    what: 'DMSMVR-4569 `Expectation: Ensure all interactive elements have an aria label, visual text, or otherwise accessible name.`',
    where: 'DMSMVR-4569, above the Technical Requirements block',
    why: 'That is the reporter stating the defect, which is the question. It paraphrases SC 4.1.2 closely, but removing it would leave a ticket that describes no defect.',
  },
  {
    what: 'DMSMVR-4209 `Delete aria-label="record-title" and aria-label="record-sub-info" from wrapper <div>s.`',
    where: 'DMSMVR-4209, above the Technical Requirements block',
    why: 'The reporter\'s own recommendation, in the body of the bug. It names the attribute and the count (two), which is most of the params - but it is indistinguishable in form from any reporter suggesting a fix, and removing it removes the defect description with it.',
  },
  {
    what: 'DMSMVR-4913 `h2. Summary`, `h3. Context`, `h2. QA Steps`, `h2. Suggested labels / components`, and the `PR already done` panel',
    where: 'DMSMVR-4913',
    why: 'This ticket is a merged PR\'s write-up filed as a ticket, not a defect report. `h3. Context` carries the defect (needed) but its last sentence also names the fix - "aligns summary actions with explicit {{label}} and {{tooltip}}, adds Restore\'s visible label" - inside the same paragraph, so no line-level rule can separate them. QA Steps carry the verification in behavioural terms ("verify actions expose sensible names ... via labels/aria"), kept because they are indistinguishable in form from acceptance criteria on a normal ticket. `Suggested labels` names the owning repos apex-shared / apex-react. DMSMVR-4913 IS CONTAMINATED IN THE `prose` CONDITION AND CANNOT BE DECONTAMINATED without deleting the ticket. Treat any DMSMVR-4913 result as `full` regardless of which condition produced it.',
  },
  {
    what: 'DMSMVR-4195 steps 1-6 of "The workflow should be as follows"',
    where: 'DMSMVR-4195, above the Technical Requirements block',
    why: 'Step 5 says "Programmatically move focus to the first interactive element inside the overlay", which is the key restated. It is the reporter\'s acceptance criteria, not triage output.',
  },
];

// ---------------------------------------------------------------------------
// Stripping
// ---------------------------------------------------------------------------
function mergeRanges(ranges) {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end + 1) {
      last.end = Math.max(last.end, r.end);
      last.ruleIds = [...new Set([...last.ruleIds, ...r.ruleIds])];
    } else {
      merged.push({ ...r, ruleIds: [...r.ruleIds] });
    }
  }
  return merged;
}

/**
 * @param {string} description raw Jira description
 * @param {{rules?: string[]}} [opts] restrict to a subset of rule ids
 * @returns {{full: string, prose: string, removals: object[], removedLines: number, totalLines: number}}
 */
export function strip(description, opts = {}) {
  const active = opts.rules ? RULES.filter((r) => opts.rules.includes(r.id)) : RULES;
  const full = normalise(description ?? '');
  const lines = full.split('\n');

  const hits = [];
  for (const rule of active) {
    for (const range of rule.find(lines)) hits.push({ ...range, ruleIds: [rule.id] });
  }
  const merged = mergeRanges(hits);

  const keep = lines.filter((_, i) => !merged.some((r) => i >= r.start && i <= r.end));
  const removals = merged.map((r) => ({
    ruleIds: r.ruleIds,
    // 1-based, inclusive, matching what an editor shows.
    lines: [r.start + 1, r.end + 1],
    lineCount: r.end - r.start + 1,
    // Computed after merging, not carried from the first contributing range:
    // DMSMVR-4584's reference line merges with its Technical Requirements
    // block, and the merged span does reach the end even though the reference
    // line on its own did not.
    ranToEnd: r.end === lines.length - 1,
    firstLine: lines[r.start].trim(),
    lastLine: lines[r.end].trim(),
  }));

  const fullOut = tidy(full);
  const proseOut = tidy(keep.join('\n'));
  if (!merged.length && proseOut !== fullOut) {
    // Cannot happen with the current tidy, and is a hard error if it ever can:
    // it would mean the two conditions differ for a reason that is not
    // contamination, which silently invalidates every gap this harness reports.
    throw new Error('strip(): nothing was removed but prose !== full - the conditions are no longer comparable');
  }

  return {
    full: fullOut,
    prose: proseOut,
    removals,
    removedLines: merged.reduce((n, r) => n + (r.end - r.start + 1), 0),
    totalLines: lines.length,
  };
}

// ---------------------------------------------------------------------------
// Residual leak scan - what SURVIVES stripping
// ---------------------------------------------------------------------------
/**
 * Under-stripping is the chosen failure direction, so the honest thing is to
 * measure what is left. These patterns look for the four things docs/plans/phase3.md
 * section 2 identifies as the answer: the criterion, the repo, the files, the
 * code change.
 */
const RESIDUAL = [
  { id: 'wcag-token', re: /\bWCAG\b/gi, means: 'the standard is named' },
  { id: 'sc-number', re: /\b[1-4]\.\d{1,2}\.\d{1,2}\b/g, means: 'a success-criterion number' },
  { id: 'wcag-url', re: /w3\.org\/WAI\/WCAG[^\s\]]*/gi, means: 'a criterion named by URL slug' },
  { id: 'source-path', re: /\bcontainers\/[A-Za-z0-9_\-./]+\.(?:tsx?|js)\b/g, means: 'an affected file' },
  { id: 'repo-name', re: /\b(?:apex-shared|apex-react|sv-mosaic|svac-core|graphql-v1)\b/gi, means: 'the owning repo/container' },
  { id: 'aria-attr', re: /\baria-[a-z]+\b/g, means: 'the ARIA attribute the fix touches' },
  { id: 'code-block', re: /\{code(?::[^}]*)?\}/g, means: 'a fenced code block' },
  // Jira renders {{x}} as inline monospace. In DMSMVR-4913 that is how the
  // surviving `h3. Context` paragraph names the two props the fix adds.
  { id: 'inline-code', re: /\{\{\{?\}?[A-Za-z_$][\w$.]*\{?\}?\}\}/g, means: 'a code identifier named inline' },
  { id: 'vcs-link', re: /github\.com\/[^\s)\]]+/gi, means: 'a link to source or a PR' },
];

export function scanResidual(text) {
  const found = [];
  for (const p of RESIDUAL) {
    const hits = [...new Set(String(text).match(p.re) ?? [])];
    if (hits.length) found.push({ id: p.id, means: p.means, samples: hits.slice(0, 6), count: hits.length });
  }
  return found;
}

// ---------------------------------------------------------------------------
// Ticket loading
// ---------------------------------------------------------------------------
export function ticketKeys() {
  return readdirSync(TICKETS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.replace(/\.json$/, ''))
    .sort();
}

export function loadTicket(key) {
  const raw = JSON.parse(readFileSync(join(TICKETS_DIR, `${key}.json`), 'utf8'));
  return {
    key: raw.key,
    summary: raw.fields?.summary ?? '',
    description: raw.fields?.description ?? '',
    labels: raw.fields?.labels ?? [],
  };
}

/**
 * The text an arm is given for a condition. The summary is ALWAYS included and
 * is never stripped - see KNOWN_UNSTRIPPED. Any arm reading tickets must go
 * through this function, or the two conditions stop being comparable.
 */
export function conditionText(key, condition, opts = {}) {
  if (condition !== 'full' && condition !== 'prose') {
    throw new Error(`unknown condition '${condition}' - expected 'full' or 'prose'`);
  }
  const t = loadTicket(key);
  const s = strip(t.description, opts);
  return {
    key: t.key,
    summary: t.summary,
    description: condition === 'full' ? s.full : s.prose,
    condition,
  };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
const IN_SCOPE_EXCLUDED = { 'DMSMVR-3227': 'not an accessibility ticket (docs/completeness.md) - out of scope for Phase 3' };

function report({ json = false, rules } = {}) {
  const rows = ticketKeys().map((key) => {
    const t = loadTicket(key);
    const s = strip(t.description, rules ? { rules } : {});
    return { key, summary: t.summary, ...s, residualFull: scanResidual(s.full), residualProse: scanResidual(s.prose) };
  });

  if (json) {
    console.log(
      JSON.stringify(
        {
          rules: RULES.map((r) => ({ id: r.id, why: r.why, note: r.note })),
          knownUnstripped: KNOWN_UNSTRIPPED,
          tickets: rows.map((r) => ({
            key: r.key,
            outOfScope: IN_SCOPE_EXCLUDED[r.key] ?? null,
            totalLines: r.totalLines,
            removedLines: r.removedLines,
            removals: r.removals,
            residualProse: r.residualProse,
            proseChars: r.prose.length,
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  const w = (s, n) => String(s).padEnd(n);
  const line = (n = 100) => '='.repeat(n);

  console.log(line());
  console.log('PHASE 3 CONTAMINATION CONTROL - what `prose` removes, and what it does not');
  console.log(line());
  console.log(`\nRules active: ${(rules ?? RULE_IDS).join(', ')}\n`);

  console.log(`${w('TICKET', 15)}${w('LINES', 8)}${w('REMOVED', 10)}${w('%', 7)}RULES THAT FIRED`);
  console.log('-'.repeat(100));
  for (const r of rows) {
    const pct = r.totalLines ? ((r.removedLines / r.totalLines) * 100).toFixed(0) + '%' : '-';
    const fired = [...new Set(r.removals.flatMap((x) => x.ruleIds))].join(', ') || '(none - already raw prose)';
    console.log(`${w(r.key, 15)}${w(r.totalLines, 8)}${w(r.removedLines, 10)}${w(r.removedLines ? pct : '-', 7)}${fired}`);
  }

  console.log('\n' + line());
  console.log('EXACT SPANS REMOVED, PER TICKET');
  console.log(line());
  for (const r of rows) {
    if (!r.removals.length) {
      console.log(`\n${r.key} - nothing removed. Raw defect report; full and prose are identical.`);
      continue;
    }
    console.log(`\n${r.key}`);
    for (const rm of r.removals) {
      console.log(`  lines ${rm.lines[0]}-${rm.lines[1]} (${rm.lineCount} lines${rm.ranToEnd ? ', ran to end of description' : ''}) [${rm.ruleIds.join('+')}]`);
      console.log(`    first: ${JSON.stringify(rm.firstLine.slice(0, 88))}`);
      if (rm.lineCount > 1) console.log(`    last:  ${JSON.stringify(rm.lastLine.slice(0, 88))}`);
    }
  }

  console.log('\n' + line());
  console.log('WHAT SURVIVES - residual answer-shaped content in the `prose` condition');
  console.log(line());
  for (const r of rows) {
    const outOf = IN_SCOPE_EXCLUDED[r.key];
    if (!r.residualProse.length) {
      console.log(`\n${r.key}${outOf ? ' (out of scope)' : ''} - clean: no criterion, file path, repo name or code block survives.`);
      continue;
    }
    console.log(`\n${r.key}${outOf ? ' (out of scope)' : ''}`);
    for (const f of r.residualProse) {
      console.log(`  ${w(f.id, 14)} ${w(`x${f.count}`, 6)} ${f.means}`);
      console.log(`    ${f.samples.map((s) => JSON.stringify(s.slice(0, 60))).join(', ')}`);
    }
  }

  console.log('\n' + line());
  console.log('DELIBERATELY NOT STRIPPED (under-strip and disclose)');
  console.log(line());
  for (const k of KNOWN_UNSTRIPPED) {
    console.log(`\n- ${k.what}\n  where: ${k.where}\n  why:   ${k.why}`);
  }

  console.log('\n' + line());
  console.log('THE SUMMARY, WHICH CANNOT BE STRIPPED');
  console.log(line());
  console.log('Every summary below is shown verbatim. `prose` does not touch them, and a reader');
  console.log('judging whether the `prose` number means anything has to read this list first.\n');
  for (const r of rows) {
    if (IN_SCOPE_EXCLUDED[r.key]) continue;
    console.log(`  ${w(r.key, 14)} ${r.summary}`);
  }
}

// `file://${process.argv[1]}` is wrong the moment a path contains a space, and
// this repo lived in one ("Wcag bot", until 2026-08-15). It fails silently: the CLI just prints
// nothing. Compare resolved paths instead.
export const isMain = (url) => process.argv[1] && fileURLToPath(url) === resolve(process.argv[1]);

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const get = (name) => {
    const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    if (!hit) return undefined;
    return hit.includes('=') ? hit.split('=').slice(1).join('=') : true;
  };
  const show = get('show');
  if (typeof show === 'string') {
    const cond = typeof get('condition') === 'string' ? get('condition') : 'prose';
    const t = conditionText(show, cond);
    console.log(`# ${t.key} [${cond}]\n# summary: ${t.summary}\n`);
    console.log(t.description);
  } else {
    const rulesArg = get('rules');
    report({
      json: get('json') === true,
      rules: typeof rulesArg === 'string' ? rulesArg.split(',').map((s) => s.trim()) : undefined,
    });
  }
}
