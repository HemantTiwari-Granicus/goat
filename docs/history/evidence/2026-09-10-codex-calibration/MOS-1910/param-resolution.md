# MOS-1910 public parameter resolution

This packet prepares the public classifier and acceptance seam for MOS-1910. It
does not contain a classifier result. Sol owns the future `wcag classify --live`
execution and must preserve its raw stdout/stderr and accepted response if the
provider returns one.

## Inputs and provenance

- Ticket text passed to the classifier: `classify-ticket.txt`, reconstructed from
  the live Jira description and latest acceptance comment in the saved full
  intake. The older description-only classifier input remains preserved at
  `docs/history/evidence/2026-09-09-batch/MOS-1910/ticket.txt`.
- Structured ticket record: `ticket.json`; its live Jira provenance is
  `../intake/MOS-1910-live-jira-raw.txt` and `../intake/MOS-1910-full-intake.json`.
- Public profile copy: `profile.json`, sourced from
  `packages/project-profile/profiles/sv-mosaic.json`.
- Current-develop substrate: `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10`,
  branch `MOS-1910-codex-calibration-2026-09-10`, base `d088069214f0b70e2fdd34b506132b81d180d401`.
- Story: `components-form--validators`, served from the built Mosaic package.
  The authoritative fresh baseline was measured on port 10002 before any target
  edit. See `../mosaic-baseline-fresh-observation.json` and
  `../mosaic-baseline-selector-contract.json`.

Run the classifier only through this public command, from the goat checkout:

```sh
WCAG_BOT_PROVIDER=codex-cli WCAG_BOT_CODEX_MODEL=gpt-5.6-sol \
pnpm exec wcag classify --live --ticket-key MOS-1910 \
  --ticket docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/classify-ticket.txt \
  --json
```

This command reads plain ticket text. `ticket.json` is the structured intake
record for reproducibility and drive setup; it is not an already accepted
classifier envelope.

The one authorized invocation on 2026-09-10 is preserved in
`classify-command.txt`, `classify-stdout.json`, `classify-stderr.log`, and
`classify-run-meta.json`. It exited 1 before inference because the Codex
adapter's empty scratch directory was rejected as untrusted; the adapter did
not pass `--skip-git-repo-check`. Codex emitted no JSONL usage event, so no
model spend was observed. That attempt produced no classifier judgment; this
worker retried only after the bounded adapter correction and independent review.

The first post-correction retry (attempt 02) is preserved separately in
`classify-attempt-02-command.txt`, `classify-attempt-02-stdout.json`,
`classify-attempt-02-stderr.log`, and `classify-attempt-02-meta.json`; its
result is valid only for the stale 34-key prompt and is retained as
`classify-result.json`. It exited 0 with accepted `abstain:no-key`, measured
token usage, and provider-reported USD unavailable.
The public CLI exposes the parsed result rather than the provider's raw JSONL
event stream; no non-public bypass was used.

After rebuilding the full dependency closure and verifying the imported
35-key prompt, attempt 03 is preserved in
`classify-attempt-03-command.txt`, `classify-attempt-03-stdout.json`,
`classify-attempt-03-stderr.log`, and `classify-attempt-03-meta.json`. It exited
0 with accepted `abstain:too-vague`: the model matched the new pattern but
correctly reported that the ticket does not name the required `orderedFields`
set. Its result is not a compile key; no compile or drive was run.

## Gate 0 key and measured params

The local catalogue key wired for this requirement is
`pattern:failed-submit-focuses-first-error`. Its required params are exactly
`form`, `submit`, `errorTarget`, and `orderedFields`. The values below come from
the recorded DOM probe, whose replayable source is
`probe-selector-contract.mjs`; the raw contract is
`../mosaic-baseline-selector-contract.json`.

| param | measured value | purpose |
| --- | --- | --- |
| `form` | `form` | the native form containing the fields and Save control |
| `submit` | `form button[aria-label="Save"]` | the unique Save submit control inside the form |
| `errorTarget` | `#email-input` | later invalid target in the differentiated keyboard arm |
| `orderedFields` | `form input:not([aria-hidden="true"])` | stable mounted field order; first five IDs are `required-input`, `email-input`, `slow-input`, `number-input`, `url-input` |

The empty-field control uses the same compiled key with `errorTarget` set to
`#required-input`; it has no fill setup and is retained as an independent
mouse control. No selector is inferred from prose, and no static selector is
invented.

The typed measured-facts handoff is
`parameter-facts.json`. It records the candidate key, exact CSS values and
match counts, both control arms, the five observed ordered field IDs, source
SHA, Storybook URL, observation time, and replay evidence. These facts are
trusted operator context for parameter binding after a key is selected; they
do not alter the accepted attempt-03 `abstain:too-vague` result.

## Substrate setup and acceptance contract

The differentiated keyboard case must carry this setup, in this order:

```json
[
  { "do": "fill", "selector": "#required-input", "value": "ok" },
  { "do": "fill", "selector": "#email-input", "value": "bad" },
  { "do": "focus", "selector": "form button[aria-label=\"Save\"]" }
]
```

The final focus step is required because filling Email leaves Email focused;
the G6 gate rejects that stale target focus as evidence. The gate then submits
with Enter on the focused Save button, requires Email to become
`aria-invalid="true"`, and requires `document.activeElement` to be exactly
`#email-input`. The independent mouse arm starts with no setup, clicks Save,
requires Required to become invalid, and expects focus on `#required-input`.

The browser contract measures focus movement and invalid-field exposure. An
invalid state observed after trusted Save activation may be preexisting; the
gate labels that state rather than claiming it was newly exposed. Focus passing
does not establish the full SC 3.3.1/SCR32 requirement for textual error
identification or speech; independent screen-reader verification remains open.

## Operator handoff

Sol is the operator for the classifier and subsequent drive. Do not run either
model-backed command from this preparation worker. After provider review, Sol
may use the accepted classifier response to compile a spec with the four
measured params and preserve that response in the ticket evidence directory.
The acceptance profile port is 10021; Storybook must be rebuilt after a target
source change because the profile sets `watchesSource: false`.

For the accepted `pattern:failed-submit-focuses-first-error` case, the
non-model compile input is recorded in `compile-input.json` with the exact
ticket body already populated. Run it only after the classifier accepts this
key:

```sh
pnpm exec wcag compile --input \
  docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/compile-input.json \
  --out docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/spec.json --json
```

The resulting `spec.json` is operator output and must not be created or called
accepted by this preparation worker. The three setup steps are intentional:
the first two establish Required=ok and Email=bad, and the final step moves
focus to Save before the gate submits. The empty Required case is a separate
control and needs its own setup-free spec or operator run.

The fill substrate extension is schema `do: "fill"` with a strict locator and
string `value`. Its independent setup tests are 5/5; the spec identity tests
are 34/34. The corrected filled later-field gate control passes. A separate
adversarial omission of the final focus step remains an intentional
INCONCLUSIVE control because G6 rejects stale target focus.
