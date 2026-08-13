# Demo — install, drive it from the CLI, then use it in Cursor

Every command below was executed on this machine; the output shown is the real output.
Total time from clone to a verified defect: about two minutes.

---

## 1. Install

```bash
pnpm install && pnpm build
```

Then put `wcag` on your PATH. `pnpm link --global` fails here because pnpm's global bin
(`~/Library/pnpm/bin`) is not on PATH and fixing that rewrites your shell config. `~/.local/bin`
already is on your PATH — it is where the `sv` wrappers live — so symlink into it instead:

```bash
ln -sf "$PWD/packages/cli/dist/cli.js" ~/.local/bin/wcag
```

```bash
wcag --help
```

---

## 2. Drive it from the terminal

**See the key namespace.** 33 keys: 23 ACT rules, 7 behaviour patterns, 3 abstentions. The abstentions are
first-class answers, not error paths — a closed enum with no way to say *"none of these apply"* forces a
confident wrong answer on exactly the tickets that should escalate.

```bash
wcag keys
```

**Compile a ticket's rule into a frozen spec.**

```bash
wcag compile --key act:97a4e1 \
  --ticket-key DMSMVR-4569 \
  --ticket-url "https://jira.granicus.com/browse/DMSMVR-4569" \
  --ticket-title 'Notes "+" button has no label' \
  --url "file://$PWD/eval/phase2/fixtures/tickets.html" --kind page \
  --target '#t4569 button.add' \
  --out /tmp/demo-spec.json
```

```
COMPILED — specId 8bd35be90be3fd93dbf6b314070a047d → /tmp/demo-spec.json
```

**Verify it.** The spec reproduces the reported defect:

```bash
wcag verify --spec /tmp/demo-spec.json
```

```
FAIL — specId 8bd35be90be3fd93dbf6b314070a047d (26ms, chromium, …/tickets.html)
  G2a  fail         1 assertion(s)
  fail  hasAccessibleName — name: expected to match /.+/, got ""; 4 of 4 nodes failed
```

Note **4 of 4 nodes** — the ticket named one button and the rule found four. That is COMPLETENESS §2's
finding in one line: the ticket systematically understates the fix.

**Run a whole ticket through all twelve steps.**

```bash
node eval/phase5/run.mjs

# And the fix side: every transform against the W3C ACT corpus, FAIL must become PASS.
# Exits non-zero on any regression.
node eval/phase4/verify-transforms.mjs
```

```
7 PR-READY / 3 escalated / 0 false PASSes
```

---

## 3. Use it in Cursor

The server is already registered (`.cursor/mcp.json`) and approved:

```bash
cursor-agent mcp list
```

```
wcag-bot: ready
```

```bash
cursor-agent mcp list-tools wcag-bot
```

```
Tools for wcag-bot (5):
- wcag_classify_ticket · wcag_submit_classification · wcag_compile_spec
- wcag_verify_spec · wcag_run_ticket
```

**No API key is involved.** The one model-shaped step — prose → key — is done by *Cursor's own model*.
The server hands it the catalogue, the model answers, and the server validates that answer against the
catalogue before anything compiles. MCP tool schemas are descriptive, not prescriptive: nothing checks the
model's call before it reaches the server, so that server-side validation is the only enforcement there is.

### Try this in Cursor

> Use the wcag-bot tools. Triage this ticket and tell me which key it is and why:
> *"Plus button next to Notes has no label. The summary Card header + button does not indicate its purpose."*

Cursor calls `wcag_classify_ticket`, reads the catalogue, answers with a key, and submits it to
`wcag_submit_classification`, which either accepts it or refuses it with a reason.

**Then try one it should refuse**, which is the more informative half:

> Same tools. Now triage: *"The reports page feels clunky and slow on mobile."*

The correct answer is `abstain:too-vague`, and it should say so rather than reaching for the nearest key.

---

## Using it on another repo (e.g. Apex)

`.cursor/mcp.json` uses a **relative** path, so it only resolves when Cursor's workspace root is this repo.
To use the bot while working *in another project*, register it globally with an absolute path. Generate
the entry rather than typing it — a hand-written absolute path is correct for exactly one checkout
location and silently wrong after any move:

```bash
node packages/mcp-server/scripts/print-host-config.mjs
```

That prints, for this checkout:

```json
{
  "mcpServers": {
    "wcag-bot": {
      "command": "node",
      "args": ["/Users/shrinivas.shah/Wcag bot/packages/mcp-server/dist/server.js"]
    }
  }
}
```

Paste it into `~/.cursor/mcp.json` (Cursor) or `~/.claude.json` (Claude Code), **merging** the `wcag-bot`
key if an `mcpServers` object is already present. `dist/server.js` is a build artefact, so `pnpm build`
must have run — the script refuses rather than printing a path to a file that is not there.

---

## What the demo does not show

- **Verifying a live app behind a login.** `PlaywrightSubstrate` calls `newContext()` with no options, so
  it carries neither a stored session nor an ignored TLS error. The live-Apex run injected its own
  `openSession`; the library still needs this. See [PHASE5.md](./PHASE5.md) §Live Apex.
- **A fix landing in Apex.** The write path to real source is wired and scope-checked, but the one live
  defect found (36 unlabelled grid checkboxes) has no transform, so the bot correctly refused.
