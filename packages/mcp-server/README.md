# `@wcag-bot/mcp-server`

The stdio MCP server. Five tools, no API key, no LLM SDK, no network.

The one model-shaped step — turning ticket prose into a compile key — is performed by the **host's**
model, the agent already running in your editor. This server hands over the prompt and the catalogue,
and then validates what comes back. See PHASE3 §6 for why sampling and elicitation are both out.

```
wcag_classify_ticket        step 1: the classifier prompt + the 33-key catalogue for one ticket
wcag_submit_classification  step 2: the model's key, validated server-side against the catalogue
wcag_compile_spec           a key + selectors → a frozen, validated AssertionSpec (Gate 0)
wcag_verify_spec            run the oracle against a live substrate → PASS / FAIL / INCONCLUSIVE
wcag_run_ticket             the 12-step pipeline (packages/runner), rendered
```

## Install it in a host

Build first — the config points at `dist/`, and tests run against `dist/` too:

```bash
pnpm install && pnpm build
```

### Claude Code

Checked in at the repo root as **`.mcp.json`** (project scope, shared with anyone who clones the repo):

```json
{
  "mcpServers": {
    "wcag-bot": {
      "command": "node",
      "args": ["packages/mcp-server/dist/server.js"]
    }
  }
}
```

Open Claude Code in this directory and approve the server when prompted; `/mcp` lists it and its tools.
For a *user*-scoped install instead of a checked-in one:

```bash
claude mcp add wcag-bot --scope user -- node /absolute/path/to/packages/mcp-server/dist/server.js
```

The relative path in `.mcp.json` resolves against the directory the editor was opened in. Use an absolute
path if you open a subfolder of the repo.

### Cursor

Checked in at **`.cursor/mcp.json`** — the same object, which is the point: host-as-classifier needs
nothing but ordinary tool calls, so one config shape works in both.

```json
{
  "mcpServers": {
    "wcag-bot": {
      "command": "node",
      "args": ["packages/mcp-server/dist/server.js"]
    }
  }
}
```

Cursor requires an explicit approval before it will load a project-scoped server. In the app: Settings →
MCP → enable `wcag-bot`. From Cursor's CLI:

```bash
cursor-agent mcp enable wcag-bot
cursor-agent mcp list-tools wcag-bot
```

For a global install, put the same entry in `~/.cursor/mcp.json`.

### What was actually verified, and what was not

| Claim | Evidence |
|---|---|
| The server starts, handshakes, lists tools and answers `tools/call` over stdio | **Verified.** Driven as a spawned child process, exactly as a host runs it — `test/server-process.test.ts`, plus a manual session recorded in the Track C report. |
| Cursor finds this config and offers the server | **Verified.** `cursor-agent mcp list` in this directory reports `wcag-bot: not loaded (needs approval)` — it read `.cursor/mcp.json`. |
| Cursor loads it and lists its tools | **Not verified.** That needs `cursor-agent mcp enable wcag-bot`, which writes to your Cursor approval list; that is your call to make, not the build's. One command, above. |
| Claude Code loads this config | **Not verified here.** No `claude` binary was on `PATH` in the environment this was built in. The `.mcp.json` shape is the documented project-scope one and the command line it produces is the one that was driven by hand. |

Nothing about the handshake is host-specific, which is the reason the wiring was chosen: two ordinary
tools that behave the same in both.

## The flow, in an editor

1. `wcag_classify_ticket` with the ticket id and text → you get the prompt and the catalogue.
2. You (the model) decide **one** key. If none of them states what the ticket reports, the answer is
   `abstain:no-key`, `abstain:too-vague` or `abstain:ambiguous` — a correct answer, not a failure.
3. `wcag_submit_classification` → the server validates it. Accepted, one retry for an unreadable
   envelope, or a terminal refusal. **A rejected key buys no retry**: re-answering until the key lands
   inside the catalogue is how an honest abstention becomes compliance.
4. Resolve the prose params to selectors (caller-supplied wins; otherwise by role + accessible name on
   the live page; ambiguity escalates), then `wcag_compile_spec`.
5. `wcag_verify_spec`, or `wcag_run_ticket` for the whole pipeline.

## Things that will look like bugs and are not

- **No `enum` on `wcag_submit_classification.key`.** Deliberate, and pinned by a test. MCP tool input
  schemas are descriptive: the host does not validate the model's call before it arrives, so an enum
  guarantees nothing — and an enum of the 30 valid keys cannot express "none of these apply", so a ticket
  with no key would get a confident, in-list, wrong answer.
- **A refusal is not `isError`.** Hosts render `isError` as a failed call, and a model's reaction to a
  failed call is to try again with different arguments — which is exactly the loop above.
- **Calling `wcag_classify_ticket` again does not reset the budget.** A closed session stays closed.
- **`wcag_run_ticket` has no default fixer.** The runner takes it as an injected dependency so the
  transform layer can be replaced; pass `fixerModule` or set `WCAG_BOT_FIXER`.
- **`intendedScope` is required and `null` is a real value.** It is what the non-regression gate exempts.
  A default here would reintroduce the guess that produced a verified-nothing PASS.

## Environment

| Variable | Effect |
|---|---|
| `WCAG_BOT_RUNNER` | Module specifier for Track A's runner. Tried before `@wcag-bot/runner`. |
| `WCAG_BOT_FIXER` | Module exporting the fixer to inject. No default. |

No credential is read from the environment, and none will be.
