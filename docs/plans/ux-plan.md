# UX-PLAN — how a human should interact with this bot

**Written** 2026-08-14, against `main`. **Scope**: the interaction design question
("what is the right surface?"), plus the provider compatibility layer, which is
the one part of this document that was *built* rather than proposed.

Everything below is grounded in files read in this session. Where I am asserting
a design opinion rather than a measured fact, the paragraph says so.

**The one-line answer.** The bot's honest output is an abstention more often than
a patch, and the only number the project has never measured is whether a human
accepts its work. So the interaction should be **review-first**: the unit of
exchange is a *Finding* — a reviewable artifact that a patch and an abstention
both produce, in the same shape — and the human's action is a recorded verdict on
it. The CLI, the MCP server and CI are three ways of producing Findings, not
three competing products.

---

## 1. The current journey

This is what a person must actually do today to get one ticket fixed, from a
fresh clone. I have separated one-time setup from per-ticket work, because the
setup is where most of the *undocumented* friction is.

### 1a. Setup — 8 steps

| # | Step | Friction |
|---|------|----------|
| 1 | Node ≥ 20, `corepack enable`, git | Fine. |
| 2 | `pnpm install` | Fine. |
| 3 | `pnpm build` | **Mandatory and easy to skip.** Tests and the CLI import built `dist/`; nothing tells you until something fails oddly. |
| 4 | `pnpm --filter @wcag-bot/a11y-verify exec playwright install --with-deps chromium firefox` | Bare `npx playwright install` fails outright. Chromium-only silently fails one Firefox-specific test later. |
| 5 | `ln -sf "$PWD/packages/cli/dist/cli.js" ~/.local/bin/wcag` | **The repo shipped no `wcag` binary.** Every doc, every USAGE line and every code comment says `wcag <cmd>`; none of them worked on a clean clone. *(Fixed — see §4.)* |
| 6 | Install `cursor-agent` and log it in | Not discoverable from the repo; no command told you whether it was there. *(Fixed — see §4.)* |
| 7 | `gh` (only for `prepare-pr --publish`) | Fine, and correctly optional. |
| 8 | Have a component harness / substrate URL running | The single largest unstated prerequisite. The oracle verifies a *rendered* thing; without a harness there is nothing to verify. |

### 1b. Per ticket — 12 steps

| # | Step | Friction |
|---|------|----------|
| 1 | Get the ticket text into a file. `wcag jira-pull --fixtures <dir> --key <ISSUE> --base-url <url>` | Reads a **fixtures directory**, not Jira. You must already have saved the issue JSON by hand. `HttpJiraTransport` exists and has never been pointed at a live Jira. |
| 2 | Classify: `wcag classify --live --ticket-key X --ticket t.txt` | Spends a model call (measured 21–29 s). The alternative — `wcag prompt` → paste into a chat → `wcag classify --answer -` — resets the retry budget each process, which is why `--live` exists. |
| 3 | Read the accepted `{key, params}` | Params are **prose phrases**. |
| 4 | Turn prose into a CSS selector | The USAGE says outright that params for `compile` are selectors, "not the prose phrases classification produced… and is never guessed". `resolve.ts` attempts it live, measured at **1 of 14 slots (7.1%)**, and 0 of 2 on name-absence keys. In practice a human supplies it. **No command performs this step.** |
| 5 | Hand-author `run-input.json`: `{ticket, substrate, intendedScope, classification}` | **No command produces this file.** `jira-pull` emits only the `ticket` fragment. `intendedScope` is required with no default, correctly — a guessed one makes the non-regression gate compare nothing. |
| 6 | `export WCAG_BOT_FIXER=file:///abs/…/packages/fix-agent/dist/loadable.js` | Must be an absolute **file URL** into `dist/`. You must know the build layout to write it. |
| 7 | Possibly `WCAG_BOT_RUNNER` | Undocumented outside `packages/mcp-server/README.md`. |
| 8 | `wcag run --input run.json --json > outcome.json` | The real work. |
| 9 | Read the outcome | `PR-READY`, or one of **19** escalation kinds. |
| 10 | Hand-author a second JSON: `{outcome, ticket:{key,title,url,wcagSc}}` | **No command produces this either.** |
| 11 | `wcag prepare-pr --outcome wrapped.json --repo <dir> --out pr.md [--publish]` | Fine, and `--publish` correctly always opens a *draft*. |
| 12 | Read `pr.md`, review the diff, decide | The step that matters. Nothing records what you decided. |

**Against a live app, add:** `OUT=/tmp/apex-state.json node eval/phase5/capture-session.mjs`
— a headed browser, a human signs in, an 8-minute poll, and it writes a live
credential with **no TTL and no refresh path**. A stale one lands on an OAuth page
that returns HTTP 200, and the whole 12-step run then measures the login form and
reports a confident result about a page that was never the app (defect D15,
observed 2026-08-13 at 13 hours stale).

### Step count

**20 steps** (8 setup + 12 per ticket) to get one ticket from Jira to a
reviewable diff. Of those:

- **3 are hand-authored JSON files** with no generator.
- **2 are environment variables** that must be absolute file URLs.
- **1 (the selector) is a step the docs say must never be guessed, and no command performs.**
- **1 (the review verdict) is the only step whose output the system does not record.**

`node eval/demo/full-loop.mjs` collapses per-ticket steps 1–11 into one command,
and is the best thing in the repo for showing what the bot does. But it is a
demo, not a path: it takes `--key` (skipping classification), regenerates its own
fixture every run, and its `--classify` variant reliably ends at
`UNRESOLVABLE-SELECTOR` because every button on that fixture has an empty
accessible name — step 4 above, unautomated.

### The friction, named in one sentence each

1. **The human is the integration layer.** Three JSON files and two env vars exist
   because no component owns the job of assembling a run.
2. **The prose→selector gap is load-bearing and unstaffed.** It is the difference
   between "classified" and "runnable", it is 7.1% automated, and it has no UI.
3. **Abstention is an error path.** 19 escalation kinds collapse to "not
   PR-READY", and the exit code (1) is the same one a genuine FAIL gets.
4. **Nothing records the human's verdict** — which is the only number the project
   has never measured.

---

## 2. The interaction model

### Chosen: review-first, with CI as the trigger and the CLI as the operator surface

The unit of interaction is a **Finding**, and a Finding is produced identically
whether the bot fixed something or refused:

```
Finding
  ticket        which ticket, and the criterion
  disposition   fixed | could-not-fix | could-not-look   (never a bare exit code)
  verified      what the oracle actually decided, gate by gate
  NOT verified  what it did not look at, always present, never empty
  evidence      baseline reproduction, gate output, the attempt chain
  diff          present only for `fixed`
  next          the single input that would change this answer
  → verdict     accepted | rejected | cannot-tell     ← the human's move, recorded
```

**The strongest argument for it, in one sentence:** the bot's only unmeasured
axis is precision-at-merge — *ROADMAP-NEXT* records that no bot patch has ever
completed a human review, so the denominator is zero — and the only interaction
that produces that measurement is a human returning a verdict on a diff.
Every other interaction design optimises a number the project already has.

Three supporting reasons:

1. **It makes abstention first-class for free.** An abstention is a Finding with
   no diff. Same queue, same shape, same fields, same review action. There is no
   "success path" to fall off.
2. **It matches the culture already in the code.** `computeVerdict` refuses to
   collapse "I could not look" into pass or fail; the CLI spends a whole exit
   code (3) on that distinction. The interaction layer is currently the only
   place that *loses* the trichotomy. Review-first carries it to the human.
3. **It is the cheapest thing that unblocks M3.** ROADMAP-NEXT's third milestone
   is "first human review verdict", and explicitly says a *rejection* passes it.
   That milestone is a UX artifact, not an engineering one.

### What I rejected, and why

**A CLI as the primary surface.** The CLI should be excellent and it is close —
four honest exit codes, refusals that name a cause, `--json` everywhere. But
primary means the human is the integration layer, and the three hand-authored
JSON files are what that looks like. A CLI-primary design optimises the step
count of someone who already knows the answer; the people this product is for do
not know the answer, which is why they filed the ticket. **Keep it as the
operator and CI surface** — it is the right shape for "run this over these ten
tickets and give me artifacts" — and add the missing verbs (§5).

*On wizards and watch mode specifically:* a wizard is the wrong instinct here. It
would interview the human for the selector, the scope and the substrate — which
is the current friction wearing a friendlier hat, and it hides the fact that the
selector step is unautomated rather than fixing it. Watch mode is worse: this
bot's loop is 10–30 s of browser work per verify plus 38–107 s per model call, so
a file-watcher would be a slot machine, and the repo's own measurement is that
loop iteration buys **zero improvement at +52 % cost**. Neither belongs.

**The MCP server / chat inside an editor as the primary surface.** ARCHITECTURE
is unusually blunt about this: in plugin mode "the host is the fixer", and plugin
mode "gives up every §7 guardrail" — spec immutability, the write-path allowlist,
the iteration cap and precision measurement all become advisory. A chat surface
cannot measure precision-at-merge, because there is no stable artifact and no
recorded verdict; the conversation *is* the artifact and it evaporates. It is
genuinely the best surface for **triage and exploration** — "is this ticket even
classifiable?" — and it should keep that job. It must not become the place fixes
are decided.

**CI/webhook, fully autonomous, no human invocation.** Right eventually, wrong
now, and the reason is arithmetic: on open tickets the measured result is **0 of
5 PR-READY**, and precision-at-merge is unmeasured. Autonomy is an amplifier, and
amplifying an unmeasured error rate produces volume, not value. It also inverts
the failure mode that matters: the thing this bot must never do is produce a
confident wrong patch, and an autonomous surface removes the one control that
currently prevents that — a human deciding to look. **Use CI as the trigger**
(react to a Jira label, produce Findings, comment) and never as the decider.
`prepare-pr` already always opens a *draft* and the PR text already ends "This
bot never auto-merges"; the interaction design should ratify that, not erode it.

### How the three surfaces divide

| Surface | Job | Produces |
|---|---|---|
| **CI / webhook** | Notice a labelled ticket. Run it. Never decide. | A Finding, and a draft PR when there is a diff |
| **Review queue** (the product) | Where a human spends attention | A recorded verdict |
| **CLI** | Operator + batch + debugging. The reference implementation of everything. | Findings, artifacts, exit codes |
| **MCP / editor chat** | Triage, exploration, "what key is this?" | A classification, and a human's understanding |

---

## 3. The abstention experience

This is the part a happy-path design would get wrong, so it is specified
concretely. Today an abstention reads:

```
ESCALATE FIX-REFUSED — the fixer refused: <one free-text string>
  do: A refusal is the product working. The baseline reproduced, so this ticket
      comes back with a verified defect and a stated reason no bounded transform
      covers it — that is a human fix, not a retry.
```

That sentence is *correct* for a codemod that considered the ticket and declined.
It is **actively wrong** when `cursor-agent` is simply not installed — and today
both produce that identical sentence. (See §6, defect 1.)

### What the triager should see

**1. Three dispositions, never two.** `fixed` / `could-not-fix` / `could-not-look`
— the same trichotomy the oracle already uses internally. Today 19 escalation
kinds flatten to "not PR-READY" and share exit code 1 with a genuine FAIL.

**2. The two halves of a refusal are routed differently.**

- *infrastructure* — the run could not happen. Binary missing, provider
  misconfigured, budget exhausted, session stale. **Nothing was learned about the
  ticket.** Goes to whoever owns the host. Fix it and re-run; the ticket is
  untouched.
- *ticket* — the run happened and produced a considered no. The model read the
  sources and declined; the patch left the write boundary. **This is a finding.**
  Goes to the triage queue.

I built this split (§4): `dispositionOf(cause)` in
`packages/fix-agent/src/types.ts` is the single place that says which is which.

**3. "What was NOT verified" is a required field, always non-empty.** A report
that lists only what it established reads as a clean bill of health for
everything it never looked at. This is already how `wcag provider` behaves after
this session's work, and it should be the house style for every Finding.

**4. "What would change this answer" is a required field.** Every abstention
names the single missing input:

| Abstention | The one thing that changes it |
|---|---|
| `abstain:too-vague` | A reproduction step or a selector in the ticket |
| `UNRESOLVABLE-SELECTOR` | A caller-supplied selector — and the UI should offer to take it |
| `GATE-SET-INCOMPLETE` | A gate wired, or the template refused. **The oracle never looked.** |
| `BASELINE-DID-NOT-REPRODUCE` | A substrate that shows the defect, or the ticket is stale |
| `[model-unavailable]` | Install the binary. *Not a ticket outcome at all.* |
| `[provider-unresolved]` | Fix `WCAG_BOT_PROVIDER`. *Not a ticket outcome at all.* |

**5. The triager's move is one of exactly three, and one of them is "I can't
tell".** Accept / reject / cannot-tell. Omitting the third forces a triager to
guess, which is precisely the failure mode the bot itself refuses. `cannot-tell`
is a legitimate recorded verdict and it means the *Finding* was inadequate — which
is information about the bot, and the most valuable kind.

**6. `substrateLeft` is the "read this first" banner.** Four escalation kinds
carry it (`patched`, `reverted`, `clean`, `unknown`). When it is not `clean`
there is an unreviewed patch sitting in someone's working tree, and that outranks
everything else on the page.

---

## 4. The provider layer

### What already existed (and I did not duplicate)

The seam was **already there**, and it is a good one. Named honestly:

| Piece | File | What it is |
|---|---|---|
| `ModelInvoker` | `packages/fix-agent/src/types.ts` | **The seam.** `(invocation: {prompt, cwd, timeoutMs}) => Promise<ModelInvokeResult>`. Provider-agnostic already. |
| `createCursorInvoker` | `src/cursor.ts` | One implementation. Process-group kill, settle-on-exit, `--mode ask`. |
| `config.invoke` | `src/provider.ts`, `src/classify.ts` | The injection point. Every unit test already uses it. |
| `ProviderIdentity` | `src/provider-identity.ts` | Binary + absolute path + version, nulls never invented. |
| `probeProviderCapabilities` | `src/provider-probe.ts` | Empirical read-only check. `pass`/`fail`/`unknown`, UNKNOWN never PASS. |
| `wcag provider-probe` | `packages/cli/src/commands.ts` | The inspection command. Exit 0/1/3. |

**So the answer to "how far does the seam already go" is: further than the brief
assumed.** Swapping the model is already a one-argument change *programmatically*.

### The three gaps I found

1. **No selection.** Nothing mapped a name to an invoker. There was no
   `WCAG_BOT_PROVIDER`. Choosing a provider meant editing `loadable.ts`.
2. **Three independent copies of the decision.** `provider.ts`, `classify.ts` and
   `provider-probe.ts` each wrote `config.invoke ?? createCursorInvoker({binary})`
   over their own `resolveCursorBinary(...)`. Three places to change, and three
   chances for `wcag provider-probe` to report on a different provider than the
   fix path would have used.
3. **No cheap way to ask "is it there?"** `provider-probe` costs a real model call
   (60 s default) and needs credentials. There was no way to answer "which
   provider, and is it installed" without spending one — so nobody asked, so the
   answer arrived per-ticket, mid-run, as a refusal.

### On `fallback.ts` — the brief's hypothesis was wrong, and this is worth stating

The brief asked me to check whether `fallback.ts` silently falls back to a
different model. **It does not, and it never did.** `createFallbackFixer` composes
*codemod → model*: a deterministic transform first, and the model only when that
transform issues a typed refusal. That is a deliberate, documented product
decision (7 of 10 real tickets never reach a model), not a failure mode. It is
also careful in exactly the right way — it does **not** catch throws, because a
crash is a defect in the repo and a refusal is a statement about a ticket, and
they escalate to different people.

There was no silent model-to-model fallback to remove. There was, however, no
mechanism that would have *prevented* one, which is what I added.

### What I built

All in the working tree, uncommitted, on the current branch.

**`packages/fix-agent/src/provider-select.ts`** (new) — the single selection
point.

- `PROVIDER_ENV = 'WCAG_BOT_PROVIDER'`, `DEFAULT_PROVIDER_ID = 'cursor-agent'`.
- `PROVIDERS` — a closed namespace of three: `cursor-agent` (built), `bedrock`
  (planned), `anthropic-api` (planned). Each descriptor carries a `requires` list,
  so "what would Bedrock need?" is printed by the tool, not buried in a document.
- `selectProvider(env)` — pure, no I/O, never throws. Reports the id **and where
  the choice came from** (`env` vs `default`).
- `resolveInvoker(...)` — selection → a `ModelInvoker`, or a typed refusal.
  **Two distinct failures, because they have different fixes:**
  `unknown-provider` (a typo) and `not-implemented` (a real name, no code).
  It never falls back and never throws.
- `checkProviderReadiness(...)` — the **cheap** check. No model call. Returns
  `pass`/`fail`/`unknown` *and* two explicit lists: `verified` and `notVerified`.
  `notVerified` is never empty — a `pass` here means "the tool is installed" and
  says so, explicitly disclaiming credentials, network and the read-only
  guarantee.

**Wired the three call sites through it.** `provider.ts`, `classify.ts` and
`provider-probe.ts` now share one answer to "which provider". An injected
`invoke` still bypasses selection entirely — that is the test seam, and a stub
must not be overridden by an ambient env var.

**`wcag provider [--json]`** (new command) — "which provider are you about to
use, and is it actually reachable?", answered without spending a model call.
Exit 0 pass / 1 fail / 3 unknown, matching the repo's existing scheme.

**A misconfigured provider fails loudly and never substitutes.** Verified at four
levels:

- `wcag provider` → `PROVIDER FAIL — bedrock`, exit 1, listing every missing piece.
- `wcag provider-probe` → **FAIL, not UNKNOWN.** This matters: UNKNOWN carries a
  waiver (`WCAG_BOT_PROVIDER_PROBE_ALLOW_UNKNOWN=1`) that lets a run continue, and
  a misconfigured provider must not be waivable — there is nothing to continue to.
- The fix provider refuses **every** request with the new typed cause
  `provider-unresolved`, evidenced end-to-end through the real runner.
- **The codemod half still works.** Verified: `eval/demo/full-loop.mjs` under
  `WCAG_BOT_PROVIDER=bedrock` still reaches `PR-READY` via
  `codemod:name-card-icon-buttons`. A misspelled env var must not fail the 7 of 10
  tickets that never needed a model.

**`provider-unresolved` + the disposition classifier** — `types.ts` gains the new
cause plus `dispositionOf(cause)`, `parseRefusalCause(rendered)` and
`REFUSAL_CAUSES`. This is the single source of truth for the infrastructure/ticket
split described in §3. `parseRefusalCause` returns `null` for a string this
package did not write, and **`null` must not be read as "ticket"** — a refusal
whose author is unknown has no disposition, and guessing one in the reassuring
direction is how an unattempted ticket gets filed as triaged.

**The attempt chain names the selected provider.** `loadable.ts` now derives the
secondary label from the selection, so a report cannot say `model:cursor-agent`
while `WCAG_BOT_PROVIDER` says otherwise. Default output is byte-identical.

**`wcag` is now a real binary.** Added `@wcag-bot/cli` as a root devDependency, so
pnpm links `wcag` into `node_modules/.bin` and `pnpm exec wcag …` works on a clean
clone. Before this, `/Users/shrinivas.shah/.local/bin/wcag` was a hand-made
symlink into `packages/cli/dist/cli.js`, untracked and created by the owner; a
fresh clone had nothing, and every documented `wcag <cmd>` invocation was
unrunnable as typed.

### The exact interface a Bedrock / API-key provider must supply

One function. This is the whole contract:

```ts
type ModelInvoker = (invocation: {
  readonly prompt: string;     // one string; the whole request
  readonly cwd: string;        // a fresh empty dir, asserted empty afterwards
  readonly timeoutMs: number;
}) => Promise<
  | { ok: true;  stdout: string; stderr: string }
  | { ok: false; kind: 'spawn-failed';  detail: string }
  | { ok: false; kind: 'timeout';       timeoutMs: number; stdout: string;
                 stderr: string; killedWith: 'SIGTERM' | 'SIGKILL' }
  | { ok: false; kind: 'nonzero-exit';  code: number | null; signal: string | null;
                 stdout: string; stderr: string }
>;
```

Plus one entry in `PROVIDERS` and one `case` in `resolveInvoker`. Then:

1. **`cwd` is honoured or harmless.** An HTTP provider writes nothing, so the
   empty-scratch assertion passes trivially — but it must not write there either.
2. **Transport failures map onto the three `kind`s.** Connection refused →
   `spawn-failed`. Deadline → `timeout`. HTTP 4xx/5xx and refusals → `nonzero-exit`
   with the body in `stderr`. Do not invent a fourth; the refusal renderer covers
   exactly these.
3. **The reply arrives on `stdout` as text**, in the patch-block format
   `parse.ts` reads. No SDK object leaks through the seam.
4. **The read-only guarantee needs a new proof.** `isModeAskPresent` checks
   `CURSOR_ARGS` for `--mode ask`; a Bedrock provider has no argv. Either grant it
   no tools at all (then the check is "the tool list is empty") or supply an
   equivalent assertion. **Do not make the check unconditionally true** — a check
   that can never fail is worse than no check, and `provider-probe.ts` exists
   because that flag had nothing watching it.
5. **Identity capture needs a non-binary path.** `captureProviderIdentity` runs
   `binary --version`. For Bedrock, identity is the model id + region + endpoint.
   `ProviderIdentity` already permits `absolutePath: null`.
6. **`MODEL_PROVENANCE` must follow the selection.** ~~It is still the literal
   `model:cursor-agent`~~, **fixed 2026-08-15 on branch `work/D1-provenance`.**
   `types.ts` no longer exports `MODEL_PROVENANCE` at all; `provider.ts` stamps
   `model:${resolution.id}` from the resolved provider (`provider-select.ts`),
   computed once at construction. `scm-adapter`'s provenance classifier reads
   that field to decide what may auto-merge, so this was the single
   highest-risk item in adding a second provider, closed before one landed
   rather than after. See `provider.test.ts`'s "provenance follows the resolved
   provider (D1)" describe block.
7. **Credentials stay with the host.** PHASE3 §6 is a product decision: the bot
   holds no key. A Bedrock provider reads AWS credentials the SDK already
   resolved; it must not add a key-reading path to this repository.

---

## 5. Built vs. proposed — the honest split

### Built, verified, in the working tree

| Thing | Where | Verified how |
|---|---|---|
| Provider selection layer | `packages/fix-agent/src/provider-select.ts` (new) | 32 new tests |
| `WCAG_BOT_PROVIDER` env var + closed namespace | same | tests + 4 live CLI runs |
| Three call sites unified onto one selection | `provider.ts`, `classify.ts`, `provider-probe.ts` | full suite green |
| `wcag provider` command | `packages/cli/src/commands.ts` | 5 new CLI tests + all 4 verdicts run live |
| Unbuilt provider → FAIL, never a fallback | `provider-select.ts`, `provider-probe.ts` | end-to-end through the real runner |
| Misconfig does not break the codemod path | — | `eval/demo/full-loop.mjs` still PR-READY |
| `provider-unresolved` cause | `packages/fix-agent/src/types.ts` | tests |
| `dispositionOf` / `parseRefusalCause` | same | tests incl. full round-trip |
| Attempt chain names the selected provider | `packages/fix-agent/src/loadable.ts` | 3 subprocess tests |
| `wcag` as a real linked binary | root `package.json` | `node_modules/.bin/wcag` now exists |

**Gates after the change** — all five, at their documented numbers:

```
pnpm build       exit 0
pnpm typecheck   exit 0
pnpm test        exit 0   1633 passed (baseline 1593, +40, every one of them mine)
                          fix-agent 126 → 161 (+32 provider-select, +3 loadable)
                          cli        27 →  32 (+5 provider)
                          every other package byte-identical to baseline
eval/phase5/run.mjs                7 PR-READY / 3 escalated / 0 false PASSes   ✓ documented
eval/phase2/run.mjs                7 SOLVED / 2 REFUSED / 1 FIX-REFUSED        ✓ documented
eval/phase4/verify-transforms.mjs  38/38 decidable ACT failures                ✓ documented
calibrate-full.mjs                 0/106 false-PASS · 92/106 correctly FAILed  ✓ documented
```

Per-package test counts are **identical to baseline everywhere except the two
packages I touched** — a11y-verify 458, runner 107, codemod 253, gate0 82,
mcp-server 64, all unchanged. That is the verdict-neutrality evidence.

### Proposed only — not built

Everything in §2 and §3 is design, not code:

- The Finding shape and the review queue.
- The recorded verdict (`accepted` / `rejected` / `cannot-tell`) and its store.
  ROADMAP-NEXT already plans `eval/review-ledger/` as an eval artifact; this
  document argues it is the product's main table, not an eval artifact.
- Carrying the disposition split into `FIX-REFUSED` as a **field** (see §6).
- CI/webhook triggering.
- The missing CLI verbs that would collapse steps 5 and 10:
  `wcag plan` (assemble a run input from a classification + substrate) and
  `wcag review` (render a Finding). Both are mechanical; neither is written.
- Any change to the selector step (§1b step 4), which is the largest single piece
  of friction and is a research problem, not a UX one.

---

## 6. Defects found (not fixed by me)

**1. `FIX-REFUSED` cannot distinguish infrastructure from a ticket property.**
`packages/runner/src/run.ts:566` flattens every fixer refusal into one free-text
`reason` on one escalation kind, and `describeAttempts` (run.ts:1302) renders the
structured `FixAttempt[]` chain into that same string. The chain is **not stored**
on the escalation — `FIX-REFUSED` carries only `compileKey`, `reason`, `baseline`.
A thrown fixer and a no-op patch land in the same bucket. The stock `action`
sentence — *"A refusal is the product working… that is a human fix, not a retry"* —
is wrong advice for the not-installed case, and it is what a triager reads.
The distinction exists one layer down as `ModelRefusalCause`, and survives only
as a `[bracket]` grep convention. **Fix:** add an optional `disposition` +
`attempted` to `FIX-REFUSED`; `dispositionOf` (built this session) is the classifier.
I did not do it because the runner is Track A's and outside the brief's build scope.

**2. ~~`MODEL_PROVENANCE` is a hard-coded literal on the patch-provenance path.~~**
**Fixed 2026-08-15** (`work/D1-provenance`), see §4 item 6.

**3. ~~`eval/fix-agent/phase5-fallback.mjs:220` composes its own `createFallbackFixer`
without names`~~** **Fixed 2026-08-15** (`work/D1-provenance`): `createFallbackFixer`'s
`names.secondary` has no default any more, so a caller that omits it now throws at
construction instead of silently getting `model:cursor-agent`, and the eval
harness now derives its label the same way `loadable.ts` does
(`model:${selectProvider().id}`).

**4. The `wcag` binary was never shipped** — fixed this session, but worth
recording as a defect class: the docs, USAGE strings and code comments all
described a command that a clean clone did not have. It worked only because the
owner had hand-made an untracked symlink at `~/.local/bin/wcag`.

**5. `capture-session.mjs` produces a credential with no TTL and no refresh path**,
and the only automated guard fires *after* a run starts and cannot see a
same-origin login page. Already recorded in ROADMAP-NEXT as step 0; repeated here
because it is a **UX** problem as much as a security one — the failure mode is a
confident wrong result, which is the one output this system exists to prevent.

**6. `eval/fix-agent/phase5-fallback.mjs` overwrites its own recorded baseline.**
Line 334 writes `phase5-fallback-results.json` unconditionally (unless
`GATE_PARITY_OUT` is set), and that file is tracked in git. So *running the check
destroys the artifact you would compare against* — you cannot tell that a number
moved, because the act of measuring replaces the record. In a repo whose stated
rule is "a number that moves is a finding to investigate, never a test to relax",
this is the instrument erasing its own history. I hit this directly: a
diagnostic run under `WCAG_BOT_PROVIDER=bedrock` silently rewrote the recorded
10/10 result to 7/10. I restored it from `HEAD`. **Fix:** write to a scratch path
by default and require an explicit flag to update the record, the way
`eval/phase4` and `eval/phase2` treat their frozen results.

**7. Documentation numbers disagree across files.** Test count appears as 208
(CLAUDE.md State), 1391 (docs/INSTALL.md), 1448 (SESSION-REPORT-S5) and 1536
(CLAUDE.md "Working here"); it is 1593 at baseline and 1630 after this session.
Catalogue size is 33/7 in docs/demo.md's captured help and 34/8 in the source. In a
repo whose rule is "a number that moves is a defect in the instrument", stale
numbers in the docs are the instrument drifting.

---

## 7. What I could not verify

1. **No live model call was made.** Everything about `cursor-agent` was exercised
   through stubs, `--version`, or the misconfiguration paths that deliberately
   never reach a model. I did not spend a real classification or fix call, so I
   have not observed the new selection layer in front of an actual model
   invocation. The default path is byte-identical by construction and the four
   eval gates pass, which is strong but not the same as a live call.
2. **`wcag provider`'s PASS path is host-dependent.** It passed on this machine
   (`cursor-agent@2026.08.11-e8db854`). On a machine without the binary it returns
   FAIL, which is correct but means the CLI test suite deliberately does not
   assert PASS. The verdict logic itself is pinned against injected identities in
   `provider-select.test.ts`.
3. **I did not test on Windows or WSL2.** The one new POSIX-specific test (a
   `#!/bin/sh` stub binary) is skipped on `win32`. `provider-select.ts` itself
   uses no paths beyond what `provider-identity.ts` already handled.
4. **The `a11y-verify` baseline moved underneath me, and I let it.** At the start
   of this session `packages/a11y-verify/src/gates/behavior.ts` was modified and
   `test/engine-tab-delivery.test.ts` was untracked — another agent was editing
   them. During the session that work was committed (`6685c63`, `f17ba0b`). So my
   458-test baseline was measured against their *uncommitted* state and my final
   458 against their *committed* state. The count is identical at both ends and I
   touched nothing in that package, but I cannot claim to have held that variable
   still — only that it did not move in the direction that would hide a problem
   of mine.
5. **I overwrote a recorded eval artifact and restored it from `HEAD`.** A
   diagnostic run of `eval/fix-agent/phase5-fallback.mjs` under a deliberately
   misconfigured provider rewrote `phase5-fallback-results.json` (10/10 → 7/10).
   `git checkout HEAD --` restored it and the tree is clean. **I did not re-run
   that eval with a working provider**, so its recorded 10/10 is the pre-existing
   record, not something I re-measured this session. See defect 6.
6. **The review-first model is an argument, not a measurement.** It rests on
   ROADMAP-NEXT's claim that precision-at-merge has a denominator of zero. I read
   that claim; I did not independently verify it against the ledger, because there
   is no ledger — which is itself the argument.
7. **The 20-step count is my reconstruction**, assembled from docs/demo.md, the CLI
   USAGE, `runner-binding.ts` and `loadable.ts`. I did not run all 20 by hand end
   to end against a real Jira and a real app — no live Jira credential and no
   `APEX_STATE` were in play. The steps and their friction are real and sourced;
   the exact count depends on where you draw the boundary between setup and use.
8. **I did not run `eval/resolve-live/run.mjs`** or any live-Apex harness, so the
   7.1 % selector-resolution figure is quoted from ROADMAP-NEXT, not re-measured.
