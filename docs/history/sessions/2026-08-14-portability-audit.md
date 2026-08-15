# Portability audit: SESSION REPORT

Branch: `work/portability-audit` · base: generation 2 `b1209b5` · gates: **1436** green (was 1434; +2 parse-guard tests).

## SILENTLY-WRONG (headline)

Assumptions that produce *plausible but incorrect* output on a non-Apex repo, rather than failing loudly.

| # | Finding | Status |
|---|---|---|
| 1 | **Parse guard fail-open on unverifiable extensions.** `checkScriptParses` returned `{ok:true}` whenever `scriptKindForPath` was `null`. Editing `.vue` / `.svelte` / `.astro` / `.scss` / `.erb` (etc.) got **no** re-parse. The JSX tag-truncation class (`onClick={() =>` cut at `>` inside `=>`) could emit corrupted markup and still ship as a successful patch. On React/TS this was already guarded; on every other source format it was invisible. | **FIXED** this session |
| 2 | **Residual (deliberate, not fixed in this audit):** `.html` / `.htm` / `.css` remained **skipped** so ACT 38/38 stayed unchanged. **Later:** `.css` moved to `parse` (postcss) with ACT still 38/38; `.html`/`.htm` still skipped (parse5 ticket). | Open for HTML only |

No other silently-wrong couplings turned up in `packages/*/src` that produce wrong *output* (as opposed to loud refusal, missing adapter, or eval-only Apex harnesses). A clean bill beyond #1 is the honest result.

## Coupling classification

Every `apex` / `DMSMVR` / `granicus` hit in `packages/*/src`, plus non-string couplings found by reading seams.

### HARD COUPLING

| Location | Class | Notes |
|---|---|---|
| `codemod/src/parse-guard.ts` (pre-fix) | **SILENTLY WRONG** | Unrecognised editable extensions skipped. Fixed: fail closed → `unparseable-output`. |
| `codemod` transforms (markup editors) | HARD (loud) | Tag/attr editors assume HTML/JSX attribute spelling. On Vue/Svelte they would mis-edit *and* (pre-fix) pass the guard. Post-fix they **refuse** before emit. Not silently wrong anymore. |
| `jira-adapter/*` | HARD (adapter boundary) | Jira Server/DC field mapping and browse URLs. Correct place for tracker coupling; GitHub Issues / Linear need a sibling adapter, not core changes. |

### CONFIG (injectable / should be supplied per host)

| Location | Notes |
|---|---|
| `gate0` `DEFAULT_SCOPE` (`**/src/**`, `src/**`, ceilings) | Hardcoded defaults shaped by Apex layout history (`containers/react/src/…`). Wrong allow-list → `checkScope` refuses (loud) or admits too much. Adopters must override `scope` for their tree. |
| `a11y-verify` `OpenOptions.storageState`, `ignoreHTTPSErrors`, `viewport` | Auth and TLS are injected; no Apex URL in the library. Host supplies session. |
| `runner` substrate URL / harness URL / opener | Injected. No hardcoded host in core. |
| `scm-adapter` `BRANCH_PREFIX` (`wcag/`), bot identity | Convention, not Apex-named. Ticket key is whatever the tracker gives. |
| MCP / CLI example strings (`DMSMVR-4569`) | Documentation in schemas only; not enforced enums. |

### FIXTURE / EXAMPLE / COMMENT

| Location | Notes |
|---|---|
| Almost all `DMSMVR-*` mentions in `gate0`, `codemod`, `assertion-spec`, `a11y-verify`, `runner`, `inference` | Ticket ids in comments explaining *why* a refusal or scenario exists. Not runtime coupling. |
| `eval/phase2`, `eval/phase5`, `eval/phase3`, `live-apex.mjs`, `capture-session.mjs` | Apex URLs (`dms-test.local.granicuscrm.com`), OAuth redirect capture, `DMSMVR-*` fixtures, Jira browse links. **Eval harness, not product core.** |
| `jira-adapter` docs citing `jira.granicus.com` | Example base URL in comments/CLI help. |
| `scm-adapter/src/branch-name.ts` example `wcag/DMSMVR-4569-97a4e1` | Docstring example only. |

## Assumption-class findings

### Framework / language

- Guard as of this audit: **parse** `.ts/.tsx/.js/.jsx/.mjs/.cjs`; **skip** `.html/.htm/.css`; **refuse** everything else. **Superseded:** `docs/history/sessions/2026-08-14-framework-parsers.md` adds verifying parsers for `.vue`/`.svelte`/`.scss`/`.css`; `.html`/`.htm` stay skipped; `.astro` stays refused.
- Transforms are text/HTML-tag oriented (plus a few CSS). They do not contain a Vue/Svelte rewrite AST. Pre-fix, a `.vue` edit was unverified; this audit made it a typed refusal; framework-parsers later verifies those formats without adding framework codemods.
- Several Apex-shaped *signals* (`data-adds`, `data-action`) cause **`signal-missing` refusals** when absent: loud, not silent. House-style measurement falls back to `aria-label` with `measured: false` and an explicit note when the idiom set is empty or tied.

### Substrate

- Core takes a Playwright page / harness URL / optional `storageState`. No hardcoded Apex host in packages.
- OAuth + `storageState` live in `eval/phase5/live-*.mjs` and `capture-session.mjs`.
- A repo with no running app: needs a substrate URL or component harness; without one the runner cannot verify. That is an adoption gate, not a silent wrong answer.

### Ticket source

- Runner ticket shape is generic (`key`, title, body, url).
- `jira-adapter` is Jira-shaped (Server/DC). GitHub Issues / Linear: new adapter, same runner.
- `compileKey` / IR do not require `PROJ-123`; classifier prose is tracker-agnostic. Eval tickets are Jira-flavoured.

### SCM

- Git branch/commit/PR via `scm-adapter`. Branch names sanitize arbitrary ticket keys. GitHub publish is optional and probes the environment.
- No Apex remote hardcoded in core.

### Build / test (target repo)

- Bot packages are Node/TS/pnpm. The *target* repo need not be a TS monorepo; codemods edit files the host lists.
- Non-JS targets that are not `.html`/`.css` now refuse at the parse guard rather than emitting.

### Verification (oracle)

- Gates G1-G8 operate on browser AX/DOM/axe/contrast/behaviour. No Apex route or component names in gate logic.
- Apex references in `a11y-verify` are comments about live-harness measurement history.

## Parse-guard fix (what it now refuses)

`dispositionForPath`:

| Extension | Disposition |
|---|---|
| `.ts` `.tsx` `.js` `.jsx` `.mjs` `.cjs` | `parse` (TS compiler; refuse on parse errors) |
| `.html` `.htm` `.css` | `skip` (unchanged in this audit; ACT + CSS path) |
| `.vue` `.svelte` `.astro` `.scss` `.erb` … (any other) | `refuse` → `unparseable-output` |

**Later:** see `docs/history/sessions/2026-08-14-framework-parsers.md` for the current table (`.vue`/`.svelte`/`.scss`/`.css` parse; `.html`/`.htm` skip; `.astro` still refuse).

Refusal kind reused: `unparseable-output` (reason text distinguishes "does not parse" vs "cannot verify extension"). Tests in `packages/codemod/test/jsx-reparse.test.ts`.

## Onboarding checklist

To point this bot at a **new** repository:

1. **Substrate.** Provide a hermetic component harness URL (preferred) or a live URL the bot can open. Without it: detect/codemod only, no trustworthy fix loop.
2. **Auth (if needed).** Playwright `storageState` path (or equivalent opener). Capture is host-specific; do not bake credentials into specs.
3. **Write scope.** Override Gate 0 `scope.allowedWritePaths` / deny / ceilings to match the host layout (`src/` vs `app/` vs `packages/*/src`). Defaults are broad-`src`-shaped, not universal.
4. **Candidate files.** Tell the fixer which paths to read/edit; do not assume monorepo layout.
5. **Framework profile.** As of this audit: HTML/JSX/TS (+ skipped `.css`) only; Vue/Svelte/Astro/SCSS/ERB edits **refused**. Superseded by framework-parsers for Vue/Svelte/SCSS/CSS verification. Plain/Angular `.html` still edits without re-parse (ACT invariant).
6. **Tracker adapter.** Use `jira-adapter` or supply tickets yourself (`key` + prose). Other trackers need a new adapter.
7. **SCM.** Git repo with a default branch; optional `gh` for draft PRs. Branch prefix `wcag/` is fine to keep.
8. **House style.** Prefer measuring over a representative file set so VisuallyHidden-vs-`aria-label` is decided by count, not by Apex habit.
9. **Signals for name transforms.** Icon-name codemods need machine-readable action nouns (`data-action` / `data-adds` or refuse). Do not expect heading-singularisation.
10. **Verify.** Run calibration / phase evals only as *this* bot's self-check; host CI must not be the oracle.

As of this audit it was **impossible without code changes** to parse-verify Vue/Svelte/Astro SFCs. Framework-parsers later unlocks Vue/Svelte/SCSS/CSS verification (not Astro). Still open: parse-verified Angular-in-`.html`; non-Jira tracker pull without a new adapter; non-browser substrates inside the loop.

## Frozen artifacts

- `packages/act-corpus/data/derived/calibration-full.json`: untouched
- `eval/phase2/results.json`: untouched

## Verdict

**Core is portable today.** Oracle, IR, runner contracts, and adapters are host-agnostic; Apex lives in eval harnesses, comments, and defaults. The one silently-wrong product defect found was the parse guard's fail-open on non-JS/TS sources; that now refuses. Remaining gaps are loud refusals or deliberate ACT exemptions, not quiet wrong fixes.
