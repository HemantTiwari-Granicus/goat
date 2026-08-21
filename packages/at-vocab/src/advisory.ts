/**
 * The advisory entry point — claims that may **never** reach a decision path.
 *
 * This module exists as a separate file, exported under a separate subpath, and
 * checked by a test on the export graph, because constraint C3 is not the kind
 * of rule that survives as a comment. Two categories live here:
 *
 * - **[JAWS-BIN-BEHAVIOR]** — a symbol provably exists in a shipped JAWS binary
 *   and its *behavior* is inferred from the name. The reference document is
 *   blunt that reverse-engineered JAWS function bodies are speculation.
 * - **[UNVERIFIED]** — plausible, unconfirmed, needs empirical capture.
 *
 * Nothing here is imported by `index.ts`. If it ever is, `test/export-graph.test.ts`
 * goes red.
 *
 * Use these for prose in a brief, for a human to read and judge. Never to
 * decide a verdict, never to author an assertion.
 */
import type { Provenance } from './types.js';
import { PIN_JAWS, RECHECK_PENDING } from './pins.js';

function advisory(tag: 'JAWS-BIN-BEHAVIOR' | 'UNVERIFIED', source: string): Provenance {
  return {
    tag,
    source,
    pin: PIN_JAWS,
    recheck: RECHECK_PENDING,
    // Advisory claims are unsettled by definition — if one were settled it would
    // not be advisory. The question/harness pair is what makes each of them
    // schedulable rather than merely disclaimed.
    confidence: {
      level: 'calibrate',
      question: `is this true: ${source}?`,
      harness: 'one empirical capture round — see wouldBeSettledBy on each claim',
    },
  };
}

export interface AdvisoryClaim {
  readonly topic: string;
  readonly claim: string;
  /** What would settle it. Named so it can actually be scheduled. */
  readonly wouldBeSettledBy: string;
  readonly provenance: Provenance;
}

/**
 * The live-region behavioral differences between the two readers.
 *
 * NVDA's side is [SRC] and sits in `data/nvda.ts`; JAWS's side is inference from
 * symbol names and is therefore here. Anyone tempted to write a status-message
 * assertion against JAWS should read this list first: the *page-side*
 * conditions (container pre-exists, computed politeness, atomic ascent, busy
 * suppression) are verifiable, but the reader's queueing behavior is not.
 */
export const ADVISORY_CLAIMS: readonly AdvisoryClaim[] = [
  {
    topic: 'JAWS live-region queueing',
    claim: 'assertive live regions flush the speech queue rather than queueing next, as NVDA does',
    wouldBeSettledBy: 'one empirical capture round against JAWS with a script-layer tap',
    provenance: advisory('JAWS-BIN-BEHAVIOR', 'CFSDomDocMgr::LiveUpdate in FsDomSrv'),
  },
  {
    topic: 'JAWS aria-busy handling',
    claim: 'busy=true caches the update and announces the final state when busy clears',
    wouldBeSettledBy: 'the same capture round',
    provenance: advisory('JAWS-BIN-BEHAVIOR', 'CFSDomDocMgr::LiveUpdate in FsDomSrv'),
  },
  {
    topic: 'JAWS utterance separator',
    claim: 'the separator between spoken items in the final synth stream is not in the extraction',
    wouldBeSettledBy: 'an audio or JAWS Inspect capture',
    provenance: advisory('UNVERIFIED', 'no source read'),
  },
  {
    topic: 'JAWS engine-side assembly',
    claim:
      'the SayObjectTypeAndText builtin assembles part of the utterance engine-side, so a ' +
      'script-layer tap would see events and strings but not the final stream',
    wouldBeSettledBy: 'validating tap coverage against one audio capture',
    provenance: advisory('JAWS-BIN-BEHAVIOR', 'IA2Browser_jss / engine builtin'),
  },
  {
    topic: 'dialog open speech ordering',
    claim: 'aria-modal dialog opening speaks title, then role, then first focus, in that order, for both readers',
    wouldBeSettledBy: 'empirical capture — reference §11.6 lists this as an open gap',
    provenance: advisory('UNVERIFIED', 'reference §11.6'),
  },
  {
    topic: 'all millisecond timing figures',
    claim: 'every timing number attributed to either reader in the first-pass extraction was a reconstruction',
    wouldBeSettledBy: 'measurement; until then, assert on speech settling, never on elapsed time',
    provenance: advisory('UNVERIFIED', 'reference §10 corrections table'),
  },
];

/**
 * Claims from the first-pass extraction that were checked and found **false**.
 *
 * Kept, rather than deleted, for the same reason `docs/traps.md` is kept: the
 * expensive part was discovering they were wrong, and a deleted correction gets
 * rediscovered. Reference §10.
 */
export const REFUTED_CLAIMS: readonly { readonly claim: string; readonly reality: string }[] = [
  {
    claim: 'NVDA announces a page-load summary ("Has 4 landmarks, 12 headings, 35 links")',
    reality: 'that is JAWS. NVDA has no summary and instead auto-reads the page.',
  },
  {
    claim: 'NVDA always linearizes content (simple layout)',
    reality: '"use screen layout" is on by default, so inline elements share spoken lines.',
  },
  {
    claim: 'JAWS quick keys: Q=blockquote, M=non-visited link, A=annotations',
    reality: 'JAWS: Q=main region, M=frame, A=radio button. Those were NVDA bindings mixed in.',
  },
  {
    claim: 'a single-mutation role="alert" insertion is always ignored',
    reality:
      'alerts fire an alert event and are announced; the pre-existing-container rule applies to ' +
      'plain aria-live, not to role="alert".',
  },
  {
    claim: 'content-visibility:auto content is absent from the buffer until scrolled',
    reality: 'outdated since roughly Chrome 90; only content-visibility:hidden is excluded.',
  },
  {
    claim: 'JAWS heading sounds are default behavior',
    reality:
      'those wav files ship only inside optional Speech & Sounds schemes; the default Classic ' +
      'scheme speaks "heading level N".',
  },

  // ---- refuted 2026-08-20, by re-reading NVDA's source at the pinned commit --
  // Full write-up: docs/research/nvda-source-recheck-2026-08-20.md. Kept here
  // because each of these is a *plausible* claim that survived one derivation
  // pass and a review round, and would be re-derived by anyone reading the same
  // secondary sources again.
  {
    claim: 'NVDA speaks "selected"/"not selected" only while a multi-selection exists',
    reality:
      'no such condition exists. `_processNegativeStates` asks whether the node is SELECTABLE and ' +
      'FOCUSABLE, whether this is a focus event, and whether the role is one of seven. The trap is ' +
      'that a config flag named `reportMultiSelect` DOES exist — it governs whether the words ' +
      '"multi-select" are spoken, not whether "not selected" is. Separately, NVDA DROPS positive ' +
      '"selected" on list items, options, tree items, menu items, rows and checkboxes when the node ' +
      'is selectable, because focus already implies selection there.',
  },
  {
    claim: 'aria.py\'s `ariaRolesToNVDARoles` is how an ARIA role token becomes an NVDA role',
    reality:
      'only on the legacy MSHTML and UIA paths. Chrome and Firefox go web role → Chromium ' +
      'MSAARole()/ComputeIA2Role() → NVDA\'s IA2 table. The two disagree: ariaRolesToNVDARoles sends ' +
      'menuitemcheckbox and menuitemradio to plain MENUITEM ("menu item"), where the real path ' +
      'yields CHECKMENUITEM ("check menu item") and RADIOMENUITEM ("radio menu item").',
  },
  {
    claim: 'NVDA suppresses the value of a progress bar',
    reality:
      '`silentValuesForRoles` contains Role.BUSY_INDICATOR, which is a different role. ' +
      '`transformRoleStates` rewrites PROGRESSBAR to BUSY_INDICATOR only when the bar is ' +
      'indeterminate, so a determinate progress bar has its value spoken.',
  },
  {
    claim: 'a web password field is announced as "password edit"',
    reality:
      'Role.PASSWORDEDIT is reachable only over the Java Access Bridge. Chromium exposes ' +
      '<input type="password"> as ROLE_SYSTEM_TEXT with STATE_SYSTEM_PROTECTED, so NVDA says ' +
      '"edit" and obscures the VALUE — the role word is not what changes.',
  },
  {
    claim: 'NVDA is silent on focus for both menuitemcheckbox and menuitemradio',
    reality:
      '`silentRolesOnFocus` contains CHECKMENUITEM and not RADIOMENUITEM, so "radio menu item" IS ' +
      'spoken. It looks like an upstream oversight; it is still what ships.',
  },
  {
    claim: 'NVDA can say "not selected" on an unselected tab',
    reality:
      'Role.TAB is absent from the role tuple in `_processNegativeStates`. TABLECOLUMNHEADER and ' +
      'TABLEROWHEADER are present, and had been left out of this package instead.',
  },
];
