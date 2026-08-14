/**
 * `CursorFixProvider` — a `Fixer`, in the runner's shape, whose transform is a
 * model.
 *
 * It implements exactly the interface `eval/phase5/fixer.mjs` describes as
 * *"the whole of what the two tracks have to agree on"*: a request in, a patch
 * or a refusal out, **and no write.** Everything the runner does with a codemod's
 * patch it does with this one, unchanged — `checkScope` at step 8, the applier at
 * step 8, the re-verify at step 9, the vacuity guard at step 10, G5 at step 11.
 *
 * ## What it refuses, and why refusing is the whole job
 *
 * A patch that never arrives is a ticket a human picks up with the defect already
 * reproduced and the reason stated. A *wrong* patch that passes the gates is the
 * worst output the system can produce. So every doubt resolves to a refusal:
 *
 * - the model is not installed, times out, or exits non-zero → refusal. **An
 *   unavailable model is not a crash** — the ticket escalates exactly as a
 *   codemod refusal does, and a batch of ten does not die because of the eleventh.
 * - the reply cannot be read → one re-ask, then refusal carrying the raw reply
 * - the model named a file it was not given → refusal (this provider rewrites
 *   files; it does not create them, and the applier could not land one anyway)
 * - the patch leaves the write boundary → refusal, **here**, before anything is
 *   written; step 8 checks it again and that duplication is the point
 * - the patch changes nothing → refusal, matching the runner's own empty-patch
 *   guard, which caught a real false-PASS class
 * - **the scratch directory is not empty afterwards** → refusal. The model was
 *   given a fresh empty directory as its cwd; if it wrote something, the promise
 *   "the fixer never writes" is false and the patch is not trusted.
 * - **the scratch directory is GONE afterwards** → the same refusal family. A
 *   model that deleted its own cwd touched the filesystem harder than one that
 *   left a file in it — and the check meant to notice used to *crash* on it,
 *   which is the one outcome that is neither a patch nor a statement about the
 *   ticket.
 *
 * ## What it never does
 *
 * It emits no verdict, reads no gate output beyond the `baseline` evidence the
 * request carries, and touches no file. `a11y-verify` never talks to a model and
 * the fix agent never judges its own work — ARCHITECTURE calls that separation
 * "the whole design", and it is what makes a model-authored patch admissible at
 * all.
 */
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkScope, withSkillIds, withRecallTickets, type PatchFile } from '@wcag-bot/assertion-spec';
import { buildPatch, measureHouseStyle, type HouseStyle } from '@wcag-bot/codemod';
import type { FixOutcome, FixRequest, Fixer, Patch } from '@wcag-bot/runner';
import {
  loadSkillCatalog,
  renderSkillsSection,
  resolveSkillsMode,
  skillsForRuleKey,
  type SkillCatalog,
} from '@wcag-bot/skills';
import { createCursorInvoker, resolveCursorBinary } from './cursor.js';
import { parseModelReply, type ModelPatchDocument } from './parse.js';
import { renderFixPrompt, renderRetryPrompt } from './prompt.js';
import { detectEol, reconcileEol, readSources } from './sources.js';
import {
  DEFAULT_MODEL_TIMEOUT_MS,
  MAX_MODEL_ATTEMPTS,
  MAX_PROMPT_BYTES,
  MODEL_PROVENANCE,
  type CursorFixProviderConfig,
  type ModelInvokeResult,
  type ModelRefusal,
  type ModelRefusalCause,
  type SourceFile,
} from './types.js';

/** The prefix of every scratch cwd, so a stray one is identifiable on sight. */
export const SCRATCH_PREFIX = 'wcag-fix-agent-';

function promptExtrasFromHint(hint: unknown): {
  readonly exemplars?: CursorFixProviderConfig['exemplars'];
  readonly antiExemplars?: CursorFixProviderConfig['antiExemplars'];
} {
  if (!hint || typeof hint !== 'object') return {};
  const h = hint as Record<string, unknown>;
  const out: {
    exemplars?: CursorFixProviderConfig['exemplars'];
    antiExemplars?: CursorFixProviderConfig['antiExemplars'];
  } = {};
  const ex = h['exemplars'];
  if (ex && typeof ex === 'object') {
    const section = (ex as { section?: unknown }).section;
    const tickets = (ex as { tickets?: unknown }).tickets;
    if (typeof section === 'string' && Array.isArray(tickets)) {
      out.exemplars = {
        section,
        tickets: tickets.filter((t): t is string => typeof t === 'string'),
      };
    }
  }
  const anti = h['antiExemplars'];
  if (anti && typeof anti === 'object') {
    const section = (anti as { section?: unknown }).section;
    const tickets = (anti as { tickets?: unknown }).tickets;
    if (typeof section === 'string' && Array.isArray(tickets)) {
      out.antiExemplars = {
        section,
        tickets: tickets.filter((t): t is string => typeof t === 'string'),
      };
    }
  }
  return out;
}

/**
 * Render a typed refusal into the one string the runner's contract carries.
 *
 * `[cause] prose [evidence; evidence]` — the same shape
 * `@wcag-bot/codemod`'s runner adapter uses for its `RefusalKind`, so a triager
 * reads one format whichever provider declined and can grep for a cause.
 */
export function renderRefusal(refusal: ModelRefusal): string {
  const evidence = refusal.evidence.length > 0 ? `\n  ${refusal.evidence.join('\n  ')}` : '';
  return `[${refusal.cause}] ${refusal.reason}${evidence}`;
}

const refuse = (cause: ModelRefusalCause, reason: string, evidence: readonly string[] = []): ModelRefusal => ({
  cause,
  reason,
  evidence,
});

/** Kept for the fallback's attempt chain, which reports the cause, not the paragraph. */
const refusalOutcome = (refusal: ModelRefusal): FixOutcome & { readonly refusal: ModelRefusal } => ({
  ok: false,
  reason: renderRefusal(refusal),
  refusal,
});

export type ModelFixOutcome = FixOutcome & { readonly refusal?: ModelRefusal };

/**
 * The provider. `config.sources` is required; everything else has a documented
 * constant behind it — see `types.ts` for the split and why it is not the
 * "optional with a safe-looking default" smell this codebase keeps paying for.
 */
export function createCursorFixProvider(config: CursorFixProviderConfig): Fixer {
  const timeoutMs = config.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS;
  const maxAttempts = config.maxAttempts ?? MAX_MODEL_ATTEMPTS;
  const scratchRoot = config.scratchRoot ?? tmpdir();
  const binary = resolveCursorBinary(config.binary);
  const invoke = config.invoke ?? createCursorInvoker({ binary });
  const skillsOpt = config.skills;
  const exemplarsOpt = config.exemplars;
  const antiExemplarsOpt = config.antiExemplars;

  return async (req: FixRequest): Promise<ModelFixOutcome> => {
    const resolved = await config.sources(req);
    if (!resolved.ok) return refusalOutcome(refuse('no-sources', resolved.reason));

    const read = await readSources(resolved.sources);
    if (!read.ok) {
      return refusalOutcome(
        refuse(
          'source-unreadable',
          `the model path could not read a file it was told to fix, so it never ran. This is a ` +
            `wiring or staging error, not a property of the ticket.`,
          [`${read.path}: ${read.detail}`],
        ),
      );
    }
    const sources = read.files;

    const fromHint = promptExtrasFromHint(req.hint);
    const houseStyle = measureHouseStyle(sources);
    const { prompt: basePrompt, skillIds, recallTickets } = buildPromptWithSkills(
      req,
      sources,
      houseStyle,
      skillsOpt,
      exemplarsOpt ?? fromHint.exemplars,
      antiExemplarsOpt ?? fromHint.antiExemplars,
    );

    const promptBytes = Buffer.byteLength(basePrompt, 'utf8');
    if (promptBytes > MAX_PROMPT_BYTES) {
      return refusalOutcome(
        refuse(
          'prompt-too-large',
          `the prompt is ${promptBytes} bytes and the cap is ${MAX_PROMPT_BYTES}. The prompt is ` +
            `passed as a single argv element and Linux caps one at 131 072 bytes, so a larger ` +
            `prompt fails at exec on Linux and WSL2 while working on macOS. Narrow ` +
            `\`fixHint.files\` to the source that actually holds the defect.`,
          sources.map((f) => `${f.path}: ${Buffer.byteLength(f.text, 'utf8')} bytes`),
        ),
      );
    }

    let prompt = basePrompt;
    let lastParseError = '';
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const invocation = await invokeInScratch(invoke, prompt, timeoutMs, scratchRoot);
      if (!invocation.ok) return refusalOutcome(invocation.refusal);

      const parsed = parseModelReply(invocation.reply);
      if (!parsed.ok) {
        lastParseError = parsed.error;
        // Only an unreadable reply buys the second turn, and only one. Anything
        // the model *asserted* — an unknown file, an out-of-scope path — is
        // terminal below, because re-asking a model that asserted something
        // converts a refusal into eventual compliance.
        if (attempt < maxAttempts) {
          prompt = renderRetryPrompt(basePrompt, parsed.error);
          continue;
        }
        return refusalOutcome(
          refuse(
            'model-output-unparseable',
            `the model did not return a readable patch block in ${maxAttempts} attempt(s) ` +
              `(${parsed.error}). Escalating rather than asking again: a patch assembled from a ` +
              `reply that could not be read would be half invented, and the invented half lands ` +
              `on disk.`,
            [`last reply (${invocation.reply.length} chars):`, truncate(invocation.reply)],
          ),
        );
      }

      return finishPatch(
        req,
        sources,
        parsed.document,
        houseStyle,
        invocation.reply.length,
        skillIds,
        recallTickets,
      );
    }

    /* istanbul ignore next — the loop returns on every path; this is the type-level backstop. */
    return refusalOutcome(refuse('model-output-unparseable', 'the attempt budget ended', [lastParseError]));
  };
}

/**
 * Render the fix prompt, injecting skills, anti-exemplars, and positive
 * exemplars under the remaining byte budget.
 *
 * Truncation precedence (Decision A extended / LEARNING.md §3b), most-protected
 * first:
 *   1. ticket + failing assertions + sources (never truncated here)
 *   2. skills (curated, human-reviewed)
 *   3. anti-exemplars (correctness guards)
 *   4. positive exemplars (acceleration; yield first when the budget is tight)
 */
export function buildPromptWithSkills(
  req: FixRequest,
  sources: readonly SourceFile[],
  houseStyle: HouseStyle,
  skillsOpt: CursorFixProviderConfig['skills'],
  exemplarsOpt?: CursorFixProviderConfig['exemplars'],
  antiExemplarsOpt?: CursorFixProviderConfig['antiExemplars'],
): {
  readonly prompt: string;
  readonly skillIds: readonly string[];
  readonly recallTickets: readonly string[];
  readonly antiExemplarTickets: readonly string[];
} {
  const bare = renderFixPrompt({ req, sources, houseStyle });
  const bareBytes = Buffer.byteLength(bare, 'utf8');

  const skillsSection = resolveSkillsSection(req, skillsOpt, MAX_PROMPT_BYTES - bareBytes);
  const withSkills =
    skillsSection.section === ''
      ? bare
      : renderFixPrompt({
          req,
          sources,
          houseStyle,
          skillsSection: skillsSection.section,
        });

  const afterSkillsBytes = Buffer.byteLength(withSkills, 'utf8');
  let antiSection = '';
  let antiTickets: readonly string[] = [];
  if (antiExemplarsOpt && antiExemplarsOpt.section.trim() !== '') {
    const remaining = MAX_PROMPT_BYTES - afterSkillsBytes;
    if (remaining > 0 && Buffer.byteLength(antiExemplarsOpt.section, 'utf8') <= remaining) {
      antiSection = antiExemplarsOpt.section;
      antiTickets = antiExemplarsOpt.tickets;
    }
    // else: anti-exemplars do not fit beside skills — drop them (skills win)
  }

  const withAnti =
    antiSection === ''
      ? withSkills
      : renderFixPrompt({
          req,
          sources,
          houseStyle,
          ...(skillsSection.section !== '' ? { skillsSection: skillsSection.section } : {}),
          antiExemplarsSection: antiSection,
        });

  const afterAntiBytes = Buffer.byteLength(withAnti, 'utf8');
  let exemplarsSection = '';
  let recallTickets: readonly string[] = [];
  if (exemplarsOpt && exemplarsOpt.section.trim() !== '') {
    const remaining = MAX_PROMPT_BYTES - afterAntiBytes;
    if (remaining > 0 && Buffer.byteLength(exemplarsOpt.section, 'utf8') <= remaining) {
      exemplarsSection = exemplarsOpt.section;
      recallTickets = exemplarsOpt.tickets;
    }
    // else: positive exemplars yield (Decision A)
  }

  const full =
    exemplarsSection === ''
      ? withAnti
      : renderFixPrompt({
          req,
          sources,
          houseStyle,
          ...(skillsSection.section !== '' ? { skillsSection: skillsSection.section } : {}),
          ...(antiSection !== '' ? { antiExemplarsSection: antiSection } : {}),
          exemplarsSection,
        });

  if (Buffer.byteLength(full, 'utf8') > MAX_PROMPT_BYTES) {
    // Final backstop: drop positives, then anti, then skills — never the bare prompt.
    if (exemplarsSection !== '') {
      if (Buffer.byteLength(withAnti, 'utf8') <= MAX_PROMPT_BYTES) {
        return {
          prompt: withAnti,
          skillIds: skillsSection.ids,
          recallTickets: [],
          antiExemplarTickets: antiTickets,
        };
      }
    }
    if (antiSection !== '') {
      if (Buffer.byteLength(withSkills, 'utf8') <= MAX_PROMPT_BYTES) {
        return {
          prompt: withSkills,
          skillIds: skillsSection.ids,
          recallTickets: [],
          antiExemplarTickets: [],
        };
      }
    }
    if (skillsSection.section !== '') {
      return { prompt: bare, skillIds: [], recallTickets: [], antiExemplarTickets: [] };
    }
    return { prompt: bare, skillIds: [], recallTickets: [], antiExemplarTickets: [] };
  }

  return {
    prompt: full,
    skillIds: skillsSection.ids,
    recallTickets,
    antiExemplarTickets: antiTickets,
  };
}

function resolveSkillsSection(
  req: FixRequest,
  skillsOpt: CursorFixProviderConfig['skills'],
  remainingBytes: number,
): { readonly section: string; readonly ids: readonly string[] } {
  const mode = resolveSkillsMode(
    typeof skillsOpt === 'object' && skillsOpt !== null ? skillsOpt.mode : skillsOpt,
  );
  if (mode === 'off' || remainingBytes <= 0) return { section: '', ids: [] };

  const dir =
    typeof skillsOpt === 'object' && skillsOpt !== null && skillsOpt.dir !== undefined
      ? skillsOpt.dir
      : undefined;
  let catalog: SkillCatalog;
  try {
    catalog = loadSkillCatalog(dir);
  } catch {
    return { section: '', ids: [] };
  }

  const matched = skillsForRuleKey(req.compileKey, catalog);
  if (matched.length === 0) return { section: '', ids: [] };

  const rendered = renderSkillsSection(matched, Math.max(0, remainingBytes));
  if (rendered.section === '') return { section: '', ids: [] };
  return { section: rendered.section, ids: rendered.includedIds };
}

/* ------------------------------------------------------------------------- *
 * The invocation, and the empty-directory check around it
 * ------------------------------------------------------------------------- */

type Invoked =
  | { readonly ok: true; readonly reply: string }
  | { readonly ok: false; readonly refusal: ModelRefusal };

/**
 * One model call, in a directory created for it and thrown away after.
 *
 * **The cwd is the enforcement, not the instruction.** ARCHITECTURE §7 puts it
 * plainly for the fix agent's tool surface: *"Principle 2 is a filesystem
 * permission, not an instruction. An agent that cannot reach the assertion file
 * does not need to be told not to edit it."* A model spawned inside the repo
 * under repair could edit it, and "it did not" would be a hope. Spawned in an
 * empty directory it has never seen, with the repository's location absent from
 * the prompt, writing anything at all is both harmless and **visible** — which
 * is why the directory is listed afterwards and a non-empty one refuses the
 * whole patch rather than warning about it.
 *
 * **The listing has three outcomes, not two:** empty, non-empty, and *absent*.
 * Missing the third made a model that removed its own cwd crash the check that
 * exists to catch it.
 */
async function invokeInScratch(
  invoke: NonNullable<CursorFixProviderConfig['invoke']>,
  prompt: string,
  timeoutMs: number,
  scratchRoot: string,
): Promise<Invoked> {
  const cwd = await mkdtemp(join(scratchRoot, SCRATCH_PREFIX));
  try {
    const result = await invoke({ prompt, cwd, timeoutMs });

    // Checked before the result is even looked at: a model that wrote is not
    // trusted about what it returned either.
    //
    // **A missing directory is an answer to this question, not a failure to
    // ask it.** `readdir` throws ENOENT when the model removed its own cwd, and
    // that throw escaped as "the fixer threw" — which `createFallbackFixer`
    // deliberately does not catch and the runner reports as a defect in this
    // repository. It is not: it is the same finding as a file left behind, and
    // a stronger one. Only ENOENT is converted; every other errno is an
    // environment fault that must stay a throw, because swallowing the class
    // would make one broken scratch root read as ten models misbehaving.
    let left: readonly string[];
    try {
      left = (await readdir(cwd)).sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return {
        ok: false,
        refusal: refuse(
          'model-removed-scratch',
          `the model removed its own scratch working directory. This provider produces a patch as ` +
            `DATA and only the runner writes; a model that deleted a directory may have deleted ` +
            `more than this one, so the patch is discarded unread.`,
          [`scratch directory gone: ${cwd}`],
        ),
      };
    }
    if (left.length > 0) {
      return {
        ok: false,
        refusal: refuse(
          'model-wrote-to-scratch',
          `the model wrote ${left.length} entr${left.length === 1 ? 'y' : 'ies'} into its scratch ` +
            `working directory. This provider produces a patch as DATA and only the runner writes; ` +
            `a model that touched the filesystem may have touched more than this directory, so the ` +
            `patch is discarded unread.`,
          left.map((name) => `scratch entry: ${name}`),
        ),
      };
    }

    if (!result.ok) return { ok: false, refusal: invokeRefusal(result) };
    return { ok: true, reply: result.stdout };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

/** Every way the process itself can fail, as a refusal with its evidence. */
function invokeRefusal(result: Extract<ModelInvokeResult, { ok: false }>): ModelRefusal {
  switch (result.kind) {
    case 'spawn-failed':
      return refuse(
        'model-unavailable',
        `the model could not be started, so this ticket was never attempted. An unavailable model ` +
          `escalates exactly like a refusal — it is not a crash, and it is not a verdict about the ` +
          `code.`,
        [result.detail],
      );
    case 'timeout':
      return refuse(
        'model-timeout',
        `the model did not answer within ${result.timeoutMs} ms and was killed ` +
          `(${result.killedWith}). Nothing was written and nothing about the fix was measured.`,
        [
          `stdout so far (${result.stdout.length} chars): ${truncate(result.stdout)}`,
          `stderr: ${truncate(result.stderr) || '(empty)'}`,
        ],
      );
    case 'nonzero-exit':
      return refuse(
        'model-nonzero-exit',
        `the model exited ${result.code ?? 'null'}${result.signal ? ` on ${result.signal}` : ''}. ` +
          `Its own error output is the evidence below; a non-zero exit is never read as "no fix is ` +
          `needed".`,
        [`stderr: ${truncate(result.stderr) || '(empty)'}`, `stdout: ${truncate(result.stdout) || '(empty)'}`],
      );
  }
}

/* ------------------------------------------------------------------------- *
 * From a parsed reply to a patch the runner can carry
 * ------------------------------------------------------------------------- */

function finishPatch(
  req: FixRequest,
  sources: readonly SourceFile[],
  document: ModelPatchDocument,
  houseStyle: HouseStyle,
  replyLength: number,
  skillIds: readonly string[] = [],
  recallTickets: readonly string[] = [],
): ModelFixOutcome {
  // The model's own decline. Its reason is the escalation's reason: nothing is
  // gained by paraphrasing it, and a refusal with its author's words is what a
  // triager can act on.
  if (document.files.length === 0) {
    return refusalOutcome(
      refuse(
        'patch-empty',
        `the model declined to patch this ticket. Its stated reason follows; the baseline is ` +
          `reproduced and the ticket goes to a human with it.`,
        document.changes.map((c) => `model: ${c}`),
      ),
    );
  }

  const byPath = new Map(sources.map((f) => [f.path, f]));
  const unknown = document.files.filter((f) => !byPath.has(f.path));
  if (unknown.length > 0) {
    return refusalOutcome(
      refuse(
        'patch-unknown-file',
        `the patch names ${unknown.length} file(s) that were not in scope. This provider rewrites ` +
          `files it was given; it cannot create, rename or delete one, and the applier verifies ` +
          `each file still holds the bytes that were read — a file it never read has no such bytes.`,
        [
          ...unknown.map((f) => `not in scope: ${f.path}`),
          `in scope: ${sources.map((f) => f.path).join(', ')}`,
        ],
      ),
    );
  }

  // EOL first, then the diff. Re-punctuating after the diff would count every
  // line of a CRLF file as changed and exhaust `maxLinesChanged` on punctuation.
  //
  // `reconcileEol`, never a whole-file re-punctuation: it keeps the original
  // bytes of every line the model did not change, so the only lines that can
  // differ on disk are the lines `buildPatch` is about to count. Re-punctuating
  // the whole file instead moved every minority-EOL line of a mixed-EOL file
  // *invisibly* — `diffLines` splits on `/\r?\n/` and cannot see an EOL-only
  // change — which is how round 15 measured a 2002-line git diff reported as 2.
  const edits = document.files.map((file) => {
    const source = byPath.get(file.path) as SourceFile;
    return {
      path: file.path,
      before: source.text,
      after: reconcileEol(source.text, file.content, detectEol(source.text)),
    };
  });

  const built = buildPatch({
    // `Patch.codemod` names the transform that produced it; for this provider
    // that is the model, spelled the same as `Patch.provenance` so the two can
    // never disagree. Sharing the codemod package's patch shape is deliberate:
    // its applier, its reverter and its staleness check then work on a
    // model-authored patch with no second write path anywhere in the system.
    codemod: MODEL_PROVENANCE,
    specId: req.spec.specId,
    edits,
    changes: [...document.changes],
    houseStyle,
    notes: [
      `authored by ${MODEL_PROVENANCE} from a ${replyLength}-character reply; the change list is ` +
        `the model's own account of what it did, and only the file diff below is verified`,
      'no attribute-level record exists for a model-authored patch, so the test-hook scan cannot ' +
        'run over it — this patch reports "not checked", never "nothing found"',
    ],
  });
  if (!built.ok) {
    // `buildPatch` drops byte-identical edits and refuses when every edit was
    // one. That is the runner's own empty-patch guard, met one layer earlier:
    // a fixer reporting success while changing nothing is how a no-op passes as
    // a solved ticket.
    return refusalOutcome(
      refuse(
        'patch-no-change',
        `the model returned file contents byte-identical to the source, so there is no patch. ` +
          `Reported as a refusal rather than an empty success: ${built.reason}`,
        [...built.evidence, ...document.changes.map((c) => `claimed: ${c}`)],
      ),
    );
  }

  const files: PatchFile[] = built.patch.files.map((f) => ({ path: f.path, linesChanged: f.linesChanged }));
  const scope = checkScope(req.spec.scope, files);
  if (!scope.ok) {
    return refusalOutcome(
      refuse(
        'patch-out-of-scope',
        `the patch leaves the spec's write boundary and is discarded unwritten. Step 8 would ` +
          `refuse it too; refusing here as well is deliberate — the boundary is the one check that ` +
          `must not depend on a single caller remembering to run it.`,
        [...scope.reasons, ...files.map((f) => `${f.path}: ${f.linesChanged} line(s) changed`)],
      ),
    );
  }

  // Skill ids and recall tickets ride provenance (LEARNING.md §4 / §5) so
  // efficacy is auditable per PR and visible on the step-7 line.
  let provenance = withSkillIds(MODEL_PROVENANCE, skillIds);
  provenance = withRecallTickets(provenance, recallTickets);
  const patch: Patch = {
    ...built.patch,
    provenance,
  };
  return { ok: true, patch };
}

/** Enough of a reply to diagnose it, bounded so an escalation stays readable. */
const EVIDENCE_LIMIT = 2_000;

function truncate(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= EVIDENCE_LIMIT
    ? trimmed
    : `${trimmed.slice(0, EVIDENCE_LIMIT)}… [${trimmed.length - EVIDENCE_LIMIT} more chars]`;
}
