# ADR 0001 — Node/TypeScript for the oracle and codemods

**Status:** accepted · **Date:** 2026-08-11

## Decision

The core (`a11y-verify`, `aria-at-data`, codemods, MCP server) is Node + TypeScript.
The calibration/eval harness stays Python.

## Why

Not a preference — largely forced by where the work has to execute.

**1. Four of seven gates run inside the browser page.** axe-core, `@guidepup/virtual-screen-reader`,
IBM `accessibility-checker` and `dom-accessibility-api` are JS libraries injected into the page. No
native port exists in any language. `axe-core-python` / `-ruby` / `-maven` are not reimplementations:
they ship the identical JS bundle and inject it via a driver. JS executes regardless of host language;
the only choice is whether the orchestrator sits on the same side of that boundary.

Playwright (first-class Python/Java/.NET bindings) and CDP (a wire protocol) are genuinely portable —
but they are the two pieces that would *not* have driven the decision either way.

**2. The 35 codemods rewrite TSX/JSX/HTML.** ts-morph, jscodeshift and the TypeScript compiler API are
the mature tools and are themselves TS. From another language this becomes a Node subprocess or a
weaker parser — for 38.5% of the delivered value (docs/build.md §I.4).

**3. Distribution matches the hosts.** MCP servers install as `npx <pkg>` in Cursor and Claude Code;
Python equivalents need uv/pipx. Target repos are web frontends that already have Node, so the bot can
be a devDependency.

## What this costs

- **Stats/eval ergonomics.** Python is better for the 1,134-case ACT calibration and the metrics work.
  Mitigated by keeping that harness in Python — it only consumes the oracle's JSON output, which is a
  clean process seam, not a compromise.
- **No single-binary distribution.** Consumers need a Node runtime.

## What would reverse this

- **A hard single-binary requirement** for Python/Java/Ruby shops → Go or Rust wrapping an embedded
  runtime. Buys static distribution, pays FFI complexity across the most intricate part of the system.
- **Target repos that are not JS** (Django templates, Rails views, JSP). The in-page-JS argument
  survives unchanged, but the codemod argument mostly collapses and the transform layer needs a
  different design. **This is the open question — see ARCHITECTURE §13.**

## Not considered seriously

Go/Rust for the core: would still embed or subprocess Node for axe, the simulator, and the codemods,
so the JS boundary is not removed — only relocated to the least convenient place.
