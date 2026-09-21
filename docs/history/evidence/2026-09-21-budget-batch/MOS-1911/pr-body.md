The Form section sidebar rendered an unnamed navigation landmark. SideNav now accepts an optional `label`, and Form supplies `Form sections`, allowing assistive technology to distinguish this sidebar from other navigation regions.

Validation: 726 unit tests passed (18 skipped), ESM build and diff hygiene passed. Chromium and WebKit report the expected navigation name. Browser checks cover section activation, a single-section Form without the sidebar, and standalone SideNav without a label. Added a regression for a consumer-supplied name.

Native Safari 27 / VoiceOver 10 AppleScript traversal reproduced the baseline “navigation” and candidate “Form sections navigation” announcements, with matching VoiceOver cursor text. GOAT's target assertions pass, but whole-ticket acceptance remains partial because regression contrast identities are inconclusive and the required acceptance manifest is absent. Keep this PR in draft for QE.

GOAT used one Codex GPT-5.6 Luna fix call: estimated $0.0301 at standard token rates, $0.0572 with conservative long-context rates. This is a token estimate, excludes operator-session/historical usage, and is not measured billing.

Jira: https://jira.granicus.com/browse/MOS-1911
