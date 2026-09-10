# CL-002 — live classifier used a stale inference catalogue

## Reproduction

The source catalogue contains `pattern:failed-submit-focuses-first-error` in
`packages/inference/src/catalogue.ts`, added for MOS-1910.  The public command
used for the authorized retry was `pnpm exec wcag classify --live ...`.

At the time of that call, `packages/inference/dist/catalogue.js` did not contain
that key and had a 2026-09-09 23:22:55 modification time, while the source
entry was 2026-09-10 02:41:50. `@wcag-bot/cli` resolves workspace packages
through their published `dist` exports, so the model received the stale
catalogue. Its accepted result says exactly that no key expresses failed-submit
focus behavior. A later local build may make the current dist file contain the
key; it cannot change the prompt already sent.

## Expected

A live classification must use the same catalogue revision that the operator
has declared available for the ticket. If the public CLI's built dependencies
are stale, the command must refuse before invoking the model, or the required
build must happen and be recorded before the invocation.

## Actual

The retry exited 0 with an accepted `abstain:no-key`, although the current
source catalogue defines the relevant pattern. The response is a valid answer
to the stale prompt, but cannot establish a classification result for the
current MOS-1910 catalogue.

## Impact

The retry spent measured tokens but cannot authorize compilation or a target
fix against the current pattern. Do not treat its accepted abstention as a
current-catalogue judgment. The frozen non-model contract remains separate
evidence only.

## Evidence

- Retry result: `../MOS-1910/classify-attempt-02-stdout.json`
- Requested model and provider identity: `../MOS-1910/classify-attempt-02-meta.json`
- Current source key: `packages/inference/src/catalogue.ts`
- Stale built entry observed before the retry: `packages/inference/dist/catalogue.js`

## Remediation proof

The dependency closure was rebuilt before any further model invocation:

```sh
pnpm --filter @wcag-bot/cli... build
```

The raw successful build is preserved in
`../MOS-1910/dependency-closure-build.log` with exit code 0. The resulting
source/dist/prompt hashes and imported workspace prompt check are in
`../MOS-1910/catalogue-build-verification.json`. The public prompt captured
after the build says `35 keys` and includes
`pattern:failed-submit-focuses-first-error`; the imported
`@wcag-bot/inference` `CLASSIFIER_PROMPT` has the same key at the same offset.
The stale attempt-02 result remains preserved and is valid only for its stale
34-key prompt.

## Status (updated after attempt 03)

The stale bundle was corrected locally by the recorded dependency-closure
build. The independent attempt-03 public classifier call then used the rebuilt
35-key prompt and recognized
`pattern:failed-submit-focuses-first-error`, but accepted
`abstain:too-vague` because the ticket did not provide the required
`orderedFields` parameter. That is a parameter-binding limitation recorded
separately in CL-003; it is not a stale-catalogue result and does not authorize
compile or drive.

Attempt-02 remains preserved as an accepted `abstain:no-key` result conditioned
on the stale 34-key prompt. Attempt-03 is preserved separately at
`../MOS-1910/classify-attempt-03-result.json`. Both calls used
`codex-cli`/`gpt-5.6-sol`, one invocation each. Their measured token fields
sum to input 30,293, output 250, cached-input 21,248, and zero cache-write
tokens. USD remains unavailable for both calls because the Codex JSONL stream
does not publish cost. This record documents the operational build correction
only; it does not claim an automated stale-build detector.
