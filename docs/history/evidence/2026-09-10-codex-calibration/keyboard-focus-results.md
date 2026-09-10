# Native keyboard focus-after-submit controls

Run: `node docs/history/evidence/2026-09-10-codex-calibration/run-keyboard-focus-controls.mjs`.
Raw output: `keyboard-focus-observation.json`.

Every case loaded a fresh offline page and reset focus to a named visible control before a key was
sent. This is native browser keyboard evidence. It is not a reader transcript.

| Engine | Ordinary Tab after explicit reset | Good Enter-submit | Broken Enter-submit | Good failed-submit | Broken failed-submit |
|---|---|---|---|
| Chromium 151.0.7922.34, headless | `tab-start → tab-one → tab-two` | `good-submit → good-result`; result visible | result visible; focus remains `bad-submit` | Save → first invalid field; both errors exposed | errors exposed; focus remains Save |
| Chromium 151.0.7922.34, headed | `tab-start → tab-one → tab-two` | `good-submit → good-result`; result visible | result visible; focus remains `bad-submit` | Save → first invalid field; both errors exposed | errors exposed; focus remains Save |
| Firefox 153.0, headless | `tab-start → tab-one → tab-two` | `good-submit → good-result`; result visible | result visible; focus remains `bad-submit` | Save → first invalid field; both errors exposed | errors exposed; focus remains Save |
| WebKit 26.5, headless | `tab-start → tab-one → tab-two` | `good-submit → good-result`; result visible | result visible; focus remains `bad-submit` | Save → first invalid field; both errors exposed | errors exposed; focus remains Save |

The positive and broken controls establish both directions for a focus-after-submit ticket such as
MOS-1910. The error pair specifically requires both fields to become invalid and requires focus to
land on the first field, making a result that merely scrolls/reveals errors a negative control. The
intended ticket contract must still use its real Storybook target, baseline arm, and fix arm. This
control does not establish body-focus entry, positive-`tabindex` order, Safari, or VoiceOver behavior.
