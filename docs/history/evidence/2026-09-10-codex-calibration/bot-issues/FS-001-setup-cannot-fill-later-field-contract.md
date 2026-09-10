# FS-001 — Setup could not prepare MOS-1910's later-invalid-field contract

## Reproduction before the extension

The frozen MOS-1910 eligibility record requires filling Required with `ok` and
Email with `bad`, then pressing Enter to prove that Email, not Required, is the
first invalid field. `AssertionSpec` setup supported only click, focus, hover,
press, setProp, and waitFor. It had no deterministic value-entry action.

Without a fill action, the browser gate could only exercise the empty-form
first-field control. That leaves the ticket's keyboard/later-field contract
unrepresentable and tempted a replacement with arbitrary script setup.

## Impact

The bot could not encode the second MOS-1910 observed browser control through
the compiled spec and reset path. This is a harness coverage defect, not a
claim that the Mosaic implementation or a screen reader failed.

## Resolution

Add the bounded `SetupStep` shape:

```ts
{ do: 'fill', selector: string, value: string }
```

The browser substrate uses Playwright's strict `locator(selector).fill(value)`;
it permits empty strings but refuses missing, duplicate, hidden, and read-only
controls. It does not expose arbitrary JavaScript evaluation. Replay resets
must execute the same fills for each arm. Because fill focuses the field it
writes, a focus gate's setup must end on a non-target control (the MOS fixture
uses an explicit submit focus) before it treats target focus as submit evidence.

## Replay

```sh
pnpm --filter @wcag-bot/assertion-spec exec vitest run test/spec.test.ts
pnpm --filter @wcag-bot/a11y-verify exec vitest run test/setup-fill.test.ts test/failed-submit-focus.test.ts
```

## Status

Implemented and independently reviewed on 2026-09-10. The schema accepts the
typed string-valued setup step and binds its value into the frozen spec
identity. The browser-substrate controls cover one exact editable target,
including an empty value, and refusal of missing, duplicate, hidden, and
read-only targets. The compiled later-field focus control uses the reviewed
`Required=ok`, `Email=bad`, then `focus Save` sequence; the omitted final-focus
control remains an intentional stale-focus INCONCLUSIVE result.

This closes the setup representability defect only. It does not establish a
screen-reader utterance or turn the MOS-1910 campaign outcome into PASS. The
retained focused-run summary and raw log are
[`m0-and-reader-guard-results.md`](../m0-and-reader-guard-results.md) and
[`m0-and-failed-submit-regression.log`](../m0-and-failed-submit-regression.log).
