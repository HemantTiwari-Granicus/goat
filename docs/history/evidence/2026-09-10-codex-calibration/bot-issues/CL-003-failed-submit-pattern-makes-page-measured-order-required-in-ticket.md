# CL-003 — failed-submit catalogue pattern requires page-measured order from ticket prose

## Reproduction

After the rebuilt 35-key prompt, the authorized MOS-1910 classifier attempt
returned accepted `abstain:too-vague`. It recognized
`pattern:failed-submit-focuses-first-error` but correctly refused because the
ticket does not name the required `orderedFields` set.

`orderedFields` is a selector set used by the gate to establish which invalid
field is first. It is measured on the rendered form (`form
input:not([aria-hidden="true"])`) in the frozen ticket contract; it is not a
prose entity a reporter can truthfully provide. The catalogue currently marks
that slot as ordinary required input, so the prompt requires it from ticket
text and validation rejects a key without it.

## Evidence

- Current-catalogue result: `../MOS-1910/classify-attempt-03-result.json`
- Built-prompt proof: `../MOS-1910/catalogue-build-verification.json`
- Measured selector and its role: `../MOS-1910/param-resolution.md`
- Catalogue entry: `packages/inference/src/catalogue.ts`
- Gate parameter: `packages/gate0/src/patterns.ts`

## Expected

The classifier should receive only ticket-derived prose facts. A selector set
whose identity is supplied as a declared page-measurement fact must remain
outside untrusted ticket text, while compilation must still require an exact,
known parameter for it.

## Actual

The current prompt made a valid known pattern unclassifiable for this ticket.
The returned abstention is truthful under that contract and must remain
preserved; it cannot be manually converted into the pattern key.

## Narrow correction boundary

Marking `orderedFields` as `probedFromSubstrate` was considered and rejected as
insufficient: the generic runner currently derives only `count` parameters
from the substrate and will reject an omitted selector slot. A correction
therefore needs one of these bounded, independently reviewable paths:

1. a deterministic, pattern-specific page measurement that produces the exact
   ordered selector set with evidence; or
2. a trusted, recorded measured-selector input to the compile step after a
   valid key selection.

In either case, the key-selected schema must reject unknown or mismatched
parameters, selector values must never be accepted from the model, and the
compiled spec must bind the measured selector in its identity. Do not broaden
generic selector resolution or override the accepted abstention.

## Evidence boundary

A facts-file SHA-256 and its declared provenance identify the exact supplied
input and its claimed source. They do not independently authenticate the page
measurement, prove the selectors remain current, or establish that the ticket
passes. The browser verifier must still observe the nominated controls and the
baseline/candidate result before any ticket outcome can be claimed.

## Implemented correction

`wcag classify --live` now accepts an optional, separate `--param-facts <file>`
input. The canonical file is bound to one `ticketKey` and one `pattern:*`
candidate and contains an array of typed Gate 0 parameters plus declared
provenance. Parsing rejects an unknown ticket/key/field/parameter, a duplicate
or missing parameter, and a kind/value mismatch before provider resolution or
model invocation. The SHA-256 is computed from the exact raw bytes inside the
validator rather than trusted from the caller.

The prompt labels these as caller-supplied candidate-only facts and says that
the digest does not prove the observation. The model independently chooses a
key or abstention. If it chooses the candidate with an empty `params` object,
the host binds the exact supplied values and records `parameterOrigin`, the
facts, their digest, and provenance in the result. Model-supplied parameters
for that candidate are a terminal conflict. A different key or abstention is
validated normally and receives no binding.

## Verification

- `@wcag-bot/inference` parameter-facts tests: 11/11 passed.
- `@wcag-bot/fix-agent` live-classify tests: 17/17 passed, including pre-model
  refusal, exact binding, conflict refusal, abstention isolation, and retry
  context retention.
- `@wcag-bot/cli` tests: 53/53 passed, including missing-path and invalid-facts
  public CLI controls.
- Inference and fix-agent builds, CLI typecheck, and `git diff --check` passed.

## Status

Implemented and independently reviewed. Attempt 03 remains the truthful
abstention produced by the earlier contract and was not rewritten. After strict
facts validation, independent source review, a full dependency-closure rebuild,
and exact built-prompt preflight, authorized attempt 04 selected the supported
failed-submit pattern and bound the four declared facts. The public compiler
produced spec `df432e360f7235191690d59115cdafa3`, and that accepted artifact fed
the public drive. Classification still establishes no ticket-pass claim; the
host acceptance result remains separately governed and is recorded in
`../MOS-1910/RESULT.md`.
