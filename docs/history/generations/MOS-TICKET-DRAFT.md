# MOS ticket to file — draft, 2026-08-15

**A human files this.** It is a Jira **write**, and it is in the **MOS** project while the
authorising ticket (DMSMVR-5139) is in **DMSMVR** — a cross-project handoff no link in the
11-link chain models. The read-only transport deliberately cannot do it.

Once filed, rename the branch in `~/src/sv-mosaic`:

```bash
git -C ~/src/sv-mosaic branch -m MOS-XXXX-tooltip-keyboard-focus MOS-<n>-tooltip-keyboard-focus
```

---

## Summary

Tooltips do not appear on keyboard focus (WCAG 2.1 SC 1.4.13)

## Type / Priority

Bug · a11y. Blocks **DMSMVR-5139** (Apex). Related to **MOS-1917**.

## Description

`useTooltip`'s `anchorProps` binds `onMouseEnter`/`onMouseLeave` and nothing for focus, so a
tooltip in this library can only ever be opened with a pointer. A keyboard user who tabs to an
anchor gets nothing.

`Button` compounds it. `ButtonWithState` consumes `anchorProps` as `ref` plus the two mouse
handlers and never applies the `aria-describedby` the hook computes, so even while the tooltip is
open on hover the control has no programmatic association to it. `ButtonBase` builds an explicit
prop allowlist rather than spreading props, which is why the hook's handlers cannot reach the
element on their own.

This is why **DMSMVR-5098 passes while DMSMVR-5139 fails in the same component**: `Button` sets
`aria-label` to `props.label ?? props.tooltip`, so the tooltip text is reused as the accessible
**name**. The name is present; the tooltip as a **description**, and as visible content, never
reaches a keyboard user.

### Reproduction — measured on live Apex, `/tasks/summary/2/`

| Header action | Tooltip on hover | Tooltip on focus | AX description on focus |
|---|---|---|---|
| Edit | **yes** | no | `""` |
| Start | no | no | `""` |
| Reassign | no | no | `""` |
| More Actions | **yes** | no | `""` |

Start and Reassign have no tooltip either way, so they are not failures — which is why hover had
to be measured before calling anything a defect.

Reproduced independently against `sv-mosaic` `develop` @ `5a5bad07` with the `Button` Playground
story (`args=tooltip:string`), driving Chromium and reading the CDP accessible description:
**"Browse Mosaic has an empty accessible description on focus."**

### Relationship to MOS-1917

MOS-1917 (*"Tooltip Popper unmounts when closed, leaving dangling aria-describedby references"*,
status DEFINITION) covers a **different half** and its prescribed fix does not reach Apex on its
own:

- MOS-1917 is "the reference exists but points at nothing when closed."
- This ticket is "**there is no reference at all**, because `Button` never applies it" — and,
  separately, "focus never opens the tooltip."

Adopting MOS-1917's `keepMounted` alone gives Apex's header actions nothing to point at, because
`Button` does not set `aria-describedby` in the first place. No open MOS ticket names the missing
`onFocus`/`onBlur`.

## Proposed fix

A branch is ready locally (not pushed) with two commits and the full sv-mosaic suite green
(**727 passed / 18 skipped / 121 files**, which includes the in-suite lint and typecheck):

1. `useTooltip`: bind `onFocus`/`onBlur`; close on Escape so the content is dismissible without
   moving focus. Escape does not stop propagation, so an anchor inside a popover or dialog still
   sees the key.
2. `useTooltip`: make `aria-describedby` present only while the tooltip is open — it was
   unconditional, which is MOS-1917's dangling reference in its permanent form.
3. `Button`: compose the new handlers with any the consumer passed, and apply `aria-describedby`,
   guarded on a `<Tooltip>` actually being rendered.
4. `ControlButton` and `FormFieldNumber`: the same guard. Both spread `anchorProps` while deciding
   tooltip visibility themselves, so both advertised a description for a tooltip that was not
   rendered.
5. `ButtonProps`: add `onFocus` and `onKeyDown` beside the existing `onBlur`.

Ten new tests, plus the `#no-id-actions` acceptance case upstream.

### Verified

Measured through the same automated gate, on the real component rendered in Storybook:

| Build | Verdict |
|---|---|
| `develop` @ `5a5bad07` | **FAIL** — empty accessible description on focus |
| fix branch | **PASS** — action exposes a non-empty accessible description on keyboard focus |

## Deliberately NOT in this change — please read before accepting

- **SC 1.4.13 "Hoverable" remains broken.** The tooltip has `pointer-events: none`
  (`Tooltip.styled.tsx`) and leaving the anchor closes it immediately, so a pointer cannot travel
  onto the content. This change closes the keyboard-focus half only; it does **not** make the
  library 1.4.13-conformant.
- **Six consumers anchor tooltips to elements that are not focusable at all**, so no tooltip fix
  reaches a keyboard user there until they get a focusable anchor. Each needs its own decision
  (tabindex? a real button? is the tooltip the only carrier of that information?):
  `DataViewTh`, `ContentFieldTooltip`, `StyledOptionLabel`, `FieldWrapper/Label` (SVG icons),
  `MainMenuItem` (a `div`), `DataViewPrimaryFilter` (a `span`).
  **This is probably worth its own ticket** — it is a larger and more valuable defect than the one
  above.
- **`FormFieldNumber.test.tsx` is `describe.skip` for the entire file** (17 tests, pre-existing).
  The `FormFieldNumber` change above is therefore not covered by a running test. Un-skipping it was
  out of scope, but the gap is real.
