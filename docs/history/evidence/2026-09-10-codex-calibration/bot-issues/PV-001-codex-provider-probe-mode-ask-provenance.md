# PV-001 — Codex provider probe reports a Cursor-only field as true

## Reproduction

The current provider probe selects `codex-cli` and correctly checks its static
read-only configuration through `hasReadOnlyConfiguration('codex-cli')`, which
looks for `--sandbox read-only` in `CODEX_READ_ONLY_SANDBOX_ARGS`.

Its public result still exposes that boolean as `modeAskPresent`, and
`wcag provider-probe` prints it as:

```text
modeAskPresent: true
```

Codex is spawned from `packages/fix-agent/src/codex.ts` with `--sandbox
read-only`; its argument vector contains no Cursor `--mode ask` flag. The
provider-probe type, CLI output, failure reason, and several result paths still
name the Cursor-specific property.

## Impact

A successful Codex probe can publish a literal false provenance statement in
an operator-facing safety record. Its empirical scratch check remains useful,
and the adapter is currently configured read-only, but the `modeAskPresent`
line cannot be used as evidence about the selected Codex process.

This is not evidence that the Codex sandbox was bypassed, and it does not make
any real assistive-technology claim.

## Expected

Replace the Cursor-specific result field with a provider-neutral read-only
configuration result that carries the provider id and the checked policy (for
example `cursor --mode ask`, `claude --tools ''`, or `codex --sandbox
read-only`). Keep the empirical scratch observation as a distinct fact. Add a
Codex-selected probe test which proves the public record identifies the Codex
sandbox and never reports `--mode ask`.

## Actual

The public result and CLI line were named `modeAskPresent`, while production
selected the read-only control by provider. A Codex result could therefore
print `modeAskPresent: true` even though the Codex argv contained no such flag.

## Status

Fixed locally. The result and CLI now emit `readOnlyConfigurationPresent`.
The static check uses Cursor `--mode ask`, Claude `--tools ""`, or Codex
`--sandbox read-only`, and unresolved providers report false.

## Evidence

Reviewed 2026-09-10 against:

- `packages/fix-agent/src/provider-probe.ts` (`hasReadOnlyConfiguration`,
  `ProviderProbeResult.modeAskPresent`, and all return records)
- `packages/fix-agent/src/codex.ts` (`baseArgs`)
- `packages/cli/src/commands.ts` (`cmdProviderProbe`)

Targeted verifier command:

```sh
pnpm --filter @wcag-bot/fix-agent exec vitest run test/codex-cli.test.ts test/provider-select.test.ts test/provider-probe.test.ts
```

Observed before the correction: 3 files, 53 tests passed, revealing the missing
public provenance assertion. Observed after the correction: the complete
fix-agent suite passed 302/302 tests and the complete CLI suite passed 89/89
tests. Independent reviewer Terra reran the targeted provider tests after the
correction: 3 files, 53/53 passed, with no remaining executable Codex provenance
defect.
