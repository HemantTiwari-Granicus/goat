/**
 * The five tools, and the text the host's model reads to decide between them.
 *
 * A tool description here is not documentation — it is the only thing standing
 * between the model and a wrong call, because **MCP tool input schemas are
 * descriptive, not prescriptive**: the host does not validate the model's tool
 * call against the schema before it reaches this server (PHASE3 §6). So the
 * schemas below say what a field means and the descriptions say what the tool
 * is for, and neither is trusted. `packages/inference/src/validate.ts` and Gate
 * 0's own refusals are the enforcement.
 *
 * ## The enum that is deliberately absent
 *
 * `wcag_submit_classification.key` is `type: "string"` with no `enum`. That is
 * not an oversight and must not be "fixed":
 *
 *  - An enum guarantees nothing — nothing checks it before the call arrives.
 *  - An enum of the 30 valid keys **cannot express "none of these apply"**, so a
 *    ticket the catalogue genuinely has no key for gets a confident, in-list,
 *    wrong answer. PHASE3 §4 calls a wrong key the worst output this system can
 *    produce, and the schema meant to prevent it would be what manufactured it.
 *  - The abstention keys ARE named in the description, because they are ordinary
 *    members of the namespace and a model that cannot see them will not use them.
 *
 * `substrate.kind` does carry an enum. That is a closed structural field with
 * two spellings and no third meaning — the trap is about the semantic key space,
 * not about every enum everywhere.
 */
import { writeFile } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';
import type { ToolCallResult, ToolDefinition } from './jsonrpc.js';
import { SessionStore } from './sessions.js';
import {
  acceptTask,
  acceptTaskWithHostContext,
  classifyTicket,
  compileSpec,
  runTicketWithSession,
  submitClassification,
  verifySpec,
  type CompileSpecInput,
  type RunTicketInput,
  type VerifySpecInput,
} from './operations.js';
import { freezeAcceptanceTrust, type AcceptanceTrust, type AssertionSpec, type Substrate } from '@wcag-bot/assertion-spec';
import type { HostAcceptanceContextResult } from '@wcag-bot/acceptance';
import type { EngineName } from '@wcag-bot/a11y-verify';

/** One text block, plus a JSON payload block when there is structure worth carrying. */
function text(...blocks: string[]): ToolCallResult {
  return { content: blocks.map((t) => ({ type: 'text' as const, text: t })) };
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function str(args: Record<string, unknown>, name: string): string | undefined {
  const v = args[name];
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
}

function obj(args: Record<string, unknown>, name: string): Record<string, unknown> | undefined {
  const v = args[name];
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

/**
 * A missing required argument.
 *
 * `isError: true` is right here and wrong for a refusal: the call itself was
 * malformed, so there is nothing for the model to respect — it should fix the
 * call and try again. A refused KEY is the opposite, and never sets this.
 */
function badCall(message: string): ToolCallResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/**
 * Render Track A's `RunResult` — the division of labour its own contract names
 * ("Track C renders `RunResult`").
 *
 * Structural, and tolerant of a shape that does not match: this is a renderer,
 * and a renderer that throws on an unexpected field would turn a real pipeline
 * outcome into a server defect. The full result is carried in the JSON block
 * either way, so nothing is lost when the headline degrades.
 */
export function renderRunResult(result: unknown): string {
  const r = result as {
    ticket?: string;
    compileKey?: string | null;
    specId?: string | null;
    outcome?: { kind?: string; summary?: string; action?: string; step?: string };
    steps?: { index?: number; step?: string; status?: string; detail?: string }[];
    durationMs?: number;
  } | null;
  const kind = r?.outcome?.kind ?? 'UNKNOWN-OUTCOME';
  const head =
    kind === 'PR-READY'
      ? `PR-READY — ${r?.ticket ?? '?'} via ${r?.compileKey ?? '?'} (spec ${r?.specId ?? '?'})`
      : `ESCALATE ${kind} — ${r?.outcome?.summary ?? 'no summary'}`;
  const lines = [head];
  if (r?.outcome?.action) lines.push(`  do: ${r.outcome.action}`);
  for (const step of r?.steps ?? []) {
    lines.push(`  ${String(step.index ?? '?').padStart(2)} ${String(step.step).padEnd(11)} ${String(step.status).padEnd(9)} ${step.detail ?? ''}`);
  }
  if (typeof r?.durationMs === 'number') lines.push(`  ${r.durationMs}ms`);
  return lines.join('\n');
}

/* ------------------------------------------------------------------------- *
 * schemas
 * ------------------------------------------------------------------------- */

const TICKET_SCHEMA = {
  type: 'object',
  description: 'The ticket, as recorded. All four fields are required by the spec schema.',
  properties: {
    key: { type: 'string', description: 'Issue id, e.g. "DMSMVR-4569".' },
    url: { type: 'string', description: 'Absolute URL of the ticket. Must parse as a URL.' },
    title: { type: 'string' },
    body: { type: 'string', description: 'Ticket text. May be empty, but the field must be present.' },
  },
  required: ['key', 'url', 'title', 'body'],
} as const;

const SUBSTRATE_SCHEMA = {
  type: 'object',
  description:
    'Where the thing under test renders. "component" is an isolated harness (Storybook or ' +
    'equivalent) and is the only substrate the fix loop may iterate on; "page" is a whole page ' +
    'and runs at most once as pre-PR confirmation. This tool accepts harnessUrl (or page url) only — ' +
    'not harnessPath and not repoRoot. A substrate carrying harnessPath without repoRoot is a usage ' +
    'error at compile time, so file:// harness URLs compiled here remain path-sensitive by design.',
  properties: {
    kind: { type: 'string', enum: ['component', 'page'] },
    url: { type: 'string', description: 'kind=page: the page URL (file:// is accepted).' },
    harnessUrl: { type: 'string', description: 'kind=component: the harness URL.' },
    component: { type: 'string', description: 'kind=component: component name.' },
    fixture: { type: 'string', description: 'kind=component: fixture/story name.' },
    setup: {
      type: 'array',
      description:
        'Steps that drive the component to the state under test — a dialog that is closed ' +
        'cannot be verified. Replayed on every reset, so a stateful defect stays reproduced.',
      items: {
        type: 'object',
        properties: {
          do: { type: 'string', enum: ['click', 'focus', 'hover', 'press', 'waitFor'] },
          selector: { type: 'string' },
          keys: { type: 'string', description: 'For do=press, e.g. "Enter" or "ArrowDown".' },
        },
        required: ['do'],
      },
    },
  },
  required: ['kind'],
} as const;

/* ------------------------------------------------------------------------- *
 * the tools
 * ------------------------------------------------------------------------- */

export function createTools(
  store: SessionStore,
  options: { acceptanceTrust?: AcceptanceTrust; hostAcceptanceContext?: HostAcceptanceContextResult } = {},
): ToolDefinition[] {
  // Tool arguments cannot install their own trusted inventory or artifact store.
  const acceptanceTrust = options.acceptanceTrust === undefined ? undefined : freezeAcceptanceTrust(options.acceptanceTrust);
  return [
    {
      name: 'wcag_accept_task',
      description: 'Calculate task readiness from a frozen acceptance manifest, required scenario observations, project checks and non-regression evidence. A narrow spec PASS cannot establish readiness. Missing observations return PARTIAL.',
      inputSchema: { type: 'object', properties: { candidateIdentity: { type: 'object' }, manifest: { type: 'object' }, scenarioResults: { type: 'array' }, projectChecks: { type: 'array' }, nonRegression: { type: 'object' } }, required: ['candidateIdentity', 'scenarioResults', 'projectChecks', 'nonRegression'] },
      handle(args) {
        const result = options.hostAcceptanceContext === undefined
          ? acceptTask(args, acceptanceTrust)
          : acceptTaskWithHostContext(args, options.hostAcceptanceContext);
        return text(`${result.disposition} — ${result.reasons.join('; ')}`, json(result));
      },
    },
    {
      name: 'wcag_classify_ticket',
      description: [
        'STEP 1 OF 2. Returns the classifier prompt and the full key catalogue for one WCAG',
        'ticket, so that YOU — the model in this editor — can classify it. This server holds no',
        'API key and calls no model; you are the classifier.',
        '',
        'Read the returned prompt, decide on exactly one key, then call',
        'wcag_submit_classification with it. The server validates your answer against the',
        'catalogue; it is not checked before it gets there.',
        '',
        'Three of the keys are abstentions (abstain:no-key, abstain:too-vague,',
        'abstain:ambiguous). They are ordinary correct answers. A wrong key produces a confident',
        'fix to the wrong problem, which is worse than doing nothing because it looks like it',
        'worked. The budget is 2 answers per ticket and calling this tool again does not reset',
        'it — a key that took repeated rejections to arrive at is compliance, not evidence.',
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          ticketKey: {
            type: 'string',
            description:
              'Stable id for this ticket, e.g. "DMSMVR-4569". The retry budget is keyed on it ' +
              'and survives between the two tool calls.',
          },
          ticketText: {
            type: 'string',
            description:
              'The ticket verbatim (summary + description). Optional: when supplied the returned ' +
              'prompt is self-contained and already fenced as untrusted data. The text is never ' +
              'edited by this server.',
          },
        },
        required: ['ticketKey'],
      },
      handle(args) {
        const ticketKey = str(args, 'ticketKey');
        if (!ticketKey) return badCall('wcag_classify_ticket requires a non-empty "ticketKey".');
        const ticketText = str(args, 'ticketText');
        const result = classifyTicket(store, {
          ticketKey,
          ...(ticketText === undefined ? {} : { ticketText }),
        });

        if (result.status === 'closed') {
          return text(
            `CLOSED — ${result.reason}`,
            json({ status: result.status, ticketKey: result.ticketKey, attemptsUsed: result.attemptsUsed, prediction: result.prediction ?? null }),
          );
        }

        return text(
          result.prompt,
          json({
            status: 'ready',
            ticketKey: result.ticketKey,
            resumed: result.resumed,
            attemptsUsed: result.attemptsUsed,
            maxAttempts: result.maxAttempts,
            promptChars: result.promptChars,
            promptIncludesTicket: result.includesTicket,
            abstentionKeys: result.abstentionKeys,
            keyCount: result.keys.length,
            nextTool: result.nextTool,
            note:
              'Answer with exactly one key. If none of them states what the ticket reports, the ' +
              'answer is an abstain:* key with a reason — that is correct, not a failure.',
          }),
        );
      },
    },

    {
      name: 'wcag_submit_classification',
      description: [
        'STEP 2 OF 2. Submits the key YOU chose for a ticket started with wcag_classify_ticket,',
        'and validates it server-side against the catalogue.',
        '',
        'Outcomes:',
        '  accepted — including any abstain:* key. An abstention is a complete, correct answer.',
        '  retry    — ONLY when the answer could not be read as the required shape. Resend the',
        '             same answer, unchanged in substance. Do not reconsider the key.',
        '  escalate — TERMINAL. A key outside the catalogue, an unknown or selector-shaped param,',
        '             or a required param the ticket never named. Do NOT submit a different key:',
        '             re-answering until the key lands inside the list converts an honest',
        '             abstention into compliance, and the ticket goes to a human instead.',
        '',
        'Params are prose phrases in the ticket\'s own words ("the main navigation"), never CSS',
        'selectors — a real ticket contains no selector, so one here is a guess at markup you',
        'cannot see. Resolving a phrase to a selector happens later, against the live page.',
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          ticketKey: { type: 'string', description: 'The same ticketKey passed to wcag_classify_ticket.' },
          key: {
            type: 'string',
            description:
              'Exactly one key from the catalogue returned by wcag_classify_ticket — an act:* or ' +
              'pattern:* key, or one of the three abstentions: abstain:no-key (a real defect this ' +
              'catalogue cannot state), abstain:too-vague (the ticket does not name what a required ' +
              'slot needs), abstain:ambiguous (two keys apply and the text does not decide). No enum ' +
              'is declared here on purpose: a list of the valid keys cannot express "none of these ' +
              'apply", and an answer outside the catalogue is refused rather than re-asked.',
          },
          params: {
            type: 'object',
            description:
              'Slot name to prose phrase, using only the slots the chosen key declares. {} for an ' +
              'abstention and for keys with no slots. A CSS selector in any slot is refused.',
            additionalProperties: { type: ['string', 'number'] },
          },
          requirements: { type: 'array', items: { type: 'object', properties: { quote: { type: 'string' }, covered: { type: 'boolean' } }, required: ['quote', 'covered'] }, description: 'Every requested ticket outcome. covered is classifier scope only, never readiness evidence.' },
          abstained: {
            type: 'boolean',
            description: 'True if and only if "key" starts with "abstain:".',
          },
          reason: {
            type: 'string',
            description:
              'Required when abstaining, and it is what a human acts on: for abstain:ambiguous name ' +
              'both candidate keys and the one fact that would decide between them; for ' +
              'abstain:no-key state the property no key can express. Omit otherwise.',
          },
        },
        required: ['ticketKey', 'key', 'abstained', 'requirements'],
      },
      handle(args) {
        const ticketKey = str(args, 'ticketKey');
        if (!ticketKey) return badCall('wcag_submit_classification requires a non-empty "ticketKey".');

        // Everything else is passed through EXACTLY as it arrived, including
        // wrong types. `validateAnswer` is what decides whether an envelope is
        // readable, and pre-coercing here would hide a malformed answer from the
        // one component whose job is to notice.
        const answer: Record<string, unknown> = {
          requirements: args['requirements'],
          key: args['key'],
          params: args['params'] ?? {},
          abstained: args['abstained'],
          reason: args['reason'] ?? null,
        };

        const result = submitClassification(store, { ticketKey, answer });

        if (result.status === 'accepted') {
          const p = result.prediction;
          return text(
            p.abstained
              ? `ACCEPTED (abstention) — ${p.abstainKey ?? 'abstain'}. This is a correct answer.`
              : `ACCEPTED — ${p.key}`,
            json({
              status: 'accepted',
              ticketKey: result.ticketKey,
              key: p.key,
              abstainKey: p.abstainKey ?? null,
              requirements: p.requirements,
              uncoveredRequirements: p.uncoveredRequirements,
              params: p.params,
              abstained: p.abstained,
              reason: p.reason,
              attemptsUsed: result.attemptsUsed,
              nextStep: result.nextStep,
            }),
          );
        }

        if (result.status === 'retry') {
          return text(
            `UNREADABLE — ${result.reason}`,
            result.retryInstruction,
            json({
              status: 'retry',
              ticketKey: result.ticketKey,
              refusal: result.refusal,
              attemptsUsed: result.attemptsUsed,
              attemptsRemaining: result.attemptsRemaining,
            }),
          );
        }

        // Terminal, and NOT isError. A refusal is a correct result of this tool;
        // marking it an error invites the model to "fix" it with another key,
        // which is the loop this design exists to prevent.
        return text(
          `REFUSED (terminal) — ${result.reason}`,
          json({
            status: 'escalate',
            ticketKey: result.ticketKey,
            refusal: result.refusal ?? null,
            attemptsUsed: result.attemptsUsed,
            prediction: result.prediction ?? null,
            whatToDoNext:
              'Escalate this ticket to a human with the reason above. Do not submit another key ' +
              'for it — this classification is closed.',
          }),
        );
      },
    },

    {
      name: 'wcag_compile_spec',
      description: [
        'Compiles a key into a frozen, validated AssertionSpec (Gate 0). Deterministic: the same',
        'inputs always produce the same specId, which is what makes a verdict reproducible.',
        '',
        'Params here are CSS SELECTORS, not the prose phrases classification produced. Resolving',
        'one to the other is a separate step and is not guessed: a caller-supplied selector always',
        'wins, otherwise resolve it against the running page by role + accessible name, and if two',
        'elements match or none does, escalate. A wrong selector produces a confident fix to the',
        'wrong element.',
        '',
        'Refusing is a first-class outcome. An unknown key, a pattern with no template, a missing',
        'param and an undeclared param are four different refusals because a triager needs to know',
        'which one happened. An abstain:* key is refused by name — it means the ticket was',
        'correctly not classified.',
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'act:<actRuleId> or pattern:<name>.' },
          params: {
            type: 'object',
            description:
              'Params the key declares, as CSS selectors (or numbers where the key declares one). ' +
              'act:* keys declare none and are scoped by targetSelector instead.',
            additionalProperties: { type: ['string', 'number', 'boolean'] },
          },
          targetSelector: {
            type: 'string',
            description:
              'The subtree under test. Defaults to the rule\'s applicability selector for act:* ' +
              'keys and to the pattern\'s target param for pattern:* keys — never to body.',
          },
          componentPath: { type: 'string', description: 'Source path of the component, when known.' },
          ticket: TICKET_SCHEMA,
          substrate: SUBSTRATE_SCHEMA,
          outPath: {
            type: 'string',
            description:
              'Optional. Write the compiled spec to this path as JSON and return the path instead ' +
              'of echoing several KB back. Nothing is written unless this is given.',
          },
        },
        required: ['key', 'ticket', 'substrate'],
      },
      async handle(args) {
        const key = str(args, 'key');
        const ticket = obj(args, 'ticket');
        const substrate = obj(args, 'substrate');
        if (!key) return badCall('wcag_compile_spec requires "key".');
        if (!ticket) return badCall('wcag_compile_spec requires "ticket" {key, url, title, body}.');
        if (!substrate) return badCall('wcag_compile_spec requires "substrate" {kind, ...}.');

        const params = obj(args, 'params');
        const targetSelector = str(args, 'targetSelector');
        const componentPath = str(args, 'componentPath');
        const scope = obj(args, 'scope');

        const input: CompileSpecInput = {
          key,
          ...(params ? { params: params as NonNullable<CompileSpecInput['params']> } : {}),
          ticket: ticket as unknown as AssertionSpec['ticket'],
          substrate: substrate as unknown as Substrate,
          ...(targetSelector === undefined ? {} : { targetSelector }),
          ...(componentPath === undefined ? {} : { componentPath }),
          ...(scope ? { scope: scope as unknown as AssertionSpec['scope'] } : {}),
        };

        const result = compileSpec(input);
        if (result.status === 'refused') {
          return text(
            `REFUSED — ${result.reason}`,
            json({ status: 'refused', key, refusal: result.refusal }),
          );
        }

        const outPath = str(args, 'outPath');
        if (outPath) {
          const abs = resolvePath(outPath);
          await writeFile(abs, `${json(result.spec)}\n`, 'utf8');
          return text(
            `COMPILED — ${result.spec.assertions.length} assertion(s), specId ${result.specId}, written to ${abs}`,
            json({
              status: 'compiled',
              specId: result.specId,
              specPath: abs,
              criterion: result.spec.criterion,
              target: result.spec.target,
              assertions: result.spec.assertions.map((a) => ({ id: a.id, kind: a.kind })),
            }),
          );
        }

        return text(
          `COMPILED — ${result.spec.assertions.length} assertion(s), specId ${result.specId}`,
          json({ status: 'compiled', specId: result.specId, spec: result.spec }),
        );
      },
    },

    {
      name: 'wcag_verify_spec',
      description: [
        'Runs the oracle: opens the spec\'s substrate in a real browser and decides PASS / FAIL /',
        'INCONCLUSIVE with per-assertion evidence. Every applicable gate runs — rule engines, ARIA',
        'snapshot, CDP accessibility tree, DOM attributes, contrast, ARIA-AT, keyboard behaviour and',
        'the screen-reader simulator; a gate with nothing to decide is skipped.',
        '',
        'INCONCLUSIVE is not a soft FAIL and must never be read as one: it means the oracle could',
        'not look — the harness did not load, focus could not enter the region, a shadow root or',
        'iframe was opaque, a budget ran out. "I could not look" is never a pass and is never',
        'evidence about the code.',
        '',
        'Non-regression (G5) does NOT run here: it needs a before-scan and an after-scan, and a',
        'single call has one page state and therefore no delta to measure. Use the pipeline for it.',
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          spec: { type: 'object', description: 'A complete AssertionSpec, as produced by wcag_compile_spec.' },
          specPath: { type: 'string', description: 'Path to a JSON spec file. Use instead of "spec".' },
          engine: {
            type: 'string',
            enum: ['chromium', 'firefox', 'webkit'],
            description:
              'Default chromium, and keyboard behaviour is Chromium-only in practice: Firefox never ' +
              'returns focus from an iframe, and WebKit will not Tab to a button unless macOS Full ' +
              'Keyboard Access is on, which Playwright cannot set.',
          },
          headless: { type: 'boolean', description: 'Default true.' },
        },
      },
      async handle(args) {
        const specPath = str(args, 'specPath');
        const inline = obj(args, 'spec');
        if (!specPath && !inline) return badCall('wcag_verify_spec requires "spec" or "specPath".');

        let spec: unknown = inline;
        if (specPath) {
          try {
            spec = JSON.parse(await readFile(resolvePath(specPath), 'utf8'));
          } catch (err) {
            return badCall(`could not read spec at ${specPath}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }

        const engine = str(args, 'engine');
        const headless = args['headless'];
        const input: VerifySpecInput = {
          spec,
          ...(engine ? { engine: engine as EngineName } : {}),
          ...(typeof headless === 'boolean' ? { headless } : {}),
        };

        const result = await verifySpec(input);

        if (result.status === 'invalid-spec') {
          return text(
            `INVALID SPEC — ${result.reason}`,
            json({ status: 'invalid-spec', issues: result.issues }),
          );
        }
        if (result.status === 'undecidable-spec') {
          return text(
            `UNDECIDABLE SPEC — ${result.reason}`,
            json({ status: 'undecidable-spec', gaps: result.gaps }),
          );
        }
        if (result.status === 'substrate-error') {
          return text(
            `INCONCLUSIVE (substrate) — ${result.reason}. This is an infrastructure failure, not ` +
              `evidence about the code: escalate rather than retrying the fix.`,
            json({ status: 'substrate-error', url: result.url ?? null, reason: result.reason }),
          );
        }

        const r = result.result;
        // A spec whose hash no longer matches its contents was edited after Gate
        // 0 compiled it. Not refused — a human editing one in a terminal is
        // legitimate — but never silent, because the spec is what defines
        // success and a verdict against an edited one is a different claim.
        const tampered = result.specIdMatches
          ? ''
          : `\n! specId does not match this spec's contents — it was modified after Gate 0 ` +
            `compiled it, so this verdict is against the edited spec, not the recorded one.`;
        return text(
          `${r.verdict} — ${r.reasons.join('; ') || 'no reasons recorded'}${tampered}`,
          json({
            status: 'verified',
            scope: result.scope,
            acceptance: result.acceptance,
            verdict: r.verdict,
            specId: r.specId,
            specIdMatches: result.specIdMatches,
            verifierVersion: r.verifierVersion,
            url: result.url,
            engine: result.engine,
            durationMs: r.durationMs,
            gates: Object.values(r.gates).map((g) => ({
              gate: g.gate,
              status: g.status,
              assertions: g.assertions.length,
              detail: g.detail ?? null,
            })),
            assertions: r.target,
            regression: r.regression,
            reasons: r.reasons,
          }),
        );
      },
    },

    {
      name: 'wcag_run_ticket',
      description: [
        'Runs the whole pipeline for one ticket: classify, resolve params to selectors, compile,',
        'open the substrate, reproduce the baseline FAIL, scan for regressions, apply a',
        'deterministic codemod, check the write boundary, verify the fix PASSes, prove the PASS was',
        'caused by the fix (the unpatched page must still FAIL), compare regressions, and report',
        'PR-READY or ESCALATE with evidence.',
        '',
        'Only a PASS that is vacuity-guarded and regression-clean produces a patch. Everything else',
        'hands the ticket back with the evidence a triager needs.',
        '',
        'This tool is a front end for packages/runner, which is owned by another track. If that',
        'package is not installed the tool says so precisely and does nothing — it never reports a',
        'pipeline outcome it did not observe.',
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          acceptanceManifest: { type: 'object', description: 'Immutable required outcomes and scenarios, frozen before the fixer runs. Absence permits narrow verification only, never task readiness.' },
          ticket: TICKET_SCHEMA,
          substrate: SUBSTRATE_SCHEMA,
          intendedScope: {
            type: ['string', 'null'],
            description:
              'REQUIRED, and null is a real answer. The subtree the patch is allowed to change, ' +
              'which is what the non-regression gate exempts. null means nothing is exempt: every ' +
              'new violation anywhere counts. There is no default — a guessed one produced a ' +
              'verified-nothing PASS once already.',
          },
          classification: {
            type: 'object',
            description:
              'A classification already accepted by wcag_submit_classification, or one a human ' +
              'supplied. Omit it and the accepted answer for this ticket id is used, if there is ' +
              'one; there is no model on this side to produce a new one.',
            properties: {
              key: { type: 'string' },
              params: { type: 'object', additionalProperties: { type: 'string' } },
            },
            required: ['key'],
          },
          selectors: {
            type: 'object',
            description:
              'Caller-supplied selectors, keyed by param name. Always wins over resolution against ' +
              'the page — it is the one source that is not a guess, and it is how a triager ' +
              'unblocks a ticket that escalated at the resolve step.',
            additionalProperties: { type: ['string', 'number'] },
          },
          targetSelector: { type: 'string' },
          componentPath: {
            type: 'string',
            description:
              'Repo-relative path of the component the patch touches, e.g. "src/components/Foo.tsx". ' +
              'Never absolute — ledger records must be portable across checkouts, and when the ' +
              'ledger is on an absolute path fails every write for this run.',
          },
          scope: {
            type: 'object',
            description:
              'The write boundary, checked at step 8 before anything is written. Omitted means ' +
              "Gate 0's default, which is broad on purpose so it matches an unknown repo's layout " +
              '(`**/src/**`) — pass a narrower one when you know the layout.',
            properties: {
              allowedWritePaths: { type: 'array', items: { type: 'string' } },
              deniedWritePaths: { type: 'array', items: { type: 'string' } },
              maxFilesChanged: { type: 'number' },
              maxLinesChanged: { type: 'number' },
            },
            required: ['allowedWritePaths', 'maxFilesChanged', 'maxLinesChanged'],
          },
          fixerModule: {
            type: 'string',
            description:
              'Module exporting the fixer to inject. There is no default: the runner takes the ' +
              'fixer as a dependency so the transform layer can be replaced without touching the ' +
              'pipeline, and this server will not pick one on your behalf. WCAG_BOT_FIXER does ' +
              'the same job from the environment.',
          },
          ledgerDir: {
            type: 'string',
            description:
              'Experience ledger store root. Absent (and WCAG_BOT_LEDGER unset) means off ' +
              '(prints "ledger: off"). Never defaulted on. Requires targetRepo / WCAG_BOT_TARGET_REPO.',
          },
          targetRepo: {
            type: 'string',
            description:
              'Per-tenant namespace inside the ledger store (ledger/<targetRepo>/records.jsonl). ' +
              'Required when ledgerDir or WCAG_BOT_LEDGER is set.',
          },
          fixHint: {
            type: 'object',
            description:
              'Passed to the fixer untouched; the runner never reads it. Where a codemod\'s own ' +
              'inputs go — which transform, where the repo is checked out.',
          },
        },
        required: ['ticket', 'substrate', 'intendedScope'],
      },
      async handle(args) {
        const ticket = obj(args, 'ticket');
        const substrate = obj(args, 'substrate');
        if (!ticket) return badCall('wcag_run_ticket requires "ticket" {key, url, title, body}.');
        if (!substrate) return badCall('wcag_run_ticket requires "substrate" {kind, ...}.');
        if (!('intendedScope' in args)) {
          return badCall(
            'wcag_run_ticket requires "intendedScope": a selector for the subtree the patch may ' +
              'change, or null for "nothing is exempt". It has no default on purpose — the ' +
              'non-regression gate compares nothing when this is guessed wrongly.',
          );
        }
        const rawScope = args['intendedScope'];
        if (rawScope !== null && typeof rawScope !== 'string') {
          return badCall('"intendedScope" must be a selector string or null.');
        }

        const classification = obj(args, 'classification');
        const selectors = obj(args, 'selectors');
        const targetSelector = str(args, 'targetSelector');
        const componentPath = str(args, 'componentPath');
        const fixerModule = str(args, 'fixerModule');
        const ledgerDir = str(args, 'ledgerDir');
        const targetRepo = str(args, 'targetRepo');
        // The write boundary. Dropping it silently would widen what the patch is
        // allowed to touch to Gate 0's deliberately broad default, which is the
        // opposite of what a caller who passed one meant.
        const writeScope = obj(args, 'scope');

        const input: RunTicketInput = {
          ...(args['acceptanceManifest'] === undefined ? {} : { acceptanceManifest: args['acceptanceManifest'] }),
          ticket: ticket as unknown as RunTicketInput['ticket'],
          substrate: substrate as unknown as Substrate,
          intendedScope: rawScope,
          ...(classification
            ? { classification: classification as NonNullable<RunTicketInput['classification']> }
            : {}),
          ...(selectors ? { selectors: selectors as Record<string, string | number> } : {}),
          ...(targetSelector === undefined ? {} : { targetSelector }),
          ...(componentPath === undefined ? {} : { componentPath }),
          ...(writeScope ? { scope: writeScope as unknown as AssertionSpec['scope'] } : {}),
          ...(args['fixHint'] === undefined ? {} : { fixHint: args['fixHint'] }),
        };

        const { resolveLedgerActivation, createLedgerSink, ledgerOutcomeLine } = await import(
          '@wcag-bot/ledger'
        );
        let activation: ReturnType<typeof resolveLedgerActivation> = { enabled: false };
        let ledgerSink: ((result: unknown) => Promise<void>) | undefined;
        const tally: { written: number; failed: number; lastReason?: string } = { written: 0, failed: 0 };
        try {
          activation = resolveLedgerActivation({
            ...(ledgerDir !== undefined ? { flag: ledgerDir } : {}),
            ...(targetRepo !== undefined ? { targetRepoFlag: targetRepo } : {}),
            env: process.env,
          });
        } catch (err) {
          // A ledger CONFIGURATION error — a stray WCAG_BOT_LEDGER with no
          // target repo, say — must never block the run it was never
          // allowed to gate (F7 / LEARNING.md §0). Degrade to off, name why,
          // and let the ticket run anyway.
          activation = { enabled: false, misconfigured: err instanceof Error ? err.message : String(err) };
        }
        if (activation.enabled) {
          const sink = createLedgerSink({
            rootDir: activation.rootDir,
            targetRepo: activation.targetRepo,
            ...(componentPath !== undefined ? { componentPath } : {}),
          });
          ledgerSink = async (runResult: unknown) => {
            const outcome = await sink.sink(runResult as Parameters<typeof sink.sink>[0]);
            if (outcome.ok) {
              tally.written += 1;
            } else {
              tally.failed += 1;
              tally.lastReason = outcome.reason;
            }
          };
        }

        const result = await runTicketWithSession(store, input, {
          ...(acceptanceTrust ? { acceptanceTrust } : {}),
          ...(options.hostAcceptanceContext ? { hostAcceptanceContext: options.hostAcceptanceContext } : {}),
          ...(fixerModule === undefined ? {} : { fixerModule }),
          ...(ledgerSink ? { ledger: ledgerSink } : {}),
        });
        // Computed AFTER the run, from what was actually written — never
        // from activation alone (F3). A write failure can never read as
        // "ledger: on" with the reason discarded.
        const ledgerLine = ledgerOutcomeLine(activation, tally);

        if (result.status === 'unclassified') {
          return text(`NOT CLASSIFIED — ${result.reason}`, json({ status: 'unclassified' }));
        }
        if (result.status === 'unavailable') {
          return text(
            `PIPELINE UNAVAILABLE — ${result.reason}`,
            json({ status: 'unavailable', tried: result.tried }),
          );
        }
        if (result.status === 'no-fixer') {
          return text(`NO FIXER — ${result.reason}`, json({ status: 'no-fixer', tried: result.tried }));
        }
        if (result.status === 'runner-error') {
          return text(
            `PIPELINE ERROR — the runner at ${result.specifier} threw. This is not a ticket ` +
              `outcome: ${result.reason}`,
            json({ status: 'runner-error', specifier: result.specifier }),
          );
        }
        return text(
          `${ledgerLine}\ntask acceptance: ${result.acceptance.disposition} — ${result.acceptance.reasons.join("; ")}\nnarrow pipeline evidence: ${renderRunResult(result.result)}`,
          json({
            status: 'ran',
            scope: result.scope,
            acceptance: result.acceptance,
            ledger: ledgerLine,
            ledgerWrites: { written: tally.written, failed: tally.failed, reason: tally.lastReason ?? null },
            fixer: result.fixer,
            fixerProvides: result.fixerProvides,
            result: result.result,
          }),
        );
      },
    },
  ];
}
