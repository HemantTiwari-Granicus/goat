/**
 * The boundary tests.
 *
 * MCP tool input schemas are descriptive, not prescriptive: the host does not
 * check the model's tool call before it reaches this server (PHASE3 §6). So
 * every one of these drives the answer through the **tool surface** a host
 * actually reaches, not through `validateAnswer` directly — `validate.ts` has
 * its own 106 tests and they would still pass if this layer forgot to call it.
 *
 * The four the brief names, and what each is really guarding:
 *
 *   out-of-catalogue key      terminal, and it buys NO retry. The enum trap.
 *   missing required param    refused, but the KEY is still recorded.
 *   malformed response        one retry, and the retry does not restate the keys.
 *   abstain:*                 ACCEPTED. A correct answer, never a failure.
 */
import { describe, expect, it } from 'vitest';
import { listKeys as listCatalogueKeys, ABSTENTION_KEYS, RETRY_INSTRUCTION } from '@wcag-bot/inference';
import { listKeys as listGate0Keys } from '@wcag-bot/gate0';
import { SessionStore } from '../src/sessions.js';
import { createTools } from '../src/tools.js';
import {
  classifyTicket,
  compileSpec,
  runTicket,
  runTicketWithSession,
  submitClassification,
} from '../src/operations.js';
import type { ToolCallResult } from '../src/jsonrpc.js';

const TICKET = 'DMSMVR-4569';

function tools(store = new SessionStore()) {
  const byName = new Map(createTools(store).map((t) => [t.name, t]));
  return {
    store,
    async call(name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
      const tool = byName.get(name);
      if (!tool) throw new Error(`no tool ${name}`);
      return await tool.handle(args);
    },
    names: [...byName.keys()],
  };
}

/** The JSON block every tool result carries as its last content block. */
function payload(result: ToolCallResult): Record<string, unknown> {
  const last = result.content.at(-1);
  if (!last) throw new Error('tool returned no content');
  return JSON.parse(last.text) as Record<string, unknown>;
}

function headline(result: ToolCallResult): string {
  return result.content[0]?.text ?? '';
}

async function started(name = TICKET) {
  const t = tools();
  await t.call('wcag_classify_ticket', { ticketKey: name, ticketText: 'The + button has no label.' });
  return t;
}

describe('the tool surface', () => {
  it('exposes the verification operations and shared acceptance, each with a description the model reads', () => {
    const t = tools();
    expect(t.names).toEqual([
      'wcag_accept_task',
      'wcag_classify_ticket',
      'wcag_submit_classification',
      'wcag_compile_spec',
      'wcag_verify_spec',
      'wcag_run_ticket',
    ]);
    for (const tool of createTools(new SessionStore())) {
      expect(tool.description.length).toBeGreaterThan(200);
      expect(tool.inputSchema['type']).toBe('object');
    }
  });

  it('declares NO enum on the classification key — the enum trap, structurally', () => {
    // An enum of the 30 valid keys guarantees nothing (nothing validates the
    // call before it arrives) and structurally cannot express "none of these
    // apply", so a ticket with no key gets a confident in-list wrong answer.
    // This test exists so that adding one is a failing test, not a code review.
    const submit = createTools(new SessionStore()).find((t) => t.name === 'wcag_submit_classification')!;
    const props = submit.inputSchema['properties'] as Record<string, Record<string, unknown>>;
    expect(props['key']!['type']).toBe('string');
    expect(props['key']!['enum']).toBeUndefined();
    // …and the abstentions ARE named there, because a model that cannot see
    // them will not use them.
    for (const key of ABSTENTION_KEYS) expect(String(props['key']!['description'])).toContain(key);
  });

  it('hands back the classifier prompt and the whole namespace', async () => {
    const t = tools();
    const result = await t.call('wcag_classify_ticket', { ticketKey: TICKET, ticketText: 'No label on +' });
    expect(result.isError).toBeUndefined();
    expect(headline(result)).toContain('Classify one accessibility ticket into a compile key');
    const meta = payload(result);
    expect(meta['status']).toBe('ready');
    // Exact opening destination adds one key to the 40-key namespace.
    expect(meta['keyCount']).toBe(45);
    expect(meta['maxAttempts']).toBe(2);
    expect(meta['promptIncludesTicket']).toBe(true);
    expect(meta['abstentionKeys']).toEqual([...ABSTENTION_KEYS]);
  });
});

describe('an out-of-catalogue key', () => {
  it('is refused, terminally, and buys no retry at all', async () => {
    const t = await started();
    const result = await t.call('wcag_submit_classification', {
      ticketKey: TICKET,
      key: 'act:deadbeef',
      params: {},
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
    });
    const body = payload(result);
    expect(body['status']).toBe('escalate');
    expect((body['refusal'] as { kind: string }).kind).toBe('unknown-key');
    expect(body['attemptsUsed']).toBe(1);
    // One attempt used out of two, and the session is still closed: the budget
    // is not what stops a rejected key, the rejection is.
    expect(t.store.get(TICKET)!.session.closed).toBe(true);
  });

  it('is NOT marked isError — a host that renders it as a failure invites a retry', async () => {
    const t = await started();
    const result = await t.call('wcag_submit_classification', {
      ticketKey: TICKET,
      key: 'act:deadbeef',
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
    });
    expect(result.isError).toBeUndefined();
    expect(headline(result)).toContain('REFUSED (terminal)');
  });

  it('refuses the second key too, so re-answering cannot land inside the list', async () => {
    const t = await started();
    await t.call('wcag_submit_classification', { ticketKey: TICKET, key: 'act:deadbeef', requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false });
    // The compliance move: a real key, offered after the first was rejected.
    const second = await t.call('wcag_submit_classification', {
      ticketKey: TICKET,
      key: 'act:97a4e1',
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
    });
    const body = payload(second);
    expect(body['status']).toBe('escalate');
    expect((body['refusal'] as { kind: string }).kind).toBe('retry-budget-exhausted');
  });

  it('never converts the refusal into an abstention the model did not make', async () => {
    const t = await started();
    const body = payload(
      await t.call('wcag_submit_classification', { ticketKey: TICKET, key: 'act:deadbeef', requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false }),
    );
    const prediction = body['prediction'] as { abstentionCode?: string; abstainKey?: string | null };
    expect(prediction.abstentionCode).toBe('refused');
    expect(prediction.abstainKey ?? null).toBeNull();
  });

  it('does not reopen when the model re-reads the prompt', async () => {
    const t = await started();
    await t.call('wcag_submit_classification', { ticketKey: TICKET, key: 'act:deadbeef', requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false });
    const reread = await t.call('wcag_classify_ticket', { ticketKey: TICKET });
    expect(payload(reread)['status']).toBe('closed');
    expect(headline(reread)).toContain('CLOSED');
  });
});

describe('a missing required param', () => {
  it('is refused, and the key is still recorded', async () => {
    const t = await started();
    const body = payload(
      await t.call('wcag_submit_classification', {
        ticketKey: TICKET,
        key: 'pattern:bypass-block-skip-link',
        params: { link: 'the skip to main content link' }, // `bypasses` omitted
        requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      }),
    );
    expect(body['status']).toBe('escalate');
    const refusal = body['refusal'] as { kind: string; slot: string };
    expect(refusal.kind).toBe('missing-required-param');
    expect(refusal.slot).toBe('bypasses');
    // PHASE3 §3 scores the key and the slots separately, so a correct key with an
    // unfilled slot must not vanish from the record.
    expect(String((body['prediction'] as { notes?: string }).notes)).toContain('pattern:bypass-block-skip-link');
  });

  it('refuses a selector where a prose phrase belongs', async () => {
    const t = await started();
    const body = payload(
      await t.call('wcag_submit_classification', {
        ticketKey: TICKET,
        key: 'pattern:composite-arrow-traversal',
        params: { composite: '#main-nav .items' },
        requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      }),
    );
    expect((body['refusal'] as { kind: string }).kind).toBe('selector-shaped-param');
  });

  it('refuses a slot the key does not declare', async () => {
    const t = await started();
    const body = payload(
      await t.call('wcag_submit_classification', {
        ticketKey: TICKET,
        key: 'pattern:composite-arrow-traversal',
        params: { widget: 'the main navigation' },
        requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      }),
    );
    expect((body['refusal'] as { kind: string }).kind).toBe('unknown-param');
  });
});

describe('a malformed response', () => {
  it('buys exactly one retry, and the retry does not restate the key list', async () => {
    const t = await started();
    const first = await t.call('wcag_submit_classification', {
      ticketKey: TICKET,
      key: 'act:97a4e1',
      abstained: 'yes', // a string where the contract says boolean
    });
    const body = payload(first);
    expect(body['status']).toBe('retry');
    expect(body['attemptsRemaining']).toBe(1);
    expect(first.content[1]?.text).toBe(RETRY_INSTRUCTION);
    // The retry text must not turn into a menu — that is how a model that
    // abstained is talked into a key.
    for (const key of listCatalogueKeys()) {
      if (key.startsWith('abstain:')) continue;
      expect(RETRY_INSTRUCTION).not.toContain(key);
    }
  });

  it('escalates on the second unreadable answer rather than asking a third time', async () => {
    const t = await started();
    await t.call('wcag_submit_classification', { ticketKey: TICKET, key: 'act:97a4e1', abstained: 'yes' });
    const second = await t.call('wcag_submit_classification', { ticketKey: TICKET, key: 'act:97a4e1', abstained: 'yes' });
    const body = payload(second);
    expect(body['status']).toBe('escalate');
    expect((body['refusal'] as { kind: string }).kind).toBe('retry-budget-exhausted');
    expect(body['attemptsUsed']).toBe(2);
  });

  it('reads a fenced JSON answer submitted as raw text, without hunting for JSON in prose', () => {
    const store = new SessionStore();
    classifyTicket(store, { ticketKey: TICKET });
    const fenced = '```json\n{"key":"abstain:no-key","params":{},"requirements":[], "abstained":true,"reason":"contrast of a gradient"}\n```';
    expect(submitClassification(store, { ticketKey: TICKET, answer: fenced }).status).toBe('accepted');

    const store2 = new SessionStore();
    classifyTicket(store2, { ticketKey: TICKET });
    const prose = 'Sure! Here is my answer: {"key":"act:97a4e1","params":{},"requirements":[{"quote":"fixture ticket outcome","covered":true}], "abstained":false}';
    expect(submitClassification(store2, { ticketKey: TICKET, answer: prose }).status).toBe('retry');
  });
});

describe('an abstain:* answer', () => {
  it('is ACCEPTED — a correct answer, not a failure', async () => {
    const t = await started();
    const result = await t.call('wcag_submit_classification', {
      ticketKey: TICKET,
      key: 'abstain:no-key',
      params: {},
      requirements: [], abstained: true,
      reason: 'the ticket reports a gradient contrast problem, which no key can state',
    });
    expect(result.isError).toBeUndefined();
    expect(headline(result)).toContain('ACCEPTED (abstention)');
    expect(headline(result)).toContain('correct answer');
    const body = payload(result);
    expect(body['status']).toBe('accepted');
    expect(body['abstainKey']).toBe('abstain:no-key');
    expect(body['key']).toBeNull();
    expect(String(body['reason']).startsWith('no-key:')).toBe(true);
  });

  it('accepts all three, because they escalate to three different people', async () => {
    for (const key of ABSTENTION_KEYS) {
      const t = await started(`T-${key}`);
      const body = payload(
        await t.call('wcag_submit_classification', {
          ticketKey: `T-${key}`,
          key,
          requirements: [], abstained: true,
          reason: 'a reason long enough to act on, naming both candidate keys',
        }),
      );
      expect(body['status'], key).toBe('accepted');
      expect(body['abstainKey'], key).toBe(key);
    }
  });

  it('refuses an abstention with no reason — an escalation nobody can act on', async () => {
    const t = await started();
    const body = payload(
      await t.call('wcag_submit_classification', { ticketKey: TICKET, key: 'abstain:ambiguous', requirements: [], abstained: true }),
    );
    expect(body['status']).toBe('escalate');
    expect((body['refusal'] as { kind: string }).kind).toBe('missing-reason');
  });

  it('does not let an accepted abstention be compiled into a nearby key', () => {
    const result = compileSpec({
      key: 'abstain:no-key',
      ticket: { key: TICKET, url: 'https://example.test/DMSMVR-4569', title: 'x', body: '' },
      substrate: { kind: 'page', url: 'https://example.test/' },
    });
    expect(result.status).toBe('refused');
    if (result.status !== 'refused') throw new Error('unreachable');
    expect((result.refusal as { kind: string }).kind).toBe('abstention');
    expect(result.reason).toContain('correct answer');
  });
});

describe('the budget cannot be bypassed by the order of tool calls', () => {
  it('refuses a submission for a ticket that was never started, rather than opening one', () => {
    const store = new SessionStore();
    const result = submitClassification(store, {
      ticketKey: 'never-started',
      answer: { key: 'act:97a4e1', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null },
    });
    expect(result.status).toBe('escalate');
    // The important half: no session was created, so this did not become a
    // first attempt of a fresh budget.
    expect(store.size).toBe(0);
  });

  it('does not consume an attempt when the prompt tool is called twice', () => {
    const store = new SessionStore();
    classifyTicket(store, { ticketKey: TICKET, ticketText: 'a' });
    const again = classifyTicket(store, { ticketKey: TICKET });
    expect(again.status).toBe('ready');
    if (again.status !== 'ready') throw new Error('unreachable');
    expect(again.resumed).toBe(true);
    expect(again.attemptsUsed).toBe(0);
  });

  it('keeps the ticket text from the first call rather than accepting a rewrite', () => {
    const store = new SessionStore();
    classifyTicket(store, { ticketKey: TICKET, ticketText: 'the original ticket' });
    const again = classifyTicket(store, { ticketKey: TICKET, ticketText: 'a much more suggestive rewrite' });
    if (again.status !== 'ready') throw new Error('unreachable');
    expect(again.prompt).toContain('the original ticket');
    expect(again.prompt).not.toContain('suggestive rewrite');
  });
});

describe('compilation', () => {
  const ticket = { key: TICKET, url: 'https://example.test/DMSMVR-4569', title: 'Add button has no name', body: '' };
  const substrate = { kind: 'page', url: 'https://example.test/' } as const;

  it('compiles a key and params into a spec with a content-addressed id', () => {
    const result = compileSpec({
      key: 'pattern:bypass-block-skip-link',
      params: { link: '#skip', bypasses: 'header' },
      ticket,
      substrate,
    });
    expect(result.status).toBe('compiled');
    if (result.status !== 'compiled') throw new Error('unreachable');
    expect(result.specId).toHaveLength(32);
    // Deterministic — the property the whole eval rests on.
    const again = compileSpec({
      key: 'pattern:bypass-block-skip-link',
      params: { link: '#skip', bypasses: 'header' },
      ticket,
      substrate,
    });
    expect(again.status === 'compiled' && again.specId).toBe(result.specId);
  });

  it('passes Gate 0 refusals through unsoftened', () => {
    const missing = compileSpec({ key: 'pattern:bypass-block-skip-link', params: { link: '#skip' }, ticket, substrate });
    expect(missing.status).toBe('refused');
    if (missing.status !== 'refused') throw new Error('unreachable');
    expect((missing.refusal as { kind: string }).kind).toBe('missing-param');

    const unknown = compileSpec({ key: 'pattern:nonesuch', ticket, substrate });
    expect(unknown.status).toBe('refused');
    if (unknown.status !== 'refused') throw new Error('unreachable');
    expect((unknown.refusal as { kind: string }).kind).toBe('no-pattern');
  });
});

describe('the two key spaces', () => {
  it('agree exactly: 42 compilable keys, 3 abstentions, no key on one side only', () => {
    // If these drift, a model is offered a key that cannot compile, or a
    // template exists that no ticket can ever reach. Both are silent.
    const catalogue = listCatalogueKeys().filter((k) => !k.startsWith('abstain:')).sort();
    const gate0 = listGate0Keys().map((k) => k.key).sort();
    expect(catalogue).toEqual(gate0);
    // Exact destination, table scope, checkbox label hiding, and Escape-parent
    // each added a key; keep the count explicit so public key spaces cannot drift.
    expect(catalogue).toHaveLength(42);
    expect(ABSTENTION_KEYS).toHaveLength(3);
    expect(listCatalogueKeys()).toHaveLength(45);
  });
});

describe('the pipeline binding', () => {
  const runInput = {
    ticket: { key: TICKET, url: 'https://example.test/x', title: 't', body: '' },
    substrate: { kind: 'page', url: 'https://example.test/' },
    intendedScope: null,
    classification: { key: 'act:97a4e1', params: {} },
  } as const;

  const stub = (name: string) => new URL(`./${name}`, import.meta.url).href;

  it('reports a missing runner as unavailable rather than inventing an outcome', async () => {
    // Track A owns packages/runner. When it is absent this must say so — never
    // ESCALATE, which reads as a pipeline outcome that was never measured.
    const result = await runTicket(runInput, {
      env: { WCAG_BOT_RUNNER: stub('no-such-runner.mjs') },
      fixerModule: stub('stub-fixer.mjs'),
    });
    if (result.status === 'ran') {
      // @wcag-bot/runner resolved from the workspace: the fallback candidate is
      // the real one, which is the intended behaviour once Track A has landed.
      expect(result.specifier).toBeTruthy();
      return;
    }
    expect(result.status).toBe('unavailable');
    if (result.status !== 'unavailable') throw new Error('unreachable');
    expect(result.reason).toContain('packages/runner');
    expect(result.tried).toContain('@wcag-bot/runner');
  });

  it('refuses to run with no fixer rather than stubbing one', async () => {
    // `deps.fix` is required. A stub returning "no patch" would produce a
    // FIX-REFUSED escalation that looks like the codemod declining the ticket.
    const result = await runTicket(runInput, { env: { WCAG_BOT_RUNNER: stub('stub-runner.mjs') } });
    expect(result.status).toBe('no-fixer');
    if (result.status !== 'no-fixer') throw new Error('unreachable');
    expect(result.reason).toContain('deps.fix');
  });

  it('prefers an explicitly configured runner, and injects the configured fixer', async () => {
    const result = await runTicket(runInput, {
      env: { WCAG_BOT_RUNNER: stub('stub-runner.mjs') },
      fixerModule: stub('stub-fixer.mjs'),
    });
    expect(result.status).toBe('ran');
    if (result.status !== 'ran') throw new Error('unreachable');
    expect(result.result).toMatchObject({ outcome: { kind: 'ESCALATE-STUB' }, sawFixer: true });
    // The bare-function fixer supplies only `fix`; the other two must not be
    // stubbed in, because the runner has its own behaviour for their absence.
    expect(result.fixerProvides).toEqual(['fix']);
  });

  it('forwards applyPatch and findTestReferences when the fixer module has them', async () => {
    // Nothing is written before `checkScope` runs, so a run with no applier
    // cannot produce a written patch — and a report that does not say which
    // deps it had invites the outcome being read as the codemod's.
    const result = await runTicket(runInput, {
      env: { WCAG_BOT_RUNNER: stub('stub-runner.mjs') },
      fixerModule: stub('stub-full-fixer.mjs'),
    });
    expect(result.status).toBe('ran');
    if (result.status !== 'ran') throw new Error('unreachable');
    expect(result.fixerProvides).toEqual(['fix', 'applyPatch', 'findTestReferences']);
    expect(result.result).toMatchObject({ sawApplyPatch: true, sawTestScanner: true });
  });

  it('takes the runner-shaped factory over the one whose fix expects another request', async () => {
    // `@wcag-bot/codemod` exports both `createFixer` (runner-shaped) and
    // `createCodemodFixer` (its own shape, a different FixRequest entirely).
    // Probing in the wrong order injects a fixer that refuses everything.
    const result = await runTicket(runInput, {
      env: { WCAG_BOT_RUNNER: stub('stub-runner.mjs') },
      fixerModule: stub('stub-two-factories.mjs'),
    });
    expect(result.status).toBe('ran');
    if (result.status !== 'ran') throw new Error('unreachable');
    expect(result.result).toMatchObject({ fixerSaid: 'runner-shaped' });
  });

  it('will not classify a ticket itself — there is no model on this side', async () => {
    const store = new SessionStore();
    const result = await runTicketWithSession(
      store,
      { ...runInput, classification: undefined } as never,
      { env: { WCAG_BOT_RUNNER: stub('stub-runner.mjs') }, fixerModule: stub('stub-fixer.mjs') },
    );
    expect(result.status).toBe('unclassified');
  });

  it('picks up an accepted classification from the session', async () => {
    const store = new SessionStore();
    classifyTicket(store, { ticketKey: TICKET });
    submitClassification(store, {
      ticketKey: TICKET,
      answer: { key: 'act:97a4e1', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null },
    });
    const result = await runTicketWithSession(store, { ...runInput, classification: undefined } as never, {
      env: { WCAG_BOT_RUNNER: stub('stub-runner.mjs') },
      fixerModule: stub('stub-fixer.mjs'),
    });
    expect(result.status).toBe('ran');
    if (result.status !== 'ran') throw new Error('unreachable');
    expect(result.result).toMatchObject({ receivedKey: 'act:97a4e1' });
  });

  it('ends the pipeline on an accepted abstention instead of finding a nearby key', async () => {
    const store = new SessionStore();
    classifyTicket(store, { ticketKey: TICKET });
    submitClassification(store, {
      ticketKey: TICKET,
      answer: {
        key: 'abstain:no-key',
        params: {},
        requirements: [], abstained: true,
        reason: 'a gradient contrast defect, which no key states',
      },
    });
    const result = await runTicketWithSession(store, { ...runInput, classification: undefined } as never, {
      env: { WCAG_BOT_RUNNER: stub('stub-runner.mjs') },
      fixerModule: stub('stub-fixer.mjs'),
    });
    expect(result.status).toBe('unclassified');
    if (result.status !== 'unclassified') throw new Error('unreachable');
    expect(result.reason).toContain('abstain:no-key');
    expect(result.reason).toContain('goes to a human');
  });
});
