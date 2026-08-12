import {
  withSpecId,
  parseSpec,
  DEFAULT_DENIED_WRITE_PATHS,
  type AssertionSpec,
  type Substrate,
} from '@wcag-bot/assertion-spec';
import { getTemplate, type RuleTemplate } from './templates.js';

export * from './templates.js';

/**
 * Why Gate 0 refused. Every refusal is an escalation to a human, and the reason
 * must be specific enough to act on — "could not compile" tells a triager
 * nothing.
 */
export type CompileRefusal =
  | { kind: 'unknown-rule'; actRuleId: string }
  | { kind: 'no-template'; actRuleId: string; ruleName?: string }
  | { kind: 'invalid-spec'; issues: readonly { path: string; message: string }[] };

export type CompileResult =
  | { ok: true; spec: AssertionSpec }
  | { ok: false; refusal: CompileRefusal; reason: string };

export interface CompileOptions {
  readonly actRuleId: string;
  readonly ticket: AssertionSpec['ticket'];
  readonly substrate: Substrate;
  /**
   * Element(s) under test. Defaults to the rule's own applicability selector,
   * which is the right scope when the ticket does not name a narrower one.
   */
  readonly targetSelector?: string;
  readonly componentPath?: string;
  readonly scope?: AssertionSpec['scope'];
}

/**
 * Measured against 10 real closed tickets (COMPLETENESS.md §6): the previous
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
  try {
    return { ok: true, spec: parseSpec(spec) };
  } catch (err) {
    const issues =
      err && typeof err === 'object' && 'issues' in err
        ? ((err as { issues: readonly { path: string; message: string }[] }).issues ?? [])
        : [];
    return {
      ok: false,
      refusal: { kind: 'invalid-spec', issues },
      reason: `template for ${opts.actRuleId} produced an invalid spec: ${String(
        err instanceof Error ? err.message : err,
      )}`,
    };
  }
}

/** True when the fix loop may iterate on this rule (ARCHITECTURE §1). */
export function isLoopEligibleRule(actRuleId: string): boolean {
  return getTemplate(actRuleId)?.scope === 'component';
}

export type { RuleTemplate };
