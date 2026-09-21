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

/** Preserve source capabilities as JSON data when a node crosses an evidence boundary. */
export function accessibleNodeEvidence(node: AccessibleNode | null | undefined) {
  if (node == null) return null;
  return {
    role: node.role,
    name: node.name,
    states: node.states,
    source: node.source,
    capabilities: [...node.capabilities].sort(),
    ...(node.description === undefined ? {} : { description: node.description }),
    ...(node.value === undefined ? {} : { value: node.value }),
  };
}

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
 * A value no real state/value can ever normalise to, so "the property is
 * absent" can never collide with a real observed or expected value.
 */
const ABSENT = Symbol('absent');

/**
 * Stringify for comparison the way `state`/`value` matching always has —
 * except `undefined` no longer collapses to `''`.
 *
 * `String(got ?? '')` made an ABSENT state/value and an EMPTY-STRING
 * expectation compare equal, since both stringify to `''`: `state: { checked:
 * '' }` against a node whose `states` has no `checked` key at all passed
 * vacuously, and so did `value: ''` against a node with no value. The schema
 * (`AxExpectationSchema` in `@wcag-bot/assertion-spec`) now rejects both
 * shapes at the boundary — this is defence in depth for anything that reaches
 * `evaluateExpectation` directly, the way the eval harness, this package's own
 * tests, and any future MCP entry point already do (see
 * `round3-regressions.test.ts`, "evaluateExpectation abstains directly").
 */
function normaliseForCompare(v: unknown): string | typeof ABSENT {
  return v === undefined ? ABSENT : String(v);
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
      // Third instance of the same shape in this one function, and the last:
      // an early `return` that throws away mismatches already collected. A
      // malformed pattern means the NAME cannot be checked; it says nothing
      // about the role, and `{ role: 'tab', namePattern: '([' }` against a
      // `<button>` reported "I could not look" while holding a definite role
      // failure. `parseSpec` does not reject an uncompilable pattern — verified
      // by execution — so this is reachable from every hand-built spec.
      const cannotCheck = `namePattern is not a valid regular expression: ${expect.namePattern}`;
      return mismatches.length > 0
        ? {
            status: 'fail',
            expected: expect,
            actual: summarise(node),
            reason: `${mismatches.join('; ')} (additionally, ${cannotCheck})`,
          }
        : {
            status: 'inconclusive',
            expected: expect,
            actual: summarise(node),
            reason: cannotCheck,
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
  if (
    expect.value !== undefined &&
    normaliseForCompare(node.value) !== normaliseForCompare(expect.value)
  ) {
    mismatches.push(`value: expected ${JSON.stringify(expect.value)}, got ${JSON.stringify(node.value ?? '')}`);
  }
  if (expect.state) {
    for (const [key, want] of Object.entries(expect.state)) {
      if (node.source === 'aria-snapshot') {
        // The snapshot renders only seven states at all.
        //
        // Abstaining here is right, but the early `return` discarded every
        // mismatch already collected: an expectation naming both a wrong role
        // AND an unrenderable state key could never fail, however wrong the
        // role was. A definite failure outranks "I could not check one part of
        // this" — report the failure, and say what went unchecked.
        if (!ARIA_SNAPSHOT_STATES.has(key)) {
          if (mismatches.length > 0) {
            return {
              status: 'fail',
              expected: expect,
              actual: summarise(node),
              reason:
                `${mismatches.join('; ')} (additionally, state "${key}" could not be ` +
                `checked: the aria-snapshot does not render it)`,
            };
          }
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
        //
        // Collected mismatches survive this abstention, exactly as they survive
        // the unrenderable-key one above. Round 12 found the guard had been
        // added to one of these two branches and not the other — the same
        // function, six lines apart — so `{ role: 'tab', state: { expanded:
        // false } }` against a `<button aria-expanded="false">` reported
        // INCONCLUSIVE and threw away a definite, actionable role failure. That
        // is round 7's "fix a class, not an instance" reoccurring inside a
        // single `if`. A definite failure outranks "I could not check one part
        // of this"; suppressing it turns evidence into an escalation.
        if (want === false || want === 'false') {
          const cannotCheck =
            `aria-snapshot renders state "${key}" only when true, so a false ` +
            `expectation cannot be distinguished from an absent state — ` +
            `it must be decided against CDP`;
          if (mismatches.length > 0) {
            return {
              status: 'fail',
              expected: expect,
              actual: summarise(node),
              reason: `${mismatches.join('; ')} (additionally, ${cannotCheck})`,
            };
          }
          return {
            status: 'inconclusive',
            expected: expect,
            actual: summarise(node),
            reason: cannotCheck,
          };
        }
      }
      const got = node.states[key];
      if (normaliseForCompare(got) !== normaliseForCompare(want)) {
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

    const { key, hadKey } = splitNodeKey(body);
    if (!hadKey) continue;

    const match = /^([a-zA-Z]+)(?:\s+"((?:[^"\\]|\\.)*)")?(.*)$/.exec(key);
    if (!match) continue;

    const [, role, quotedName, rest = ''] = match;
    if (!role) continue;

    const states: Record<string, unknown> = {};
    // Scanned over the KEY only — never over the node's rendered text.
    //
    // Playwright writes `- role "name": text` when the accessible name differs
    // from the visible text. The old `(.*)$` capture ran to end of line, so the
    // state scan mined tokens out of that text: a `role="checkbox"
    // aria-checked="false"` element whose text happened to contain the string
    // "[checked]" satisfied `state: { checked: true }`. An element explicitly
    // NOT checked passed an assertion that it was.
    for (const attr of rest.matchAll(/\[([a-zA-Z-]+)(?:=([^\]]*))?\]/g)) {
      const attrKey = attr[1];
      if (!attrKey) continue;
      states[attrKey] = attr[2] === undefined ? true : coerce(attr[2]);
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

/**
 * Separate a snapshot line's node KEY from the text value that may follow it.
 *
 * Playwright emits `- role "name" [state]` and, when the node has text differing
 * from its accessible name, `- role "name": text`. It also YAML-quotes the
 * WHOLE key when the key itself would need quoting — its `yamlStringNeedsQuotes`
 * fires on `: ` (or a trailing colon), ` #`, and `{`/`}`/backtick — producing
 * `- 'button "Sort by: Name"': S`.
 *
 * That quoted form began with `'`, so a regex anchored on `^([a-zA-Z]+)` never
 * matched, the parser returned undefined, and `evaluateExpectation` reported
 * **FAIL — "not present in the accessibility tree"** for an element that was
 * plainly in it. Measured on ordinary product strings: "Sort by: Name",
 * "Row #3 actions", "Delete {item}", "Run `build`".
 *
 * This is `cae760`'s shape on the majority evidence route: the loop detects a
 * missing name, the fixer writes a correct label, the oracle rejects it, and
 * the fixer re-fixes correct code until the budget is gone. The message was
 * also byte-identical to the one emitted for a genuinely roleless `<div>`, so
 * the two were indistinguishable in triage.
 */
function splitNodeKey(body: string): { key: string; hadKey: boolean } {
  if (body.startsWith("'")) {
    // YAML single-quoted scalar: '' is an escaped literal quote.
    let i = 1;
    let out = '';
    while (i < body.length) {
      if (body[i] === "'") {
        if (body[i + 1] === "'") {
          out += "'";
          i += 2;
          continue;
        }
        return { key: out, hadKey: true };
      }
      out += body[i];
      i++;
    }
    return { key: out, hadKey: true }; // unterminated: take what we have
  }

  // Unquoted. A `: ` outside the accessible name's double quotes separates the
  // key from the text value; anything inside the quotes belongs to the name.
  let inQuotes = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' && body[i - 1] !== '\\') inQuotes = !inQuotes;
    if (inQuotes) continue;
    if (c === ':' && (body[i + 1] === ' ' || i === body.length - 1)) {
      return { key: body.slice(0, i), hadKey: true };
    }
  }
  return { key: body, hadKey: true };
}

function coerce(raw: string): unknown {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  const n = Number(raw);
  return raw !== '' && !Number.isNaN(n) ? n : raw;
}
