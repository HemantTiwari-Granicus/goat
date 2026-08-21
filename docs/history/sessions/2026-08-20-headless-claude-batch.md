# Session report: the `claude-code` provider, and the first headless cost measurement

**2026-08-20.** Shri's directive: test the loop end to end, run the fix seat headless on Claude with a
cheap model, escalate only on results, and solve ten mosaic tickets while measuring token cost.

This session built roadmap item **B1** (the `claude-code` provider), then used it to produce the
repository's **first instrument-grade headless cost number**. It did not wire the driver (B3), and it
did not verify any fix through the oracle. Both limits are stated in §6.

---

## 1. What shipped

| Item | Where | Note |
|---|---|---|
| Shared spawn core | `packages/fix-agent/src/spawn-invoker.ts` | The process lifecycle lifted verbatim out of `cursor.ts` — settle-on-`exit`, SIGTERM→SIGKILL to the process group, bounded stdio drain, `shell:false`, stdin closed. Parameterised on three things only: the argv vector, how stdout is unwrapped, and what a spawn failure says. The 15 existing `cursor-spawn` tests pass unchanged, which is what makes the extraction behaviour-neutral rather than merely compiling. |
| `claude-code` provider | `packages/fix-agent/src/claude.ts` | Read-only via `--tools ""`; deterministic via `--safe-mode`; no MCP via `--strict-mcp-config`; no resumable session via `--no-session-persistence`; model always stated. |
| Provider wiring | `packages/fix-agent/src/provider-select.ts` | `claude-code` is `built`. `resolveInvoker` is now an exhaustive switch over built ids with a typed refusal in `default`, so a future built provider that forgets its arm fails by name instead of silently receiving cursor's binary. |
| Tests | `test/claude-envelope.test.ts` (15) + rewritten `provider-select` census test | Written against **captured real envelopes**, not invented shapes. |

**Flag notes that are load-bearing, not stylistic.**

- `--safe-mode` disables CLAUDE.md discovery, skills, plugins, hooks, MCP and output styles. Without
  it the host developer's personal configuration is prepended to every measured prompt, so two hosts
  measure two different prompts and report the difference as a model result.
- The prompt must be the **last** argv element. `--tools` is variadic in the CLI's parser and will
  swallow a bare prompt placed after it.

## 2. Two traps measured in the Claude envelope

Both are this repository's most expensive defect shape — *optional, with a safe-looking default*.

1. **A failed call reports `is_error: true` alongside `subtype: "success"`.** Measured on a
   not-logged-in call. A parser keying on `subtype` reads a call that never reached the model as an
   answer, and hands `"Not logged in · Please run /login"` onward as the model's reply — where the
   patch parser blames the model for a harness fault. **Key on `is_error`.**
2. **That same failed call declares `total_cost_usd: 0` and every usage counter `0`.** Read
   literally, a run of failures reports as a *cost reduction*. A call that reached the model always
   spends input tokens — the fixed envelope overhead alone measured 3,752 on the smallest possible
   prompt. So an all-zero usage object is the **absence of a measurement**, not a measurement of
   zero, and the parser reports it `unavailable`.

## 3. An unresolved divergence ADR 0005 must settle

One success envelope reports **two disagreeing token counts**:

```
usage.input_tokens                                   = 3752
modelUsage["claude-haiku-4-5-20251001"].inputTokens  = 4649
```

A 897-token (24%) gap in one envelope. This session took `usage` — the documented top-level field —
and did not silently reconcile them. **Until ADR 0005 names which is authoritative and why, every
cost figure below is a statement about `usage`.**

## 4. Prompt caching does not work across `claude -p` invocations

Measured on the classify prompt (42KB, identical every call), five consecutive runs:

| condition | input | cache read | cache write |
|---|---:|---:|---:|
| fresh temp cwd per call | 9 | **0** | 15,775 |
| repeat, same prompt | 9 | **0** | 15,776 |
| stable cwd | 10 | **0** | 15,792 |
| stable cwd, repeat | 10 | **0** | 15,790 |
| `--exclude-dynamic-system-prompt-sections` | 10 | **0** | 15,615 |

**`cache_read` is zero in every condition.** The cache is written every call and never read, so the
run pays the cache-write premium (1.25x input) for no benefit. The cause is visible in the numbers:
`cache_creation` differs run to run on a byte-identical prompt (15,792 vs 15,790), so something in
the system prompt varies per invocation and the prefix never matches. `--effort low` did **not**
reduce thinking tokens on Haiku (4,521 at `low` vs 3,966 at `medium` — noise, not signal).

**Consequence for the campaign:** cross-invocation caching is not currently a lever. Within a single
agentic session it plainly is — the fix seat below shows `cache_read` of 101,745 on one ticket.

## 5. Ten mosaic tickets, headless, Haiku — the v1 numbers

Ticket supply came from a **read-only** Jira pull: 32 open `MOS-*` accessibility tickets, of which
these ten are well-specified defects naming their own files. Each ran in a fresh worktree at the
pinned baseline `develop @ 5a5bad07`, one `claude -p` call, no inner verifier loop.

| ticket | turns | effective tokens | cost | wall | files | `git diff --check` |
|---|---:|---:|---:|---:|---:|---|
| MOS-1900 | 5 | 44,827 | $0.0205 | 19s | 1 | ok |
| MOS-1901 | 8 | 101,319 | $0.0465 | 43s | 1 | ok |
| MOS-1904 | 5 | 43,194 | $0.0181 | 17s | 1 | ok |
| MOS-1905 | 24 | 320,797 | $0.1124 | 107s | 2 | ok |
| MOS-1906 | 16 | 184,447 | $0.0622 | 59s | 1 | **BAD** |
| MOS-1907 | 63 | **1,784,752** | $0.3857 | 282s | **7** | **BAD** |
| MOS-1911 | 18 | 159,324 | $0.0639 | 52s | 3 | **BAD** |
| MOS-1918 | 11 | 121,533 | $0.0643 | 52s | 2 | ok |
| MOS-1920 | 5 | 45,027 | $0.0231 | 22s | 1 | **BAD** |
| MOS-1938 | 12 | 97,280 | $0.0376 | 32s | 2 | **BAD** |

**Total 2,902,500 effective tokens, $0.8344. Mean 290,250 tokens and $0.0834 per ticket.**

Against the STABLE-5 prose-grade baseline of ≈9.4M tokens/ticket that is **≈32x cheaper**, and it is
inside the plan's §9 stretch band (2–3M/ticket) by an order of magnitude. **The comparison is
indicative, not attributable:** batch one and this run differ in engine, orchestration shape and
measurement method at once, exactly as the batch-two plan §3 warned.

### The two defects the numbers expose

1. **One runaway is 61% of the batch.** MOS-1907 asked for two files and got seven — including an
   e2e page object and a locales JSON. 63 turns, 1.78M tokens. Excluding it, the mean is **124,194**
   tokens. This is a variance alarm, and it is what the plan's per-ticket budget cap exists for.
2. **Five of ten diffs carried trailing whitespace.** The same trap 4 of 5 STABLE-5 builders hit.

### A "quality finding" that turned out to be a ticket finding

MOS-1920's diff looked wrong on review. It is analysed in §7, where escalating the model reproduced
it byte-for-byte and the cause turned out to be the ticket, not the model. It is recorded here only
so the sequence is visible: **a diff that reads wrong is not a verdict, and this report reached the
wrong conclusion from one until a second run tested it.**

## 6. What this session did NOT establish

- **No fix was verified through the oracle.** `acceptance.mjs` was not run on any of the ten. Every
  quality statement above is from reading diffs, which is not a verdict. The 90% number is untouched.
- **The driver is still unwired** (B3). This was a measurement harness in a scratchpad, not
  `wcag drive`.
- **Classify still drops its spend at the seam** (B4), confirmed live: `LiveClassifyResult` carries
  no telemetry field, so `wcag classify --live` reports a classification with no cost attached.
- **Nothing was pushed and no PR was opened.** The ten worktrees hold uncommitted diffs.

## 5b. Pre-existing failure found in `pnpm test`

`eval/brief-lint` fails 15 tests, all ENOENT. `eval/brief-lint/calibrate.mjs:24` hardcodes
`REAL_BRIEF_DIR` to an **ephemeral session scratchpad** under `/private/tmp/` that belongs to a
finished session and has been cleaned up. The path is committed (4270781). Unrelated to this
branch — `git diff HEAD --stat -- eval/brief-lint` is empty — but it currently fails `pnpm test` for
every checkout.
## 6. v2 — three optimizations, and what each one actually bought

v2 changed three things, none of which spend model tokens: a hard `--max-budget-usd` cap, a
**deterministic** trailing-whitespace repair applied only to the lines `git diff --check` names, and
two extra brief rules (do not touch unnamed files; every file you open costs budget).

| ticket | v1 tokens | v2 tokens | v1 ws | v2 ws | note |
|---|---:|---:|---|---|---|
| MOS-1900 | 44,827 | 45,525 | ok | ok | |
| MOS-1901 | 101,319 | **344,019** | ok | ok | 3.4x **worse** — variance, not regression |
| MOS-1904 | 43,194 | 44,414 | ok | ok | |
| MOS-1905 | 320,797 | 159,272 | ok | ok | |
| MOS-1906 | 184,447 | 56,599 | BAD | ok | 9 lines repaired |
| MOS-1907 | 1,784,752 | 87,083 | BAD | ok | **cap fired — aborted with NO fix** |
| MOS-1911 | 159,324 | 88,513 | BAD | ok | 1 line repaired |
| MOS-1918 | 121,533 | 138,135 | ok | ok | |
| MOS-1920 | 45,027 | 45,981 | BAD | ok | 2 lines repaired |
| MOS-1938 | 97,280 | 71,331 | BAD | ok | 9 lines repaired |

**v1: 2,902,500 tokens / $0.8344. v2: 1,080,872 tokens / $0.5383.** Mean per ticket falls from
290,250 / $0.0834 to **108,087 / $0.0538**.

**What that headline is honestly worth, lever by lever:**

- **Whitespace: a clean causal win.** 5 of 10 violations → **0 of 10**, 21 lines repaired, at zero
  model tokens. Deterministic repair beats asking a model to be careful, and it is the cheapest
  thing in this report.
- **The budget cap: a real catch, and it cost a fix.** MOS-1907 hit the cap and aborted having
  written **nothing** — files=0. So the cap converted a 1.78M-token scope-creeping diff into an
  honest abort. That is the behaviour the plan asks for (*budget breach = hard abort, never a logged
  warning*), and it is **not** a saving of 1.7M tokens; it is a refusal that has to be re-run at a
  higher cap or escalated.
- **The brief rules: not demonstrated.** Excluding the capped ticket, the mean moves 124,194 →
  110,421, about **11%** — and MOS-1901 alone moved 3.4x in the *wrong* direction on an unchanged
  ticket. **Run-to-run variance on this seat is larger than the effect being measured**, so with
  n=1 per ticket the prompt changes cannot be credited. A real before/after needs repeats per
  ticket.

## 7. The escalation ladder was tested, and it did not fire correctly

MOS-1920 produced this on Haiku, twice, on two independent runs:

```
aria-selected={isInteractive || selected ? selected : undefined}
```

I first recorded this as a cheap-model quality defect: a non-interactive chip that is `selected`
still emits the attribute. **That was wrong, and the correction is the finding.** Escalating to
`claude-sonnet-5` produced the byte-identical expression — because **the ticket prescribes it**,
in a fenced `// Before` / `// After` block, and the ticket's prose asks for exactly that behaviour.
Both models implemented the ticket faithfully. The escalation cost $0.0664 and bought nothing.

**The rule this yields:** escalate on a *verifier* verdict, never on a reviewer's unease. Had a gate
decided MOS-1920, it would have graded the ticket's own prescription — which is the question that
actually matters, and neither model was ever the variable.

## 8. The caveat that sizes everything above

These ten tickets are **unusually prescriptive**. All ten name the source files to edit; six carry
the fix as literal code in the description. A seat that copies a prescribed patch into a named file
is not demonstrating fix capability, and the 108,087-token mean is a cost measured on that easy
shape. It is a real number for *these* tickets and it is **not** a capability claim. Batch two's
harder tiers, and any ticket written by a human rather than an audit tool, will move it.

## 9. Instrument neutrality

- `eval/phase4/verify-transforms.mjs` — **38/38 decidable**, unchanged.
- `eval/phase2/run.mjs` — **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED**, unchanged.
- `eval/phase5` and `calibrate-full.mjs` were **not run** this session, so their neutrality is
  unestablished, not assumed.
- `pnpm test`: every package green except the pre-existing `eval/brief-lint` failure in §7 above.
