/**
 * The consumer API — the only shape in which this package may influence
 * anything.
 *
 * **Constraint C1, enforced by the type rather than by review.** A10 was killed
 * for recomputing the accessibility tree beside the browser's: 46 disagreements,
 * every one in the deleting direction. This package is a different kind of
 * thing — it models the *rendering* of the one tree the gates already read —
 * but it inherits A10's disqualification rule verbatim: it may annotate, it may
 * abstain, it may fail; it may **never** grant or upgrade a PASS.
 *
 * So `Consumption` has no pass shape. There is no `{ ok: true }`, no
 * `{ verdict }`, no boolean a caller could read as approval. A consumer that
 * wants a PASS out of this module has to invent it in its own code, where a
 * reviewer can see it.
 *
 * The second gate is the re-check status, and it is why `demote: 'fail'` is
 * currently unreachable. Every entry in this package is derived from a single
 * external research pass whose primary sources are not in this repo. Data that
 * has not been re-read may describe, and may abstain — it may not accuse. An
 * admitted gap beats a fake pass.
 */
import { renderForEvidence } from './utterance.js';
import { conveyanceOf, divergencesFor, profileOf } from './conveyance.js';
import { lexiconEntry } from './data/lexicon.js';
import type { AxNodeFacts, Provenance, Reader, UtteranceProjection } from './types.js';

/**
 * Everything this package is allowed to hand a caller.
 *
 * `annotation` is inert: text for a report, never an input to a verdict.
 * `demote` can only move a verdict in the safe direction.
 */
export type Consumption =
  | {
      readonly kind: 'annotation';
      readonly lines: readonly string[];
    }
  | {
      readonly kind: 'demote';
      readonly to: 'inconclusive' | 'fail';
      readonly reason: string;
      readonly evidence: readonly string[];
    };

/**
 * Tags that may never reach a decision path (constraint C3).
 *
 * `JAWS-BIN-BEHAVIOR` is here and `JAWS-BIN-STRING` is not: a string that
 * provably exists in a shipped binary is a fact, while behavior inferred from a
 * symbol's name is a guess. The reference document is blunt about this —
 * reverse-engineered JAWS function bodies are "speculation".
 */
const ADVISORY_ONLY: ReadonlySet<Provenance['tag']> = new Set(['UNVERIFIED', 'JAWS-BIN-BEHAVIOR']);

/**
 * Whether this evidence is strong enough to accuse with.
 *
 * Two independent conditions, both required: the tag must be one that may sit
 * on a decision path, and the citation must have been re-read from inside this
 * repo. Neither implies the other — a [SRC] cite is the right *kind* of
 * evidence and still unread here.
 */
export function canAccuse(provenances: readonly Provenance[]): boolean {
  if (provenances.length === 0) return false;
  return provenances.every(
    (p) =>
      !ADVISORY_ONLY.has(p.tag) &&
      p.recheck.state === 'verified' &&
      // The third gate, and the one VoiceOver forced into existence: a claim can
      // be the right kind of evidence AND re-read against its source AND still
      // unsettled, because the source does not contain the answer. VoiceOver's
      // words are in a shipped loctable; the order it says them in is in a
      // dyld-cached binary. Re-reading the loctable a hundred times never
      // settles the order.
      p.confidence.level === 'source-derived',
  );
}

/**
 * Build a demotion, weakening `fail` to `inconclusive` when the evidence cannot
 * carry an accusation.
 *
 * The weakening is silent in neither direction: the reason string says which
 * citations were pending, so a reader of the report can see exactly what would
 * have to be re-checked to turn the abstention into a finding.
 */
export function demote(
  to: 'inconclusive' | 'fail',
  reason: string,
  evidence: readonly string[],
  provenances: readonly Provenance[],
): Consumption {
  if (to === 'fail' && !canAccuse(provenances)) {
    const pending = provenances.filter((p) => p.recheck.state === 'pending');
    const advisory = provenances.filter((p) => ADVISORY_ONLY.has(p.tag));
    const uncalibrated = provenances.filter((p) => p.confidence.level === 'calibrate');
    const causes = [
      pending.length > 0
        ? `${pending.length} citation(s) have not been re-read against the primary source ` +
          `(blocked on: ${[...new Set(pending.map((p) => (p.recheck.state === 'pending' ? p.recheck.blockedOn : '')))].join('; ')})`
        : '',
      advisory.length > 0 ? `${advisory.length} entry/entries are advisory-only (${[...new Set(advisory.map((p) => p.tag))].join(', ')})` : '',
      uncalibrated.length > 0
        ? `${uncalibrated.length} claim(s) await calibration — ` +
          `${[...new Set(uncalibrated.map((p) => (p.confidence.level === 'calibrate' ? p.confidence.question : '')))].join('; ')}`
        : '',
      // Reached when `provenances` is empty. A FAIL asked for with no citation
      // at all is the weakest case of the three, and it would otherwise render
      // as a sentence ending in "because " — a downgrade with no stated cause,
      // which is exactly the silent weakening this branch exists to prevent.
      provenances.length === 0 ? 'no citation was supplied to support it' : '',
    ].filter((s) => s !== '');
    return {
      kind: 'demote',
      to: 'inconclusive',
      reason: `${reason} — reported as inconclusive rather than a defect because ${causes.join(' and ')}`,
      evidence,
    };
  }
  return { kind: 'demote', to, reason, evidence };
}

/**
 * Advisory announcement-projection lines for a PR or job report.
 *
 * North-star stage 6 asks for PRs written in QE's language — "expected vs.
 * actual announcements". These lines supply the reader language a ticket was
 * written in, and they are tagged as predictions on every single line rather
 * than once in a heading, because a line quoted out of context must still be
 * honest.
 */
export function evidenceLines(
  facts: AxNodeFacts,
  projections: readonly UtteranceProjection[],
): Consumption {
  const lines: string[] = [];
  const LABEL: Readonly<Record<Reader, string>> = { nvda: 'NVDA', jaws: 'JAWS', voiceover: 'VoiceOver' };
  for (const p of projections) {
    const rendered = renderForEvidence(p);
    lines.push(
      `${LABEL[p.reader]} (source-derived prediction, not a recording; ${p.profile}): ${rendered || '<nothing>'}`,
    );
    if (p.ordering.level === 'calibrate') {
      // Said on its own line rather than folded into the render, because a
      // reader skimming a PR must not mistake a set of words for a transcript.
      lines.push(
        `  ⚠ word set only — ${p.ordering.question}. Settle with: ${p.ordering.harness}`,
      );
    }
    if (!p.complete) {
      lines.push(
        `  ⚠ incomplete projection — ${p.gaps.map((g) => `${g.query}: ${g.reason}`).join('; ')}`,
      );
    }
  }
  const divergences = divergencesFor(facts);
  for (const d of divergences) {
    lines.push(`  ↔ ${d.topic}: NVDA ${d.nvda}; JAWS ${d.jaws}. ${d.consequence}.`);
  }
  return { kind: 'annotation', lines };
}

/**
 * Explain a behavior a ticket quotes, when the quote describes the reader
 * rather than the page.
 *
 * This is the abstention half of the package and, on current evidence, the half
 * most likely to pay for itself: a ticket saying "JAWS does not announce the
 * footer landmark" describes JAWS's shipped verbosity, and a page-side fix for
 * it is a wrong PR — the worst output this system can produce.
 *
 * Returns an annotation when the quote maps to a genuine page-side property
 * (nothing to abstain about), and a demotion to `inconclusive` when it does
 * not.
 */
export function explainQuotedBehavior(quote: string, reader: Reader): Consumption {
  const entry = lexiconEntry(quote);
  if (entry === undefined) {
    return {
      kind: 'annotation',
      lines: [
        `"${quote}" is not in the ${reader.toUpperCase()} phrase lexicon, so this vocabulary ` +
          `cannot say whether it describes a page defect or reader behavior.`,
      ],
    };
  }
  if (!entry.readers.includes(reader)) {
    return {
      kind: 'annotation',
      lines: [
        `"${entry.token}" is spoken by ${entry.readers.map((r) => r.toUpperCase()).join('/')}, ` +
          `not by ${reader.toUpperCase()} — check which reader the ticket is quoting.`,
      ],
    };
  }
  if (entry.defaultProfileNote === null) {
    return {
      kind: 'annotation',
      lines: [
        `"${entry.token}" → ${entry.axProperty} (${entry.meaning}). This is a page-side property; ` +
          `verify it on the tree.`,
      ],
    };
  }
  return demote(
    'inconclusive',
    `"${entry.token}" describes ${reader.toUpperCase()} default behavior, not a page defect`,
    [
      `${entry.token} → ${entry.axProperty}`,
      entry.defaultProfileNote,
      `Profile: ${profileOf(reader)}`,
    ],
    [],
  );
}

/**
 * Whether a ticket's demand that some structure be announced is satisfiable at
 * the reader's default profile at all.
 *
 * A demand that is `verbosity-gated` or `suppressed` cannot be met by changing
 * the page, so the honest output is an abstention naming the gate — not a
 * patch, and not a pass.
 */
export function checkAnnouncementDemand(reader: Reader, structure: string): Consumption {
  const conveyance = conveyanceOf(reader, structure);
  if (!conveyance.known) {
    return demote(
      'inconclusive',
      `no conveyance is recorded for "${structure}" under ${reader.toUpperCase()} at the pinned profile`,
      [conveyance.reason, `Profile: ${profileOf(reader)}`],
      [],
    );
  }
  switch (conveyance.value.state) {
    case 'conveyed':
      return {
        kind: 'annotation',
        lines: [
          `${reader.toUpperCase()} announces "${structure}" at its default profile ` +
            `(${conveyance.value.spoken}), so the demand is satisfiable page-side. ` +
            `Profile: ${profileOf(reader)}.`,
        ],
      };
    case 'verbosity-gated':
      return demote(
        'inconclusive',
        `${reader.toUpperCase()} does not announce "${structure}" at its shipped default profile`,
        [
          conveyance.value.why,
          `It would be announced at: ${conveyance.value.requiresProfile}`,
          `Profile: ${profileOf(reader)}`,
          'No page change can produce this announcement — this is reader configuration.',
        ],
        [conveyance.provenance],
      );
    case 'suppressed':
      return demote(
        'inconclusive',
        `${reader.toUpperCase()} never announces "${structure}"`,
        [conveyance.value.why, `Profile: ${profileOf(reader)}`],
        [conveyance.provenance],
      );
  }
}
