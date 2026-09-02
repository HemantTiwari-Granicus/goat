# `@wcag-bot/project-profile`

North-star §6: *"no pipeline stage may hardcode project knowledge ... onboarding a project means
writing a profile, nothing more."* This package is that profile, as a type, a validator and a
derived story index.

## Why it was built

The 2026-08-25 MOS-1850 re-run had no profile. `grep ProjectProfile packages/` returned nothing.
Two things followed, and both cost money:

1. The storybook path, the build command and the test command were typed into the fix prompt **by
   hand**. A prompt nobody can regenerate makes every number measured from it a statement about a
   prompt that is not in version control.
2. The seat had no map of which stories render a Checkbox. It spent rounds 1 and 2 — **$1.53 and 15
   minutes** — inside `FormFieldCheckbox`, because that is the phrase in the ticket title, and never
   looked at the standalone `Checkbox` story that composes it. Its abstention then claimed the
   defect could not be graded through any story. That was false, and
   `components-checkbox--playground` is the story that falsifies it.

## Onboarding a project

Add one JSON file to `profiles/`. Nothing else.

```bash
node -e "import('@wcag-bot/project-profile').then(m => console.log(m.loadProfile('sv-mosaic')))"
```

A malformed profile is a typed `ProfileError` naming every failing field, never a
partially-populated object.

## The field that has no default

`ui.substrate.watchesSource`. Required, boolean, no default.

`packages/runner` waits for the served app to catch up after a write, on the stated assumption that
*"a dev server rebuilds on its own schedule"*. Mosaic does not work that way: `packages/storybook`
depends on `@simpleview/sv-mosaic: workspace:*`, whose `exports` resolve to `dist/esm`, and neither
`vite.config.ts` nor `.storybook/main.ts` aliases the package to `src`. Storybook serves **prebuilt**
output and `build:esm` is a manual step.

A default of `true` would be the defect shape CLAUDE.md names — *optional, with a safe-looking
default* — and its cost is concrete: the runner waits for a rebuild that never happens and reports a
fail-closed verdict against a fix that is real. So the schema refuses a profile that omits the field,
and refuses one that says `false` without naming the `rebuild` command.

## The story index is derived, never written

`buildStoryIndex` walks the stories directory and reads CSF with regexes, not a parser. That limit is
stated rather than hidden: a file it cannot read appears in `skipped` with a reason, so the index's
silence never has to be interpreted.

Measured on the real checkout, 2026-08-25: **61 files read, 88 stories, 108 components, 0 skipped.**

Three signals associate a story with a component, and each association records which one fired:

| reason | meaning |
|---|---|
| `title` | the CSF title's last segment names the component |
| `filename` | the story file is named after the component |
| `import` | the story file imports the component from the library |

All three are needed. `FormFieldCheckbox.stories.tsx` does not import `FormFieldCheckbox` at all — it
renders a `Form` with a field def — so an import-only index would miss it. A title-only index would
miss every story that merely uses a component.

`componentsMatching(index, 'checkbox')` returns `Checkbox`, `CheckboxList`, `FormFieldCheckbox` and
`FormFieldCheckboxInputSettings`. Returning more than the ticket's own phrase is the point.

## Story ids are checked against ground truth

`toStoryId` reimplements Storybook's sanitizer. It is tested against two ids the acceptance oracle
really loaded — `components-checkbox--playground` and `formfields-formfieldcheckbox--playground` —
rather than against documentation. A wrong id sends the oracle to a page that does not exist, and
that failure reads as a page defect.
