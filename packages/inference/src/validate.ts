import { RequirementCoverageListSchema, type RequirementCoverage } from '@wcag-bot/assertion-spec';
/**
 * The server-side validator — the only enforcement that exists.
 *
 * The bot classifies by handing the catalogue and the prompt to the **host's**
 * model (the agent already running in Claude Code or Cursor) and taking back a
 * key. MCP tool input schemas are descriptive, not prescriptive: the host does
 * not check the model's tool call against a schema before it reaches this
 * server, so a JSON-Schema `enum` of the valid keys biases the model and
 * guarantees nothing. Everything that actually keeps a hallucinated key off the
 * fix path is in this file, and it is ordinary deterministic code.
 *
 * Refusal is modelled on Gate 0's `CompileRefusal` for the same reason: every
 * refusal is an escalation to a human, and the reason has to be specific enough
 * to act on.
 *
 * ---
 *
 * ## The retry rule, and why it is not "retry until valid"
 *
 * The obvious loop — reject, tell the model the valid keys, let it try again —
 * converts abstention into eventual compliance. A model told "invalid key,
 * choose from this list" keeps guessing until it lands inside the list, and a
 * key that took three rejections to arrive at is not evidence, it is
 * compliance. So the budget is split by WHAT was wrong:
 *
 *   - **The envelope did not parse** (not JSON, not an object, missing fields).
 *     Nothing was asserted yet, so there is no answer to talk the model out of.
 *     One retry, and the retry text deliberately does not restate the key list
 *     or invite reconsideration — it asks for the same answer in the right shape.
 *
 *   - **Anything else** — a key outside the catalogue, an unknown param slot, a
 *     selector where a phrase belongs, an abstention with no reason. The model
 *     asserted something. It is refused once and the session closes. Re-asking
 *     is the loop this design exists to avoid.
 *
 * An out-of-catalogue key is NOT silently converted into `abstain:no-key`.
 * "The model named a key we do not have" and "the model judged that no key
 * applies" are different facts, and inventing the second from the first would
 * put an abstention reason in the model's mouth.
 */
import {
  getEntry,
  isAbstentionKey,
  isCatalogueKey,
  abstentionCodeOf,
  knownParams,
  requiredParams,
  type AbstentionCode,
  type CompileKey,
} from './catalogue.js';
import type { ParameterFacts } from './parameter-facts.js';

/**
 * What a classifier produced, in the shape the Phase 3 scorer consumes:
 * `{ticketKey: {key, params, abstained, reason}}`.
 *
 * The four contract fields come first and never change meaning. `key` is `null`
 * whenever `abstained` is true — the boolean would be redundant otherwise. The
 * remaining fields are additive, so a scorer reading only the contract is
 * unaffected by them.
 */
export interface Prediction {
  readonly requirements: readonly RequirementCoverage[];
  readonly uncoveredRequirements: readonly string[];
  /** A non-abstention catalogue key, or `null` when abstaining. */
  readonly key: CompileKey | null;
  /** Prose phrases naming elements. Never CSS selectors — see PHASE3 §3. */
  readonly params: Readonly<Record<string, string>>;
  readonly abstained: boolean;
  /** Required when abstaining; prefixed with the abstention code. Null otherwise. */
  readonly reason: string | null;

  /** The `abstain:*` key from the namespace, so both arms score on one namespace. */
  readonly abstainKey?: `abstain:${AbstentionCode}` | null;
  readonly abstentionCode?: AbstentionCode | 'refused';
  /** Anything the harness dropped or could not fill. Never load-bearing. */
  readonly notes?: string;
  /** Present only when separately supplied parameter facts replaced model prose. */
  readonly parameterOrigin?: 'parameter-facts';
  readonly parameterFactsSha256?: string;
}

export type AnswerRefusal =
  /** Not JSON, not an object, or missing a contract field. Nothing was asserted. */
  | { kind: 'malformed'; detail: string }
  | { kind: 'coverage-missing'; key: string }
  | { kind: 'coverage-contradiction'; key: string }
  /** A key outside the 34. The single most important thing this file refuses. */
  | { kind: 'unknown-key'; key: string }
  /** An abstention key with no reason, or a reason that names nothing. */
  | { kind: 'missing-reason'; key: string }
  /** A required param slot the answer left empty — compilation cannot proceed. */
  | { kind: 'missing-required-param'; key: string; slot: string }
  /** A param slot this key does not define. */
  | { kind: 'unknown-param'; key: string; slot: string; known: readonly string[] }
  /** A CSS selector where a prose phrase belongs. */
  | { kind: 'selector-shaped-param'; key: string; slot: string; value: string }
  /** The model tried to supply or change slots owned by caller-supplied facts. */
  | { kind: 'measured-param-conflict'; key: string; slots: readonly string[] }
  /** The budget ran out. Terminal — never accepts a late answer. */
  | { kind: 'retry-budget-exhausted'; attempts: number; lastDetail: string };

export interface ValidateOk {
  readonly ok: true;
  readonly prediction: Prediction;
}

export interface ValidateRefused {
  readonly ok: false;
  readonly refusal: AnswerRefusal;
  readonly reason: string;
  /** Only a malformed envelope may be re-asked. Everything else is terminal. */
  readonly retryable: boolean;
  /**
   * Present when the envelope parsed and named a valid catalogue key, but
   * something else was wrong.
   *
   * The compile path must use `ok` alone — a spec cannot be built without its
   * required params. The MEASUREMENT path records this instead, because PHASE3
   * §3 scores the key and the param slots separately and calls the key the
   * load-bearing number. Discarding a correct key because a slot was unfilled
   * would destroy the only signal the phase is measuring.
   */
  readonly classified?: { readonly key: CompileKey; readonly params: Readonly<Record<string, string>> };
}

export type ValidateResult = ValidateOk | ValidateRefused;

/**
 * Does this value look like a CSS selector rather than a phrase from the ticket?
 *
 * PHASE3 §3: the ground-truth selectors in the eval fixtures (`#t4569 button.add`)
 * are inventions of the fixture, and a model that produces one has guessed a
 * fixture id — which is not a property anyone wants and is explicitly "not
 * evidence". Resolving a phrase against a live substrate is Phase 5's job.
 *
 * Deliberately conservative about ordinary prose: a phrase may legitimately
 * contain a hyphen or a full stop.
 */
export function looksLikeSelector(value: string): boolean {
  const v = value.trim();
  if (v === '') return false;
  // A leading id/class/attribute sigil, or the universal selector. Unambiguous.
  if (/^[#.[*]/.test(v)) return true;
  // A LEADING combinator is not unambiguous: `+ button in the card header` is
  // how a ticket writes a "+" button, and DMSMVR-4569 is exactly that ticket
  // while the prompt tells the model to use the ticket's own words. Require the
  // token after it to carry a sigil, so `> .item` is a selector and `+ button`
  // is prose.
  if (/^[>~+]\s*[#.[]/.test(v)) return true;
  // An id or class token standing alone, e.g. `nav .item`.
  if (/(^|\s)[#.][A-Za-z_][\w-]*/.test(v)) return true;
  // A compound token — `div.card`, `button#save`. The `{2,}` tail is what keeps
  // "e.g." and "i.e." out: an abbreviation has one letter after the stop, a
  // class name has more. It does cost one thing knowingly — a phrase with a
  // missing space after a full stop ("the button.Then …") reads as a selector,
  // which is a fair price for catching the shape a model most often produces.
  if (/(^|\s)[A-Za-z][\w-]*[.#][A-Za-z_][\w-]{2,}/.test(v)) return true;
  // An attribute selector, a pseudo-class, or a child/sibling combinator.
  if (/\[[^\]]+\]/.test(v)) return true;
  if (/::?[a-z-]+(\(|$|\s)/.test(v)) return true;
  // An INFIX combinator, but only between two selector-shaped tokens.
  //
  // `\s[>~+]\s` alone refused `the + button on the Notes card` and
  // `the Notes > Tasks breadcrumb` — ordinary prose, refused terminally with no
  // retry, on the very ticket the "+" appears in. The asymmetry decides the
  // rule: refusing valid prose ends the classification, while letting a
  // selector through merely means the resolver fails to match it and escalates
  // at step 2. **So be reluctant to refuse.** A combinator counts only when a
  // neighbour bears a sigil (`ul.items > li`, `#main + .side`) or both
  // neighbours are real tag names (`div > span`, `nav > li`).
  if (hasSelectorCombinator(v)) return true;
  // `tag[attr]`, `[data-testid=…]`, `div > span` all caught above; a bare tag
  // name on its own ("button", "nav") is left alone — it is also ordinary prose.
  return false;
}

/**
 * Tag names common enough that `x > y` between two of them reads as a selector.
 * Deliberately short: every addition makes a prose phrase refusable, and a
 * refusal is the expensive direction.
 */
const TAG_NAMES = new Set([
  'a', 'article', 'aside', 'body', 'button', 'div', 'footer', 'form', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'header', 'html', 'iframe', 'img', 'input', 'label',
  'li', 'main', 'nav', 'ol', 'p', 'section', 'select', 'span', 'table', 'tbody',
  'td', 'textarea', 'th', 'thead', 'tr', 'ul',
]);

const bearsSigil = (token: string): boolean => /[#.[\]]/.test(token);
const isTag = (token: string): boolean => TAG_NAMES.has(token.toLowerCase());

function hasSelectorCombinator(v: string): boolean {
  const parts = v.split(/\s[>~+]\s/);
  if (parts.length < 2) return false;
  for (let i = 0; i < parts.length - 1; i++) {
    // The tokens actually adjacent to the combinator, not the whole phrase.
    const left = parts[i]!.trim().split(/\s+/).pop() ?? '';
    const right = parts[i + 1]!.trim().split(/\s+/)[0] ?? '';
    if (bearsSigil(left) || bearsSigil(right)) return true;
    if (isTag(left) && isTag(right)) return true;
  }
  return false;
}

const CONTRACT_FIELDS = ['key', 'params', 'abstained', 'reason', 'requirements'] as const;

/**
 * Validate one classifier answer against the catalogue.
 *
 * `raw` is whatever came back: a JSON string, or an already-parsed object.
 */
export function validateAnswer(raw: unknown, parameterFacts?: ParameterFacts): ValidateResult {
  const parsed = coerceToObject(raw);
  if (!parsed.ok) return malformed(parsed.detail);

  const obj = parsed.value;
  if (typeof obj['abstained'] !== 'boolean') {
    return malformed(`"abstained" must be a boolean, got ${describe(obj['abstained'])}`);
  }
  const abstained = obj['abstained'];
  const coverage = RequirementCoverageListSchema.safeParse(obj['requirements']);
  if (!coverage.success) return malformed(`requirements must list non-empty quotes and boolean covered values: ${coverage.error.message}`);
  const requirements = coverage.data;
  const uncoveredRequirements = requirements.filter(r => !r.covered).map(r => r.quote);

  const rawKey = obj['key'];
  if (rawKey !== null && typeof rawKey !== 'string') {
    return malformed(`"key" must be a string or null, got ${describe(rawKey)}`);
  }

  const rawReason = obj['reason'];
  if (rawReason !== null && rawReason !== undefined && typeof rawReason !== 'string') {
    return malformed(`"reason" must be a string or null, got ${describe(rawReason)}`);
  }
  const reason = typeof rawReason === 'string' ? rawReason.trim() : '';

  // Params must be an object of strings. Absent is fine and means "none filled".
  const rawParams = obj['params'];
  if (rawParams !== undefined && rawParams !== null && !isPlainObject(rawParams)) {
    return malformed(`"params" must be an object, got ${describe(rawParams)}`);
  }
  const paramEntries: [string, unknown][] = rawParams && isPlainObject(rawParams) ? Object.entries(rawParams) : [];
  for (const [slot, value] of paramEntries) {
    // A number is accepted and stringified. The one numeric slot in the
    // catalogue (`count`) invites `4` as often as `"4"`, and there is nothing
    // ambiguous to resolve — spending the single retry on that punctuation
    // would be the loop this file exists to avoid. Anything else is refused.
    if (value !== null && value !== undefined && typeof value !== 'string' && typeof value !== 'number') {
      return malformed(`params.${slot} must be a string, got ${describe(value)}`);
    }
  }

  // ---- the membership test ----
  if (rawKey === null || rawKey === '') {
    // Abstaining without naming which abstention. The three escalate to three
    // different people, so "abstained: true" alone is not an answer.
    return {
      ok: false,
      refusal: { kind: 'malformed', detail: 'abstained without an abstain:* key' },
      reason:
        'the answer abstained but named no abstention key — abstain:no-key, ' +
        'abstain:too-vague and abstain:ambiguous escalate to three different people, ' +
        'so which one it is has to be stated',
      retryable: true,
    };
  }
  if (!isCatalogueKey(rawKey)) {
    return {
      ok: false,
      refusal: { kind: 'unknown-key', key: rawKey },
      reason:
        `"${rawKey}" is not a key in this catalogue. It is refused rather than re-asked: ` +
        `re-prompting a model until its key lands inside the list is how abstention becomes ` +
        `compliance. If no key applied, the answer was abstain:no-key.`,
      retryable: false,
    };
  }
  const key = rawKey;
  const entry = getEntry(key)!;

  // ---- abstention ----
  if (entry.family === 'abstain') {
    if (!abstained) {
      return {
        ok: false,
        refusal: { kind: 'malformed', detail: `key "${key}" is an abstention but "abstained" was false` },
        reason: `"${key}" is an abstention key, so "abstained" must be true`,
        retryable: true,
      };
    }
    if (reason.length < 8) {
      return {
        ok: false,
        refusal: { kind: 'missing-reason', key },
        reason:
          `${key} requires a reason. ${entry.escalatesTo ?? 'It escalates to a human'} — ` +
          `an abstention with no reason is an escalation nobody can act on.`,
        retryable: false,
      };
    }
    const code = abstentionCodeOf(key)!;
    return {
      ok: true,
      prediction: {
        requirements,
        uncoveredRequirements,
        key: null,
        params: {},
        abstained: true,
        reason: reason.startsWith(`${code}:`) ? reason : `${code}: ${reason}`,
        abstainKey: key as `abstain:${AbstentionCode}`,
        abstentionCode: code,
      },
    };
  }

  // ---- a real key ----
  if (abstained) {
    return {
      ok: false,
      refusal: { kind: 'malformed', detail: `key "${key}" was given with "abstained": true` },
      reason: `"${key}" is a compile key, so "abstained" must be false`,
      retryable: true,
    };
  }

  if (requirements.length === 0 || !requirements.some(r => r.covered)) {
    const kind = requirements.length === 0 ? 'coverage-missing' : 'coverage-contradiction';
    return { ok: false, refusal: { kind, key }, reason: `${key} names no covered ticket outcome; a classification is not coverage evidence`, retryable: false };
  }

  const known = knownParams(key);
  const params: Record<string, string> = {};

  const factsApply = parameterFacts?.candidateKey === key;
  if (factsApply && paramEntries.some(([, raw]) => raw !== null && raw !== undefined && String(raw).trim() !== '')) {
    const slots = paramEntries
      .filter(([, raw]) => raw !== null && raw !== undefined && String(raw).trim() !== '')
      .map(([slot]) => slot);
    return {
      ok: false,
      refusal: { kind: 'measured-param-conflict', key, slots },
      reason:
        `${key} was selected with separately caller-supplied parameter facts, but the model also ` +
        `supplied ${slots.join(', ')}. Values with declared provenance are bound exactly and ` +
        `cannot be repeated, changed, or invented by the model.`,
      retryable: false,
      classified: { key, params: {} },
    };
  }

  for (const [slot, raw] of factsApply ? [] : paramEntries) {
    const value = typeof raw === 'number' ? String(raw) : raw;
    if (typeof value !== 'string' || value.trim() === '') continue; // unfilled, not an error
    if (!known.includes(slot)) {
      return {
        ok: false,
        refusal: { kind: 'unknown-param', key, slot, known },
        reason:
          `${key} defines no param "${slot}" (it takes ${known.length ? known.join(', ') : 'no params'}). ` +
          `A slot the key does not define cannot be compiled and is not guessed at.`,
        retryable: false,
        classified: { key, params: {} },
      };
    }
    if (looksLikeSelector(value)) {
      return {
        ok: false,
        refusal: { kind: 'selector-shaped-param', key, slot, value: value.trim() },
        reason:
          `${key}.${slot} was given as "${value.trim()}", which is a CSS selector. Params are ` +
          `prose phrases naming the element in the ticket's own words ("the main navigation"). ` +
          `A real ticket contains no selector, so a selector here is a guess at a fixture id — ` +
          `PHASE3 §3 calls that number "not evidence". Resolving a phrase against a live page ` +
          `is Phase 5.`,
        retryable: false,
        classified: { key, params: {} },
      };
    }
    params[slot] = value.trim();
  }

  if (factsApply) {
    for (const fact of parameterFacts.params) params[fact.name] = String(fact.value);
  }

  for (const slot of requiredParams(key)) {
    if (!(slot in params)) {
      const wants = entry.params.find((p) => p.name === slot)?.names ?? slot;
      return {
        ok: false,
        refusal: { kind: 'missing-required-param', key, slot },
        reason:
          `${key} cannot be compiled without "${slot}" — ${wants}. If the ticket does not name ` +
          `it, the honest answer was abstain:ambiguous or abstain:too-vague, not a key with an ` +
          `empty slot.`,
        retryable: false,
        // The key still counts for the key-level metric (PHASE3 §3).
        classified: { key, params },
      };
    }
  }

  const prediction: Prediction = {
    requirements,
    uncoveredRequirements,
    key,
    params,
    abstained: false,
    reason: null,
    abstainKey: null,
    ...(factsApply
      ? {
          notes: `params bound exactly from separately supplied parameter facts sha256:${parameterFacts.factsSha256}`,
          parameterOrigin: 'parameter-facts' as const,
          parameterFactsSha256: parameterFacts.factsSha256,
        }
      : {}),
  };
  return { ok: true, prediction };
}

/** The prediction recorded when the server refused the answer outright. */
export function refusalPrediction(refused: ValidateRefused): Prediction {
  return {
    requirements: [],
    uncoveredRequirements: [],
    key: null,
    params: {},
    abstained: true,
    reason: `refused: ${refused.reason}`,
    abstainKey: null,
    abstentionCode: 'refused',
    ...(refused.classified
      ? {
          notes:
            `the answer named ${refused.classified.key}; it was refused for ` +
            `${refused.refusal.kind}, so it is recorded as a classification but not as a ` +
            `compilable answer`,
        }
      : {}),
  };
}

/**
 * How many times the host model may answer one ticket.
 *
 * Two: the answer, and at most one reformat of that same answer. There is no
 * third, and the second is only ever reachable from a malformed envelope.
 */
export const MAX_ATTEMPTS = 2;

/**
 * The text handed back when an envelope did not parse.
 *
 * Says nothing about which keys exist and does not invite reconsideration. The
 * point is to recover the answer that was already formed, not to negotiate a
 * different one — and an abstention is explicitly named as something to keep,
 * because a model that reads "your answer was rejected" will otherwise
 * substitute a more confident one.
 */
export const RETRY_INSTRUCTION = [
  'Your previous response could not be read as the required JSON object.',
  '',
  'Return the SAME answer again, unchanged in substance, as a single JSON object and nothing',
  'else — no prose before or after it, no code fence. Do not reconsider the classification.',
  'If your answer was an abstain:* key, keep it: it was not rejected, it was unreadable.',
].join('\n');

export interface SessionOutcome {
  readonly status: 'accepted' | 'retry' | 'escalate';
  readonly prediction?: Prediction;
  /** Present when `status === 'retry'` — hand this back to the host model verbatim. */
  readonly retryInstruction?: string;
  readonly refusal?: AnswerRefusal;
  readonly reason?: string;
}

/**
 * One ticket's classification, with the budget enforced.
 *
 * Stateful on purpose: the budget has to be per-ticket, and a closed session
 * must refuse further submissions rather than quietly accepting attempt three.
 */
export class ClassificationSession {
  #attempts = 0;
  #closed = false;
  #lastDetail = '';

  constructor(readonly ticketKey: string, readonly parameterFacts?: ParameterFacts) {}

  get attempts(): number {
    return this.#attempts;
  }

  get closed(): boolean {
    return this.#closed;
  }

  submit(raw: unknown): SessionOutcome {
    if (this.#closed) {
      return {
        status: 'escalate',
        refusal: { kind: 'retry-budget-exhausted', attempts: this.#attempts, lastDetail: this.#lastDetail },
        reason: `classification of ${this.ticketKey} is already closed; a later answer is not accepted`,
      };
    }
    this.#attempts += 1;
    const result = validateAnswer(raw, this.parameterFacts);

    if (result.ok) {
      this.#closed = true;
      return { status: 'accepted', prediction: result.prediction };
    }

    this.#lastDetail = result.reason;

    // Only an unreadable envelope buys a second attempt, and only one.
    if (result.retryable && this.#attempts < MAX_ATTEMPTS) {
      return { status: 'retry', retryInstruction: RETRY_INSTRUCTION, refusal: result.refusal, reason: result.reason };
    }

    this.#closed = true;
    if (result.retryable) {
      const refusal: AnswerRefusal = {
        kind: 'retry-budget-exhausted',
        attempts: this.#attempts,
        lastDetail: result.reason,
      };
      return {
        status: 'escalate',
        refusal,
        reason:
          `${this.ticketKey}: the host model did not produce a readable answer in ${MAX_ATTEMPTS} ` +
          `attempts (${result.reason}). Escalating rather than asking again.`,
        prediction: refusalPrediction({
          ok: false,
          refusal,
          reason: `no readable answer in ${MAX_ATTEMPTS} attempts (${result.reason})`,
          retryable: false,
        }),
      };
    }
    return {
      status: 'escalate',
      refusal: result.refusal,
      reason: result.reason,
      prediction: refusalPrediction(result),
    };
  }
}

/* ---- small helpers ---- */

function malformed(detail: string): ValidateRefused {
  return {
    ok: false,
    refusal: { kind: 'malformed', detail },
    reason: `the answer could not be read as the required JSON object: ${detail}`,
    retryable: true,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function coerceToObject(
  raw: unknown,
): { ok: true; value: Record<string, unknown> } | { ok: false; detail: string } {
  let candidate = raw;
  if (typeof candidate === 'string') {
    const text = stripFence(candidate).trim();
    if (text === '') return { ok: false, detail: 'the response was empty' };
    try {
      candidate = JSON.parse(text);
    } catch (err) {
      return { ok: false, detail: `not valid JSON (${err instanceof Error ? err.message : String(err)})` };
    }
  }
  if (!isPlainObject(candidate)) {
    return { ok: false, detail: `expected a JSON object, got ${describe(candidate)}` };
  }
  for (const f of CONTRACT_FIELDS) {
    if (f === 'params' || f === 'reason') continue; // both may be omitted
    if (!(f in candidate)) return { ok: false, detail: `missing required field "${f}"` };
  }
  return { ok: true, value: candidate };
}

/**
 * Strip one ```json fence.
 *
 * Not leniency for its own sake — a fenced object is unambiguously the answer,
 * and refusing it would spend the one retry on punctuation. Anything looser
 * (hunting for the first `{` in a paragraph of prose) is not done: that is
 * where a "helpful" parser starts inventing answers.
 */
function stripFence(text: string): string {
  const m = /^\s*```(?:json)?\s*\n([\s\S]*?)\n?\s*```\s*$/.exec(text);
  return m?.[1] ?? text;
}

function describe(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'an array';
  return typeof v;
}
