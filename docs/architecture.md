# WCAG Fix Bot — Architecture

Companion to [docs/plan.md](./plan.md). That document argues *what* to build and why; this one specifies *how it
is put together*: components, contracts, data flow, isolation, deployment.

---

## 0. Principles the structure has to enforce

These are not style preferences — each one is enforced by a structural boundary below, not by a prompt.

| # | Principle | Enforced by |
|---|---|---|
| 1 | **One oracle, three call sites** — loop, CI, eval harness run identical code | `a11y-verify` is a versioned package; no gate logic exists anywhere else |
| 2 | **The agent cannot influence its own verdict** | Assertion specs and gate code are outside the runner's writable path set |
| 3 | **Everything by key, never by similarity** | Context pack assembled from typed lookups (PLAN §12) |
| 4 | **Baseline before fix is mandatory** | Orchestrator will not dispatch a fix without a recorded FAIL baseline |
| 5 | **`INCONCLUSIVE` is a first-class verdict** | Verdict enum has three values; it routes to human, never to retry |
| 6 | **The loop must be cheap enough to run** | Substrate selection (§1) — this is the decision everything else hangs on |

---

## 1. Portability posture — this is a standalone bot

The bot is **not** built for one codebase. It plugs into a host project through adapters, and the host
declares its capabilities in a config file. Nothing in the core may name a framework, a design system, a
tracker, or a git host.

That constraint is cheaper to honour than it sounds, because the foundations are already
framework-independent: the AX tree is a browser API, ACT Rules and ARIA-AT are W3C artefacts over plain HTML,
and axe-core runs anywhere. **The entire verification thesis in PLAN §3–4 is portable as written.** What has
to be adapted is everything at the edges: where the page renders, where tickets live, where PRs go, and how
a fix is *written* in that repo's idiom.

### The layering

```
┌──────────────────────────────────────────────────────────┐
│ CORE (host-agnostic — no framework, tracker or SCM names) │
│   AssertionSpec IR · Gates G1–G7 · ARIA-AT · ACT corpus  │
│   orchestrator state machine · metrics                    │
└──────────────────────────────────────────────────────────┘
        ▲            ▲            ▲            ▲
   substrate     tracker        scm       framework
    adapter      adapter      adapter      profile
        │            │            │            │
  storybook       jira         github    react+mui
  url             gh-issues    gitlab    vue / angular
  static-html     linear       bitbucket web-components
  harness         file/CSV     patch-out plain html
```

Only the bottom row is per-host. The core is the product.

### Substrate — the one adapter that sets the ceiling

Where the thing under test renders decides cost, latency and flake, so it is the adapter with the most
consequence.

| Substrate | Latency/iteration | Covers | Availability |
|---|---|---|---|
| **jsdom** (Vitest + Virtual Screen Reader) | ~1s | name/role/state, announcement order | Needs a component test setup; no layout ⇒ no contrast or focus-visible |
| **Isolated component address** (Storybook, or a bespoke harness route) | 10–30s | Everything except page-level structure | Best case; requires a story or fixture per component |
| **Live URL** (any running app or static page) | seconds–minutes | Everything, including page-level structure | **Lowest common denominator — always available** |

**Settled rule: the fix ⇄ verify loop runs on a component harness. Nothing else.** Page-level substrates run
at most once per run, after the loop converges, as pre-PR confirmation — never inside it.

A substrate qualifies as a loop substrate only if it is all four of:

1. **Fast** — re-renders in seconds, no rebuild, no deploy
2. **Hermetic** — no auth, no seeded data, no shared environment; identical result on every run
3. **Addressable** — a stable URL per (component, fixture, state)
4. **Watching** — a write to source reaches the served page **with no further command**

A component harness is the canonical implementation; a dev server with HMR at a stable route also qualifies.
A deployed application does not, on any of the four counts.

**Criterion 4 was implicit until 2026-08-25, and a real project fails it.** `packages/runner` writes a
patch, reverts it, and re-reads the served app to check the defect comes back; between write and read it
waits, on the assumption that "a dev server rebuilds on its own schedule". sv-mosaic's storybook does not:
`packages/storybook` depends on `@simpleview/sv-mosaic: workspace:*`, whose `exports` resolve to `dist/esm`,
and neither `vite.config.ts` nor `.storybook/main.ts` aliases the package to `src`. It serves **prebuilt**
output, and `build:esm` is a manual step. Pointed at it, `wcag run` waits for a rebuild that never happens
and reports a fail-closed verdict against a fix that is real — a false FAIL, so the direction is safe, but
the diagnosis is wrong and a reader would blame the fix.

Two ways to satisfy it, and a project must pick one before `wcag run` means anything there:

- **Serve a watching substrate.** For mosaic that is `pnpm host:dev`, which runs `build:esm` and then the
  library's own `tspc --watch` alongside storybook. Plain `storybook dev` is not enough.
- **Use the acceptance harness instead.** [`eval/mosaic/acceptance.mjs`](../eval/mosaic/README.md) rebuilds
  each arm itself. **This is why B3-minimal names it as the OracleRunner rather than reusing `wcag run`** —
  reasoning that was not written down anywhere before 2026-08-25.

Each project's answer is recorded in [`@wcag-bot/project-profile`](../packages/project-profile/README.md)'s
`ui.substrate.watchesSource`: required, no default, and a `false` must name the rebuild command.

The reasoning generalises from a concrete case worth keeping as a cautionary example. In a Kubernetes-hosted
app where the image tag is derived from the commit SHA, every iteration triggers a full pod rollout — a
3-iteration loop becomes three deploys, the per-ticket budget is spent on infrastructure rather than
inference, and infra flake gets recorded as bot failure, poisoning the precision-at-merge metric PLAN §7.3
depends on. Any host with a slow or non-hermetic substrate has the same problem.

This makes host capability **binary, not graduated**:

| Host provides | Bot capability |
|---|---|
| **Component harness** (+ framework profile) | Full loop · Tier A auto-eligible · the product as designed |
| **Live URL only** | Detection, codemods, analysis, and single-shot verification of *human* fixes. **No LLM fix loop.** |

A URL-only host still gets real value — a calibrated detector, deterministic codemods, and a trustworthy
status check on human PRs — but it does not get autonomous fixing. Degrading capability rather than
degrading accuracy is the point.

**The harness is therefore adoption gate #1**, ahead of tracker or SCM wiring: it is the difference between
the two rows above. Where a host has none, the adapter supplies one cheaply — a dev-server route
`/harness?c=<component>&f=<fixture>&s=<setup>` mounting a single component from a props fixture. Roughly a
day's work per framework, and it is the highest-leverage thing any adopting repo can do.

### What the harness structurally cannot cover

Confirming the harness as the loop substrate excludes **page-scoped success criteria from the auto-fix
loop** — they are not properties of any component:

> 2.4.1 bypass blocks · 2.4.2 page titled · 3.1.1 language of page · 2.4.5 multiple ways ·
> 1.4.10 reflow · 1.3.2 meaningful sequence (page level)

These remain detectable and analysable, and a drafted fix can be verified once on the page lane — but they
never iterate, so they are Tier B/C by construction.

This exclusion is real and small. The high-volume ticket classes are all component-scoped:

> **4.1.2 name/role/value · 1.1.1 non-text content · 3.3.2 labels · 1.4.3 contrast ·
> 2.4.7 focus visible · 2.1.1 keyboard · 2.4.3 focus order (within component) · 2.5.3 label in name**

Backlogs dominated by name/role/label work — which is the common case — sit almost entirely inside what the
harness can verify.

One hard requirement on any harness: **it must mount inside the host's real theme/style context.** A
component rendered without app theming yields wrong contrast results — precisely the class where model
judgement is weakest (layout F1 0.48).

jsdom is a later optimisation. **Start with the browser substrate** and add the fast tier once the gates are
calibrated.

---

## 2. System at a glance

An SVG of the built path is at [`docs/assets/oracle-architecture.svg`](./assets/oracle-architecture.svg).

### What exists today — the oracle path

Everything below is built, tested and calibrated. Nothing here talks to a model.

```
   Jira ticket / ACT case
            │
            ▼
   ┌────────────────────┐   no template   ┌────────────┐
   │ GATE 0 — compiler  │────────────────▶│  escalate  │
   │ rule id → template │                 └────────────┘
   └─────────┬──────────┘   Refusing is the feature: a rule the gates
             │              cannot decide never gets an invented check.
             ▼
   ┌────────────────────┐
   │   AssertionSpec    │  frozen, content-hashed, zod-validated
   └─────────┬──────────┘
             ▼
   ┌────────────────────┐
   │ COMPONENT HARNESS  │  fast · hermetic · addressable
   └─────────┬──────────┘
             │
   READ-ONLY GATES — verify() forces these first, whatever order the caller passed
   ┌──────────────────┬──────────────────┬──────────────────┐
   │  G1 axe          │  G2a snapshot    │  G2b CDP tree    │
   │  rule checks     │  role · name     │  value · desc    │
   ├──────────────────┼──────────────────┼──────────────────┤
   │  G8 DOM          │  G7 contrast     │  G4 aria-at      │
   │  markup, not AX  │  ratio/abstain   │  395 MUST claims │
   └──────────────────┴──────────────────┴──────────────────┘
             │
   MUTATING GATES — never before a read-only one
   ┌──────────────────────────┬──────────────────────────┐
   │  G6 behaviour            │  G3 simulator            │
   │  keyboard/focus/escape   │  announcements           │
   └──────────────────────────┴──────────────────────────┘
             │
             ▼
   ┌──────────────────────────────────────────────────────┐
   │ mergeOutcomes → computeVerdict                        │
   │ broken gate ▸ failure ▸ undecided ▸ nothing verified  │
   │ PASS only if every spec assertion was actually decided │
   └──────────────────────────────────────────────────────┘

   G5 non-regression is pipeline-owned, not absent: it measures a before/after
   delta, and a one-state verify() call has no delta to measure. The runner
   holds the before-scan and runs G5 as its own step 11.
```

Two properties of this picture are load-bearing, both learned from measured false-PASSes:

- **The read-only / mutating split is enforced, not documented.** A mutating gate running first can put
  the page into the state a later gate is asked to verify. Measured: with `[G6, G2a, G2b]` an
  `aria-expanded: true` assertion passed only because G6 had clicked the trigger.
- **G2a → G2b is routing, not fallback.** The ARIA snapshot structurally omits accessible descriptions
  and all range values, so 56 of 395 priority-1 assertions can *only* be decided by CDP. G2a abstains on
  those; the merge lets G2b's answer win over the abstention.

**The picture above is redrawn from the code, 2026-08-25.** It had drifted in three ways, and each one
would have sent a reader looking for the wrong thing:

| was | is | the source of truth |
|---|---|---|
| G8 absent from the stack | read-only, between G2b and G7 | `STANDARD_VERIFY_GATE_IDS` |
| G4 drawn as a mutating gate | read-only — it declares `mutatesPage: false` | `gates/aria-at.ts` |
| *"G5 non-regression: BLOCKED — see decisions/0002"* | built; pipeline-owned as step 11 | [ADR 0002](./decisions/0002-fingerprint-identity-blocks-g5.md), RESOLVED 2026-08-12 |

**Read the code, not this diagram, when the two disagree.** The order is not written down twice by
choice: `STANDARD_VERIFY_GATE_IDS` in `packages/a11y-verify/src/standard-gates.ts` lists the gates, and
`verify()` then partitions them on `mutatesPage` — `=== false` first, `=== true` second, stable within
each group. A gate that declares neither is a **refusal**, not a guess about which group it belongs to.
The composition is hashed into `VERIFIER_VERSION`, so changing it moves a number that every measurement
is stamped with.

**`G8` names two different things in this document, and only one of them is a gate.** The stack above
is `G8 DOM` — a read-only gate deciding `dom` assertions, in `gates/dom.ts`. The `G8 reviewer` in the
component table below, `REVIEWING (G8)` in the state machine, and "G8 adversarial review" in the loop
steps are a *review stage*, from an earlier design. Same label, unrelated concepts. Renaming one of them
is a decision nobody has taken; until then, read which is meant from its neighbours.

### What does not exist yet

**Updated 2026-08-13 — everything but the orchestrator has since been built.** Read the status, not
the prose:

| Component | State |
|---|---|
| `RUNNER` | ✅ built — `packages/runner`, the twelve steps |
| codemods | ✅ built — `packages/codemod`, **17 transforms**, every oracle-decidable ACT rule |
| `G8 reviewer` | ✅ built — the DOM gate, plus G5 regression over the rest of the page |
| CLI · MCP server | ✅ built — `packages/cli`, `packages/mcp-server` |
| **`FIX AGENT`** | ✅ **built** — `@wcag-bot/fix-agent`: `cursor-agent` as a second fix provider behind step 7, **fallback-only** on a typed codemod refusal; patch-as-data, only the runner writes |
| tracker / SCM adapters | ✅ built — `@wcag-bot/jira-adapter` (the Jira trigger + refusal write-back) and `@wcag-bot/scm-adapter` (the PR at the other end; local artifact by default, publish behind an explicit flag, always draft) |
| `ORCHESTRATOR` | ⬜ not built — no queue, no worktree-per-ticket |

**Worth stating plainly, because it settles an argument about intent:** this document has always
specified `FIX AGENT` as a component and "fixer (codemod **or** model)" as step 5 of the loop. The
model-authored fix path was never descoped by design — it simply had not been built yet. It landed
2026-08-13 with the deterministic codemods staying primary and the model as fallback only; ROADMAP
§"The goal" and [decisions/0003](./decisions/0003-fix-path-and-at-decisions.md) carry the three product
decisions that were made — not merely identified as gating — before it shipped.

Section 6 below (`ORCHESTRATOR`) is still unbuilt design; read it as such. Sections 7–11 describe the
runner, data model, layout, deployment and observability layers at varying degrees of build — check any
specific claim there against this table and docs/roadmap.md rather than assuming "design" language means
"not built."

The target shape: orchestrator dequeues a ticket → runner takes a git worktree → Gate 0 compiles →
baseline must FAIL → fixer (codemod or model) patches → the oracle above returns a verdict → G8 reviews
the diff → PR. See [docs/roadmap.md](./roadmap.md) for the phased path and what gates each step — every verb
in that sentence except "orchestrator dequeues" now names something real rather than a target.

**`a11y-verify` never talks to a model, and the fix agent never emits a verdict.** That separation is the
whole design.

---

## 3. Component inventory

### Packages (libraries — versioned, testable in isolation)

| Package | Owns | Notes |
|---|---|---|
| `@wcag-bot/assertion-spec` | The IR (§4): types, JSON Schema, validators | Zero dependencies. Everything else depends on this and nothing depends on everything else. |
| `@wcag-bot/a11y-verify` | **The oracle.** Gates 1–7, substrate drivers, CLI | The only place gate logic exists |
| `@wcag-bot/aria-at-data` | Vendored + parsed ARIA-AT CSVs → typed lookup by pattern/assertion id | Pinned to a commit; upgrading is a deliberate, reviewed act |
| `@wcag-bot/act-corpus` | 1,134 ACT test cases + calibration runner | Phase 0 exit criterion lives here |
| `@wcag-bot/codemods` | jscodeshift/ts-morph transforms (PLAN §5.4) | No model involved |
| `@wcag-bot/pattern-library` | Allowlisted APG patterns as Apex/Mosaic components | Human-reviewed; the real quality bar |
| `@wcag-bot/context-pack` | Deterministic context assembly (PLAN §12) | Pure function: `AssertionSpec → ContextPack` |

### Services

| Service | Lifetime | Responsibility |
|---|---|---|
| `orchestrator` | long-running | Webhooks, queue, ticket state machine, budget enforcement, clustering, Jira/GitHub I/O |
| `runner` | ephemeral, per run | Worktree, Gate 0, fix loop, verification, PR creation |

Deliberately **not** services: a vector store, an agent framework, a message bus. The queue is a Postgres
table with `FOR UPDATE SKIP LOCKED`. A first-adopter backlog is not a scale problem.

### Adapters (the only host-aware code)

```ts
interface SubstrateAdapter {
  readonly tier: 1 | 2 | 3
  prepare(ws: Workspace): Promise<void>          // build ONCE per run, not per iteration
  resolve(t: TargetRef): Promise<PageAddress>    // → a URL Playwright can open
  invalidate(changed: string[]): Promise<void>   // HMR if supported, else rebuild
  teardown(): Promise<void>
}

interface TrackerAdapter {                        // jira · github-issues · linear · file · none
  fetch(key: string): Promise<Ticket>
  comment(key: string, body: string): Promise<void>
  transition(key: string, state: string): Promise<void>
}

interface ScmAdapter {                            // github · gitlab · bitbucket · patch-out
  branch(name: string): Promise<void>
  commit(msg: string): Promise<void>
  openPr(pr: PrPayload): Promise<PrRef>           // 'patch-out' just writes a .patch — no host needed
}

interface TransformAdapter {                      // language-specific codemods
  readonly language: 'ts' | 'js' | 'vue' | 'html' | 'svelte'
  applicable(rule: ActRuleId): boolean
  apply(file: string, spec: AssertionSpec): Patch
}

interface FrameworkProfile {                      // how a fix is *written* in this repo's idiom
  framework: string
  designSystem?: string
  patterns: Partial<Record<ApgPattern, PatternRecipe>>
  conventions: RepoConventions                    // discovered, see below
}
```

`patch-out` matters more than it looks: with tracker `file` and scm `patch-out`, the whole bot runs as a
pure CLI against a checkout with no Jira, no GitHub and no network beyond the model API. That is the mode
every integration test and the eval harness should use, and it is the easiest possible first adoption.

### Host configuration — `.wcagbot.yml`

One file in the target repo. This is the entire onboarding surface.

```yaml
version: 1
framework: react
designSystem: mui                  # optional; unlocks a pattern recipe set
substrate:
  kind: storybook                  # storybook | harness | url | jsdom
  command: yarn storybook --ci
  url: http://localhost:6006
tracker: { kind: jira, projects: [DMSMVR, MOS], label: wcag }
scm:     { kind: github, repo: org/app }
scope:
  writable:  ["src/components/**", "src/theme/**"]
  forbidden: ["**/*.test.*", ".github/**", "**/*.spec.json"]
  maxFilesChanged: 5
budget: { perTicketUsd: 4, maxIterations: 3 }
```

`scope.forbidden` is compiled into the runner's mount permissions (§7), so principle 2 holds on any host
without the host having to think about it.

### Cold start — the repo profile

The hard problem a standalone bot has that a bespoke one does not: it lands in a codebase it has never seen
and must write a fix in *that repo's* idiom. Sprinkling a technically-correct `aria-label` into a codebase
that uses a `<VisuallyHidden>` component everywhere is a fix that passes every gate and still gets rejected
in review.

Resolved at onboarding by a **deterministic repo profile** — consistent with the no-RAG stance in PLAN §12,
because every field is a lookup or an AST query, not a similarity search:

| Field | Derived from |
|---|---|
| framework, design system, test runner, build tool | `package.json` / lockfile |
| theme + design-token locations | config resolution, then AST |
| **house style for a11y** — does the repo use `aria-label`, a `VisuallyHidden` component, `sr-only`? | grep + AST frequency count over existing source |
| component index and usage graph | ts-morph / LSP references |
| baseline violation profile | one full `a11y-verify` scan of the repo |

Cached, versioned, regenerated on demand. The house-style field is the one that most affects review
acceptance, and it is measurable: *count* the existing usages and follow the majority. That is a stronger
signal than anything a model would infer, and it is reproducible.

---

## 4. The core contract — `AssertionSpec`

The central data structure. Gate 0 produces it; the fix agent consumes it as a goal; `a11y-verify` consumes
it as a test definition; the eval harness replays it. If this type is right, the system is coherent.

```ts
interface AssertionSpec {
  specVersion: 1
  specId: string                    // content hash — identifies a frozen spec

  ticket: { key: string; url: string; title: string; body: string }

  criterion: {
    wcagSc: string                  // "4.1.2"
    level: 'A' | 'AA'
    actRuleId?: string              // "97a4e1" → unlocks ACT-calibrated rule gate
    apgPattern?: ApgPattern         // "checkbox" → unlocks ARIA-AT gate (G4)
  }

  substrate:
    | { kind: 'component'                    // the ONLY substrate the loop may use
        harnessUrl: string
        component: string
        fixture: FixtureRef                  // props that reproduce the violation
        setup?: SetupStep[] }                // drive to the state under test
    | { kind: 'page'; url: string; setup?: SetupStep[] }   // single-shot confirmation only, never looped

  // cf. ARIA-AT's setupScript column — same problem, same solution
  type SetupStep =
    | { do: 'click' | 'focus' | 'hover'; selector: string }
    | { do: 'press'; keys: string }
    | { do: 'setProp'; name: string; value: unknown }
    | { do: 'waitFor'; selector: string }

  target: {
    componentPath?: string          // src/components/RibbonButton.tsx
    selector: string                // scopes the "intended change" region for G5
  }

  assertions: Assertion[]

  // Hard limits. Enforced by the runner, not requested of the model.
  scope: {
    allowedWritePaths: string[]     // glob allowlist
    maxFilesChanged: number
    maxLinesChanged: number
  }
}

type Assertion =
  | { id: string; kind: 'ax-node';      selector: string
      expect: { role?: string; name?: string | RegExp; state?: Record<string, unknown> } }
  | { id: string; kind: 'aria-at';      pattern: ApgPattern; assertionId: string; priority: 1 | 2 | 3 }
  | { id: string; kind: 'announcement'; steps: VsrStep[]; expectPhrases: (string | RegExp)[] }
  | { id: string; kind: 'behavior';     scenario: BehaviorScenario; params?: Record<string, unknown> }
  | { id: string; kind: 'rule';         engine: 'axe' | 'equal-access'; ruleId: string }
  | { id: string; kind: 'contrast';     selector: string; minRatio: number }

type BehaviorScenario =
  | 'tab-order-matches-dom' | 'focus-visible-at-every-stop' | 'focus-returns-to-invoker'
  | 'escape-closes'         | 'focus-trapped-in-dialog'     | 'expanded-state-flips'
  | 'single-tabbable-in-composite' | 'no-keyboard-trap'
```

Three properties worth calling out:

- **`apgPattern` is the unlock key for Gate 4.** Present ⇒ every priority-1 assertion from
  `tests/apg/<pattern>/data/assertions.csv` is loaded and required, automatically. Absent ⇒ that gate is
  inapplicable, which is itself a signal the ticket may belong in Tier B.
- **`scope` is a security boundary, not a hint.** The runner mounts the worktree such that paths outside
  `allowedWritePaths` are unwritable. A patch that exceeds `maxFilesChanged` is rejected before verification
  — that's PLAN §5.5's diff budget, enforced.
- **`specId` is a content hash.** The spec is frozen at Gate 0 and immutable for the run's lifetime. This is
  how "the agent may not edit the test that defines its own success" becomes structural.

### Fixture + setup generation — Gate 0's real work

Committing to the component harness makes this Gate 0's hardest job, and it was under-specified before.
"Render `RibbonButton` in the state where its label is missing" requires knowing *which props* produce that
state — and many accessibility bugs are stateful (dialog open, menu expanded, error shown, row selected), so
mounting alone is not enough. Hence `fixture` **and** `setup`.

Sources, cheapest first:

1. **An existing story or fixture** — if the host has Storybook, stories *are* fixtures. Free, and already
   reviewed by the host team.
2. **Real usage in the codebase** — the AST already knows every call site and the props passed; derive a
   fixture from the instance the ticket points at.
3. **Model-generated**, from the component's prop types plus the ticket text. Last resort.

**The validation is already in the design and needs no new mechanism: the baseline run must FAIL.** A
fixture that doesn't reproduce the violation yields a passing baseline, which the state machine (§6) already
routes to `ESCALATED`. So "did we build the right fixture?" and "is this ticket reproducible?" are the same
question, answered by the same gate. Failure to construct a reproducing fixture is an escalation, never a
guess — and a model-generated fixture that happens to reproduce is still validated by the same rule.

Fixtures generated during a run are written into the PR alongside the fix. They are durable assets: the
next ticket touching that component starts at source 1.

---

## 5. The oracle — `a11y-verify`

### CLI

```bash
a11y-verify baseline --spec spec.json --out baseline.json      # must FAIL to proceed
a11y-verify check    --spec spec.json --against baseline.json  # loop + CI + eval
a11y-verify calibrate --corpus act                             # Phase 0 gate
```

Three call sites, one binary. If the loop's oracle and CI's oracle can drift, you get green-in-loop /
red-in-CI and reviewer trust is gone inside a week.

### Result contract

```ts
interface VerifyResult {
  verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE'
  specId: string
  verifierVersion: string           // recorded on every PR; a verdict is only meaningful with it

  target: Array<{
    assertionId: string
    status: 'pass' | 'fail' | 'inapplicable'
    expected: unknown
    actual: unknown
    nodes: Array<{ selector: string; axSubtree: AxNode; screenshot?: ArtifactRef }>
  }>

  regression: {
    newViolations: Violation[]      // G5 — must be []
    axTreeDiff: AxDiff[]            // must be empty OUTSIDE target.selector
    visualDiff: Array<{ story: string; pixelDelta: number; artifact: ArtifactRef }>
    unitTests: 'pass' | 'fail'
  }

  gates: Record<'G1'|'G2'|'G3'|'G4'|'G5'|'G6'|'G7', GateResult>
  artifacts: { axBefore: ArtifactRef; axAfter: ArtifactRef; spokenLog: ArtifactRef; screenshots: ArtifactRef[] }
  timing: Record<string, number>
}
```

### The feedback contract — the fix for "+52% cost, no gain"

What goes back to the fix agent on FAIL is **`result.target.filter(t => t.status === 'fail')`** — assertion
id, expected vs actual, selector, and the AX subtree at that node. Never a violation count.

```
✗ nameNotEmpty  node[2]  expected: name != ""   actual: name = ""
  <button class="ribbon-btn"> → AX: { role: "button", name: "", focusable: true }
  ...2 more nodes
```

The measured null result came from a loop whose feedback was *"still N violations"*. Actionable, located
feedback is the entire reason to iterate at all.

### `INCONCLUSIVE`

Returned when a gate cannot decide — harness failed to load, fixture threw, substrate timed out, contrast
unmeasurable behind an image. It routes to a human and **never to a retry**, so infrastructure failure can
never be laundered into a FAIL and burn an iteration. This is what keeps infra flake out of the precision
metric.

---

## 6. Orchestrator — ticket state machine

```
     INTAKE ──▶ CLUSTERED ──▶ COMPILING ──▶ BASELINING ──▶ FIXING ⇄ VERIFYING
                                  │              │             │        │
                                  │ no spec      │ baseline    │        │ all green
                                  ▼              │ PASSES      ▼        ▼
                              ESCALATED ◀────────┘         ESCALATED  REVIEWING (G8)
                                  ▲                (not reproducible)      │
                                  │                                        ▼
                                  └──────────── cap hit ───────────  PR_OPEN
                                                                          │
                                                    human approves ──▶ MERGED ──▶ VERIFIED_CLOSED
                                                    human rejects  ──▶ ESCALATED (+ label the failure mode)
```

**`BASELINING` failing open is important.** If the baseline run *passes*, the ticket is not reproducible on
this substrate — stale ticket, already fixed, or wrong substrate. Escalate; never attempt a fix. This alone
will retire a meaningful slice of a 63-ticket backlog for free.

Enforced by the orchestrator, never by the model:

- iteration cap 3, **and** monotonic progress — abort if `|failing|` does not strictly decrease
- per-ticket token/dollar budget, checked before each model call
- clustering: group by `target.componentPath` before scheduling, so one component fix answers N tickets
- human rejection at PR is recorded with a **failure-mode label**; that table is the input to prompt and
  pattern-library work, and to the false-PASS post-mortems PLAN §7.3 requires

---

## 7. Runner — isolation and the security boundary

One ephemeral runner per run. Sequence:

1. `git worktree add` at the ticket's base commit — isolated tree, no shared checkout
2. Build the component harness once (**not per iteration**)
3. Gate 0 → `AssertionSpec`, frozen and hashed
4. `a11y-verify baseline` → must FAIL
5. Loop ≤3: codemod **or** fix agent → `a11y-verify check` → feedback
6. G8 adversarial review (diff + gate output only — never the fixer's transcript)
7. Optional single app-lane confirmation
8. Push branch, open PR with artifacts attached
9. Destroy worktree

### Fix-agent tool surface — deliberately narrow

| Allowed | Denied |
|---|---|
| Read anywhere in the worktree | Write outside `spec.scope.allowedWritePaths` |
| Edit within `allowedWritePaths` | Any write to `*.spec.json`, `packages/a11y-verify/**`, CI config, `.github/**` |
| Run `a11y-verify check` | Arbitrary shell |
| Model API egress | All other network egress |

Principle 2 is a filesystem permission, not an instruction. An agent that *cannot* reach the assertion file
does not need to be told not to edit it.

### Credentials — least privilege

- **GitHub:** push branches + open PRs. **No merge permission, ever.** When auto-merge is eventually enabled
  (PLAN Phase 4) it is a repo rule keyed on the `a11y-verify` status check plus CODEOWNERS — a property of
  the repository, not a capability of the agent.
- **Jira:** read, comment, transition. No delete.
- **No production access. No database access. No cluster credentials.**

---

## 8. Data model

```sql
ticket(key PK, source, wcag_sc, tier, component_path, cluster_id, state, created_at)
run(id PK, ticket_key FK, base_sha, spec_id, verdict, escalation_reason,
    tokens_in, tokens_out, cost_usd, verifier_version, started_at, ended_at)
iteration(id PK, run_id FK, n, patch_diff, failing_before int, failing_after int,
          verify_result jsonb, model, tokens, cost_usd)
gate_result(id PK, iteration_id FK, gate, status, detail jsonb)
artifact(id PK, run_id FK, kind, path, sha256)      -- ax snapshots, screenshots, spoken logs
review_outcome(run_id FK, reviewer, decision, failure_mode, notes)
eval_result(id PK, benchmark, case_id, verdict, expected, verifier_version, run_at)
```

`iteration.failing_before/after` is what makes the monotonic-progress rule and the "does iterating help?"
question directly queryable — the exact measurement the published study had to reconstruct.

`eval_result` keyed on `verifier_version` is how you detect the worst possible bug: an oracle regression.
Fixer accuracy moving is interesting; oracle accuracy moving invalidates every number that came before it.

---

## 9. Repository layout

```
wcag-bot/
├── packages/
│   ├── assertion-spec/        # the IR — zero deps
│   ├── a11y-verify/
│   │   ├── src/gates/         # rules · axtree · virtual-sr · aria-at · regression · behavior · contrast
│   │   ├── src/substrate/     # component · route · (jsdom later)
│   │   └── src/cli.ts
│   ├── aria-at-data/          # vendored w3c/aria-at CSVs, pinned commit
│   ├── act-corpus/            # 1,134 cases + calibration runner
│   ├── codemods/              # core transform registry
│   ├── pattern-library/       # framework-agnostic pattern definitions
│   └── context-pack/
├── adapters/
│   ├── substrate-storybook/   ├── substrate-harness/   ├── substrate-url/
│   ├── tracker-jira/          ├── tracker-github/      ├── tracker-file/
│   ├── scm-github/            ├── scm-patch-out/
│   ├── transform-ts/          ├── transform-html/
│   └── profile-react-mui/     └── profile-html/        # pattern recipes per stack
├── services/
│   ├── orchestrator/
│   └── runner/
├── eval/
│   ├── act/                   # universal calibration corpus
│   ├── replay/                # per-host: replay a repo's own closed tickets
│   └── report/
└── examples/
    └── harness-react/         # reference component harness an adopter can copy
```

**Its own repo, always.** The bot is the product; host projects depend on it, never the reverse. Its release
cadence, its version, and its verdicts must be independent of any adopting application's build.

The adapter boundary is a packaging boundary too: adapters ship as separate entry points so a host installs
only what it uses, and so a new host stack means writing one adapter rather than touching core.

`aria-at-data` vendors rather than fetches at runtime: a network dependency inside the oracle would make
verdicts non-reproducible, which breaks the eval harness.

---

## 10. Deployment

Three shipping modes, in increasing order of commitment. Build them in this order — each is a superset of
the last, and mode 1 is what the eval harness uses forever.

**Mode 1 — CLI (build first).** `npx wcag-bot run --input ./run-input.json` against a local checkout, with
tracker `file` and scm `patch-out`. No service, no database, no webhooks, no network beyond the model API.
This is the integration-test mode, the eval-harness mode, and the lowest-friction way for any new host to
try the bot.

**Mode 2 — CI job.** `a11y-verify check` as a **status check in its own fast lane**, plus optional
fix-on-label. Requires nothing but a CI runner.

**Mode 3 — Service.** `orchestrator` (one Node service, one replica, Postgres) + `runner` as an in-process
worker pool, concurrency 2–4, one git worktree each, Playwright browsers baked into the image. Webhooks,
queue, budget, dashboards.

Do not build a distributed system for a first adopter's backlog. Promote runners to container Jobs only when
concurrency actually binds — the interface (`spec.json` in, `VerifyResult` + branch out) is already the right
seam, so it is a later swap and not a rewrite.

**Requirement the bot imposes on any host:** its verification runs in **its own isolated lane**, never inside
the host's existing end-to-end suite. Those suites commonly carry infrastructure flake — truncating
`--max-failures`, port-forward drops, shared-environment contention — and coupling to one attributes that
flake to the bot, destroying the precision numbers Phase 3 gates on. This is non-negotiable and belongs in
the adoption checklist.

**Mode 0 — Editor plugin (MCP).** Ships alongside mode 1, from the same core.

The realisation that makes this cheap: **in plugin mode the host is the fixer.** Cursor and Claude Code are
already capable code-editing agents with full repo context and a model. What they do not have is a
trustworthy accessibility oracle. So the plugin ships the oracle and the host supplies the loop — which is
principle #1 paying off rather than a new design.

MCP is the portable surface: one stdio server works in Cursor, Claude Code, Windsurf, Zed and Cline.

**Tool surface** — a thin wrapper over `a11y-verify`, which is already a library with a CLI:

| Tool | Returns |
|---|---|
| `a11y_scan(target)` | Violations, scoped to a component or page. Detection only. |
| `a11y_compile_spec(ticket, target)` | An `AssertionSpec` (Gate 0) — turns prose into checkable assertions |
| `a11y_baseline(spec)` | Baseline result. **Must FAIL**, else the issue isn't reproducible |
| `a11y_verify(spec, baselineId)` | Full `VerifyResult` — the failing assertions with expected/actual and node locations |
| `a11y_codemods_list()` / `a11y_codemod_apply(ruleId, paths)` | The 35 deterministic fixes — no model call |
| `a11y_pattern(name)` | ARIA-AT priority-1 assertions + the allowlisted recipe for an APG pattern |

`a11y_verify`'s return value is the whole point. A host agent that gets *"node[2] role=button, name=''"*
converges; one that gets *"3 violations"* flails — the same distinction that decided the published null
result (PLAN §2). Exposing the codemod tools matters just as much: it hands the host the 38.5% of ACT rules
that need no model at all, as a single call.

**What plugin mode gives up — state this plainly.** Every guardrail in §7 is enforced by the runner owning
the filesystem and the budget. A plugin owns neither:

| Guardrail | Service mode | Plugin mode |
|---|---|---|
| Spec immutable during the loop | Filesystem permission | Advisory only |
| Write-path allowlist / diff budget | Mount permission | Advisory only |
| Iteration cap + monotonic progress | Orchestrator-enforced | Host agent decides when to stop |
| Precision-at-merge measurement | Postgres + review outcomes | None |

So: **plugin mode is assistive, service mode is autonomous.** A human is in the loop by construction in the
plugin — they are driving the editor — which is what makes the missing enforcement acceptable there and
unacceptable for unattended merging. Same oracle, same verdicts, different amount of trust earned.

Practical constraint: `a11y_verify` spawns Playwright against the harness, so a call takes 10–30s and the
harness must already be running. The tool description must say so, or host agents will retry it as if it had
hung.

**Claude Code specifically** can take more than MCP — a plugin bundling the MCP server (the oracle), a skill
(the methodology: tiering, "never invent alt text", when a ticket must escalate), a `PostToolUse` hook that
auto-verifies any edited component without the agent having to remember, and the Gate 8 adversarial reviewer
as a subagent. Cursor gets the MCP server plus a rules file carrying the same methodology. Neither requires
core changes.

**Multi-tenancy** is deliberately deferred. Modes 1 and 2 are inherently single-repo; mode 3 is single-tenant
per deployment. If the bot later needs to serve many repos from one installation, the boundary to add is
tenant-scoping on the data model (§8) plus per-tenant credential isolation — not a redesign. Decide this
before Phase 3, not now (§13).

---

## 11. Observability

Every run emits: the frozen spec, per-iteration failing-assertion counts, all gate results, full model
transcripts, and artifacts (AX snapshots before/after, screenshots, spoken-phrase logs).

- **On the PR:** AX-tree diff and before/after screenshots inline. The reviewer should be able to approve
  from the PR body alone — that is what makes "human approves every merge" cost 30 seconds instead of 30
  minutes, which is what makes the whole programme viable.
- **Dashboard:** precision-at-merge and false-PASS rate (the two ⭐ metrics), plus escalation reasons ranked.
- **Alert:** any false-PASS triggers a post-mortem and a new ACT-corpus-style regression case in
  `eval/`. Every false-PASS should permanently become a test.

---

## 12. Build order

Mirrors PLAN §10, expressed as components:

| Phase | Build | Done when |
|---|---|---|
| **0a** | `assertion-spec`, `aria-at-data`, substrate driver + harness | Harness renders a component at a stable URL |
| **0b** | `a11y-verify` G1–G7 + CLI | — |
| **0c** | `act-corpus` calibration | **<1% false-PASS on 1,134 cases** — hard gate on everything downstream |
| **1** | `eval/replay` over the 27 closed tickets | Frozen baseline numbers exist |
| **2** | `codemods` + minimal orchestrator | First PRs merged, zero regressions |
| **3** | Gate 0 compiler, fix agent, G8, full state machine | Precision at merge ≥95%, N≥30 |
| **4** | Auto-merge repo rule, Tier B drafting, Mosaic | False-PASS <2% sustained |

Note 0c gates 1, which gates 2. The temptation will be to build the fix agent early because it demos well;
building it before the oracle is calibrated is exactly how you reproduce the published null result with no
way to detect that you have.

---

## 13. Decisions needed

1. **Which stack is the reference adapter set?** The first `FrameworkProfile` and `SubstrateAdapter` pair
   define the shape every later adapter copies, so build them against a real host with real tickets rather
   than against a toy. Recommend React + an isolated component address, since that combination exercises
   every gate including contrast and focus-visible.
2. **Harness ownership** — the isolated component address lives in the *host* repo, not the bot. It must
   mount inside the host's real theme context, and a harness that drifts from real theming silently corrupts
   contrast results. The bot ships a reference implementation (`examples/harness-react`) that hosts copy; it
   never owns one.
3. **Product shape** — internal tool, sellable product, or open source? Does not block Phases 0–2 (mode 1 and
   2 serve all three identically), but it decides multi-tenancy, credential isolation and packaging before
   Phase 3. Assumption until told otherwise: **single-tenant, repo-agnostic, distributed as a package** —
   which is the correct first move under all three shapes.
4. **Model routing** — Gate 0/G8 on Opus, fixer on Sonnet is the starting assumption. Confirm against Phase 1
   baselines rather than assuming; the cheapest model that clears the gates is the right one, and the gates
   are exactly what make that safe to discover empirically.
5. **Storage** — Modes 1 and 2 need none. Mode 3 needs durable Postgres before Phase 3, because
   precision-at-merge is not credible without durable history.
6. Carried from PLAN §11: first-adopter scope, pattern-library review ownership, the optional quarterly AT
   pass, and auto-merge appetite.
