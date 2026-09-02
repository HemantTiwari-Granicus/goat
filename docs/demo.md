# Demo — install, then the full loop from a terminal

Every command block below is real output, captured on this machine on 2026-08-13 at commit `a75eae6`
(see `git log --oneline -1`). Trimmed only where marked `[...]`; nothing here is invented. `specId`
values are never pinned — they hash the compiled spec, which embeds an absolute `harnessUrl`, so the
value varies by checkout path (`grep -n specId` this file to confirm: it won't find one).

---

## 1. Install

Full per-OS instructions live in [docs/INSTALL.md](./INSTALL.md) — macOS and Linux are both
execution-verified natively; Windows via WSL2 is the recommended path (see
[decisions/0004](./decisions/0004-platform-support.md) for why, and the browser-install command that
Linux/WSL2 need). Quick start once your platform's prerequisites are met:

```bash
pnpm install && pnpm build
ln -sf "$PWD/packages/cli/dist/cli.js" ~/.local/bin/wcag   # macOS/Linux; docs/INSTALL.md covers WSL2
node packages/cli/dist/cli.js --help
```

```
wcag — WCAG fix bot, from a terminal

  wcag keys [--json]
      The 33-key namespace: 23 act:*, 7 pattern:*, 3 abstain:*.
  [...]
  wcag run --input <file> [--fixer <module>] [--json]
      The full 12-step pipeline (packages/runner, owned by Track A). [...]
  wcag jira-pull --fixtures <dir> --key <ISSUE> --base-url <url> [--out <file>]
      Fetch one Jira issue from a fixtures directory (no network) [...]
  wcag prepare-pr --outcome <file> --repo <dir> --out <file> [--publish]
                  [--base-ref <ref>] [--remote <name>] [--base <branch>]
      Turn a PR-READY outcome [...] into a branch + commit + local PR markdown
      artifact. --publish additionally pushes and opens a draft PR (never
      non-draft). [...]
  wcag mcp
      Start the stdio MCP server on this process. Same operations, for an editor.

Exit codes: 0 positive outcome · 1 refusal or FAIL · 3 INCONCLUSIVE / unavailable
            · 2 usage. (jira-pull and prepare-pr use only 0/1/2 — see above.)
```

Exit code **2** — documented as the usage-exit in the help text's own last line; `--help` reporting
itself as a usage invocation is expected, not a bug.

### The live pull, and which credential store it reads

`wcag jira-pull --live` works today. It is not blocked, and it has not been blocked at any point.
A 2026-08-22 session recorded it as blocked; that record is corrected in
[its own report](./history/sessions/2026-08-22-batch-two-build-phase.md) and the cause was reading
the wrong credential file.

```bash
JIRA_TOKEN="$(sed -n 's/^JIRA_PERSONAL_TOKEN=//p' ~/.config/atl-axi/.env)" node packages/cli/dist/cli.js jira-pull --live --key MOS-1850 --base-url https://jira.granicus.com
```

Two things that trip people up, both measured on 2026-08-25:

1. **Two stores hold a token under the same key name, and only one of them works.**
   `~/.config/atl-axi/.env` is the authoritative one — `JIRA_PERSONAL_TOKEN` there returns exit 0
   and the correct ticket. `~/.cursor/.env` holds a `JIRA_PERSONAL_TOKEN` too and it is **dead**:
   401 `Login Required` on Bearer, on Basic, and anonymously alike. Nothing in the repo said which
   store was authoritative, so a session tried the stale one, got a clean-looking failure, and
   wrote down a blocker that did not exist.
2. **The names differ, so the value has to be bridged.** The stores spell it
   `JIRA_PERSONAL_TOKEN`; `HttpJiraTransport` reads `JIRA_TOKEN`
   (`packages/jira-adapter/src/http-transport.ts`). Nothing does that rename for you. Export
   `JIRA_TOKEN` in the shell that runs the pull, as the command above does.

**The repository still stores no credential**, and this does not change that: the token lives in a
file outside the repo, is read at call time, and is never cached or logged. With no `JIRA_TOKEN`
set, the pull is a typed refusal at **exit 1** — a refusal, never a silent empty result.

---

## 2. The full loop, from the real CLI

[`eval/demo/full-loop.mjs`](../eval/demo/full-loop.mjs) is the **primary entry point** for this demo —
it chains all four product-facing steps (pull, classify, run, prepare-pr) through the real CLI
binaries, the way an adopter would actually invoke the bot, not a stand-in script. It drives
**DMSMVR-4569** (the "+" button ticket — buttons with no accessible name) end to end.

### Default: skip the live model, reach PR-READY

```bash
node eval/demo/full-loop.mjs
```

```
work dir: /var/folders/.../wcag-full-loop-IGhYdW
WROTE — .../ticket-fragment.json
[1/4] pull         exit=0      34ms  .../ticket-fragment.json
[2/4] classify     exit=0       0ms  key=act:97a4e1 (default --key; live model skipped — see --help)

Staged a fresh copy of the fixture at:
  .../eval/demo/.work/repo/containers/react/src/fixtures/tickets.html
[...]
[3/4] run          exit=0    1382ms  PR-READY  input=...  fixer=file:///.../packages/fix-agent/dist/loadable.js
base ref: main (repo's current HEAD)
branched: wcag/DMSMVR-4569-97a4e1 @ fddc6219e45ccad75363a24c454940eb9c78062b — 1 file(s) committed as wcag-fix-bot <wcag-fix-bot@users.noreply.github.com> (repo was on main)
  committed: containers/react/src/fixtures/tickets.html
wrote local PR artifact: .../pr.md (3299 bytes)
local artifact only — pass --publish to push the branch and open a draft PR
[4/4] prepare-pr   exit=0     199ms  .../pr.md

--- summary ---
ticket:      DMSMVR-4569
key:         act:97a4e1
outcome:     PR-READY
provenance:  "codemod:name-card-icon-buttons"
EXIT_CODE:0
```

Total wall-clock **~2s** (classify 0ms — skipped by design; run 1.4s; prepare-pr 0.2s). Exit `0`. The
branch name, commit sha and work-dir path above are this run's — yours will differ, and that's
expected: `make-run-input.mjs` stages a fresh fixture copy every invocation.

The generated `pr.md` is a complete local PR artifact: branch, commit, a verification table (baseline
FAILed, the same spec PASSed after the fix), a **revert proof** (take the fix away, the substrate
FAILs again — this is what proves the PASS was caused by the fix and not a spec that asserts nothing),
a G5 regression check (67 of 88 elements outside the intended change watched, clean), and a closing
line that is the whole point of [decision 1](./decisions/0003-fix-path-and-at-decisions.md):

```markdown
> **Provenance:** `codemod:name-card-icon-buttons` — deterministic transform, not model-authored
[...]
## Revert proof (vacuity guard)

With the fix taken away, the substrate was re-verified: **FAIL**. This is what proves the PASS above
was caused by this fix, and not by a spec that asserts nothing.
[...]
## Regression check (G5)

- Status: **pass** (measured: true)
- Watched 67 of 88 element(s) outside the intended change.
[...]
Generated deterministically by `@wcag-bot/scm-adapter` from spec `<specId — varies per checkout>`.
This bot never auto-merges — every patch, codemod or model, lands as a PR for human review.
```

### The live-classify variant — and its honest limitation

```bash
node eval/demo/full-loop.mjs --classify
```

runs `wcag classify --live` (createCursorInvoker: `--mode ask`, timeout, empty scratch cwd). Run
twice this session, on the identical ticket, both times:

```
[2/4] classify     exit=0   21517ms  key=act:97a4e1 (via --classify)
ACCEPTED — act:97a4e1
  params: {"target":"the Notes + button"}
[...]
[3/4] run          exit=1     994ms  UNRESOLVABLE-SELECTOR  input=...  fixer=...
EXIT_CODE:1
```

(Second run: 28695ms to classify, params `{"target":"the Notes \"+\" button"}` — a different phrase,
the identical escalation.)

**This is not flaky — it's structural.** DMSMVR-4569's whole defect is that a set of buttons have **no
accessible name**. The live model can only describe its target the way anyone would — a role plus a
name-bearing phrase — but `packages/runner/src/resolve.ts` resolves a phrase to a selector by **role +
accessible-name substring match, deliberately** (its own doc comment: a resolution that changes between
runs cannot be evidence). Every button-role candidate on this fixture has accessible name `""`, so the
match structurally fails, every time, regardless of phrasing:

```json
"summary": "1 param(s) could not be resolved to an element: target (no-match)",
"failures": [{
  "slot": "target", "cause": "no-match", "phrase": "the Notes + button",
  "role": "button", "name": "notes",
  "detail": "no element with role \"button\" and an accessible name containing \"notes\" on the substrate. The page has 10 element(s) with role \"button\" — their accessible names are listed as candidates."
}]
```

The default `--key` path above reaches PR-READY on the identical ticket because it supplies the key
directly instead of routing a live phrase through resolution — which is also what every eval harness
in this repo does. **Name-free target resolution is a designed next-work item** (HANDOFF §5.2), not a
bug in the resolver — matching by name is exactly what makes resolution reproducible evidence rather
than a guess.

---

## 3. The AI fallback — the star of the demo

`@wcag-bot/fix-agent`'s loadable fixer is **codemod primary, `cursor-agent` secondary**
([decision 2](./decisions/0003-fix-path-and-at-decisions.md)): DMSMVR-4569 above never calls the model,
because `name-card-icon-buttons` patches it in under 1.4s. `eval/fix-agent/phase5-fallback.mjs` runs
the full 12-step pipeline over all 10 real closed Apex tickets with that same fallback fixer:

```bash
node eval/fix-agent/phase5-fallback.mjs
```

```
TICKET        COMPILE KEY                               BASELINE  FIXED   G5      OUTCOME                   AUTHOR                TOOK
----------------------------------------------------------------------------------------------------------------------------------------------------------------
DMSMVR-4569   act:97a4e1                                FAIL      PASS    pass    PR-READY                  codemod:name-card-icon-buttons783ms
[... 6 more codemod-authored rows — see the table in DEMO-TRANSCRIPT.md ...]
DMSMVR-5192   pattern:composite-arrow-boundary          FAIL      PASS    pass    PR-READY                  model:cursor-agent    43015ms
DMSMVR-5071   pattern:pointer-activation-reaches-target FAIL      PASS    pass    PR-READY                  model:cursor-agent    38106ms
DMSMVR-4584   pattern:dialog-focus-management           FAIL      PASS    pass    PR-READY                  model:cursor-agent    77966ms

PR-READY   10/10  — 3 model-authored, 7 codemod
ESCALATED  0/10

eval/phase5/run.mjs, unchanged and without this fixer, is 7 PR-READY / 3 escalated.
A model-authored patch never auto-merges: PR-READY here means a human PR, always.
```

Wall-clock **166s** total for all 10 tickets; the three model calls: 5192 **43.0s**, 5071 **38.1s**,
4584 **78.0s** — each within the 38–107s range this repo has measured for a single model call.

**DMSMVR-5192, in detail — the load-bearing refusal.** `apply-roving-tabindex` looked at the ticket and
refused outright, and its refusal reason is itself evidence, printed verbatim in the run:

```
providers: codemod=refused (existing-behaviour: #t5192-nav already binds keydown. This transform only ADDS b…) → model:cursor-agent=patch (model:cursor-agent)
```

The codemod is an *additive* transform (it injects a `keydown` listener); this composite already binds
its own, so an additive fix would have layered a second listener on top and left the ticket's actual
bug — focus escaping the composite on the last item — firing exactly as before, while reporting
success. That is precisely the failure mode this whole project was built to catch (`resolve.ts`'s
sibling caution above is the same instinct, generalized). Handed to the model instead, `cursor-agent`
read the existing handler and produced a **one-line fix**:

```diff
       const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
-      if (next >= items.length) { document.getElementById('t5192-content').focus(); return; }
+      if (next >= items.length) return;
       if (next < 0) return;
```

— clamping at the last item the same way `ArrowUp` already clamps at the first, two lines below. Steps
8–12 (scope check, live re-verification against the same frozen spec, the revert/vacuity guard, and the
G5 regression scan) ran against this patch **with no special-casing for its authorship**:

```
1:classify:ok 2:resolve:ok 3:compile:ok 4:open:ok 5:baseline:ok 6:scan:ok
7:fix:ok 8:scope:ok 9:verify:ok 10:vacuity:ok 11:regression:ok 12:outcome:ok
```

The other two model-authored fixes, for orientation: DMSMVR-5071 closes an overlay on `click` instead
of `mousedown` (a one-line event-name swap, so the result link survives through `mouseup`); DMSMVR-4584
adds a 45-line focus trap to a dialog a browser-native `confirm()` couldn't have (the codemod refused
because "a browser-supplied `confirm()` is not an element in the page, so there is nothing …" to patch).
Both diffs, plus 5192's, are one commit's worth of change — never a whole-file rewrite.

---

## 4. The Jira write-back

`packages/jira-adapter`'s `FileJiraTransport` records a comment + transition as a deterministic,
sorted-key journal entry instead of mutating anything — the same shape `HttpJiraTransport` would send
to real Jira. This session ran `pullActionable` against the real fixture set (`eval/phase1/tickets/`,
11 real historical DMSMVR tickets), then called `reportOutcome` twice on DMSMVR-4569: once with the
actual PR-READY outcome from §2 above, once with the actual `UNRESOLVABLE-SELECTOR` escalation from
§2's live-classify run — both real outcomes this session produced, not invented.

The journal, read back from disk:

```json
[
  {
    "body": "h3. WCAG bot — fix ready for review\n\n* *Branch:* {{wcag/DMSMVR-4569-97a4e1}}\n* *PR:* not yet opened\n* *Summary:* WCAG fix: DMSMVR-4569 — codemod:name-card-icon-buttons, PR-READY (local artifact only)\n[...]",
    "key": "DMSMVR-4569",
    "op": "comment"
  },
  {
    "key": "DMSMVR-4569",
    "op": "transition",
    "transition": "Ready for Review"
  },
  {
    "key": "DMSMVR-4569",
    "op": "transition",
    "transition": "Needs Human Review"
  },
  {
    "body": "h3. WCAG bot escalation — UNRESOLVABLE-SELECTOR\n\n* *Step:* 2 (resolve)\n* *Summary:* 1 param(s) could not be resolved to an element: target (no-match)\n* *Action:* Name the selector for the listed slots and re-run — a caller-supplied selector always wins. [...]",
    "key": "DMSMVR-4569",
    "op": "comment"
  }
]
```

No timestamps, no generated IDs — deterministic sorted-key JSON, exactly as `packages/jira-adapter`'s
README requires. A solved ticket gets a comment naming the branch and the fix, then a transition to the
configured "ready for review" status; a refusal gets the evidence block (candidates, cause, phrase) as a
Jira-wiki-markup comment, then a transition to the configured "needs human review" status — **"refusals
must transition the ticket back with a comment, or the board rots"** (ROADMAP's own rule), now enforced
in code rather than only stated.

Real Jira is untouched by any of this: `HttpJiraTransport` exists and takes the identical
`pullActionable`/`reportOutcome` calls, but nothing in this demo — or this session — has pointed it at
a live Jira instance. See HANDOFF §5's rollout ladder for how that gets turned on deliberately, one rung
at a time.

---

## 5. Use it in Cursor

The server is registered (`.cursor/mcp.json`) and approved on this machine:

```bash
cursor-agent mcp list
```

```
mcp-atlassian: ready
github: ready
playwright: ready
circleci-mcp-server: ready
codegraph: ready
wcag-bot: ready
```

`wcag-bot: ready` alongside the other configured servers confirms the interactive editor-integration
path (`wcag mcp`, the stdio server `packages/cli` starts) is live, independent of the headless CLI path
exercised in §§2–4 above. **No API key is involved.** The one model-shaped step — prose → key — is done
by *Cursor's own model*: the server hands it the catalogue, the model answers, and the server validates
that answer against the 33-key catalogue before anything compiles.

### Try this in Cursor

> Use the wcag-bot tools. Triage this ticket and tell me which key it is and why:
> *"Plus button next to Notes has no label. The summary Card header + button does not indicate its purpose."*

Cursor calls `wcag_classify_ticket`, reads the catalogue, answers with a key, and submits it to
`wcag_submit_classification`, which either accepts it or refuses it with a reason.

**Then try one it should refuse**, which is the more informative half:

> Same tools. Now triage: *"The reports page feels clunky and slow on mobile."*

The correct answer is `abstain:too-vague`, and it should say so rather than reaching for the nearest
key.

---

## Using it on another repo (e.g. Apex)

`.cursor/mcp.json` uses a **relative** path, so it only resolves when Cursor's workspace root is this
repo. To use the bot while working *in another project*, register it globally with an absolute path.
Generate the entry rather than typing it — a hand-written absolute path is correct for exactly one
checkout location and silently wrong after any move:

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

Paste it into `~/.cursor/mcp.json` (Cursor) or `~/.claude.json` (Claude Code), **merging** the
`wcag-bot` key if an `mcpServers` object is already present. `dist/server.js` is a build artefact, so
`pnpm build` must have run — the script refuses rather than printing a path to a file that is not
there. On Windows, run the same script with `--wsl` instead — see
[docs/INSTALL.md](./INSTALL.md).

---

## What the demo does not show

- **Live Jira.** §4 above uses `FileJiraTransport` against local fixtures. `HttpJiraTransport` exists
  and takes the same calls; nothing has pointed it at a real Jira instance yet.
- **A real PR.** `wcag prepare-pr` defaults to a local markdown artifact only. `--publish` pushes and
  opens a **draft** PR via `gh`; this checkout has no remote wired for that, and whether to wire one is
  a decision nobody has made — see HANDOFF's opening line.
- **Verifying a live app behind a login.** `PlaywrightSubstrate` calls `newContext()` with no options,
  so it carries neither a stored session nor an ignored TLS error. The one live-Apex run this project
  has done injected its own `openSession`; the library still needs this generally.
- **A fix landing in a real, running application.** The write path is wired and scope-checked (§2's
  `pr.md` above is proof it produces a real, reviewable commit), but nothing this session wrote a patch
  into anything other than a staged fixture copy. HANDOFF §5's rollout ladder is the next step.
- **Reusing a stale run-input.** Pointing `wcag run` at an already-patched staged tree routes to the
  model fallback after the codemod correctly refuses (it finds nothing left to name). `full-loop.mjs`
  regenerates the fixture on every invocation for exactly this reason — regenerate, don't reuse.
- **Pointing `wcag run` at a substrate that does not watch source.** Steps 9 and 10 write a patch,
  revert it, and re-read the *served* page to check the defect comes back — waiting, in between, on the
  assumption that the server rebuilds itself. Measured 2026-08-25: sv-mosaic's storybook serves prebuilt
  `dist/esm`, and `build:esm` is a manual step, so the wait expires and the run reports a fail-closed
  verdict **against a fix that is real**. The direction is safe (a false FAIL, never a false pass) but
  the diagnosis is wrong. Either serve a watching substrate — for mosaic, `pnpm host:dev`, not plain
  `storybook dev` — or use [`eval/mosaic/acceptance.mjs`](../eval/mosaic/README.md), which rebuilds each
  arm itself. See [architecture.md](./architecture.md) §"loop substrate", criterion 4.
