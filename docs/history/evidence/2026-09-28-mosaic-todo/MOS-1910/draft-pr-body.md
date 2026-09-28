Resolves [MOS-1910](https://jira.granicus.com/browse/MOS-1910): after a failed form submission, the shared `Form` effect consumes the one-shot `moveToError` request, preserves scrolling to the first mounted invalid field, and schedules focus on its input. Consuming the request prevents later validation updates from stealing focus, while a later failed submission can request focus again.

Validation on current base `d4fc3a766`:

- Focus regression suite: 4 passed.
- Full Mosaic suite: 732 passed, 18 skipped (121 test files passed; one skipped).
- Public browser oracle: baseline exact focus FAIL → candidate PASS for `#email-input` after trusted Enter submission.
- Independent review approved the scoped source/test patch and fresh-base evidence.

The browser result is narrow focus evidence. It does not establish textual error identification or native screen-reader speech. The historical full drive remains INCONCLUSIVE because of the same unresolved axe contrast `bgOverlap` result on baseline and candidate; the fresh narrow verify is PARTIAL because it has no trusted acceptance manifest. These limits are retained in the campaign evidence.
