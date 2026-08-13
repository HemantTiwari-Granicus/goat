# Experience ledger

Append-only JSONL records of completed `wcag run` outcomes. **Verification never
reads this directory** (LEARNING.md §0). Activation is explicit:
`--ledger <dir>` or `WCAG_BOT_LEDGER`, plus `--target-repo <slug>` /
`WCAG_BOT_TARGET_REPO`. Absent means off.

## Layout

```
ledger/
  <targetRepo>/
    records.jsonl
```

One namespace per target repo so patches cannot leak across tenants. This tree
is git-tracked in the bot repo while there is no remote publish story; revisit
at publish (LEARNING.md §8 decision 1).
