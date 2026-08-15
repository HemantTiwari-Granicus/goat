/**
 * The read path — **the reason the telemetry branch exists.**
 *
 * `RunResult.telemetry` was produced and consumed by nothing: no reporter, no
 * command, no eval. An instrument whose output nobody can read is not an
 * instrument, and `TICKET-CALIBRATION.md` §9 opens with *"Measure before
 * promising"* — a before/after claim has to come out of something the bot
 * prints.
 *
 * ## The one rule this file enforces
 *
 * **The unmeasured count is not omittable.** Every rendering here prints the
 * split — what was measured, how many segments were not, and why — on the same
 * line as, or immediately under, the total. A summary that printed
 * `cost: $0.031` and stopped would recreate at the presentation layer exactly
 * the defect the aggregator was repaired for: a number that reads as complete
 * because nothing beside it says otherwise.
 *
 * Structural and tolerant of a shape it does not recognise, like
 * `renderRunResult`: this reads a `wcag run --json` artifact off disk, which may
 * have been produced by a different build. A renderer that throws on an
 * unexpected field turns a real run into a CLI crash. What it will not do is
 * *invent* — an unreadable summary is reported as unreadable, never as zero.
 */

/** `UNMEASURED` in `@wcag-bot/runner`. Restated because this file parses JSON. */
const UNMEASURED = 'unmeasured';

interface RawMetric {
  readonly status?: unknown;
  readonly value?: unknown;
  readonly measuredValue?: unknown;
  readonly unmeasuredSegments?: unknown;
  readonly reasons?: unknown;
}

interface RawIteration {
  readonly n?: unknown;
  readonly model?: unknown;
  readonly phase?: unknown;
  readonly tokens?: RawMetric;
  readonly tokensIn?: RawMetric;
  readonly tokensOut?: RawMetric;
  readonly costUsd?: RawMetric;
}

interface RawSummary {
  readonly tokensIn?: RawMetric;
  readonly tokensOut?: RawMetric;
  readonly tokens?: RawMetric;
  readonly costUsd?: RawMetric;
  readonly iterations?: unknown;
  readonly unmeasuredSegments?: unknown;
  readonly unmeasuredReasons?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * One metric, as a line that cannot be mistaken for a complete number.
 *
 * A measured metric prints its value. An unavailable one prints the measured
 * subtotal **and** says how many segments are missing from it, in the same
 * breath: `≥ 1145 (INCOMPLETE — 1 segment unmeasured)`. The `≥` is doing work —
 * it is the only honest relational operator available for a partial sum.
 */
export function renderMetric(metric: RawMetric | undefined, unit = ''): string {
  if (!isRecord(metric)) return 'UNREADABLE (no metric recorded)';
  if (metric.status === 'measured') {
    return typeof metric.value === 'number'
      ? `${metric.value}${unit}`
      : 'UNREADABLE (measured, but no numeric value)';
  }
  if (metric.status === 'unavailable') {
    const subtotal = typeof metric.measuredValue === 'number' ? metric.measuredValue : null;
    const segments =
      typeof metric.unmeasuredSegments === 'number' ? metric.unmeasuredSegments : null;
    const head = subtotal === null ? 'UNKNOWN' : `≥ ${subtotal}${unit}`;
    const tail =
      segments === null
        ? 'INCOMPLETE — segment count not recorded'
        : `INCOMPLETE — ${segments} segment(s) unmeasured`;
    return `${head} (${tail})`;
  }
  // A `value` of the sentinel with no status is a persisted record from a build
  // that typed it differently. Say so; do not read it as a number.
  if (metric.value === UNMEASURED) return 'UNKNOWN (INCOMPLETE — sentinel, no status)';
  return 'UNREADABLE (unrecognised metric shape)';
}

/**
 * The whole summary, as a block.
 *
 * `COMPLETE` / `INCOMPLETE` is the first word after the header, before any
 * number, so it cannot be skimmed past.
 */
export function renderTelemetrySummary(telemetry: unknown, label = 'telemetry'): string {
  if (!isRecord(telemetry)) {
    return (
      `${label}: NOT RECORDED — this result carries no telemetry block. That is unknown ` +
      `spend, not zero spend.`
    );
  }
  const summary = telemetry as RawSummary;
  const segments =
    typeof summary.unmeasuredSegments === 'number' ? summary.unmeasuredSegments : null;
  const reasons = strings(summary.unmeasuredReasons);
  const complete = segments === 0;

  const lines: string[] = [
    `${label}: ${
      segments === null
        ? 'COMPLETENESS UNKNOWN — no unmeasured-segment count recorded'
        : complete
          ? 'COMPLETE — 0 unmeasured segments'
          : `INCOMPLETE — ${segments} unmeasured segment(s)`
    }`,
    `  effective tokens: ${renderMetric(summary.tokens)}`,
    `  tokens in / out:  ${renderMetric(summary.tokensIn)} / ${renderMetric(summary.tokensOut)}`,
    `  cost:             ${renderMetric(summary.costUsd, ' USD')}`,
  ];

  // **`0` and "no list was recorded" are two different facts here too.** An
  // absent `iterations` printed as `model calls: 0` is blocker 1 rebuilt at the
  // presentation layer: a confident count derived from a field nobody wrote.
  const iterations = Array.isArray(summary.iterations) ? summary.iterations : null;
  lines.push(
    `  model calls:      ${
      iterations === null ? 'NOT RECORDED (no per-call breakdown in this record)' : iterations.length
    }`,
  );
  for (const raw of iterations ?? []) {
    if (!isRecord(raw)) continue;
    const it = raw as RawIteration;
    const n = typeof it.n === 'number' ? it.n : '?';
    const model = typeof it.model === 'string' ? it.model : '(unnamed provider)';
    const phase = typeof it.phase === 'string' ? it.phase : '(phase not recorded)';
    lines.push(
      `    ${String(n).padStart(2)} ${model} · ${phase} · ` +
        `${renderMetric(it.tokens)} tok · ${renderMetric(it.costUsd, ' USD')}`,
    );
  }

  // Printed whenever anything is missing, and the count above is printed
  // always. Between them there is no rendering of this record in which the
  // unmeasured half is invisible.
  if (segments !== 0) {
    lines.push(reasons.length > 0 ? '  not measured:' : '  not measured: (no reason recorded)');
    for (const reason of reasons) lines.push(`    - ${reason}`);
  }
  return lines.join('\n');
}

/** Pull `telemetry` off a `wcag run --json` artifact, wherever it was wrapped. */
export function telemetryOf(document: unknown): unknown {
  if (!isRecord(document)) return undefined;
  if ('telemetry' in document) return document['telemetry'];
  // `wcag prepare-pr` takes `{outcome, ticket}`; a caller may wrap the whole
  // result the same way. Look one level down before giving up.
  const nested = document['result'];
  if (isRecord(nested) && 'telemetry' in nested) return nested['telemetry'];
  return undefined;
}
