# ADR 0005 — Effective tokens are raw-sum

**Status:** accepted · **Date:** 2026-08-15

## Decision

`effectiveTokens` is defined as the raw sum:

`inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens`

Primitive counters stay raw in telemetry records. Any normalized view is a
separate derived metric, not a rewrite of the primitive fields.

## Why

The cost ladder in `TICKET-CALIBRATION.md` is currently estimated, and this
ticket's instrument exists to make before/after claims measurable. A frozen
definition has to be:

1. **Computable from provider output alone.** `cursor-agent` reports raw token
   counters; no model-pricing metadata is required to compute this sum.
2. **Version-stable and auditable.** Recomputing from stored raw fields is
   deterministic, and disagreements are explainable by arithmetic rather than
   pricing-table drift.
3. **Compatible with fail-closed accounting.** When one segment is unmeasured,
   totals are typed unavailable with explicit unmeasured counts; no silent
   normalization fills gaps.
4. **The four counters are disjoint, which is what makes raw summation correct.**
   Measured on `cursor-agent` across three runs of the same prompt:
   `inputTokens` and `cacheReadTokens` are constant-sum — a cache hit moves
   tokens from the first into the second rather than adding them to both, so no
   token is counted twice and the sum is *cache-neutral*: a cached and an
   uncached run of the same prompt score identically. This was assumed and never
   written down; recording it here is what a future reader needs before deciding
   the metric double-counts and "fixing" it.

## What This Forecloses

- **No implicit cache normalization in `effectiveTokens`.** Discounting cache
  reads/writes by policy or provider pricing tiers is out of scope for this
  metric.
- **No silent migration of stored token fields.** Historical records remain raw;
  any future normalized metric must be additive and named separately.
- **No inferred costs from token counts alone.** `costUsd` remains unavailable
  unless a provider (or an explicitly configured pricing table) supplies a
  measurable USD basis.
