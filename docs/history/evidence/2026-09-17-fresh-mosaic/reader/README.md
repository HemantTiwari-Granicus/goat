# Native Safari/VoiceOver reader receipts

One final-candidate native reader attempt was run after automated terminal
results and is **unmeasured**: System Events timed out before a Safari/VoiceOver
action observation. The [raw receipt](final-candidate-escape-1.raw.json),
[receipt](final-candidate-escape-1.receipt.json), [assessment](final-candidate-escape-1.assessment.json),
and [capability probes](native-capability-probes.txt) preserve that result.
Terminal failures remain recorded; they are not waived or relabelled as a green
gate before the user-requested native diagnostic.

[native-voiceover-controls.html](../../../../../eval/mosaic/native-voiceover-controls.html)
provides unique `CAL Native Before`, `CAL Native Good`, and `CAL Native Broken`
controls for the qualification pass. Empty and stale cases are intentionally
offline receipt-validator cases: a blank `last phrase` has no reliable page
meaning, and a repeated one cannot be made fresh by a fixture.

The runner is [native-voiceover.applescript](../../../../../eval/mosaic/native-voiceover.applescript).
The launcher accepts a bounded request for one selected exact Safari fixture
URL and captures pre/post last phrase plus actual VoiceOver cursor text and
bounds. It writes an AppleScript raw JSON artifact and a sibling receipt whose
embedded observation must match that artifact's SHA-256 and parsed content.

`move-right` may become a sampled, review-required cursor observation only
when the validator finds a changed phrase, the expected selected-control cursor
token, matching supplied fixture/build/requirement/input-source identity, a
measured Safari URL and versions, and a bound raw artifact. It does not prove
complete natural action speech because VoiceOver exposes only its last phrase,
without an event identity or history.
An empty or errored capture, equal pre/post phrase, or wrong cursor stays
unmeasured. `read-current-item` is a cursor-readback probe and never certifies
the preceding action's speech. Neither result is whole-ticket readiness or a QE
verdict.

After the automated-run owners record their terminal results, write the exact
selected request JSON and invoke the bounded launcher. This user-requested
diagnostic needs no additional approval, but it must not overlap their browser
server/session:

```sh
node eval/mosaic/native-voiceover.mjs --capture selected-request.json --out docs/history/evidence/2026-09-17-fresh-mosaic/reader
```

[capture-request.template.json](capture-request.template.json) is deliberately
placeholder-only until the target executor records the exact served URL,
candidate commit, build manifest/hash, frozen requirement hash, and operator
input source. Safari measurement confirms only the front-document URL; those
other fields are supplied provenance and are labelled as such in the raw
artifact.

[MOS-1940-native-execution-contract.pending.json](MOS-1940-native-execution-contract.pending.json)
preserves the known source and helper identities while `servedBuild` and input
source remain null. Replace it with a hashed execution contract only after the
target executor records those values; it supplements the historical requirement
manifest and cannot make the driver's absent acceptance manifest present.

For MOS-1940, capture the real flow separately from any probe: closed panel,
root activation, child activation, verify the child title and focus, then one
`press-escape` request with cursor token `Primary`. If an explicit
`read-current-item` request is used, give it a different capture id and retain
its `cursor-readback` phase as a separate cursor probe. Record the raw
VoiceOver cursor text and bounds alongside DOM verification; neither token
matching nor a deliberate readback certifies complete natural action speech.

The `MOS-1940-candidate-escape.request.json` record is a superseded v5
identity retained for provenance only. Do not run it; replace it after the
final candidate's automated checks provide a new served-build identity.

[MOS-1940-baseline-server-identity.json](MOS-1940-baseline-server-identity.json)
pins the separate baseline server. Its Vite host policy requires `localhost`
on port 10041; a `127.0.0.1` URL shows Storybook's No Preview bootstrap even
though the story remains present in the baseline index.
