/**
 * Version pins.
 *
 * Constraint C8: en-US, pinned reader versions. A reader or browser upgrade is a
 * **re-derivation with a version bump**, never an in-place edit — line-number
 * citations are version-fragile by design (reference §11.8), and JAWS strings
 * drift per release.
 *
 * These live in data rather than in prose so that every consumer can print the
 * profile it is speaking about. "NVDA says X" is not a checkable claim; "NVDA
 * 4c2ce75b at the default profile, en-US, says X" is.
 */

export const PIN_NVDA = 'nvda@4c2ce75b';
export const PIN_JAWS = 'jaws@J2026.2608.25.400';
export const PIN_VOICEOVER = 'voiceover@macOS-26.5.2-25F84';
export const PIN_LOCALE = 'en-US';
export const PIN_BROWSER_SEMANTICS = 'chromium-ia2';
/** VoiceOver reads Safari's AX tree, not Chromium's IA2 tree — a different substrate. */
export const PIN_VOICEOVER_SUBSTRATE = 'safari-webkit-nsaccessibility';

/**
 * The profile every claim in this package is true at, per reader.
 *
 * The reference's own recommendation (§7.8): default everything. It is what
 * ships, and it is exactly what the document describes. Consumers must quote
 * this string alongside any prediction — the conveyance model describes
 * defaults, and users change verbosity.
 */
export const PROFILE: Readonly<Record<'nvda' | 'jaws' | 'voiceover', string>> = {
  nvda: `NVDA ${PIN_NVDA}, default config, punctuation=Some, ${PIN_LOCALE}, ${PIN_BROWSER_SEMANTICS}`,
  // No punctuation level and no speech scheme are named here any more. Both
  // were claimed until 2026-08-20 and neither key exists in any file JAWS
  // ships — see `JAWS_UNSOURCED_PROFILE_CLAIMS`. A profile string is quoted
  // beside every prediction, so naming a setting this package cannot show is
  // the most load-bearing place to be confidently wrong.
  jaws: `JAWS ${PIN_JAWS}, Verbosity=Beginner, virtual-cursor verbosity=Medium, DocumentPresentationMode=0, punctuation=unknown, ${PIN_LOCALE}, ${PIN_BROWSER_SEMANTICS}`,
  voiceover: `VoiceOver ${PIN_VOICEOVER}, factory defaults, verbosity=High, punctuation=Some, DOM-order navigation, ${PIN_LOCALE}, ${PIN_VOICEOVER_SUBSTRATE}`,
};

/**
 * The version of the vocabulary itself.
 *
 * Constraint C5 notes this belongs inside `VERIFIER_VERSION`'s hash once the
 * standing C3a defect (the hash covers composition, not behavior) is fixed.
 * Exported now so that wiring it up later is a one-line change rather than an
 * archaeology exercise.
 */
export const AT_VOCAB_VERSION = '0.1.0';

/**
 * The re-check that has not happened yet, as a single shared value.
 *
 * Every entry derived from the reference document carries this until its
 * citation is re-read against the primary source. Written once, so that
 * flipping entries to `verified` is a visible diff and not a scattered edit
 * — and so that `blockedOn` names the artifact precisely enough for someone
 * to go and fetch it.
 */
export const RECHECK_PENDING = {
  state: 'pending',
  blockedOn:
    'the macOS VoiceOver resource bundles, which live on the research Mac, not in this repo. ' +
    '(The NVDA half of this blocker was cleared on 2026-08-20 — see RECHECK_NVDA_VERIFIED. ' +
    'The JAWS half was cleared the same day — see RECHECK_JAWS_VERIFIED.)',
} as const;

/**
 * The JAWS citations, re-read against the files Freedom Scientific ships.
 *
 * On 2026-08-20 the JAWS 2026 installer was unpacked. It is a WiX Burn *web
 * bootstrapper* and contains no JAWS payload, so the payload MSIs were fetched
 * from the vendor CDN and — this is the part that makes the pin mean something
 * — verified byte-for-byte against the SHA-512 hashes published inside the
 * bootstrapper's own manifest before anything was read out of them.
 *
 * As with NVDA, the re-read was made mechanical rather than manual:
 * `scripts/extract-jaws-artifacts.py` parses `Default.JCF`, `virtual.jsi`,
 * `jfw.exe`'s control-type and control-state tables, `FsDomSrv.enu`'s string
 * table, `HJConst.JSH` and the tutor message/dispatch files into
 * `data/jaws-artifacts.snapshot.json`, and `test/jaws-artifacts.test.ts` diffs
 * this package's tables against that snapshot on every `pnpm test`.
 *
 * So `verified` here means a test fails if the tables and the shipped artifacts
 * ever disagree again. It does **not** mean JAWS was run: no Windows host and
 * no licence is involved, and anything about utterance *order* or timing is
 * still `calibrate` or still in `advisory.ts`.
 *
 * The re-read found **twelve** disagreements, every one in the over-confident
 * direction. They are listed in
 * `docs/research/jaws-artifacts-recheck-2026-08-20.md`.
 */
export const RECHECK_JAWS_VERIFIED = {
  state: 'verified',
  on: '2026-08-20',
  against:
    `the ${PIN_JAWS} shipped payload (JAWSBase.msi, JAWSLanguage.msi), SHA-512-verified against ` +
    'the bootstrapper manifest and re-read mechanically by scripts/extract-jaws-artifacts.py ' +
    'into src/data/jaws-artifacts.snapshot.json, diffed against these tables by ' +
    'test/jaws-artifacts.test.ts',
} as const;

/**
 * The NVDA citations, re-read — and the reason this one is not just a promise.
 *
 * On 2026-08-20 `nvaccess/nvda` was cloned at the pinned commit and every
 * `[SRC]` citation in `data/nvda.ts` was re-opened. That alone would only be
 * *another* person's word for it, which is what the first derivation already
 * was, so the re-read was made mechanical instead:
 * `scripts/extract-nvda-source.py` parses NVDA's own `role.py`, `state.py`,
 * `aria.py`, `processAndLabelStates.py` and `configSpec.py` and writes
 * `data/nvda-source.snapshot.json`; `test/nvda-source.test.ts` diffs this
 * package's tables against that snapshot on every `pnpm test`.
 *
 * So `verified` here does not mean "someone looked". It means a test fails if
 * the tables and NVDA's source ever disagree again — which is the only version
 * of "verified" this repo accepts.
 *
 * The re-read found **eight** disagreements, every one of them in the
 * over-confident direction. They are listed in
 * `docs/research/nvda-source-recheck-2026-08-20.md`.
 */
export const RECHECK_NVDA_VERIFIED = {
  state: 'verified',
  on: '2026-08-20',
  against:
    `the ${PIN_NVDA} source checkout, re-read mechanically by ` +
    'scripts/extract-nvda-source.py into src/data/nvda-source.snapshot.json and diffed ' +
    'against these tables by test/nvda-source.test.ts',
} as const;

/**
 * The gap that re-reading NVDA did **not** close.
 *
 * NVDA's tables are keyed by its own `Role` enum, not by the role token a web
 * page writes. Getting from `role="menuitemradio"` to `Role.RADIOMENUITEM` runs
 * through *Chromium's* mapping (`ax_platform_node_win.cc`: web role → MSAA/IA2
 * role) and only then through NVDA's IA2 table. Half that path is in a repo
 * this pin does not cover.
 *
 * That mapping was read on 2026-08-20 and it confirmed four entries the NVDA
 * side could not settle on its own — `kGenericContainer` → `IA2_ROLE_SECTION`,
 * `kMenuItemCheckBox` → `IA2_ROLE_CHECK_MENU_ITEM`, `kMenuItemRadio` →
 * `IA2_ROLE_RADIO_MENU_ITEM`, `kSwitch` → `IA2_ROLE_TOGGLE_BUTTON`. It is still
 * recorded as **pending**, because it was read from Chromium's `main` branch,
 * and an unpinned moving branch is not an artifact this package is allowed to
 * cite (constraint C8). Reading it was worth doing; calling it verified would
 * not be.
 *
 * Consequence, and it is deliberate: every claim keyed by a *role token*
 * carries this status and therefore cannot accuse. Claims keyed by an ARIA
 * attribute token (`landmarkRoles`, `aria-haspopup`) or by a state pass through
 * NVDA's source untouched and are fully verified.
 */
export const RECHECK_CHROMIUM_BRIDGE_PENDING = {
  state: 'pending',
  blockedOn:
    'a pinned Chromium checkout of ui/accessibility/platform/ax_platform_node_win.cc. The ' +
    'mapping was read from the `main` branch on 2026-08-20 and agreed with every entry checked, ' +
    'but `main` is not a pinnable artifact, so role-token claims stay out of accusation range ' +
    'until a released Chrome version is pinned alongside PIN_BROWSER_SEMANTICS',
} as const;

/**
 * Claims that are settled without a reader running.
 *
 * A word read out of a shipped string table is this. An *order* those words are
 * assembled in usually is not.
 */
export const SETTLED = { level: 'source-derived' } as const;

/**
 * The one calibration that is runnable today, on this machine.
 *
 * VoiceOver ships an AppleScript surface (`last phrase`) that returns the exact
 * rendered utterance, so its assembly order can be pinned in about an hour —
 * where NVDA and JAWS both need a Windows host and a capture harness first.
 * That asymmetry is worth stating in the data rather than in a doc, because it
 * decides which reader the project can make honest claims about first, and it
 * happens to be the reader QE uses.
 */
export const NEEDS_VO_ORDER_CALIBRATION = {
  level: 'calibrate',
  question:
    'the two ORDER EXCEPTIONS. The base order is CONFIRMED — Safari, 2026-08-16, six independent ' +
    'samples: name → state → ROLE LAST (`Notifications, off, switch`; `Details, collapsed, button`; ' +
    '`Select all, mixed, tickbox`). Two shapes still deviate and are not modelled: a LINK inverts to ' +
    'state → role → name (`current page, link, Current page link`), and a field carrying a VALUE ' +
    'leads with it (`nope, contents selected, Email, required invalid data, …`).',
  harness:
    'more samples of links and valued fields from packages/at-vocab/fixtures/voiceover-calibration.html ' +
    'in Safari — or the AppleScript capture (reference §8.10) once VoiceOver Utility → General → ' +
    '"Allow VoiceOver to be controlled with AppleScript" is enabled',
} as const;
