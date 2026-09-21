/**
 * Typed JSON for build jobs and refuters — TICKET-CALIBRATION.md §9's
 * "structured outputs" lever.
 *
 * The problem this replaces: every job ends by writing a prose
 * `SESSION-REPORT-*.md`, and CURSOR-PLAYBOOK.md §6 step 5 has the orchestrator
 * grep it for "'Fixed.' followed by 'Left open:'" — this repo's recurring
 * defect shape is a safe path that was not the only path, and it has recurred
 * six times. A grep-for-a-phrase is one string edit away from silently
 * stopping working. This file turns that tell into a schema field.
 *
 * **The measured failure mode this schema exists to make impossible:** the
 * STABLE-5 campaign's five builders all reported green, and every one of them
 * carried real defects (2/6/4 findings each). A schema that lets a job say
 * "gates: all passed" while a gate's real exit code was non-zero, or that lets
 * `couldNotVerify`/`leftOpen` default to `[]` when omitted, *launders* that
 * exact defect shape — more convincingly than prose did, because JSON reads as
 * rigorous. So every field below is either (a) required with no default and no
 * `.optional()`, so an author must write the key to produce a valid report, or
 * (b) deliberately left un-cross-validated against a sibling field (gate
 * `status` vs `exitCode`) so a self-reported "passed" next to a real non-zero
 * exit code still PARSES — it is the {@link JobReport}/{@link RefuteReport}
 * pair's job to catch that inconsistency in `verdict.ts`, not the schema's job
 * to reject it as malformed. Rejecting it at parse time would hide the exact
 * shape this ticket exists to expose.
 */
import { z } from 'zod';

/**
 * Codepoints that render as no visible glyph, beyond what `.trim()` already
 * strips. `String.prototype.trim()` only removes the ECMA-262
 * WhiteSpace/LineTerminator set (which already includes NBSP U+00A0, BOM
 * U+FEFF, and ideographic space U+3000 — those are handled without this
 * regex). What it does NOT remove: zero-width joiners/spacers and
 * bidi/format controls (`\p{Cf}`), C0/C1 controls (`\p{Cc}`), and three
 * specific "looks blank when rendered" codepoints that Unicode does not
 * classify as Format or Control, so `\p{Cf}`/`\p{Cc}` alone would miss them:
 *
 *   - U+180E MONGOLIAN VOWEL SEPARATOR — recategorized OUT of Cf into Mn
 *     (nonspacing mark) in Unicode 6.3; still renders as nothing.
 *   - U+3164 HANGUL FILLER — category Lo (Letter, other); renders as a blank cell.
 *   - U+2800 BRAILLE PATTERN BLANK — category So (Symbol, other); an empty braille cell.
 *
 * Deliberately narrow: this does not strip ordinary combining marks or
 * emoji-joining ZWJs sitting *between* visible base characters — a family
 * emoji (base characters joined by U+200D) still has non-invisible content
 * left after stripping and is correctly accepted. See
 * `test/job-report.test.ts`'s `nonBlank — invisible codepoints` block for
 * the full set this was checked against, both individually and mixed with
 * real content.
 */
// Built from numeric code points rather than literal characters or `\u`
// source escapes: an invisible codepoint typed directly into this file would
// be exactly as unreviewable in a diff as the bug it fixes.
const EXTRA_BLANK_CODE_POINTS = [0x180e, 0x3164, 0x2800].map((cp) => String.fromCodePoint(cp)).join('');
const INVISIBLE = new RegExp(`[\\s\\p{Cf}\\p{Cc}${EXTRA_BLANK_CODE_POINTS}]`, 'gu');

/**
 * A string that is not empty AND not whitespace-only AND not made entirely of
 * codepoints that render as nothing (see {@link INVISIBLE}).
 *
 * `z.string().min(1)` is a counted-characters check, so `' '` satisfies it —
 * this is the exact validator-vs-consumer disagreement CLAUDE.md's history
 * names repeatedly (D4, round 7's selector fix): a "non-empty" field that
 * accepts a value which is empty in every sense that matters downstream. A
 * blank `couldNotVerify` entry, blank `scenario`, or blank `gate` id all read
 * as "something was written" while asserting nothing — worse than omitting
 * the field, because it *looks* filled in. `.trim().length > 0` alone still
 * has this problem for eleven invisible-but-not-whitespace codepoints (a
 * lone `U+200B` ZERO WIDTH SPACE survives `.trim()` unchanged) — same defect
 * class, smaller alphabet.
 */
function nonBlank(label: string) {
  return z.string().refine((v) => v.replace(INVISIBLE, '').length > 0, {
    message: `${label} must not be empty or whitespace-only`,
  });
}

/** 1 = won't ship without a fix, down to 4 = a nit. See `verdict.ts` for the floor. */
export const SeveritySchema = z.enum(['critical', 'high', 'medium', 'low']);
export type Severity = z.infer<typeof SeveritySchema>;

/**
 * Order low → high, for floor comparisons. Exported so a caller need not
 * restate it. `Object.freeze`d because it is exported, mutable-by-default
 * `Array`s are shared by reference, and `verdict.ts`'s `severityRank` trusts
 * this exact order to decide what forces a human/model judgment seat — a
 * caller (test or otherwise) that pushes, reorders, or reassigns an element
 * from outside this module would silently change every floor comparison in
 * the package. Freezing makes that a thrown `TypeError` instead of a quiet
 * corruption; ES modules are always strict mode, so the throw is unconditional.
 */
export const SEVERITY_ORDER: readonly Severity[] = Object.freeze(['low', 'medium', 'high', 'critical']);

/**
 * One gate's outcome, as `iteration_id`'s `gate_result` row would carry it
 * (ARCHITECTURE.md §8: `gate_result(id, iteration_id, gate, status, detail)`).
 * `gate` and `status` are named to match that column exactly; `command` and
 * `exitCode` are what `detail jsonb` would hold — see the report's mapping
 * table.
 *
 * A discriminated union on `status`, not one object with an optional
 * `exitCode` — a gate that did not run has no exit code to report, and
 * making that field truly absent (not `0`, not `null`) is the same shape as
 * `couldNotVerify` below: the schema must not manufacture a number nobody
 * measured.
 *
 * **Deliberately not cross-validated:** `status: 'passed'` with a non-zero
 * `exitCode` is schema-VALID. See the file header — that inconsistency is
 * exactly the STABLE-5 shape, and it is `verdict.ts`'s job to catch it, not
 * this schema's job to reject it as malformed.
 */
export const GateResultSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('passed'),
    /** Matches `gate_result.gate` — a stable id like `"typecheck"` or `"phase2"`. */
    gate: nonBlank('gate'),
    /** The command as executed, verbatim — not a paraphrase. */
    command: nonBlank('command'),
    /** The real process exit code. A number, never a boolean, never "ok"/"pass". */
    exitCode: z.number().int(),
  }),
  z.object({
    status: z.literal('failed'),
    gate: nonBlank('gate'),
    command: nonBlank('command'),
    exitCode: z.number().int(),
  }),
  z.object({
    status: z.literal('skipped'),
    gate: nonBlank('gate'),
    command: nonBlank('command'),
    /** Why it did not run. Required — a skip with no stated reason is a gap hiding as tidiness. */
    reason: nonBlank('reason'),
  }),
]);
export type GateResult = z.infer<typeof GateResultSchema>;
export type GateStatus = GateResult['status'];

/**
 * A result recorded by an observation method.
 *
 * `unmeasured` is deliberately a result in its own right.  In particular, a
 * missing VoiceOver session cannot become a passing reader observation by
 * omission or by a browser/model result being copied into its slot.
 */
export const ObservationStatusSchema = z.enum(['pass', 'fail', 'blocked', 'unmeasured']);
export type ObservationStatus = z.infer<typeof ObservationStatusSchema>;

const ObservationBase = {
  /** Stable id for this observation within a submission. */
  observationId: nonBlank('observationId'),
  /** The user or reader action which produced this observation. */
  action: nonBlank('action'),
  /** ISO timestamp captured with the observation, never a report-generation time. */
  observedAt: z.string().datetime({ offset: true }),
  /** Evidence method, for example `browser-dom`, `cdp-ax`, or `voiceover-capture`. */
  method: nonBlank('method'),
  /** Version of the method/tool that produced the observation. */
  methodVersion: nonBlank('methodVersion'),
  /** References to raw captures. An empty list is explicit and therefore not a pass-by-default. */
  artifactRefs: z.array(nonBlank('artifactRefs[]')),
} as const;

const MeasuredStatus = z.enum(['pass', 'fail']);
const UnmeasuredStatus = z.enum(['blocked', 'unmeasured']);

/** Methods that actually put a native VoiceOver session in front of the page. */
function isNativeVoiceOverMethod(method: string): boolean {
  return new Set([
    'voiceover',
    'voiceover-capture',
    'voiceover-applescript',
    'voiceover-apple-script',
    'voiceover-caption-panel',
    'voiceover-manual',
    'applescript-voiceover',
    'apple-script-voiceover',
    'guidepup-voiceover',
  ]).has(method.toLowerCase());
}

function observationSchema<T extends z.ZodRawShape, C extends z.ZodRawShape = z.ZodRawShape>(
  kind: string,
  measured: T,
  common: C = {} as C,
) {
  return z.discriminatedUnion('status', [
    z.object({ ...ObservationBase, ...common, kind: z.literal(kind), status: MeasuredStatus, ...measured }),
    z.object({
      ...ObservationBase,
      ...common,
      kind: z.literal(kind),
      status: UnmeasuredStatus,
      /** Why this observation cannot discharge its requirement. */
      reason: nonBlank('reason'),
    }),
  ]);
}

/** DOM focus is a browser observation, and remains separate from reader cursor position. */
export const DomFocusObservationSchema = observationSchema('dom-focus', {
  targetSelector: nonBlank('targetSelector'),
  focusedSelector: nonBlank('focusedSelector'),
});
export type DomFocusObservation = z.infer<typeof DomFocusObservationSchema>;

/** The computed accessibility-tree role, name, and state at one DOM node. */
export const AxObservationSchema = observationSchema('ax-role-name-state', {
  selector: nonBlank('selector'),
  /** Empty is meaningful here: it records that the node has no role/name. */
  role: z.string(),
  name: z.string(),
  /** Empty is meaningful here: the node exposes no state facts. */
  state: z.record(z.string(), z.unknown()),
});
export type AxObservation = z.infer<typeof AxObservationSchema>;

/**
 * Speech projected from a browser/AX snapshot or the pinned vocabulary model.
 * `reader` identifies the modelled reader; this kind can never satisfy a
 * `voiceover-phrase` observation because the schemas are different.
 */
export const PredictedSpeechObservationSchema = observationSchema('predicted-speech', {
  reader: z.enum(['nvda', 'jaws', 'voiceover']),
  readerVersion: nonBlank('readerVersion'),
  readerMode: nonBlank('readerMode'),
  phrase: nonBlank('phrase'),
});
export type PredictedSpeechObservation = z.infer<typeof PredictedSpeechObservationSchema>;

/**
 * A phrase actually captured from VoiceOver. Browser snapshots and vocabulary
 * predictions must not be put here. A silent/unavailable capture is recorded
 * with `status: 'blocked'` or `status: 'unmeasured'` and a reason; an empty
 * phrase is never accepted as measured evidence.
 */
export const VoiceOverPhraseObservationSchema = observationSchema('voiceover-phrase', {
  phrase: nonBlank('phrase'),
}, {
  reader: z.literal('voiceover'),
  readerVersion: nonBlank('readerVersion'),
  readerMode: nonBlank('readerMode'),
}).superRefine((observation, ctx) => {
  if ((observation.status === 'pass' || observation.status === 'fail') && !isNativeVoiceOverMethod(observation.method)) {
    ctx.addIssue({
      code: 'custom',
      path: ['method'],
      message: 'measured VoiceOver evidence requires a voiceover capture method; browser or model evidence cannot satisfy it',
    });
  }
});
export type VoiceOverPhraseObservation = z.infer<typeof VoiceOverPhraseObservationSchema>;

/** VoiceOver's reading cursor, recorded independently from DOM focus. */
export const VoiceOverCursorObservationSchema = observationSchema('voiceover-cursor', {
  cursorTarget: nonBlank('cursorTarget'),
}, {
  reader: z.literal('voiceover'),
  readerVersion: nonBlank('readerVersion'),
  readerMode: nonBlank('readerMode'),
}).superRefine((observation, ctx) => {
  if ((observation.status === 'pass' || observation.status === 'fail') && !isNativeVoiceOverMethod(observation.method)) {
    ctx.addIssue({
      code: 'custom',
      path: ['method'],
      message: 'measured VoiceOver evidence requires a voiceover capture method; browser or model evidence cannot satisfy it',
    });
  }
});
export type VoiceOverCursorObservation = z.infer<typeof VoiceOverCursorObservationSchema>;

/**
 * The five evidence lanes for one requirement. All keys are required so an
 * omitted lane cannot be mistaken for a successful check. The two VoiceOver
 * lanes are intentionally separate: DOM restoration does not prove cursor
 * restoration, and a phrase without its triggering action is not fresh speech
 * evidence.
 */
export const ObservationSetSchema = z.object({
  domFocus: DomFocusObservationSchema,
  ax: AxObservationSchema,
  predictedSpeech: PredictedSpeechObservationSchema,
  observedReaderPhrase: VoiceOverPhraseObservationSchema,
  observedReaderCursor: VoiceOverCursorObservationSchema,
});
export type ObservationSet = z.infer<typeof ObservationSetSchema>;

/** Identity binding a future local observation handoff to the page that ran. */
export const EvidenceIdentitySchema = z.object({
  candidateCommit: nonBlank('candidateCommit'),
  /** A dirty candidate is not admissible handoff evidence, but recording the bit makes that fact inspectable. */
  dirty: z.boolean(),
  buildFingerprint: nonBlank('buildFingerprint'),
  requirementHash: nonBlank('requirementHash'),
  url: z.string().url(),
  fixture: nonBlank('fixture'),
});
export type EvidenceIdentity = z.infer<typeof EvidenceIdentitySchema>;

/**
 * Versioned, reusable evidence record for the local browser/reader handoff.
 * This is only a data contract: it does not start a browser, invoke a model,
 * or claim that a native reader was run.
 */
export const EvidenceReportSchema = z.object({
  schemaVersion: z.literal(1),
  ticketKey: nonBlank('ticketKey'),
  taskId: nonBlank('taskId'),
  submissionId: nonBlank('submissionId'),
  taskRevision: z.number().int().positive(),
  requirementId: nonBlank('requirementId'),
  phase: z.enum(['baseline', 'candidate']),
  identity: EvidenceIdentitySchema,
  observer: z.object({
    id: nonBlank('observer.id'),
    kind: z.enum(['human', 'grokbot', 'automation']),
  }),
  observations: ObservationSetSchema,
});
export type EvidenceReport = z.infer<typeof EvidenceReportSchema>;

/** Names used by callers that describe this as an observation report. */
export const ObservationReportSchema = EvidenceReportSchema;
export type ObservationReport = EvidenceReport;

// Descriptive aliases keep the public contract readable at call sites while
// retaining one validator and one representation for each lane.
export const ObservedReaderPhraseSchema = VoiceOverPhraseObservationSchema;
export const ObservedReaderCursorSchema = VoiceOverCursorObservationSchema;
export const AxRoleNameStateObservationSchema = AxObservationSchema;
export const PredictedSpeechEvidenceSchema = PredictedSpeechObservationSchema;
export const ReaderEvidenceSchema = EvidenceReportSchema;

/**
 * What a build job emits at the end of a run.
 *
 * Every array field below is REQUIRED with no `.optional()` and no
 * `.default()`. Zod's `safeParse` fails a required field whether the key is
 * missing or explicitly `undefined` — there is no code path in this schema
 * that can turn an omitted key into `[]`. That is what makes "the author
 * chose empty" and "the author said nothing" different states the schema can
 * actually tell apart: the first requires writing `couldNotVerify: []`; the
 * second fails validation outright with a typed issue naming the missing key
 * (see `validate.ts`, and `test/job-report.test.ts` for the omission case).
 */
export const JobReportSchema = z.object({
  /** Schema evolution hook, mirrors `AssertionSpec.specVersion` in `@wcag-bot/assertion-spec`. */
  schemaVersion: z.literal(1),
  /** Matches `run.ticket_key` / `ticket.key` (ARCHITECTURE §8). */
  ticketKey: nonBlank('ticketKey'),
  /**
   * Every gate the job ran or explicitly skipped. Not `.min(1)` — a job that
   * escalated before reaching any gate is still a valid report, and forcing a
   * gate to exist would tempt an author to fabricate one just to satisfy the
   * schema, which is a worse defect than an honestly empty list.
   */
  gates: z.array(GateResultSchema),
  /** What the job asserts it did. At least one — a report claiming nothing happened is not a report. */
  claims: z.array(nonBlank('claims[]')).min(1),
  /**
   * The explicit, required, non-nullable list of things the job could not
   * verify. `[]` is a POSITIVE claim ("I verified everything") and must be
   * written, not defaulted — see the file header.
   */
  couldNotVerify: z.array(nonBlank('couldNotVerify[]')),
  /**
   * Paths the job touched, so the driver can check remit without a diff.
   *
   * **Advisory 6, decided as: document the gap rather than close it.** This
   * field is NOT validated as repo-relative — it accepts any non-blank
   * string, including an absolute path (`/etc/passwd`), a `..`-traversal
   * (`../../../../etc/shadow`), a Windows drive path, a home-relative
   * `~/...` path, or a URL, and nothing downstream in this package checks
   * remit against it yet (see the report doc's "what I could not verify":
   * there is no runner/CLI wiring). `@wcag-bot/assertion-spec`'s
   * `normalizeHarnessPath` (`packages/assertion-spec/src/harness-path.ts`)
   * already implements exactly this shape of check for a sibling field
   * (`substrate.harnessPath`) via a `superRefine`, and reusing it is the
   * right move once something actually consumes this field to check remit —
   * but doing that here would add this package's first cross-package
   * dependency for a field nothing reads yet, which is a real cost against a
   * package whose original design deliberately added zero new dependencies.
   * Reconsider then, not now.
   */
  filesTouched: z.array(nonBlank('filesTouched[]')),
  /**
   * The "Fixed. / Left open:" tell, as a first-class field instead of a
   * sentence a grep can miss. `[]` means nothing was left open — required,
   * same reasoning as `couldNotVerify`.
   */
  leftOpen: z.array(nonBlank('leftOpen[]')),
  /**
   * Native/browser observation handoffs attached to this job. Optional only
   * for legacy jobs that predate the handoff; when present, an empty array is
   * rejected so explicit evidence cannot mean "nothing was observed" while
   * looking complete. Missing real-reader evidence remains unmeasured and is
   * not promoted to a pass by this field.
   */
  readerEvidence: z.array(EvidenceReportSchema).min(1).optional(),
});
export type JobReport = z.infer<typeof JobReportSchema>;

/**
 * One refuter finding. CURSOR-PLAYBOOK.md §3: "Report findings with file:line
 * and a concrete failing scenario" — `scenario` is required and non-blank for
 * exactly that reason; a finding with a plausible-sounding `file`/`line` and
 * no scenario is an opinion wearing a schema.
 */
export const FindingSchema = z.object({
  /** Repo-relative path. */
  file: nonBlank('file'),
  line: z.number().int().positive(),
  severity: SeveritySchema,
  /** The concrete failing scenario — what input/state makes this wrong, not just that it might be. */
  scenario: nonBlank('scenario'),
  description: nonBlank('description').optional(),
});
export type Finding = z.infer<typeof FindingSchema>;

/**
 * `refuted` vs `upheld`, not reusing the oracle's `run.verdict` vocabulary
 * (`pass`/`fail`/`inconclusive`) — a refuter's decision about a diff is a
 * different axis than the oracle's verdict about a fix, and naming both
 * `verdict` invites exactly the kind of accidental merge CLAUDE.md's history
 * warns about repeatedly (two vocabularies writing into one field).
 */
export const RefuteDecisionSchema = z.enum(['refuted', 'upheld']);
export type RefuteDecision = z.infer<typeof RefuteDecisionSchema>;

/**
 * What a refuter emits.
 *
 * Field names lean on ARCHITECTURE §8's `review_outcome(run_id, reviewer,
 * decision, failure_mode, notes)` where the vocabulary actually overlaps:
 * `reviewer` here holds the model/family identity (never a human, in this
 * package), and `decision` is `review_outcome.decision`'s value. There is no
 * single `failure_mode`/`notes` pair here by design — `findings` is the
 * granular version those two columns would summarize; the report documents
 * how to fold one into the other.
 */
export const RefuteReportSchema = z
  .object({
    schemaVersion: z.literal(1),
    ticketKey: nonBlank('ticketKey'),
    /**
     * The model/family that ran the refutation, e.g. `"gpt-5.3-codex-xhigh"`.
     * Required — CURSOR-PLAYBOOK.md §3's different-family constraint ("a
     * different family fails differently") is only checkable against a build
     * job's model if this is on the record.
     */
    reviewer: nonBlank('reviewer'),
    decision: RefuteDecisionSchema,
    /** Required, may be empty when `decision === 'upheld'`. See the cross-field check below. */
    findings: z.array(FindingSchema),
  })
  .superRefine((report, ctx) => {
    // CURSOR-PLAYBOOK §3: a finding without a scenario is an opinion. The
    // mirror case is a refuter that DECIDES "refuted" but names zero findings
    // — a decision with no evidence is the exact same opinion-dressed-as-fact,
    // one level up. Zero findings is fine for `upheld`; it is never fine for
    // `refuted`.
    if (report.decision === 'refuted' && report.findings.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['findings'],
        message:
          'decision "refuted" requires at least one finding — a refutation with no finding ' +
          'attached is an opinion, not a refutation (CURSOR-PLAYBOOK.md §3)',
      });
    }
  });
export type RefuteReport = z.infer<typeof RefuteReportSchema>;
