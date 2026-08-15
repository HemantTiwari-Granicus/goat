import {
  withSpecId,
  parseSpec,
  checkBehaviorParams,
  DEFAULT_DENIED_WRITE_PATHS,
  type AssertionSpec,
  type Substrate,
} from '@wcag-bot/assertion-spec';
import { getTemplate, listTemplates, type RuleTemplate } from './templates.js';
import { checkParamValue, getPattern, listPatterns, type PatternParams } from './patterns.js';

export * from './templates.js';
export * from './patterns.js';

/**
 * Why Gate 0 refused. Every refusal is an escalation to a human, and the reason
 * must be specific enough to act on — "could not compile" tells a triager
 * nothing.
 */
export type CompileRefusal =
  | { kind: 'unknown-rule'; actRuleId: string }
  | { kind: 'no-template'; actRuleId: string; ruleName?: string }
  /** The key carried no recognised namespace — neither `act:` nor `pattern:`. */
  | { kind: 'unknown-key'; key: string }
  /** `pattern:<name>` where no template exists for `<name>`. */
  | { kind: 'no-pattern'; pattern: string }
  /** A declared param was absent, blank, or of the wrong type. */
  | { kind: 'missing-param'; pattern: string; param: string }
  /** A param the key does not declare. Dropping it silently would change scope. */
  | { kind: 'unknown-param'; key: string; param: string }
  | { kind: 'invalid-spec'; issues: readonly { path: string; message: string }[] };

export type CompileResult =
  | { ok: true; spec: AssertionSpec }
  | { ok: false; refusal: CompileRefusal; reason: string };

export interface CompileOptions {
  readonly actRuleId: string;
  readonly ticket: AssertionSpec['ticket'];
  readonly substrate: Substrate;
  /**
   * Repo root for deriving `harnessUrl` from `substrate.harnessPath`. Required
   * when the substrate carries a harnessPath.
   */
  readonly repoRoot?: string;
  /**
   * Element(s) under test. Defaults to the rule's own applicability selector,
   * which is the right scope when the ticket does not name a narrower one.
   */
  readonly targetSelector?: string;
  readonly componentPath?: string;
  readonly scope?: AssertionSpec['scope'];
}

/**
 * Measured against 10 real closed tickets (docs/completeness.md §6): the previous
 * default of `['src/**']` forbade **16 of 16** files the human fixes touched,
 * because Apex's layout is `containers/react/src/…`, which does not begin with
 * `src/`. Gate 0 would have compiled a valid spec and the write boundary would
 * then have refused every file the fix needed.
 *
 * `**​/src/**` matches a `src` directory at any depth while still excluding the
 * repo root, lockfiles, CI config and the spec files themselves — the things
 * the boundary exists to keep the agent out of.
 *
 * The file and line ceilings were also below what real fixes need: 4 of the 10
 * touched 9, 12, 13 and 14 files. A ceiling under the observed distribution
 * converts correct fixes into refusals, which is safe and useless.
 */
const DEFAULT_SCOPE: AssertionSpec['scope'] = {
  allowedWritePaths: ['**/src/**', 'src/**'],
  // The allow list is broad because it has to match an unknown repo's layout.
  // What keeps it from admitting the verifier's own source — and every vendored
  // `node_modules/*/src` tree — is the deny list, not a narrower allow.
  deniedWritePaths: [...DEFAULT_DENIED_WRITE_PATHS],
  maxFilesChanged: 20,
  maxLinesChanged: 400,
};

/**
 * Compile a known rule into a frozen, validated `AssertionSpec`.
 *
 * Deterministic: same inputs, same `specId`. That is what makes the eval harness
 * a measurement rather than an anecdote — a spec produced by sampling a model
 * would make every replay a different experiment.
 *
 * Refusing is a first-class outcome. A rule with no template is one the gates
 * cannot decide, and emitting a spec anyway would manufacture a check that
 * passes for the wrong reason.
 */
export function compileFromRule(opts: CompileOptions): CompileResult {
  const template = getTemplate(opts.actRuleId);
  if (!template) {
    return {
      ok: false,
      refusal: { kind: 'no-template', actRuleId: opts.actRuleId },
      reason:
        `no assertion template for ACT rule ${opts.actRuleId} — the gates cannot ` +
        `decide it, so this ticket must go to a human`,
    };
  }

  const selector = opts.targetSelector ?? template.applicability;
  const spec = withSpecId({
    specVersion: 1,
    ticket: opts.ticket,
    criterion: {
      wcagSc: template.wcagSc,
      level: template.level,
      actRuleId: template.actRuleId,
    },
    substrate: opts.substrate,
    target: {
      ...(opts.componentPath ? { componentPath: opts.componentPath } : {}),
      selector,
    },
    assertions: template.build(selector),
    scope: opts.scope ?? DEFAULT_SCOPE,
  });

  // Validate our own output before handing it downstream: a template bug should
  // surface here, not as a confusing gate failure three layers away.
  return validateOwnOutput(spec, opts.actRuleId, opts.repoRoot);
}

/**
 * Turn a template bug into a compile refusal.
 *
 * Shared by both families deliberately. The `pattern:` templates emit shapes the
 * `act:` ones never do — `mustExist`, `dom` expectations, behaviour params — and
 * a new shape that fails the schema must escalate here rather than reaching a
 * gate, which would report it as a property of the page.
 */
function validateOwnOutput(
  spec: AssertionSpec,
  label: string,
  repoRoot?: string,
): CompileResult {
  // A behaviour assertion whose params the gate does not read is a template bug
  // that used to ship as a working spec. `escape-closes` reads `target`; this
  // file emitted `dialog`; the gate dropped it in silence and evaluated the
  // spec's target selector instead — reporting that Escape had dismissed a
  // dialog that was still open. The schema cannot catch it (`params` is a
  // free-form record) and G6 now abstains on it, which would turn every such
  // template into a permanent INCONCLUSIVE. Refusing here is what keeps the two
  // sides of the contract from drifting again.
  for (const assertion of spec.assertions) {
    if (assertion.kind !== 'behavior') continue;
    const bad = checkBehaviorParams(assertion.scenario, assertion.params);
    if (!bad) continue;
    return {
      ok: false,
      refusal: {
        kind: 'invalid-spec',
        issues: [{ path: `assertions[${assertion.id}].params`, message: bad }],
      },
      reason:
        `template for ${label} emitted a behaviour assertion the gate cannot run — ` +
        `${assertion.scenario}: ${bad}`,
    };
  }

  try {
    return { ok: true, spec: parseSpec(spec, repoRoot ? { repoRoot } : undefined) };
  } catch (err) {
    const issues =
      err && typeof err === 'object' && 'issues' in err
        ? ((err as { issues: readonly { path: string; message: string }[] }).issues ?? [])
        : [];
    return {
      ok: false,
      refusal: { kind: 'invalid-spec', issues },
      reason: `template for ${label} produced an invalid spec: ${String(
        err instanceof Error ? err.message : err,
      )}`,
    };
  }
}

export const ACT_KEY_PREFIX = 'act:';
export const PATTERN_KEY_PREFIX = 'pattern:';

export interface CompileKeyOptions {
  /** `act:<actRuleId>` or `pattern:<name>`. One namespace, two families. */
  readonly key: string;
  /**
   * Params the key declares. Required for `pattern:` keys — every one of them.
   * `act:` keys declare none; their only variable is `targetSelector`.
   */
  readonly params?: PatternParams;
  readonly ticket: AssertionSpec['ticket'];
  readonly substrate: Substrate;
  /**
   * Element(s) under test. Defaults to the rule's applicability selector for
   * `act:` keys, and to the value of the pattern's `targetParam` for `pattern:`
   * keys — never to `body`, and never wider than what the assertions look at.
   */
  readonly targetSelector?: string;
  readonly componentPath?: string;
  readonly scope?: AssertionSpec['scope'];
  /** See `CompileOptions.repoRoot`. */
  readonly repoRoot?: string;
}

/**
 * Compile a **key** — what inference emits (PHASE3 §1) — into a frozen,
 * validated `AssertionSpec`.
 *
 * `act:` keys route to `compileFromRule` unchanged, so the 23 rule templates
 * keep their exact output: `specId` is a content hash, and calibration numbers
 * are indexed by it.
 *
 * Refusing is a first-class outcome here too, and there are four distinct ways
 * to refuse because a triager needs to know which one happened: an unrecognised
 * namespace, a pattern with no template, a param that was not supplied, and a
 * param the key does not declare. The last two exist because the gates' own
 * fallbacks are silent — a behaviour scenario whose param is missing falls back
 * to the spec's target selector, so an under-specified key compiles to a
 * whole-page scan that verifies something other than the ticket.
 */
export function compileFromKey(opts: CompileKeyOptions): CompileResult {
  const { key } = opts;

  if (key.startsWith(ACT_KEY_PREFIX)) {
    const supplied = Object.keys(opts.params ?? {});
    if (supplied.length > 0) {
      // Not a silent drop. An `act:` template is parameterised by exactly one
      // thing, the target selector, and it has its own option. A caller passing
      // `{ selector: '…' }` here believes it is scoping the spec and is not.
      const param = supplied[0] as string;
      return {
        ok: false,
        refusal: { kind: 'unknown-param', key, param },
        reason:
          `key ${key} declares no params, but ${supplied.map((p) => `'${p}'`).join(', ')} ` +
          `${supplied.length === 1 ? 'was' : 'were'} supplied — an ACT rule template is ` +
          `scoped by targetSelector, and accepting these would silently drop them`,
      };
    }
    return compileFromRule({
      actRuleId: key.slice(ACT_KEY_PREFIX.length),
      ticket: opts.ticket,
      substrate: opts.substrate,
      ...(opts.targetSelector ? { targetSelector: opts.targetSelector } : {}),
      ...(opts.componentPath ? { componentPath: opts.componentPath } : {}),
      ...(opts.scope ? { scope: opts.scope } : {}),
      ...(opts.repoRoot ? { repoRoot: opts.repoRoot } : {}),
    });
  }

  if (!key.startsWith(PATTERN_KEY_PREFIX)) {
    return {
      ok: false,
      refusal: { kind: 'unknown-key', key },
      reason:
        `'${key}' is not a compile key — expected '${ACT_KEY_PREFIX}<actRuleId>' or ` +
        `'${PATTERN_KEY_PREFIX}<name>', where <name> is one of: ` +
        `${listPatterns().map((p) => p.name).join(', ')}`,
    };
  }

  const name = key.slice(PATTERN_KEY_PREFIX.length);
  const template = getPattern(name);
  if (!template) {
    return {
      ok: false,
      refusal: { kind: 'no-pattern', pattern: name },
      reason:
        `no assertion template for pattern '${name}' — the gates cannot decide it, so ` +
        `this ticket must go to a human. Known patterns: ` +
        `${listPatterns().map((p) => p.name).join(', ')}`,
    };
  }

  const params = opts.params ?? {};
  const declared = new Set(template.params.map((p) => p.name));
  for (const supplied of Object.keys(params)) {
    if (declared.has(supplied)) continue;
    return {
      ok: false,
      refusal: { kind: 'unknown-param', key, param: supplied },
      reason:
        `key ${key} does not declare a '${supplied}' param, and dropping it would leave the ` +
        `spec asserting something other than what was asked. Declared: ` +
        `${template.params.map((p) => p.name).join(', ')}`,
    };
  }
  for (const param of template.params) {
    const bad = checkParamValue(param, params[param.name]);
    if (!bad) continue;
    return {
      ok: false,
      refusal: { kind: 'missing-param', pattern: name, param: param.name },
      reason:
        `key ${key} requires param '${param.name}' (${param.description}) — it ${bad}. ` +
        `Gate 0 will not default it: the gates fall back to the spec's target selector ` +
        `when a param is absent, so the spec would compile and verify the wrong scope`,
    };
  }

  const selector = opts.targetSelector ?? String(params[template.targetParam]);
  const spec = withSpecId({
    specVersion: 1,
    ticket: opts.ticket,
    criterion: {
      wcagSc: template.wcagSc,
      level: template.level,
    },
    substrate: opts.substrate,
    target: {
      ...(opts.componentPath ? { componentPath: opts.componentPath } : {}),
      selector,
    },
    assertions: template.build(params),
    scope: opts.scope ?? DEFAULT_SCOPE,
  });

  return validateOwnOutput(spec, key, opts.repoRoot);
}

/** Every key the compiler accepts, with the params each requires. */
export function listKeys(): readonly {
  key: string;
  description: string;
  wcagSc: string;
  params: readonly string[];
}[] {
  return [
    ...listTemplates().map((t) => ({
      key: `${ACT_KEY_PREFIX}${t.actRuleId}`,
      description: t.ruleName,
      wcagSc: t.wcagSc,
      params: [] as readonly string[],
    })),
    ...listPatterns().map((p) => ({
      key: `${PATTERN_KEY_PREFIX}${p.name}`,
      description: p.description,
      wcagSc: p.wcagSc,
      params: p.params.map((x) => x.name),
    })),
  ];
}

/** True when the fix loop may iterate on this key (ARCHITECTURE §1). */
export function isLoopEligibleKey(key: string): boolean {
  if (key.startsWith(ACT_KEY_PREFIX)) return isLoopEligibleRule(key.slice(ACT_KEY_PREFIX.length));
  if (key.startsWith(PATTERN_KEY_PREFIX)) {
    return getPattern(key.slice(PATTERN_KEY_PREFIX.length))?.scope === 'component';
  }
  return false;
}

/** True when the fix loop may iterate on this rule (ARCHITECTURE §1). */
export function isLoopEligibleRule(actRuleId: string): boolean {
  return getTemplate(actRuleId)?.scope === 'component';
}

export type { RuleTemplate };
