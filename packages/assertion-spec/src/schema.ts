/**
 * The AssertionSpec IR — the central contract of the system.
 *
 * Gate 0 produces it, the fixer consumes it as a goal, `a11y-verify` consumes it
 * as a test definition, and the eval harness replays it. See docs/architecture.md §4.
 *
 * Runtime validation is not optional here: specs are produced by a model, so an
 * unvalidated spec is unvalidated model output driving a filesystem-mutating loop.
 */
import { z } from 'zod';
import { normalizeHarnessPath } from './harness-path.js';

/** 1 = MUST (gate-enforcing), 2 = SHOULD, 3 = MAY. */
export const PrioritySchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

/**
 * Does this announcement phrase contain a segment that is blank once trimmed?
 *
 * **This is the contract between the schema and G3, and it lives in one place
 * on purpose.** The two previously disagreed about "empty": `min(1)` accepted
 * `' '`, the gate normalised it to `''`, and an empty needle matches an empty
 * announcement segment — an assertion that cannot fail, measured as a PASS on
 * the announcement `"link, Ada, , Lovelace"`. Round 7 fixed the identical
 * disagreement for `target.selector`; two copies of "empty" is how it recurs.
 *
 * Segments, not the whole string, because segments are what G3 compares:
 * announcements are comma-delimited (`"role, name, state"`) and a phrase may
 * span several of them. A whole-string trim would still admit `'Ada, , Lovelace'`
 * — what `${first}, ${middle}, ${last}` renders with no middle name — whose
 * empty middle asserts nothing while the phrase looks specific.
 *
 * Emptiness is decided by `trim()` alone, matching the gate's normaliser
 * (`trim().toLowerCase().replace(/\s+/g, ' ')`), which lower-casing and
 * whitespace-collapsing cannot change.
 */
export function hasBlankPhraseSegment(phrase: string): boolean {
  return phrase.split(',').some((segment) => segment.trim() === '');
}

/**
 * Drives a component to the state under test. Mounting alone is not enough —
 * many accessibility bugs are stateful (dialog open, menu expanded, error shown).
 * Mirrors ARIA-AT's own `setupScript` column, which solves the same problem.
 */
export const SetupStepSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('click'), selector: z.string().min(1) }),
  z.object({ do: z.literal('focus'), selector: z.string().min(1) }),
  z.object({ do: z.literal('hover'), selector: z.string().min(1) }),
  // Ticket setup sometimes needs a valid earlier field so a later invalid
  // field becomes the expected first error. This remains a deterministic page
  // action, not arbitrary script evaluation.
  z.object({ do: z.literal('fill'), selector: z.string().min(1), value: z.string() }),
  z.object({ do: z.literal('press'), keys: z.string().min(1) }),
  z.object({ do: z.literal('setProp'), name: z.string().min(1), value: z.unknown() }),
  z.object({ do: z.literal('waitFor'), selector: z.string().min(1) }),
]);

/**
 * Where the thing under test renders.
 *
 * `component` is the only substrate the fix loop may use — it must be fast,
 * hermetic and addressable (docs/architecture.md §1). `page` runs at most once per
 * run as pre-PR confirmation and never inside the loop.
 */
/**
 * Repo-relative POSIX path to a file-backed harness fixture.
 *
 * Included in `specId` identity; `harnessUrl` is runtime-only when this is set,
 * so parallel worktrees do not rewrite ids for the same logical fixture.
 */
const HarnessPathSchema = z.string().superRefine((raw, ctx) => {
  try {
    normalizeHarnessPath(raw);
  } catch (err) {
    const message =
      err && typeof err === 'object' && 'issues' in err
        ? ((err as { issues: readonly { message: string }[] }).issues[0]?.message ?? String(err))
        : String(err);
    ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  }
});

const ComponentSubstrateSchema = z
  .object({
    kind: z.literal('component'),
    harnessUrl: z.string().url().optional(),
    harnessPath: HarnessPathSchema.optional(),
    component: z.string().min(1),
    fixture: z.string().min(1),
    setup: z.array(SetupStepSchema).optional(),
  })
  .superRefine((substrate, ctx) => {
    if (substrate.harnessPath && substrate.harnessUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'component substrate must carry harnessPath or harnessUrl, not both',
        path: ['harnessPath'],
      });
    }
    if (!substrate.harnessPath && !substrate.harnessUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'component substrate requires harnessUrl or harnessPath',
        path: ['harnessUrl'],
      });
    }
  });

export const SubstrateSchema = z.discriminatedUnion('kind', [
  ComponentSubstrateSchema,
  z.object({
    kind: z.literal('page'),
    url: z.string().url(),
    setup: z.array(SetupStepSchema).optional(),
  }),
]);

export const BehaviorScenarioSchema = z.enum([
  'tab-order-matches-dom',
  'focus-visible-at-every-stop',
  'focus-returns-to-invoker',
  'escape-closes',
  'focus-trapped-in-dialog',
  'expanded-state-flips',
  'single-tabbable-in-composite',
  'no-keyboard-trap',

  // Added in Phase 2. Each of these was measured in docs/completeness.md as a
  // property a real closed ticket's fix established and the IR could not state
  // — so the ticket compiled to nothing and the loop never started.
  //
  // `single-tabbable-in-composite` is not a substitute for the first two: it
  // counts tab stops, so a composite with one tab stop and completely dead
  // arrow keys satisfies it. That is exactly the defect DMSMVR-5055 reported.
  /** ArrowDown/ArrowUp move focus between items in a composite. DMSMVR-5055, -5110. */
  'arrow-keys-traverse-composite',
  /**
   * Arrow key at the composite's last/first item does not move focus out of it.
   * The defect is over-reach, not absence — every "does the arrow move focus"
   * assertion passes on the broken version. DMSMVR-5192.
   */
  'arrow-key-stays-within-composite',
  /** Activating the trigger moves focus INTO the region it opens. DMSMVR-4195. */
  'focus-moves-into-region-on-open',
  /** Activating an in-page link moves focus to its target. DMSMVR-4196. */
  'activation-moves-focus-to-target',
  /** Navigation opens a collapsible section and reaches its declared destination. */
  'section-navigation-to-collapsible-section',
  /** Navigation reaches a non-collapsible section and its first eligible field. */
  'section-navigation-to-static-section',
  /** Escape cancels a dialog without losing caller-visible state. */
  'escape-cancels-dialog-preserving-state',
  /** Pointer activation reaches the target rather than being eaten by a blur handler. DMSMVR-5071. */
  'pointer-activation-reaches-target',
  /**
   * After a failed native form submit, focus lands on the explicit first invalid
   * field. MOS-1910. This observes browser focus and `aria-invalid`; it does
   * not claim error text or assistive-technology speech.
   */
  'failed-submit-focuses-first-error',
  /**
   * Keyboard focus on each action in a group exposes a non-empty accessible description
   * (tooltip / aria-describedby that resolves). DMSMVR-5139. CDP-only: AriaNode has no description.
   */
  'focus-exposes-description',
  /** At depth two, Escape returns a navigation flyout to its parent panel. MOS-1940. */
  'escape-navigates-parent',
]);

/**
 * Expected accessible state on a node. Absent keys are not asserted.
 *
 * `.strict()`, deliberately. A non-strict `z.object` STRIPS unknown keys, so
 * `{ role: 'button', checked: true }` validated as `{ role: 'button' }` and the
 * `checked` assertion vanished — the gate then passed the expectation against
 * an element that was not checked. `{ checked: true }` alone was correctly
 * rejected, so the hole opened only when a bad key travelled with a good one,
 * which is exactly how the misspelling occurs in practice (`checked` for
 * `state: { checked }`). Rejecting the key beats silently discarding it.
 */
export const AxExpectationSchema = z
  .object({
    role: z.string().min(1).optional(),
    name: z.string().optional(),
    /** Serialised RegExp source, for names that vary (dates, counts). */
    namePattern: z
      .string()
      .optional()
      .refine((p) => p === undefined || !safeMatchesEmpty(p), {
        message:
          'namePattern matches the empty string, so it asserts nothing and passes ' +
          'on an element with no accessible name — use ".+" to require a non-empty name',
      })
      // The mirror hole. `(?!)` and `(?<!)` are valid regexes that match NO
      // string whatsoever, so the assertion can never pass however correct the
      // fix is — the loop spends its entire budget on an unreachable goal and
      // reports FAIL forever.
      .refine((p) => p === undefined || !safeMatchesNothing(p), {
        message:
          'namePattern cannot match any string, so the assertion can never pass — ' +
          'the fix loop would exhaust its budget against an unreachable goal',
      }),
    /**
     * `state: { haspopup: '' }` (or any key) would stringify to `''`, exactly
     * like a state the node never carries at all — `ax/node.ts` compares with
     * `String(got ?? '') !== String(want)`, so an absent state and an
     * empty-string expectation are indistinguishable there and the assertion
     * would pass vacuously against a node with no such state whatsoever.
     * Measured 2026-09-09 for a key already inside `ARIA_SNAPSHOT_STATES`
     * (`checked`), where an earlier fix covering only keys outside that set
     * left the hole open. Same shape as `namePattern` matching `''` above —
     * rejected here, at the boundary, rather than trusted to the comparer.
     */
    state: z.record(z.string(), z.unknown()).optional().refine(
      (s) => s === undefined || !Object.values(s).some((v) => v === ''),
      {
        message:
          'a state value is the empty string, which stringifies the same as an absent ' +
          "state and would pass vacuously against a node that never carries that state — " +
          'use the real value (e.g. "true"/"false") or drop the key',
      },
    ),
    /** Accessible description. Requires CDP — the ARIA snapshot omits it. */
    description: z.string().optional(),
    /**
     * Range value. Requires CDP — the ARIA snapshot has no value fields.
     *
     * `''` is rejected for the same reason an empty `state` value is: the
     * comparer stringifies an absent `node.value` to `''` too, so `value: ''`
     * would pass vacuously against a node with no value at all.
     */
    value: z
      .union([z.string(), z.number()])
      .optional()
      .refine((v) => v === undefined || v !== '', {
        message:
          'value is the empty string, which stringifies the same as an absent value and ' +
          'would pass vacuously against a node with no value at all — assert the real value ' +
          'or drop this expectation',
      }),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'expectation must assert at least one property',
  });

export const AssertionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ax-node'),
    id: z.string().min(1),
    selector: z.string().min(1),
    expect: AxExpectationSchema,
    /**
     * Treat "no element matched" as a FAIL rather than `inapplicable`.
     *
     * Verification defaults to abstaining on a missing element — "I could not
     * look" is never a pass. But that makes a whole ticket class unreproducible:
     * when the defect *is* an absence (no skip link, no landmark, no heading),
     * the baseline returns INCONCLUSIVE and the loop refuses a ticket it could
     * have fixed. Measured on DMSMVR-4196.
     *
     * Only the spec author may opt in, and only when absence is the defect.
     */
    mustExist: z.boolean().optional(),
  }),

  /**
   * A property of the DOM rather than of the accessibility tree.
   *
   * Needed because some accessibility defects are about markup that *keeps a
   * node out of* the tree. DMSMVR-4209 is the case: `aria-label` on a generic
   * wrapper makes a screen reader announce "record-title" instead of the
   * content. The correct property is that the wrapper exposes no accessible
   * name — but an element with no name and no role is not a node in the
   * accessibility tree at all, so an ax-node assertion cannot evaluate it in
   * either direction. `expect: { name: '' }` is schema-valid and unsatisfiable.
   */
  z.object({
    kind: z.literal('dom'),
    id: z.string().min(1),
    selector: z.string().min(1),
    expect: z
      .object({
        /** Attributes that must NOT be present on any matching element. */
        attributeAbsent: z.array(z.string().min(1)).min(1).optional(),
        /** Attributes that must be present, optionally with an exact value. */
        attributePresent: z.record(z.string(), z.union([z.string(), z.null()])).optional(),
        /** How many elements must match. Absence is a FAIL, never inapplicable. */
        count: z.number().int().nonnegative().optional(),
      })
      // `.strict()`, for the same reason `AxExpectationSchema` has it — and it
      // was missed here, in a gate written afterwards, exactly as the
      // `attributePresent: {}` hole was. A non-strict `z.object` STRIPS unknown
      // keys, so `{ attributeAbsent: ['aria-label'], attributePresnt: {…} }`
      // validated as `{ attributeAbsent: […] }`: half the expectation vanished
      // and the survivor decided the verdict. The `.refine` below cannot see it
      // — it only fires when EVERY key is unrecognised, which is not how a
      // misspelling occurs in practice.
      .strict()
      .refine((v) => Object.keys(v).length > 0, {
        message: 'expectation must assert at least one property',
      }),
  }),
  z.object({
    kind: z.literal('aria-at'),
    id: z.string().min(1),
    pattern: z.string().min(1),
    assertionId: z.string().min(1),
    priority: PrioritySchema,
  }),
  z.object({
    kind: z.literal('announcement'),
    id: z.string().min(1),
    steps: z.array(SetupStepSchema),
    /**
     * Phrases a screen reader must announce, in order.
     *
     * Segment-non-blank, not just non-empty. `z.string().min(1)` accepted `' '`,
     * G3 normalises before matching, and an empty needle matches an empty
     * announcement segment — **an assertion that cannot fail**. That is the same
     * validator-vs-consumer disagreement round 7 fixed for `target.selector`.
     *
     * The rule is stated in the vocabulary the consumer actually uses: G3
     * matches whole comma-delimited SEGMENTS, so a whole-string trim would still
     * admit `'Ada, , Lovelace'` — the shape `${first}, ${middle}, ${last}`
     * produces with no middle name, and the shape that made the measured
     * false-PASS. The predicate is shared with the gate rather than restated,
     * because two copies of "empty" are exactly how the two drifted apart.
     */
    expectPhrases: z.array(z.string().refine((v) => !hasBlankPhraseSegment(v), {
      message:
        'announcement phrase segments must not be empty or whitespace-only — an empty ' +
        'segment matches an empty announcement segment, so the phrase cannot fail',
    })).min(1),
  }),
  z.object({
    kind: z.literal('behavior'),
    id: z.string().min(1),
    scenario: BehaviorScenarioSchema,
    params: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    kind: z.literal('rule'),
    id: z.string().min(1),
    engine: z.enum(['axe', 'equal-access']),
    ruleId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('contrast'),
    id: z.string().min(1),
    selector: z.string().min(1),
    minRatio: z.number().positive(),
  }),
]);

/**
 * Hard limits, enforced by the runner rather than requested of the model.
 * `allowedWritePaths` is compiled into mount permissions, which is how "the
 * agent may not edit the test that defines its own success" becomes structural.
 */
/**
 * Does this glob constrain anything at all?
 *
 * A pattern built only from wildcards and separators admits every path however
 * it is written. `{a,**}` counts too: one branch is a catch-all, so the union
 * is.
 */
function isCatchAll(pattern: string): boolean {
  const p = pattern.trim();
  if (p === '') return true;
  // Any brace alternative that is itself a catch-all makes the whole union one.
  const braces = /\{([^{}]*)\}/g;
  for (let m = braces.exec(p); m; m = braces.exec(p)) {
    if ((m[1] ?? '').split(',').some((alt) => isCatchAll(alt))) return true;
  }
  const stripped = p
    .replace(/\{[^{}]*\}/g, '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/[./\\]/g, '')
    .trim();
  return stripped === '';
}

/** A pattern that matches "" is a no-op assertion dressed up as a check. */
function safeMatchesEmpty(pattern: string): boolean {
  try {
    return new RegExp(pattern).test('');
  } catch {
    return false; // invalid regex is caught at evaluation time
  }
}

/** A pattern no string can satisfy is an assertion that can never pass. */
function safeMatchesNothing(pattern: string): boolean {
  try {
    const re = new RegExp(pattern);
    const probes = ['', 'a', 'Button', 'Add Note', '0', ' ', 'x'.repeat(40), 'a,b', '<>'];
    return !probes.some((probe) => re.test(probe));
  } catch {
    return false; // an invalid regex is caught at evaluation time
  }
}

/**
 * Applied whenever a scope omits `deniedWritePaths`.
 *
 * Kept as a constant rather than a schema default so that validation never
 * rewrites the object the `specId` hash was taken over.
 */
export const DEFAULT_DENIED_WRITE_PATHS: readonly string[] = [
  '**/node_modules/**',
  'packages/*/src/**',
  'packages/*/test/**',
  'eval/**',
  '**/.github/**',
  '**/*.lock',
  '**/pnpm-lock.yaml',
  '**/package-lock.json',
];

export const ScopeSchema = z.object({
  allowedWritePaths: z
    .array(z.string().min(1))
    .min(1)
    // `**` re-admits every path the allowlist exists to exclude, including the
    // spec files and gate code the agent must not be able to reach.
    //
    // This was a denylist of six literal spellings, which is the wrong shape
    // for the job: `**/**`, `**/*/**`, `./**` and `{**,src}` all sailed through
    // and all match every path under a real matcher. Decide by what a pattern
    // MEANS, not by how it is spelled — strip the constructs that match nothing
    // in particular (`**`, `*`, `.`, separators, and a brace alternative that
    // contains `**`) and reject anything with no literal segment left to
    // constrain it.
    .refine((paths) => !paths.some(isCatchAll), {
      message: 'allowedWritePaths must not include a catch-all glob — it voids the write boundary',
    }),
  // Paths the agent may never write, whatever `allowedWritePaths` admits.
  //
  // An allowlist of globs cannot express "anywhere under src EXCEPT my own
  // source", and the widened default (chosen so it would match a real app's
  // `containers/react/src/...`) admits this repo's own `packages/*/src` — the
  // compiler, the oracle and this schema — plus every vendored
  // `node_modules/*/src` tree, of which there are three here including zod,
  // the library that implements `parseSpec`.
  //
  // The stated purpose of the boundary is that "the agent may not edit the
  // test that defines its own success" is STRUCTURAL. A deny list is the only
  // shape that delivers that alongside a broad allow.
  //
  // NOTE: no runner enforces any scope field today — grep finds no consumer
  // outside the schema and its tests. Every scope guarantee here is
  // declarative until the runner exists.
  // Deliberately `.optional()`, NOT `.default()`. A zod default REWRITES the
  // object during validation, and `specId` is a content hash taken before that
  // — so adding a default silently broke the tamper-evidence round-trip. (This
  // was flagged as latent in review: `verify()` discards `parseSpec`'s return
  // value and runs the gates against the unvalidated original, which is
  // harmless only while the schema has no default or transform.)
  //
  // Absent means `DEFAULT_DENIED_WRITE_PATHS`, which consumers apply.
  deniedWritePaths: z.array(z.string().min(1)).optional(),
  maxFilesChanged: z.number().int().positive(),
  maxLinesChanged: z.number().int().positive(),
});

export const CriterionSchema = z.object({
  /** WCAG success criterion, e.g. "4.1.2". */
  wcagSc: z.string().regex(/^\d+\.\d+\.\d+$/, 'expected a WCAG SC like "4.1.2"'),
  level: z.enum(['A', 'AA']),
  /** ACT rule id, e.g. "97a4e1". Unlocks ACT-calibrated rule checks. */
  actRuleId: z.string().min(1).optional(),
  /** APG pattern name. Unlocks Gate 4's ARIA-AT priority-1 assertion set. */
  apgPattern: z.string().min(1).optional(),
});

export const TicketSchema = z.object({
  key: z.string().min(1),
  url: z.string().url(),
  title: z.string().min(1),
  body: z.string(),
});

export const AssertionSpecSchema = z
  .object({
    specVersion: z.literal(1),
    /** Content hash. Frozen at Gate 0, immutable for the run's lifetime. */
    specId: z.string().min(1),
    ticket: TicketSchema,
    criterion: CriterionSchema,
    substrate: SubstrateSchema,
    target: z.object({
      componentPath: z.string().min(1).optional(),
      /**
       * Scopes the "intended change" region for the non-regression gate.
       *
       * Trimmed-non-empty, not just non-empty: `' '` satisfied `.min(1)` while
       * `rules.ts` treats `.trim() === ''` as absent and falls back to an
       * UNSCOPED whole-page axe scan. A validator and its consumer disagreeing
       * about what "empty" means silently widens the blast radius.
       */
      selector: z.string().refine((v) => v.trim().length > 0, {
        message: 'selector must not be empty or whitespace-only',
      }),
    }),
    assertions: z.array(AssertionSchema).min(1),
    scope: ScopeSchema,
  })
  .superRefine((spec, ctx) => {
    const ids = spec.assertions.map((a) => a.id);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (dupes.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['assertions'],
        message: `duplicate assertion ids: ${[...new Set(dupes)].join(', ')}`,
      });
    }
    // An aria-at assertion without a pattern to resolve it against is unrunnable.
    const hasAriaAt = spec.assertions.some((a) => a.kind === 'aria-at');
    if (hasAriaAt && !spec.criterion.apgPattern) {
      ctx.addIssue({
        code: 'custom',
        path: ['criterion', 'apgPattern'],
        message: 'aria-at assertions require criterion.apgPattern',
      });
    }
    // The loop may only run on a component substrate (ARCHITECTURE §1).
    if (spec.substrate.kind === 'page' && spec.assertions.some((a) => a.kind === 'announcement')) {
      ctx.addIssue({
        code: 'custom',
        path: ['substrate'],
        message: 'announcement assertions require a component substrate',
      });
    }
  });

export type Priority = z.infer<typeof PrioritySchema>;
export type SetupStep = z.infer<typeof SetupStepSchema>;
export type Substrate = z.infer<typeof SubstrateSchema>;
export type BehaviorScenario = z.infer<typeof BehaviorScenarioSchema>;
export type AxExpectation = z.infer<typeof AxExpectationSchema>;
export type Assertion = z.infer<typeof AssertionSchema>;
export type AssertionKind = Assertion['kind'];
export type Scope = z.infer<typeof ScopeSchema>;
export type Criterion = z.infer<typeof CriterionSchema>;
export type Ticket = z.infer<typeof TicketSchema>;
export type AssertionSpec = z.infer<typeof AssertionSpecSchema>;
