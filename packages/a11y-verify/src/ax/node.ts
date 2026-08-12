import type { AxExpectation } from '@wcag-bot/assertion-spec';
import type { AssertionStatus } from '../types.js';

/**
 * A normalised accessible node, produced by either evidence source.
 *
 * `capabilities` records what the *source* could observe, which is not the same
 * as what the node has. Playwright's ARIA snapshot carries no accessible
 * description and no range values at all — verified against its own
 * `ariaSnapshot.ts`. Evaluating a description expectation against a snapshot-
 * sourced node would report "absent" for something that is merely unobservable,
 * i.e. a confident wrong answer.
 */
export interface AccessibleNode {
  readonly role: string;
  readonly name: string;
  readonly description?: string | undefined;
  readonly value?: string | number | undefined;
  readonly states: Readonly<Record<string, unknown>>;
  readonly source: 'aria-snapshot' | 'cdp-ax-tree';
  readonly capabilities: ReadonlySet<AxProperty>;
}

export type AxProperty = 'role' | 'name' | 'description' | 'value' | 'state';

/** What Playwright's ARIA snapshot can express. Deliberately narrow. */
export const ARIA_SNAPSHOT_CAPABILITIES: ReadonlySet<AxProperty> = new Set([
  'role',
  'name',
  'state',
]);

/**
 * The ONLY states Playwright's ARIA snapshot renders — measured against
 * Chromium 151, not inferred from docs.
 *
 * Everything else an expectation might name — `posinset`, `setsize`, `required`,
 * `readonly`, `current`, `haspopup`, `orientation`, `live`, `modal`, … — is
 * absent from the snapshot entirely. Comparing against an absent key would
 * report "expected true, got ''" on correct markup: a confident wrong FAIL, and
 * `state: {haspopup: ''}` would pass vacuously against a node with no haspopup.
 */
export const ARIA_SNAPSHOT_STATES: ReadonlySet<string> = new Set([
  'checked',
  'disabled',
  'expanded',
  'level',
  'pressed',
  'selected',
  'invalid',
]);

/** What CDP's accessibility domain can express. */
export const CDP_CAPABILITIES: ReadonlySet<AxProperty> = new Set([
  'role',
  'name',
  'description',
  'value',
  'state',
]);

export interface EvaluationResult {
  readonly status: AssertionStatus;
  readonly expected: unknown;
  readonly actual: unknown;
  readonly reason?: string;
}

/**
 * Compare an expectation against an observed node.
 *
 * Returns `inconclusive` — never `pass` and never `fail` — when the expectation
 * asks about a property the evidence source cannot observe. That distinction is
 * the whole reason `capabilities` exists.
 */
export function evaluateExpectation(
  expect: AxExpectation,
  node: AccessibleNode | undefined,
): EvaluationResult {
  if (!node) {
    // Every caller reaches here only after the DOM selector has already
    // matched, so "no element matched the selector" was a confident lie: the
    // element is there, it is simply absent from the *accessibility tree*
    // (a roleless `div` computes to `generic`, which Playwright's snapshot
    // omits entirely). The old message sent a fixer looking for a missing
    // element instead of an unexposed one.
    //
    // Which verdict is right depends on what was asked. An expectation naming
    // a positive property — role, name, state, description, value — cannot be
    // satisfied by an element the tree does not contain, so that is a real
    // FAIL. But an expectation that the element exposes *no* accessible name
    // is arguably satisfied by its absence, and this gate cannot tell the
    // difference between "correctly not exposed" and "wrongly not exposed".
    // It abstains there rather than picking one. G8 (`kind: 'dom'`) decides
    // that class on the markup, where the answer is unambiguous.
    const assertsAbsenceOnly =
      expect.name === '' &&
      expect.role === undefined &&
      expect.namePattern === undefined &&
      expect.state === undefined &&
      expect.description === undefined &&
      expect.value === undefined;

    const reason =
      'the element matched in the DOM but is not present in the accessibility tree ' +
      '(a roleless container computes to `generic`, which is not exposed)';

    return assertsAbsenceOnly
      ? { status: 'inconclusive', expected: expect, actual: undefined, reason }
      : { status: 'fail', expected: expect, actual: undefined, reason };
  }

  // An expectation this gate cannot interpret asserts nothing, and "nothing to
  // check" reached the end of this function as zero mismatches — a PASS.
  //
  // `parseSpec` does reject it ("expectation must assert at least one
  // property"), but `verify()` never calls `parseSpec` — only Gate 0 does. So
  // every caller that builds a spec by hand (the eval harness, tests, any future
  // MCP entry point) bypassed the guard entirely. Found by asserting
  // `expect: { checked: true }`, a plausible-looking misspelling of
  // `state: { checked: true }`, which passed against an UNCHECKED element.
  //
  // `state: {}` is the same hole with a recognised key, so count entries rather
  // than trusting key presence.
  const asserted = requiredProperties(expect).filter(
    (p) => p !== 'state' || Object.keys(expect.state ?? {}).length > 0,
  );
  if (asserted.length === 0) {
    return {
      status: 'inconclusive',
      expected: expect,
      actual: summarise(node),
      reason:
        `expectation asserts nothing this gate can check (keys: ` +
        `${Object.keys(expect).join(', ') || 'none'}) — an ax-node expectation must ` +
        `set at least one of role, name, namePattern, description, value or a ` +
        `non-empty state`,
    };
  }

  const unobservable = asserted.filter((p) => !node.capabilities.has(p));
  if (unobservable.length > 0) {
    return {
      status: 'inconclusive',
      expected: expect,
      actual: summarise(node),
      reason:
        `${node.source} cannot observe: ${unobservable.join(', ')} — ` +
        `re-run this assertion against CDP`,
    };
  }

  const mismatches: string[] = [];

  if (expect.role !== undefined && node.role !== expect.role) {
    mismatches.push(`role: expected ${JSON.stringify(expect.role)}, got ${JSON.stringify(node.role)}`);
  }
  if (expect.name !== undefined && node.name !== expect.name) {
    mismatches.push(`name: expected ${JSON.stringify(expect.name)}, got ${JSON.stringify(node.name)}`);
  }
  if (expect.namePattern !== undefined) {
    let re: RegExp;
    try {
      re = new RegExp(expect.namePattern);
    } catch {
      return {
        status: 'inconclusive',
        expected: expect,
        actual: summarise(node),
        reason: `namePattern is not a valid regular expression: ${expect.namePattern}`,
      };
    }
    if (!re.test(node.name)) {
      mismatches.push(`name: expected to match /${expect.namePattern}/, got ${JSON.stringify(node.name)}`);
    }
  }
  if (expect.description !== undefined && node.description !== expect.description) {
    mismatches.push(
      `description: expected ${JSON.stringify(expect.description)}, got ${JSON.stringify(node.description ?? '')}`,
    );
  }
  if (expect.value !== undefined && String(node.value ?? '') !== String(expect.value)) {
    mismatches.push(`value: expected ${JSON.stringify(expect.value)}, got ${JSON.stringify(node.value ?? '')}`);
  }
  if (expect.state) {
    for (const [key, want] of Object.entries(expect.state)) {
      if (node.source === 'aria-snapshot') {
        // The snapshot renders only seven states at all.
        if (!ARIA_SNAPSHOT_STATES.has(key)) {
          return {
            status: 'inconclusive',
            expected: expect,
            actual: summarise(node),
            reason:
              `aria-snapshot does not render state "${key}" at all — ` +
              `it must be decided against CDP`,
          };
        }
        // …and it renders those seven only when true, so it cannot distinguish
        // aria-expanded="false" from no aria-expanded. Those differ to a screen
        // reader — "collapsed" versus silence — so absence is not evidence of false.
        if (want === false || want === 'false') {
          return {
            status: 'inconclusive',
            expected: expect,
            actual: summarise(node),
            reason:
              `aria-snapshot renders state "${key}" only when true, so a false ` +
              `expectation cannot be distinguished from an absent state — ` +
              `it must be decided against CDP`,
          };
        }
      }
      const got = node.states[key];
      if (String(got ?? '') !== String(want)) {
        mismatches.push(`state.${key}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got ?? '')}`);
      }
    }
  }

  return mismatches.length === 0
    ? { status: 'pass', expected: expect, actual: summarise(node) }
    : {
        status: 'fail',
        expected: expect,
        actual: summarise(node),
        reason: mismatches.join('; '),
      };
}

function requiredProperties(expect: AxExpectation): AxProperty[] {
  const props: AxProperty[] = [];
  if (expect.role !== undefined) props.push('role');
  if (expect.name !== undefined || expect.namePattern !== undefined) props.push('name');
  if (expect.description !== undefined) props.push('description');
  if (expect.value !== undefined) props.push('value');
  if (expect.state !== undefined) props.push('state');
  return props;
}

function summarise(node: AccessibleNode): Record<string, unknown> {
  const out: Record<string, unknown> = { role: node.role, name: node.name };
  if (node.description !== undefined) out['description'] = node.description;
  if (node.value !== undefined) out['value'] = node.value;
  if (Object.keys(node.states).length > 0) out['states'] = node.states;
  return out;
}

/**
 * Parse one node out of Playwright's ARIA snapshot YAML.
 *
 * Format: `- role "name" [attr=value] [flag]`. Name and attributes are optional.
 * Only the first node line is read — the caller scopes the locator to the node
 * it cares about.
 */
export function parseAriaSnapshotNode(yaml: string): AccessibleNode | undefined {
  for (const rawLine of yaml.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('-')) continue;

    const body = line.slice(1).trim();
    // `- text: hello` is content, not an element node.
    if (body.startsWith('text:')) continue;

    const match = /^([a-zA-Z]+)(?:\s+"((?:[^"\\]|\\.)*)")?(.*)$/.exec(body);
    if (!match) continue;

    const [, role, quotedName, rest = ''] = match;
    if (!role) continue;

    const states: Record<string, unknown> = {};
    for (const attr of rest.matchAll(/\[([a-zA-Z-]+)(?:=([^\]]*))?\]/g)) {
      const key = attr[1];
      if (!key) continue;
      states[key] = attr[2] === undefined ? true : coerce(attr[2]);
    }

    return {
      role,
      name: quotedName === undefined ? '' : quotedName.replace(/\\(.)/g, '$1'),
      states,
      source: 'aria-snapshot',
      capabilities: ARIA_SNAPSHOT_CAPABILITIES,
    };
  }
  return undefined;
}

function coerce(raw: string): unknown {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  const n = Number(raw);
  return raw !== '' && !Number.isNaN(n) ? n : raw;
}
