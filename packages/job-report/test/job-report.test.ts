import { describe, it, expect } from 'vitest';
import {
  EvidenceReportSchema,
  ObservationReportSchema,
  parseEvidenceReport,
  parseObservationReport,
  parseJobReport,
  type EvidenceReport,
  type JobReport,
} from '../src/index.js';

/**
 * Built from numeric code points, never typed as literal characters or `\u`
 * source escapes — an invisible codepoint sitting directly in this file's
 * source would be exactly as unreviewable in a diff as the SERIOUS 3 bug
 * these tests exist to pin down.
 */
const cp = (codePoint: number): string => String.fromCodePoint(codePoint);
const ZWSP = cp(0x200b); // ZERO WIDTH SPACE — the ticket's headline example.

const validReport: JobReport = {
  schemaVersion: 1,
  ticketKey: 'MOS-1913',
  gates: [
    { status: 'passed', gate: 'build', command: 'pnpm build', exitCode: 0 },
    { status: 'passed', gate: 'typecheck', command: 'pnpm typecheck', exitCode: 0 },
    { status: 'skipped', gate: 'phase4', command: 'node eval/phase4/verify-transforms.mjs', reason: 'no ACT-corpus transform touched by this diff' },
  ],
  claims: ['added the missing accessible name to the Notes "+" button'],
  couldNotVerify: [],
  filesTouched: ['containers/react/src/Notes/AddButton.tsx'],
  leftOpen: [],
};

const validEvidence: EvidenceReport = {
  schemaVersion: 1,
  ticketKey: 'MOS-1913',
  taskId: 'task-mos-1913-candidate',
  submissionId: 'submission-1',
  taskRevision: 1,
  requirementId: 'focus-destination',
  phase: 'candidate',
  identity: {
    candidateCommit: '5a5bad07',
    dirty: false,
    buildFingerprint: 'storybook-build-sha256:abc',
    requirementHash: 'requirements-sha256:def',
    url: 'http://localhost:10021/iframe.html?id=form--playground',
    fixture: 'form--playground',
  },
  observer: { id: 'local-grokbot', kind: 'grokbot' },
  observations: {
    domFocus: {
      kind: 'dom-focus',
      status: 'pass',
      observationId: 'dom-1',
      action: 'activate the section navigation button with Enter',
      observedAt: '2026-09-17T10:00:00Z',
      method: 'browser-dom',
      methodVersion: 'playwright-1.55',
      artifactRefs: ['dom-focus.json'],
      targetSelector: '#section-nav',
      focusedSelector: '#section-heading',
    },
    ax: {
      kind: 'ax-role-name-state',
      status: 'pass',
      observationId: 'ax-1',
      action: 'inspect the focused destination after activation',
      observedAt: '2026-09-17T10:00:01Z',
      method: 'cdp-ax',
      methodVersion: 'chromium-140',
      artifactRefs: ['ax.json'],
      selector: '#section-heading',
      role: 'heading',
      name: 'Details',
      state: { level: 3 },
    },
    predictedSpeech: {
      kind: 'predicted-speech',
      status: 'pass',
      observationId: 'prediction-1',
      action: 'project the focused AX node through the pinned vocabulary',
      observedAt: '2026-09-17T10:00:02Z',
      method: 'at-vocab',
      methodVersion: '0.0.1',
      artifactRefs: ['prediction.json'],
      reader: 'voiceover',
      readerVersion: 'macOS-voiceover-pinned-data',
      readerMode: 'default-en-US',
      phrase: 'Details, heading',
    },
    observedReaderPhrase: {
      kind: 'voiceover-phrase',
      status: 'unmeasured',
      observationId: 'vo-phrase-1',
      action: 'VoiceOver capture was unavailable in this session',
      observedAt: '2026-09-17T10:00:03Z',
      method: 'voiceover-capture',
      methodVersion: 'not-run',
      artifactRefs: [],
      reader: 'voiceover',
      readerVersion: 'unavailable',
      readerMode: 'unavailable',
      reason: 'VoiceOver permission was not available; phrase remains unmeasured',
    },
    observedReaderCursor: {
      kind: 'voiceover-cursor',
      status: 'unmeasured',
      observationId: 'vo-cursor-1',
      action: 'VoiceOver capture was unavailable in this session',
      observedAt: '2026-09-17T10:00:03Z',
      method: 'voiceover-capture',
      methodVersion: 'not-run',
      artifactRefs: [],
      reader: 'voiceover',
      readerVersion: 'unavailable',
      readerMode: 'unavailable',
      reason: 'VoiceOver permission was not available; cursor remains unmeasured',
    },
  },
};

describe('parseJobReport — the round trip', () => {
  it('accepts a well-formed report and returns it unchanged', () => {
    const result = parseJobReport(validReport);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual(validReport);
  });

  it('accepts the same report serialised to a JSON string — a job emits stdout, not an object', () => {
    const result = parseJobReport(JSON.stringify(validReport));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual(validReport);
  });
});

describe('reader evidence — each observation lane and its provenance stay distinct', () => {
  it('accepts DOM, AX, predicted speech, and explicitly unmeasured VoiceOver lanes together', () => {
    expect(EvidenceReportSchema.safeParse(validEvidence).success).toBe(true);
    expect(ObservationReportSchema.safeParse(validEvidence).success).toBe(true);
    expect(parseEvidenceReport(JSON.stringify(validEvidence))).toEqual({ ok: true, value: validEvidence });
    expect(parseObservationReport(validEvidence)).toEqual({ ok: true, value: validEvidence });
  });

  it('does not let predicted speech or DOM focus masquerade as VoiceOver output', () => {
    const predictedAsReal = structuredClone(validEvidence);
    predictedAsReal.observations.observedReaderPhrase = {
      ...predictedAsReal.observations.predictedSpeech,
      kind: 'predicted-speech',
    } as never;
    expect(EvidenceReportSchema.safeParse(predictedAsReal).success).toBe(false);

    const focusedAsCursor = structuredClone(validEvidence);
    focusedAsCursor.observations.observedReaderCursor = {
      ...focusedAsCursor.observations.domFocus,
      kind: 'dom-focus',
    } as never;
    expect(EvidenceReportSchema.safeParse(focusedAsCursor).success).toBe(false);
  });

  it('rejects omitted reader evidence instead of treating browser evidence as a pass', () => {
    const missing = structuredClone(validEvidence);
    delete (missing.observations as Partial<typeof missing.observations>).observedReaderPhrase;
    expect(EvidenceReportSchema.safeParse(missing).success).toBe(false);
  });

  it('requires a reason for an unmeasured reader and rejects an empty measured phrase', () => {
    const noReason = structuredClone(validEvidence);
    delete (noReason.observations.observedReaderPhrase as { reason?: string }).reason;
    expect(EvidenceReportSchema.safeParse(noReason).success).toBe(false);

    const emptyPhrase = structuredClone(validEvidence);
    emptyPhrase.observations.observedReaderPhrase = {
      ...emptyPhrase.observations.observedReaderPhrase,
      status: 'pass',
      reader: 'voiceover',
      readerVersion: 'macOS-15',
      readerMode: 'default-en-US',
      phrase: '',
    } as never;
    expect(EvidenceReportSchema.safeParse(emptyPhrase).success).toBe(false);
  });

  it('rejects a non-date timestamp rather than accepting a report-generation placeholder', () => {
    const invalidDate = structuredClone(validEvidence);
    invalidDate.observations.domFocus = {
      ...invalidDate.observations.domFocus,
      observedAt: 'later',
    } as never;
    expect(parseEvidenceReport(invalidDate).ok).toBe(false);
  });

  it('requires action, reader mode, and reader version on a measured phrase', () => {
    const missingAction = structuredClone(validEvidence);
    missingAction.observations.observedReaderPhrase = {
      ...missingAction.observations.observedReaderPhrase,
      status: 'pass',
      reader: 'voiceover',
      readerVersion: 'macOS-15',
      readerMode: 'default-en-US',
      phrase: 'ticked tickbox',
    } as never;
    delete (missingAction.observations.observedReaderPhrase as { action?: string }).action;
    expect(EvidenceReportSchema.safeParse(missingAction).success).toBe(false);

    const missingMode = structuredClone(validEvidence);
    missingMode.observations.observedReaderPhrase = {
      ...missingMode.observations.observedReaderPhrase,
      status: 'pass',
      reader: 'voiceover',
      readerVersion: 'macOS-15',
      readerMode: 'default-en-US',
      phrase: 'ticked tickbox',
    } as never;
    delete (missingMode.observations.observedReaderPhrase as { readerMode?: string }).readerMode;
    expect(EvidenceReportSchema.safeParse(missingMode).success).toBe(false);

    const measured = {
      ...validEvidence.observations.observedReaderPhrase,
      status: 'pass',
      reader: 'voiceover' as const,
      readerVersion: 'macOS-15',
      readerMode: 'default-en-US',
      phrase: 'ticked tickbox',
    };
    expect(EvidenceReportSchema.safeParse({
      ...validEvidence,
      observations: { ...validEvidence.observations, observedReaderPhrase: measured },
    }).success).toBe(true);
  });

  it('rejects a measured VoiceOver phrase whose method is browser or model evidence', () => {
    const browserClaim = {
      ...validEvidence,
      observations: {
        ...validEvidence.observations,
        observedReaderPhrase: {
          ...validEvidence.observations.observedReaderPhrase,
          status: 'pass',
          method: 'voiceover-model',
          reader: 'voiceover' as const,
          readerVersion: 'macOS-15',
          readerMode: 'default-en-US',
          phrase: 'checkbox',
        },
      },
    };
    expect(EvidenceReportSchema.safeParse(browserClaim).success).toBe(false);
  });
});

describe('readerEvidence on a job report remains an explicit handoff artifact', () => {
  it('preserves validated evidence when the job report carries it', () => {
    const result = parseJobReport({ ...validReport, readerEvidence: [validEvidence] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.readerEvidence).toEqual([validEvidence]);
  });

  it('rejects an explicitly empty readerEvidence list', () => {
    expect(parseJobReport({ ...validReport, readerEvidence: [] }).ok).toBe(false);
  });
});

describe('couldNotVerify — required, non-nullable, no default', () => {
  it('accepts an explicit empty array as the positive claim "I verified everything"', () => {
    const result = parseJobReport({ ...validReport, couldNotVerify: [] });
    expect(result.ok).toBe(true);
  });

  it('rejects a report with couldNotVerify simply omitted — never defaults to []', () => {
    const { couldNotVerify: _drop, ...withoutField } = validReport;
    const result = parseJobReport(withoutField);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.path === 'couldNotVerify')).toBe(true);
    }
  });

  it('rejects couldNotVerify: null — null is an answer of the wrong shape, not a missing one, and still must not become []', () => {
    const result = parseJobReport({ ...validReport, couldNotVerify: null });
    expect(result.ok).toBe(false);
  });

  it('rejects a blank-string entry — a whitespace-only "could not verify" item asserts nothing', () => {
    const result = parseJobReport({ ...validReport, couldNotVerify: ['   '] });
    expect(result.ok).toBe(false);
  });
});

describe('leftOpen — the "Fixed. / Left open:" tell, same required-non-nullable treatment', () => {
  it('accepts an explicit empty array', () => {
    const result = parseJobReport({ ...validReport, leftOpen: [] });
    expect(result.ok).toBe(true);
  });

  it('rejects leftOpen omitted', () => {
    const { leftOpen: _drop, ...withoutField } = validReport;
    const result = parseJobReport(withoutField);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.some((i) => i.path === 'leftOpen')).toBe(true);
  });

  it('rejects leftOpen: undefined the same as omission', () => {
    const result = parseJobReport({ ...validReport, leftOpen: undefined });
    expect(result.ok).toBe(false);
  });
});

describe('filesTouched — required, present, but legitimately empty', () => {
  it('accepts an empty list (an analysis-only job that wrote nothing)', () => {
    const result = parseJobReport({ ...validReport, filesTouched: [] });
    expect(result.ok).toBe(true);
  });

  it('rejects filesTouched omitted', () => {
    const { filesTouched: _drop, ...withoutField } = validReport;
    expect(parseJobReport(withoutField).ok).toBe(false);
  });
});

describe('claims — at least one; a report asserting nothing is not a report', () => {
  it('rejects an empty claims array', () => {
    const result = parseJobReport({ ...validReport, claims: [] });
    expect(result.ok).toBe(false);
  });

  it('rejects claims omitted', () => {
    const { claims: _drop, ...withoutField } = validReport;
    expect(parseJobReport(withoutField).ok).toBe(false);
  });
});

describe('gates — exit code is the number, not a boolean or a word', () => {
  it('rejects a gate exitCode given as a boolean', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'passed', gate: 'build', command: 'pnpm build', exitCode: true }],
    });
    expect(result.ok).toBe(false);
  });

  it('rejects a gate exitCode given as the word "ok"', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'passed', gate: 'build', command: 'pnpm build', exitCode: 'ok' }],
    });
    expect(result.ok).toBe(false);
  });

  it('rejects a skipped gate with no stated reason', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'skipped', gate: 'phase4', command: 'node eval/phase4/verify-transforms.mjs' }],
    });
    expect(result.ok).toBe(false);
  });

  it('accepts an EMPTY gates array — a job that escalated before any gate ran is still a valid report', () => {
    const result = parseJobReport({ ...validReport, gates: [] });
    expect(result.ok).toBe(true);
  });

  it('accepts a gate self-reporting "passed" alongside a non-zero exit code — the schema does not launder this; verdict.ts catches it', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'passed', gate: 'test', command: 'pnpm test', exitCode: 1 }],
    });
    expect(result.ok).toBe(true);
  });

  it('rejects a gate id that is only a zero-width space (SERIOUS 3) — naming nothing while looking named', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'passed', gate: ZWSP, command: 'pnpm build', exitCode: 0 }],
    });
    expect(result.ok).toBe(false);
  });

  it('rejects a gate command that is only a zero-width space (SERIOUS 3)', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'passed', gate: 'build', command: ZWSP, exitCode: 0 }],
    });
    expect(result.ok).toBe(false);
  });
});

describe('malformed input — a typed failure, never a throw, never a coerced default', () => {
  const garbageInputs: readonly [string, unknown][] = [
    ['not valid JSON text', '{not json'],
    ['a bare number', 42],
    ['a bare string that is not JSON', 'hello'],
    ['null', null],
    ['undefined', undefined],
    ['an array instead of an object', [validReport]],
    ['an empty object', {}],
    ['wrong schemaVersion', { ...validReport, schemaVersion: 2 }],
    ['ticketKey as a number', { ...validReport, ticketKey: 42 }],
    ['ticketKey blank', { ...validReport, ticketKey: '   ' }],
    ['gates as a non-array', { ...validReport, gates: 'none' }],
    ['a boolean instead of an object', true],
    ['a gate entry missing the required "gate" field', { ...validReport, gates: [{ status: 'passed', command: 'pnpm build', exitCode: 0 }] }],
  ];

  for (const [label, input] of garbageInputs) {
    it(`does not throw and returns ok:false for: ${label}`, () => {
      expect(() => parseJobReport(input)).not.toThrow();
      const result = parseJobReport(input);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues.length).toBeGreaterThan(0);
        for (const issue of result.issues) {
          expect(typeof issue.message).toBe('string');
          expect(issue.message.length).toBeGreaterThan(0);
        }
      }
    });
  }
});

describe('never throws — even for a hostile object, not just malformed JSON (ADVISORY 4)', () => {
  it('does not throw when a top-level property has a throwing getter', () => {
    const hostile: Record<string, unknown> = {};
    Object.defineProperty(hostile, 'schemaVersion', {
      enumerable: true,
      get() {
        throw new Error('boom from a throwing getter');
      },
    });
    expect(() => parseJobReport(hostile)).not.toThrow();
    expect(parseJobReport(hostile).ok).toBe(false);
  });

  it('does not throw for a Proxy with a throwing "get" trap', () => {
    const hostile = new Proxy(
      { ...validReport },
      {
        get() {
          throw new Error('boom from a Proxy get trap');
        },
      },
    );
    expect(() => parseJobReport(hostile)).not.toThrow();
    expect(parseJobReport(hostile).ok).toBe(false);
  });

  it('does not throw for a Proxy with a throwing "has" trap (zod may probe key presence before reading)', () => {
    const hostile = new Proxy(
      { ...validReport },
      {
        has() {
          throw new Error('boom from a Proxy has trap');
        },
      },
    );
    expect(() => parseJobReport(hostile)).not.toThrow();
    expect(parseJobReport(hostile).ok).toBe(false);
  });

  it('does not throw for a revoked Proxy', () => {
    const { proxy, revoke } = Proxy.revocable({ ...validReport }, {});
    revoke();
    expect(() => parseJobReport(proxy)).not.toThrow();
    expect(parseJobReport(proxy).ok).toBe(false);
  });
});

describe('SERIOUS 3 — nonBlank rejects invisible codepoints beyond whitespace, everywhere claims[] does', () => {
  // Full list from the repair brief: accepted before the fix, all must be
  // rejected now. Labels are plain ASCII on purpose (see the `cp` helper's
  // doc comment) even though these render as nothing.
  const invisibleCodepoints: ReadonlyArray<[string, string]> = [
    ['U+200B ZERO WIDTH SPACE', cp(0x200b)],
    ['U+200C ZERO WIDTH NON-JOINER', cp(0x200c)],
    ['U+200D ZERO WIDTH JOINER', cp(0x200d)],
    ['U+2060 WORD JOINER', cp(0x2060)],
    ['U+180E MONGOLIAN VOWEL SEPARATOR', cp(0x180e)],
    ['U+3164 HANGUL FILLER', cp(0x3164)],
    ['U+2800 BRAILLE PATTERN BLANK', cp(0x2800)],
    ['U+00AD SOFT HYPHEN', cp(0x00ad)],
    ['U+0000 NULL', cp(0x0000)],
    ['U+061C ARABIC LETTER MARK', cp(0x061c)],
    ['U+200E LEFT-TO-RIGHT MARK', cp(0x200e)],
  ];

  for (const [label, ch] of invisibleCodepoints) {
    it(`rejects a claims[] entry that is only ${label}`, () => {
      const result = parseJobReport({ ...validReport, claims: [ch] });
      expect(result.ok).toBe(false);
    });
  }

  it('rejects the same zero-width-space claim via the JSON-string path too, not just the object path', () => {
    const result = parseJobReport(JSON.stringify({ ...validReport, claims: [ZWSP] }));
    expect(result.ok).toBe(false);
  });

  // Already-correct before the fix (`.trim()` alone catches these) — pinned
  // here so a future change to INVISIBLE cannot silently regress them.
  const alreadyRejected: ReadonlyArray<[string, string]> = [
    ['U+0020 SPACE', cp(0x0020)],
    ['U+00A0 NO-BREAK SPACE', cp(0x00a0)],
    ['U+FEFF ZERO WIDTH NO-BREAK SPACE / BOM', cp(0xfeff)],
    ['U+3000 IDEOGRAPHIC SPACE', cp(0x3000)],
  ];
  for (const [label, ch] of alreadyRejected) {
    it(`still rejects ${label} (already correct pre-fix — pinned against regression)`, () => {
      const result = parseJobReport({ ...validReport, claims: [ch] });
      expect(result.ok).toBe(false);
    });
  }

  it('accepts a real emoji ZWJ sequence — a rule that rejects real content is its own defect', () => {
    // MAN, ZWJ, WOMAN, ZWJ, GIRL — a "family" emoji rendered as one glyph by
    // joining three base emoji with U+200D. The base characters are not in
    // \p{Cf}/\p{Cc} and are not among the three extra blank code points, so
    // plenty of non-invisible content survives the strip.
    const familyEmoji = [0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467].map(cp).join('');
    const result = parseJobReport({ ...validReport, claims: [familyEmoji] });
    expect(result.ok).toBe(true);
  });

  it('accepts ordinary visible text with a stray invisible codepoint mixed in', () => {
    const result = parseJobReport({ ...validReport, claims: [`fixed${ZWSP}it`] });
    expect(result.ok).toBe(true);
  });
});

describe('ADVISORY 7 — duplicate JSON keys resolve last-write-wins (documented gap, not fixed — see validate.ts)', () => {
  it('a duplicated "leftOpen" key silently keeps only the last value', () => {
    const withDuplicateLeftOpen =
      '{"schemaVersion":1,"ticketKey":"MOS-1913","gates":[],"claims":["x"],' +
      '"couldNotVerify":[],"filesTouched":[],' +
      '"leftOpen":["a real gap that was left open"],"leftOpen":[]}';
    const result = parseJobReport(withDuplicateLeftOpen);
    expect(result.ok).toBe(true);
    // This is the documented gap, not a desired outcome: the honest first
    // value is gone without a trace, not merged, not flagged as a collision.
    if (result.ok) expect(result.value.leftOpen).toEqual([]);
  });
});

describe('ADVISORY 6 — filesTouched is NOT validated as repo-relative (documented gap, not fixed — see schema.ts)', () => {
  // Characterization tests: this pins CURRENT behaviour so a future change is
  // deliberate, not accidental. If this package later reuses
  // normalizeHarnessPath (see schema.ts's filesTouched doc comment), these
  // should flip to `false` as part of that change.
  const nonRepoRelativePaths = ['/etc/passwd', '../../../../etc/shadow', 'C:\\Windows\\system32', '~/.aws/credentials', 'https://evil/x'];
  for (const p of nonRepoRelativePaths) {
    it(`currently accepts the non-repo-relative path ${JSON.stringify(p)}`, () => {
      const result = parseJobReport({ ...validReport, filesTouched: [p] });
      expect(result.ok).toBe(true);
    });
  }
});
