/**
 * The Claude result envelope, and the two traps measured in it on 2026-08-20.
 *
 * Both fixtures below are **real captured output**, not invented shapes. The
 * error one came from a `claude -p` call on a host that was not logged in; the
 * success one from the same host after login. Every field is as the CLI wrote
 * it, including the ones that contradict each other.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { observeClaudeStdout, nextModelUp, CLAUDE_MODEL_LADDER } from '../src/claude.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EVIDENCE_DIR = resolvePath(
  HERE,
  '../../../docs/history/evidence/2026-08-21-b2-dollar-authority/B2',
);

const CAP_MID_LARGE = readFileSync(resolvePath(EVIDENCE_DIR, 'cap-mid-large.json'), 'utf8');
const CAP_AMPLE_LARGE = readFileSync(resolvePath(EVIDENCE_DIR, 'cap-ample-large.json'), 'utf8');

/** Captured verbatim: a call that never reached the model. */
const NOT_LOGGED_IN = JSON.stringify({
  is_error: true,
  duration_api_ms: 0,
  num_turns: 1,
  session_id: 'a5f383cb-003f-4ca1-88f1-77d197aa2282',
  total_cost_usd: 0,
  usage: {
    input_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens: 0,
  },
  modelUsage: {},
  terminal_reason: 'api_error',
  subtype: 'success',
  result: 'Not logged in · Please run /login',
  type: 'result',
});

describe('the not-logged-in envelope — the trap that reads as success', () => {
  it('fails closed on is_error, even though subtype says "success"', () => {
    const observed = observeClaudeStdout(NOT_LOGGED_IN);
    expect(observed.fault).toBeDefined();
    expect(observed.fault).toContain('is_error: true');
  });

  it('does NOT report a cost of zero for a call that never happened', () => {
    const observed = observeClaudeStdout(NOT_LOGGED_IN);
    // The envelope literally says `total_cost_usd: 0`. Believing it would make
    // a run of failures look like a cost reduction on the batch average.
    expect(observed.telemetry.costUsd.status).toBe('unavailable');
    expect(observed.telemetry.rawTokens.status).toBe('unavailable');
  });

  it('names WHY modelUsage was rejected, not just that it was', () => {
    const observed = observeClaudeStdout(NOT_LOGGED_IN);
    if (observed.telemetry.rawTokens.status === 'unavailable') {
      expect(observed.telemetry.rawTokens.reasons.join(' ')).toContain('modelUsage');
    }
  });

  it('carries the error text as evidence rather than as the model reply', () => {
    const observed = observeClaudeStdout(NOT_LOGGED_IN);
    expect(observed.fault).toContain('Not logged in');
  });
});

describe('a real success envelope', () => {
  it('unwraps the reply', () => {
    const observed = observeClaudeStdout(CAP_AMPLE_LARGE);
    expect(observed.fault).toBeUndefined();
    expect(observed.reply).toBe('OK');
  });

  it('reads token counters from modelUsage (the measured authority)', () => {
    const observed = observeClaudeStdout(CAP_AMPLE_LARGE);
    expect(observed.telemetry.rawTokens.status).toBe('measured');
    expect(observed.telemetry.rawTokens.value).toEqual({
      inputTokens: 9320,
      outputTokens: 77,
      cacheReadTokens: 0,
      cacheWriteTokens: 12221,
    });
  });

  it('reports USD — the field cursor-agent has no equivalent for', () => {
    const observed = observeClaudeStdout(CAP_AMPLE_LARGE);
    expect(observed.telemetry.costUsd.status).toBe('measured');
    expect(observed.telemetry.costUsd.value).toBe(0.034147);
  });

  it('sums token counters across every modelUsage row', () => {
    const envelope = JSON.stringify({
      type: 'result',
      is_error: false,
      result: 'ok',
      total_cost_usd: 1,
      usage: {
        input_tokens: 1,
        output_tokens: 1,
        cache_read_input_tokens: 1,
        cache_creation_input_tokens: 1,
      },
      modelUsage: {
        one: { inputTokens: 5, outputTokens: 7, cacheReadInputTokens: 11, cacheCreationInputTokens: 13, costUSD: 0.4 },
        two: { inputTokens: 17, outputTokens: 19, cacheReadInputTokens: 23, cacheCreationInputTokens: 29, costUSD: 0.6 },
      },
    });
    const observed = observeClaudeStdout(envelope);
    expect(observed.telemetry.rawTokens.status).toBe('measured');
    expect(observed.telemetry.rawTokens.value).toEqual({
      inputTokens: 22,
      outputTokens: 26,
      cacheReadTokens: 34,
      cacheWriteTokens: 42,
    });
  });
});

describe('budget-abort envelopes from recorded evidence', () => {
  it('keep a failed turn separate from measured accounting', () => {
    const observed = observeClaudeStdout(CAP_MID_LARGE);
    expect(observed.fault).toContain('is_error: true');
    expect(observed.telemetry.rawTokens.status).toBe('measured');
    expect(observed.telemetry.rawTokens.value).toEqual({
      inputTokens: 9320,
      outputTokens: 678,
      cacheReadTokens: 0,
      cacheWriteTokens: 12227,
    });
    expect(observed.telemetry.costUsd.status).toBe('measured');
    expect(observed.telemetry.costUsd.value).toBe(0.037164);
  });
});

describe('unwrappable output fails closed rather than passing stdout on as a reply', () => {
  it('rejects JSON that carries no result envelope', () => {
    const observed = observeClaudeStdout('{"type":"system","subtype":"init"}');
    expect(observed.fault).toBeDefined();
    expect(observed.telemetry.rawTokens.status).toBe('unavailable');
  });

  it('treats non-JSON stdout as plain text with no usage claim', () => {
    const observed = observeClaudeStdout('just some text');
    expect(observed.fault).toBeUndefined();
    expect(observed.reply).toBe('just some text');
    expect(observed.telemetry.rawTokens.status).toBe('unavailable');
  });

  it('does not mistake a JSON array for an envelope', () => {
    const observed = observeClaudeStdout('[{"type":"result","result":"x"}]');
    expect(observed.fault).toBeDefined();
  });

  it('finds the result envelope on the last line of stream-json output', () => {
    const stream = ['{"type":"system"}', '{"type":"assistant"}', CAP_AMPLE_LARGE].join('\n');
    const observed = observeClaudeStdout(stream);
    expect(observed.fault).toBeUndefined();
    expect(observed.reply).toBe('OK');
  });

  it('rejects a cost that arrives beside an uncredible modelUsage', () => {
    const envelope = JSON.stringify({
      type: 'result',
      is_error: false,
      result: 'hi',
      total_cost_usd: 1.23,
      usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      modelUsage: {},
    });
    const observed = observeClaudeStdout(envelope);
    expect(observed.telemetry.costUsd.status).toBe('unavailable');
  });
});

describe('the escalation ladder', () => {
  it('runs cheapest first', () => {
    expect(CLAUDE_MODEL_LADDER[0]).toContain('haiku');
  });

  it('escalates one rung at a time and stops at the top', () => {
    expect(nextModelUp('claude-haiku-4-5-20251001')).toBe('claude-sonnet-5');
    expect(nextModelUp('claude-sonnet-5')).toBe('claude-opus-5');
    expect(nextModelUp('claude-opus-5')).toBeNull();
  });

  it('returns null for a model outside the ladder rather than guessing a rung', () => {
    expect(nextModelUp('some-other-model')).toBeNull();
  });
});
