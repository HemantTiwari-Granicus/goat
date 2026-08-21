/**
 * Types for the screen-reader vocabulary.
 *
 * Everything here is shaped by one rule, and the rule is the repo's most
 * expensive defect class (CLAUDE.md, "Optional, with a safe-looking default"):
 * **a default meaning "nothing was wrong" is a claim, and an absent value
 * cannot make a claim.** Ten fields have now defaulted to the wrong side here.
 *
 * So: no optional conveyance field can exist, no lookup returns a bare value,
 * and "I do not know what this role is called" has a different shape from
 * "this role is called nothing". A consumer that ignores the difference gets a
 * type error, not a silent pass.
 */

/**
 * Where a claim came from, using the reference document's own tag vocabulary
 * (`docs/research/screen-reader-ground-truth.md`, preamble).
 *
 * `JAWS-BIN` is deliberately split in two. The plan's constraint C3 says string
 * existence in a JAWS binary is usable on a decision path but *inferred
 * behavior* is advisory only, and one tag covering both would have made that
 * distinction unenforceable — the advisory entry point could not tell them
 * apart.
 */
export type ProvenanceTag =
  /** Verified in the NVDA source checkout; `source` is `path:line`. */
  | 'SRC'
  /** Read directly from an extracted JAWS script/config/message file. */
  | 'JAWS-FILE'
  /** A string that provably exists in a JAWS binary's tables. Usable. */
  | 'JAWS-BIN-STRING'
  /** Behavior inferred from a JAWS binary symbol. **Advisory only.** */
  | 'JAWS-BIN-BEHAVIOR'
  /** Extracted from macOS VoiceOver / system resources (loctables, archived config). */
  | 'VO-FILE'
  /** Verified in the open-source WebKit tree — Safari's side of the mapping. */
  | 'WEBKIT-SRC'
  /**
   * A word heard from the reader itself, in a recorded utterance.
   *
   * Added 2026-08-20 by M1, and only after the evidence earned it. Every other
   * tag answers "what string does the reader ship?" by opening a file the
   * reader ships. This one answers "what did the reader actually say?" — and
   * the two turned out to disagree three times for JAWS, in cases where the
   * shipped table contains BOTH candidate strings and nothing in the artifact
   * says which one the web path reads.
   *
   * It is a **different axis from `SRC`, not a stronger one.** A claim tagged
   * here has crossed the browser's role mapping empirically, because the
   * recording is end-to-end — but at the reader version that was recorded,
   * which is not this package's pin. That is why these entries carry
   * `confidence: 'calibrate'` and still cannot accuse.
   */
  | 'AT-RECORDED'
  /** Plausible, unconfirmed. **Advisory only.** */
  | 'UNVERIFIED';

/**
 * How strongly this claim is known — a **separate axis** from the tag and from
 * the re-check status, and the one the reference document asks for by name
 * (§11.6.3: *"Tag every expectation with its confidence … `[SRC]`/`[JAWS-FILE]`
 * rules can fail the build; `weak/calibrate` rules warn until the one-time
 * empirical calibration promotes them."*).
 *
 * The three axes are genuinely independent and collapsing any two loses a real
 * distinction:
 *
 * - **tag** — is this the right *kind* of evidence to decide with? (a proven
 *   string yes, an inferred behavior no)
 * - **recheck** — has anyone in *this repo* re-opened the citation?
 * - **confidence** — is the claim itself settled, or does it need a reader in
 *   front of a page to answer?
 *
 * VoiceOver is the case that forces the third axis to exist: its *words* are
 * extracted from shipped loctables and are as solid as any [SRC] string, while
 * the *order* it assembles them in lives in a dyld-cached binary and is simply
 * unknown. A model that could only say "verified / not verified" would have to
 * either overclaim the order or discard the words.
 */
export type Confidence =
  | { readonly level: 'source-derived' }
  | {
      readonly level: 'calibrate';
      /** The exact question a calibration run would answer. */
      readonly question: string;
      /** How to answer it. Named so it can be scheduled, not just lamented. */
      readonly harness: string;
    };

/**
 * Whether this entry's citation has been re-read against the primary source
 * from inside this repo's refutation loop.
 *
 * This field exists because of a measured lesson, recorded in the plan (§4,
 * §12): the capabilities plan was built on one research pass and a second pass
 * falsified it on four counts. The reference document behind this package is
 * likewise one derivation pass, produced in an external workspace this repo
 * cannot see.
 *
 * It is required, and it is a union rather than a boolean, because
 * `rechecked?: boolean` would default to the reassuring answer on every entry
 * nobody thought about.
 *
 * The consequence is enforced in `consume.ts`, not by convention: a `pending`
 * entry may annotate and may abstain, but it may **never** accuse. An admitted
 * gap beats a fake pass.
 */
export type RecheckStatus =
  | {
      readonly state: 'verified';
      /** ISO date the citation was re-read. */
      readonly on: string;
      /** What it was re-read against. */
      readonly against: string;
    }
  | {
      readonly state: 'pending';
      /** What is needed to complete the re-check. Named, so it can be fetched. */
      readonly blockedOn: string;
    };

export interface Provenance {
  readonly tag: ProvenanceTag;
  /** `path:line` for [SRC], file name for [JAWS-FILE], table name for [JAWS-BIN-*]. */
  readonly source: string;
  /** Which pinned artifact `source` refers to. See `pins.ts`. */
  readonly pin: string;
  readonly recheck: RecheckStatus;
  /** Settled, or needs a reader in front of a page. Required — see `Confidence`. */
  readonly confidence: Confidence;
}

/**
 * The result of any lookup in this package.
 *
 * There is no third shape and no default. A caller must handle `known: false`
 * to reach the value, which is the whole point: `severityRank`'s `indexOf`
 * returning `-1` ranked an unknown severity below `low` precisely because the
 * unknown case had a usable-looking representation.
 */
export type Lookup<T> =
  | { readonly known: true; readonly value: T; readonly provenance: Provenance }
  | {
      readonly known: false;
      /** What was asked for, verbatim, so the abstention can name it. */
      readonly query: string;
      readonly reason: string;
    };

export function known<T>(value: T, provenance: Provenance): Lookup<T> {
  return { known: true, value, provenance };
}

export function unknown<T>(query: string, reason: string): Lookup<T> {
  return { known: false, query, reason };
}

/**
 * The three readers the reference document models.
 *
 * `voiceover` is the one QE actually runs, and it arrived last — which matters,
 * because adding it *shrank* the set of phrases that are safe to assert across
 * readers rather than growing it (see `stableSemanticUnits`). A two-reader model
 * agreed on `check box`, `edit` and `graphic`; VoiceOver says `checkbox`,
 * `text field` and `image`. Assertions authored before VoiceOver was in the
 * model would have failed against the reader that decides the QE verdict.
 */
export type Reader = 'nvda' | 'jaws' | 'voiceover';

export const READERS: readonly Reader[] = ['nvda', 'jaws', 'voiceover'];

/**
 * Whether a property reaches the user at the reader's **pinned default
 * profile** — the profile the reference document describes, and the one that
 * ships.
 *
 * Three states, not two, and no boolean anywhere:
 *
 * - `conveyed` — spoken, and `spoken` is what is said.
 * - `suppressed` — deliberately not spoken. A page-side "fix" for this is the
 *   wrong-PR failure mode, so this state is *evidence for abstention*.
 * - `verbosity-gated` — the tree exposes it and the reader can say it, but not
 *   at the default profile. Also not a page defect.
 *
 * The last two are why this package exists at all: they are the difference
 * between "the page is broken" and "the reader is configured this way".
 */
export type Conveyance =
  | { readonly state: 'conveyed'; readonly spoken: string }
  | { readonly state: 'suppressed'; readonly why: string }
  | {
      readonly state: 'verbosity-gated';
      readonly why: string;
      /** The non-default profile at which it would be spoken. */
      readonly requiresProfile: string;
    };

/** Slots of a focus utterance, in the order the readers emit them. */
export type UtteranceSlot =
  | 'container'
  | 'name'
  | 'role'
  | 'state'
  | 'value'
  | 'description'
  | 'shortcut'
  | 'current'
  | 'placeholder'
  | 'position'
  | 'level'
  | 'error'
  | 'tutor';

export interface UtteranceItem {
  readonly slot: UtteranceSlot;
  readonly text: string;
  readonly provenance: Provenance;
}

/**
 * A predicted focus utterance.
 *
 * Discriminated on completeness rather than carrying `unknowns: string[]`,
 * because an empty array is the same value whether nothing was unknown or
 * nothing was looked at — the `couldNotVerify` defect, verbatim. A consumer
 * cannot read `items` as a full prediction without first proving `complete`.
 */
export type UtteranceProjection =
  | {
      readonly complete: true;
      readonly reader: Reader;
      /** The pinned profile this prediction is true at. Never omit it in prose. */
      readonly profile: string;
      readonly items: readonly UtteranceItem[];
      /** See below — `items` is a SET, not a sequence, unless this is settled. */
      readonly ordering: Confidence;
    }
  | {
      readonly complete: false;
      readonly reader: Reader;
      readonly profile: string;
      /** What could be projected. Partial by construction — never a full prediction. */
      readonly items: readonly UtteranceItem[];
      readonly ordering: Confidence;
      /** Every lookup that failed, so the abstention can name all of them. */
      readonly gaps: readonly { readonly query: string; readonly reason: string }[];
    };

/**
 * Whether `items` may be read as a sequence.
 *
 * Completeness and ordering are separate questions and VoiceOver is why. Its
 * words come out of shipped loctables — as settled as anything here — but the
 * engine that assembles them is inside a dyld-cached binary, so the *order* is
 * simply not knowable from static extraction. A VoiceOver projection is
 * therefore complete and unordered at the same time: every word is right, and
 * claiming a sequence would be inventing one.
 *
 * Any consumer that renders a flat string, or asserts "X before Y", must gate
 * on this. `renderForEvidence` does.
 */
export function isOrdered(projection: UtteranceProjection): boolean {
  return projection.ordering.level === 'source-derived';
}

/**
 * A state as it exists on the element, before any reader filters it.
 *
 * A closed union rather than `{ name: string; value: unknown }` so that an
 * unrecognised ARIA state cannot be silently carried into a projection and
 * dropped. Callers build these through `stateFromAria`, which returns a
 * `Lookup` and therefore forces the unknown case to be handled.
 */
export type StateFact =
  | { readonly kind: 'checked'; readonly value: boolean | 'mixed' }
  | { readonly kind: 'pressed'; readonly value: boolean | 'mixed' }
  | { readonly kind: 'selected'; readonly value: boolean }
  | { readonly kind: 'expanded'; readonly value: boolean }
  | { readonly kind: 'required'; readonly value: true }
  | { readonly kind: 'invalid'; readonly value: true }
  | { readonly kind: 'disabled'; readonly value: true }
  | { readonly kind: 'readonly'; readonly value: true }
  | { readonly kind: 'visited'; readonly value: true }
  | { readonly kind: 'modal'; readonly value: true }
  | { readonly kind: 'busy'; readonly value: true }
  | { readonly kind: 'multiline'; readonly value: true }
  | { readonly kind: 'autocomplete'; readonly value: true }
  | { readonly kind: 'samePage'; readonly value: true }
  | { readonly kind: 'multiSelectable'; readonly value: true }
  | { readonly kind: 'clickable'; readonly value: true }
  | { readonly kind: 'haspopup'; readonly value: 'menu' | 'dialog' | 'grid' | 'listbox' | 'tree' | 'true' }
  | { readonly kind: 'sort'; readonly value: 'ascending' | 'descending' | 'other' };

export type StateKind = StateFact['kind'];

/**
 * The facts about one element, as the browser's accessibility tree already
 * exposes them.
 *
 * **This is not a second accessibility tree.** Constraint C1: A10 was killed
 * for recomputing the tree beside the browser's, and this package consumes the
 * *same one tree* the gates already read (G2b's CDP AXNode) and models only its
 * rendering into speech — a layer nothing currently models.
 *
 * Every field is required. `description?: string` would make "no description"
 * and "I did not populate this field" the same value, and the whole point of
 * the projection is that those two produce different utterances.
 */
export interface AxNodeFacts {
  /** Computed role token, e.g. `checkbox`, `link`, `heading`. */
  readonly role: string;
  /** Computed accessible name. Empty string means genuinely unnamed. */
  readonly name: string;
  readonly value: string | null;
  readonly description: string | null;
  readonly placeholder: string | null;
  readonly keyShortcuts: string | null;
  /** Text of the `aria-errormessage` target. Only spoken when `invalid` is set. */
  readonly errorMessage: string | null;
  /** `aria-roledescription`. Replaces the role word entirely when present. */
  readonly roleDescription: string | null;
  /** Raw `aria-current` token: `page`, `step`, `location`, `date`, `time`, `true`. */
  readonly current: string | null;
  readonly level: number | null;
  readonly posInSet: number | null;
  readonly setSize: number | null;
  /**
   * `aria-orientation`, as the browser resolved it. `null` means unknown.
   *
   * Added 2026-08-20 by M1, because JAWS names a slider's orientation and no
   * other reader here does: it says `left right slider` or `up down slider`,
   * never a bare `slider`.
   *
   * Nullable and required, and the null case must ABSTAIN rather than pick a
   * default. `horizontal` is the ARIA default for a slider, so defaulting to it
   * would look defensible — and would be this repo's ten-times-paid defect
   * exactly: a default that means "nothing was wrong" is a claim, and an absent
   * value cannot make a claim. Predicting `left right slider` for a vertical
   * slider is the same wrong prediction the M1 findings were about.
   */
  readonly orientation: 'horizontal' | 'vertical' | null;
  readonly states: readonly StateFact[];
  /**
   * Whether the browser marks this node selectable.
   *
   * RECHECK 2026-08-20 — this field replaces `multiSelectionActive`, which
   * encoded a rule NVDA does not have. The reference said NVDA speaks `not
   * selected` only while a multi-selection exists; NVDA's source
   * (`_processNegativeStates`) asks something else entirely: is the node
   * `SELECTABLE`, is it `FOCUSABLE`, is this a focus event, and is the role one
   * of seven. Nothing counts selected siblings.
   *
   * The mistake was easy to make and expensive to keep, because a config flag
   * named `reportMultiSelect` really does exist — it governs whether the words
   * "multi-select" are spoken, not whether "not selected" is. Two different
   * behaviours one word apart.
   *
   * Required, like every other field here: "I did not populate selectable" and
   * "this node is not selectable" must not share a representation.
   */
  readonly selectable: boolean;
  /**
   * Whether the browser marks this node focusable.
   *
   * The other half of NVDA's `not selected` condition, and the reason ARIA grid
   * cells announce it while plain `<table>` cells do not. `ia2Web._get_states`
   * force-adds `FOCUSABLE` to anything carrying `xml-roles: gridcell`
   * precisely so this comparison works.
   */
  readonly focusable: boolean;
}
