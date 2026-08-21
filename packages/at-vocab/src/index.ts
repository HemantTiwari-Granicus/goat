/**
 * `@wcag-bot/at-vocab` — how NVDA and JAWS turn an accessibility tree into
 * speech, as static, pinned, provenance-carrying reference data.
 *
 * ## What this package is for
 *
 * The verifier has four planes and one blind spot. G2b reads the real
 * accessibility tree; G4 decides whether a property is exposed on it; G3 runs a
 * DOM-side simulation. None of them models the step *after* the tree — the
 * reader's rendering of it into a sentence — and that sentence is the only
 * language accessibility tickets are ever written in.
 *
 * This package models that step, from implementation-derived rules rather than
 * spec-derived ones. That distinction answers the standing objection to
 * simulators (`docs/build.md` §I.1: "a simulator that implements the spec will
 * agree with itself and miss exactly the class of bug ARIA-AT exists to
 * catch"): these rules were read out of NVDA's shipped source and JAWS's
 * shipped string tables, so they describe what the readers *do*, not what the
 * spec says they should.
 *
 * ## Three things it is not
 *
 * 1. **Not a second accessibility tree.** A10 was killed for recomputing the
 *    tree beside the browser's — 46 disagreements, all in the deleting
 *    direction. This consumes the same one tree the gates already read.
 * 2. **Not a recording.** Every prediction carries the pinned profile it is
 *    true at, and consumers are required to print it. "NVDA said this" and
 *    "NVDA at 4c2ce75b with default config would say this" are different
 *    claims, and only the second one is available here.
 * 3. **Not VoiceOver.** The reference models the two Windows readers, which are
 *    the two real tickets quote. QE verifies with VoiceOver. See the README for
 *    exactly what that gap does and does not permit anyone to claim.
 *
 * ## Learning firewall
 *
 * Static, hand-versioned reference data with no runtime writes — the same shape
 * as `@wcag-bot/aria-at-data`, and importable by both authoring and
 * verification for the same reason: it is reference material, not experience.
 * Constraint C4. "Verification never learns" is untouched by construction.
 *
 * ## What is deliberately not exported here
 *
 * `./advisory` — [UNVERIFIED] and behavior-level [JAWS-BIN] claims. Importing
 * them from this entry point would put speculation on a decision path;
 * `test/export-graph.test.ts` fails if that happens.
 */

export type * from './types.js';
export { isOrdered, known, unknown, READERS } from './types.js';

export {
  AT_VOCAB_VERSION,
  NEEDS_VO_ORDER_CALIBRATION,
  PIN_BROWSER_SEMANTICS,
  PIN_JAWS,
  PIN_LOCALE,
  PIN_NVDA,
  PIN_VOICEOVER,
  PIN_VOICEOVER_SUBSTRATE,
  PROFILE,
  RECHECK_PENDING,
  SETTLED,
} from './pins.js';

export {
  NVDA_CURRENT_WORDS,
  NVDA_HASPOPUP_WORDS,
  NVDA_LANDMARK_WORDS,
  NVDA_ROLE_WORDS,
  NVDA_SILENT_ROLES_ON_FOCUS,
  NVDA_SILENT_VALUE_ROLES,
  NVDA_STATE_WORDS,
  NVDA_SWITCH_WORDS,
  type StateWords,
} from './data/nvda.js';

export {
  JAWS_CHECKBOX_TUTOR_HINTS,
  JAWS_CURRENT_WORDS,
  JAWS_DROPPED_AT_ADVANCED,
  JAWS_HTML_DEFAULTS,
  JAWS_LANDMARK_WORDS,
  JAWS_LINK_PREFIX,
  JAWS_NEVER_SPOKEN_AT_ANY_VERBOSITY,
  JAWS_REFUTED_BY_ARTIFACTS,
  JAWS_ROLE_WORDS,
  JAWS_SLIDER_ORIENTATION_WORDS,
  JAWS_WEB_OBSERVED_PROVENANCE,
  JAWS_WEB_OBSERVED_ROLE_WORDS,
  JAWS_SHIP_CONFLICTS,
  JAWS_STATE_WORDS,
  JAWS_STRUCTURE_CONVEYANCE,
  JAWS_SWITCH_WORDS,
  JAWS_TUTOR_HINTS,
  JAWS_TUTOR_SILENT_WHEN_DISABLED,
  JAWS_TUTOR_VIRTUAL_CURSOR_TYPES,
  JAWS_UNMODELLED_STATES,
  JAWS_UNSOURCED_PROFILE_CLAIMS,
} from './data/jaws.js';

export {
  VO_BOUNDARY_MESSAGES,
  VO_CONTAINER_PHRASES,
  VO_CURRENT_WORDS,
  VO_FACTORY_DEFAULTS,
  VO_HINTS,
  VO_LANDMARK_WORDS,
  VO_LOCALE_MISMATCH,
  VO_OBSERVED_SLOT_ORDER,
  VO_OBSERVED_UTTERANCES,
  VO_PAGE_LOAD_PHRASE,
  VO_ROLE_WORDS,
  VO_STATE_WORDS,
  VO_STRUCTURE_CONVEYANCE,
  VO_SWITCH_WORDS,
} from './data/voiceover.js';

export { LEXICON, lexiconEntry, tokensForProperty, type LexiconEntry } from './data/lexicon.js';

export { projectFocusUtterance, renderForEvidence, stateFromAria } from './utterance.js';

export {
  AGREED_ROLE_WORDS,
  CALIBRATION_QUEUE,
  DIVERGENCES,
  UNPROVABLE_ROLE_WORDS,
  VOICEOVER_ROLE_DIVERGENCES,
  VOICEOVER_STATE_DIVERGENCES,
  conveyanceOf,
  divergencesFor,
  profileOf,
  stableSemanticUnits,
  type Divergence,
} from './conveyance.js';

export {
  canAccuse,
  checkAnnouncementDemand,
  demote,
  evidenceLines,
  explainQuotedBehavior,
  type Consumption,
} from './consume.js';
