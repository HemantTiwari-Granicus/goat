# `@wcag-bot/cli`

`wcag` — the same operations as the MCP server, for people not in an editor.

It calls `@wcag-bot/mcp-server`'s operations directly and adds nothing of its own beyond argument parsing
and exit codes. One implementation, two front ends: a refusal cannot be softer in a terminal than it is
in an editor.

```bash
pnpm install && pnpm build
node packages/cli/dist/cli.js help
```

```
wcag keys                                    the 33-key namespace
wcag prompt [--ticket <file>]                the classifier prompt, verbatim
wcag classify --ticket-key <id> --answer <file|->
wcag compile --key <k> --param <n=v> ... --ticket-key <id> --ticket-url <u>
             --ticket-title <t> --url <substrate> [--out <file>]
wcag verify --spec <file> [--engine chromium|firefox|webkit] [--headed]
wcag run --input <file> [--fixer <module>]
wcag mcp                                     start the stdio MCP server
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The positive outcome: accepted (**including an abstention**), compiled, PASS, PR-READY. |
| 1 | A definite negative outcome to act on: a refused classification, a Gate 0 refusal, FAIL. |
| 3 | The oracle could not look, or the pipeline is not installed: INCONCLUSIVE, substrate error. |
| 2 | The command was used wrongly. |

**3 is not 1.** "I could not look" is never a pass and it is never a fail either; collapsing it into a
generic non-zero is how an infrastructure failure gets attributed to the code.

## There is no model here

`wcag classify` **validates** an answer; it does not produce one. There is no API key, no network call and
no arm that asks a model anything. Get the answer from a model however you like — `wcag prompt` prints
exactly the text to give it — and feed it back through `classify`, which applies the same budget and the
same catalogue membership test the MCP path uses.

```bash
node packages/cli/dist/cli.js prompt --ticket ticket.txt > request.md
# ... a model answers into answer.json ...
node packages/cli/dist/cli.js classify --ticket-key DMSMVR-4569 --answer answer.json
```
