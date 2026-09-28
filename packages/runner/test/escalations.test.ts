import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, copyFileSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PlaywrightSubstrate, type PageSession } from '@wcag-bot/a11y-verify';
import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  runTicket,
  measuredInvocationTelemetry,
  unavailableInvocationTelemetry,
  PIPELINE_STEPS,
  type ClassifierAccounting,
  type FixOutcome,
  type Fixer,
  type RunResult,
  type RunTicketDeps,
  type RunTicketInput,
} from '../src/index.js';

/**
 * Every escalation path, attacked in three directions.
 *
 * 1. **It fires** on the condition it names.
 * 2. **It does not fire** when that condition is absent — the neighbouring run
 *    with one thing changed reaches PR-READY, or at least gets past this step.
 *    A guard that always fires is indistinguishable from a broken pipeline.
 * 3. **Its evidence is exact.** A triager acts on the outcome without reading
 *    the code, so the assertions here pin the fields they would read.
 *
 * The pipeline is driven with a DOM assertion (G8) rather than a behaviour one,
 * so these tests measure the runner rather than the keyboard gate.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const BROKEN = join(HERE, 'fixtures/broken.html');
const FIXED = join(HERE, 'fixtures/fixed.html');
const REGRESSED = join(HERE, 'fixtures/fixed-with-regression.html');
const INCOMPLETE = join(HERE, 'fixtures/fixed-with-gradient.html');

const url = (path: string): string => pathToFileURL(path).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;
let scratch: string;

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open({ substrate: { kind: 'page', url: url(BROKEN) } } as AssertionSpec);
  scratch = mkdtempSync(join(tmpdir(), 'wcag-runner-'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

/** One browser for the whole file; `runTicket` never owns this session's life. */
const sharedOpener = () => async () => ({ session, dispose: async () => {} });
const summaryOf = (result: RunResult): string => 'summary' in result.outcome ? result.outcome.summary : JSON.stringify(result.outcome);

const KEY = 'pattern:generic-wrapper-has-no-aria-label';

/** A canned classifier reached no model, and is entitled to say so. */
const NO_MODEL_CALL: ClassifierAccounting = { kind: 'no-model-call' };

const baseInput = (over: Partial<RunTicketInput> = {}): RunTicketInput => ({
  ticket: {
    key: 'TEST-1',
    url: 'https://example.test/browse/TEST-1',
    title: 'aria-label used as a test hook on a wrapper',
    body: '',
    wcagSc: '1.3.1',
  },
  substrate: {
    kind: 'component',
    harnessUrl: url(BROKEN),
    component: 'Fixture',
    fixture: 'default',
  },
  classification: { key: KEY, params: {} },
  selectors: { selector: '#edit .wrap > div' },
  targetSelector: '#edit .wrap > div',
  intendedScope: '#edit',
  scope: { allowedWritePaths: ['containers/**'], maxFilesChanged: 5, maxLinesChanged: 100 },
  ...over,
});

/** A fixer that "patches" by pointing the runner at another copy of the page. */
const fixerServing = (path: string, files = [{ path: 'containers/app/x.html', linesChanged: 1 }]): Fixer =>
  () => ({
    ok: true,
    patch: {
      files,
      changes: ['removed aria-label="record-title" from a generic <div>'],
      patchedSubstrateUrl: url(path),
    },
  });

/**
 * The declaration these fixtures need, stated once.
 *
 * `fixerServing` does not write anything — it points the runner at a second copy
 * of the page that is already on disk. That is a legitimate way to run the
 * pipeline, and since D6 it is something the caller **says** rather than
 * something the runner infers from an absent `applyPatch`.
 */
const SERVED = {
  alreadyApplied: 'the fixer serves a pre-built patched fixture at patchedSubstrateUrl',
} as const;

const run = (input: RunTicketInput, deps: Partial<RunTicketDeps> = {}): Promise<RunResult> =>
  runTicket(input, {
    fix: fixerServing(FIXED),
    openSession: sharedOpener(),
    applyPatch: SERVED,
    ...deps,
  });

const stepOf = (result: RunResult, name: string) => result.steps.find((s) => s.step === name);

describe('the happy path — what every escalation is measured against', () => {
  it('reaches PR-READY with all twelve steps and evidence from each', async () => {
    const result = await run(baseInput());
    expect(result.outcome.kind).toBe('PR-READY');
    if (result.outcome.kind !== 'PR-READY') throw new Error(summaryOf(result));

    expect(result.outcome.baseline.verdict).toBe('FAIL');
    expect(result.outcome.fixed.verdict).toBe('PASS');
    expect(result.outcome.vacuity.verdict).toBe('FAIL');
    expect(result.outcome.regression.measured).toBe(true);
    expect(result.outcome.regression.status).toBe('pass');
    expect(result.outcome.scope.ok).toBe(true);
    expect(result.specId).toHaveLength(32);

    // The trace names every step it ran, in execution order, with none failed.
    expect(result.steps.map((s) => s.step)).toEqual([
      'classify',
      'open',
      'resolve',
      'compile',
      'baseline',
      'scan',
      'fix',
      'scope',
      'verify',
      'vacuity',
      'regression',
      'outcome',
    ]);
    expect(result.steps.filter((s) => s.status === 'ok')).toHaveLength(12);
    expect(PIPELINE_STEPS).toHaveLength(12);
  }, 120_000);

  it('counts the `count` param off the substrate and says so', async () => {
    const result = await run(baseInput());
    if (result.outcome.kind !== 'PR-READY') throw new Error(summaryOf(result));
    expect(result.outcome.params['count']).toMatchObject({ value: 1, source: 'substrate' });
  }, 120_000);

  it('records that nobody checked for test hooks when no scanner is injected', async () => {
    // "No references found" and "nothing looked" must not read alike — the same
    // laundering `Regression.measured` exists to stop.
    const result = await run(baseInput());
    if (result.outcome.kind !== 'PR-READY') throw new Error(summaryOf(result));
    expect(result.outcome.testHooks.checked).toBe(false);
    expect(result.outcome.testHooks.references).toHaveLength(0);
    // Two warnings, not one: the second is D6's, and it is a *new fact* rather
    // than a relaxed assertion — this run wrote nothing, and the reviewer of a
    // PR-READY is told so instead of it being inferred from an absent dependency.
    expect(result.outcome.warnings).toHaveLength(2);
    expect(result.outcome.warnings[0]).toContain('no test-hook scanner was injected');
    expect(result.outcome.warnings[1]).toContain('this run wrote nothing');
  }, 120_000);

  it('reports the hooks a scanner finds, without refusing the patch', async () => {
    const result = await run(baseInput(), {
      findTestReferences: () => [
        { file: 'containers/test-ui/src/pages/Nutshell.ts', line: 7, hook: 'record-title', detail: 'getByLabel' },
      ],
    });
    if (result.outcome.kind !== 'PR-READY') throw new Error(summaryOf(result));
    expect(result.outcome.testHooks.checked).toBe(true);
    expect(result.outcome.testHooks.references).toHaveLength(1);
    expect(result.outcome.warnings[0]).toContain('1 test(s) locate an element by a string this patch changes');
  }, 120_000);
});

describe('NO-KEY — step 1', () => {
  it('fires when nothing classified the ticket', async () => {
    const input = { ...baseInput() };
    delete (input as { classification?: unknown }).classification;
    const result = await run(input as RunTicketInput);
    expect(result.outcome.kind).toBe('NO-KEY');
    expect(result.compileKey).toBeNull();
    expect(result.steps).toHaveLength(1);
  });

  it('carries the classifier\'s own abstention reason and code', async () => {
    const input = { ...baseInput() };
    delete (input as { classification?: unknown }).classification;
    const result = await run(input as RunTicketInput, {
      classify: () => ({
        ok: false,
        reason: 'no key covers a visible-label consistency defect',
        code: 'no-key',
        accounting: NO_MODEL_CALL,
      }),
    });
    if (result.outcome.kind !== 'NO-KEY') throw new Error('expected NO-KEY');
    expect(result.outcome.code).toBe('no-key');
    expect(result.outcome.reason).toContain('visible-label consistency');
    expect(result.outcome.stepIndex).toBe(1);
  });

  it('does not fire when the classifier answers', async () => {
    const input = { ...baseInput() };
    delete (input as { classification?: unknown }).classification;
    const result = await run(input as RunTicketInput, {
      classify: () => ({
        ok: true,
        classification: { key: KEY, params: {} },
        accounting: NO_MODEL_CALL,
      }),
    });
    expect(result.outcome.kind).toBe('PR-READY');
    expect(result.compileKey).toBe(KEY);
  }, 120_000);
});

describe('UNRESOLVABLE-SELECTOR — step 2', () => {
  it('fires on a phrase that matches nothing, and never opens the fixer', async () => {
    let fixerCalled = 0;
    const result = await run(
      baseInput({ selectors: {}, classification: { key: KEY, params: { selector: 'the toolbar' } } }),
      {
        fix: () => {
          fixerCalled += 1;
          return { ok: false, reason: 'unreachable' };
        },
      },
    );
    expect(result.outcome.kind).toBe('UNRESOLVABLE-SELECTOR');
    expect(fixerCalled).toBe(0);
  }, 60_000);

  it('names the slot, the cause and what the page does have', async () => {
    const result = await run(
      baseInput({ selectors: {}, classification: { key: KEY, params: { selector: 'the toolbar' } } }),
    );
    if (result.outcome.kind !== 'UNRESOLVABLE-SELECTOR') throw new Error('expected UNRESOLVABLE-SELECTOR');
    expect(result.outcome.failures).toHaveLength(1);
    expect(result.outcome.failures[0]!.slot).toBe('selector');
    expect(result.outcome.failures[0]!.cause).toBe('no-match');
    expect(result.outcome.stepIndex).toBe(2);
    expect(result.outcome.action).toContain('caller-supplied selector always');
  }, 60_000);

  it('does not fire when the caller supplies the selector for the same phrase', async () => {
    const result = await run(
      baseInput({ classification: { key: KEY, params: { selector: 'the toolbar' } } }),
    );
    expect(result.outcome.kind).toBe('PR-READY');
  }, 120_000);
});

describe('GATE0-REFUSED and CRITERION-MISMATCH — step 3', () => {
  it('fires when the key names a pattern that does not exist', async () => {
    const result = await run(baseInput({ classification: { key: 'pattern:no-such-thing', params: {} } }));
    if (result.outcome.kind !== 'GATE0-REFUSED') throw new Error('expected GATE0-REFUSED');
    expect(result.outcome.refusal.kind).toBe('no-pattern');
    expect(result.outcome.stepIndex).toBe(3);
  });

  it('fires when a declared param was never supplied', async () => {
    const result = await run(baseInput({ selectors: { count: 2 } }));
    if (result.outcome.kind !== 'UNRESOLVABLE-SELECTOR') throw new Error('expected UNRESOLVABLE-SELECTOR');
    // Caught one step earlier than Gate 0 would: the runner knows the slot is
    // unfilled before it compiles, and says which one.
    expect(result.outcome.failures[0]!.cause).toBe('not-supplied');
    expect(result.outcome.failures[0]!.slot).toBe('selector');
  });

  it('fires when the template disagrees with the ticket about the criterion', async () => {
    const result = await run(
      baseInput({ ticket: { ...baseInput().ticket, wcagSc: '4.1.2' } }),
    );
    if (result.outcome.kind !== 'CRITERION-MISMATCH') throw new Error('expected CRITERION-MISMATCH');
    expect(result.outcome.compiledSc).toBe('1.3.1');
    expect(result.outcome.ticketSc).toBe('4.1.2');
  });

  it('does not fire when the ticket states no criterion at all', async () => {
    const ticket = { ...baseInput().ticket };
    delete (ticket as { wcagSc?: string }).wcagSc;
    const result = await run(baseInput({ ticket }));
    expect(result.outcome.kind).toBe('PR-READY');
  }, 120_000);
});

describe('SUBSTRATE-UNAVAILABLE — step 4', () => {
  it('fires when the substrate will not open, and reports it as infrastructure', async () => {
    const result = await runTicket(baseInput(), {
      fix: fixerServing(FIXED),
      applyPatch: { alreadyApplied: 'fixture' },
      openSession: () => Promise.reject(new Error('net::ERR_CONNECTION_REFUSED at http://localhost:6006')),
    });
    if (result.outcome.kind !== 'SUBSTRATE-UNAVAILABLE') throw new Error('expected SUBSTRATE-UNAVAILABLE');
    expect(result.outcome.error).toContain('ERR_CONNECTION_REFUSED');
    expect(result.outcome.action).toContain('Infrastructure');
    expect(stepOf(result, 'open')?.status).toBe('escalated');
  });

  it('does not swallow the failure into a ticket outcome', async () => {
    const result = await runTicket(baseInput(), {
      fix: fixerServing(FIXED),
      applyPatch: { alreadyApplied: 'fixture' },
      openSession: () => Promise.reject(new Error('boom')),
    });
    // Nothing about the code was measured, so no verdict is claimed.
    expect(JSON.stringify(result.outcome)).not.toContain('FAIL');
    expect(result.specId).toBeNull();
  });

  /**
   * D15's left-open half. The instance was fixed in one harness opener; the
   * class is that `openSession` is INJECTED, so an opener that forgets the
   * check hands the runner a login page and every later step reads as a real
   * measurement. HTTP 200 is what an identity provider returns, so the status
   * check cannot see it — the runner re-asks the question of whatever opener
   * it was given.
   */
  it('fires when an INJECTED opener silently lands on another origin', async () => {
    const loginPage = {
      ...session,
      url: () => 'https://login.microsoftonline.com/common/oauth2/authorize',
    };
    const result = await runTicket(
      baseInput({ substrate: { kind: 'page', url: 'https://apex.local.granicuscrm.com/inquiries' } }),
      {
        fix: fixerServing(FIXED),
        applyPatch: { alreadyApplied: 'fixture' },
        // An opener that does its own goto and never compares where it landed —
        // exactly the forty hand-rolled lines the live-Apex harness used.
        openSession: async () => ({
          session: { ...session, page: loginPage } as unknown as PageSession,
          dispose: async () => {},
        }),
      },
    );
    if (result.outcome.kind !== 'SUBSTRATE-UNAVAILABLE') {
      throw new Error(`expected SUBSTRATE-UNAVAILABLE, got ${result.outcome.kind}`);
    }
    expect(result.outcome.error).toContain('login.microsoftonline.com');
    expect(result.outcome.error).toContain('apex.local.granicuscrm.com');
    expect(stepOf(result, 'open')?.status).toBe('escalated');
    // The whole point: nothing downstream ran, so nothing can be believed.
    expect(result.specId).toBeNull();
    expect(JSON.stringify(result.outcome)).not.toContain('"verdict"');
  });

  it('does NOT fire when the injected opener landed where it was asked to', async () => {
    // The neighbouring run with one thing changed: a guard that always fires is
    // indistinguishable from a broken pipeline.
    const result = await run(baseInput());
    expect(result.outcome.kind).toBe('PR-READY');
    expect(stepOf(result, 'open')?.status).toBe('ok');
  });
});

describe('BASELINE-DID-NOT-REPRODUCE — step 5', () => {
  it('fires when the spec passes on the unpatched substrate', async () => {
    const result = await run(
      baseInput({
        substrate: { kind: 'component', harnessUrl: url(FIXED), component: 'Fixture', fixture: 'default' },
      }),
    );
    if (result.outcome.kind !== 'BASELINE-DID-NOT-REPRODUCE') throw new Error('expected BASELINE-DID-NOT-REPRODUCE');
    expect(result.outcome.baseline.verdict).toBe('PASS');
    expect(result.outcome.action).toContain('Never fix on this');
  }, 60_000);

  it('never calls the fixer on a ticket that did not reproduce', async () => {
    let called = 0;
    await run(
      baseInput({
        substrate: { kind: 'component', harnessUrl: url(FIXED), component: 'Fixture', fixture: 'default' },
      }),
      {
        fix: () => {
          called += 1;
          return { ok: false, reason: 'unreachable' };
        },
      },
    );
    expect(called).toBe(0);
  }, 60_000);

  it('carries the assertion-level evidence, not just the verdict', async () => {
    const result = await run(
      baseInput({
        substrate: { kind: 'component', harnessUrl: url(FIXED), component: 'Fixture', fixture: 'default' },
      }),
    );
    if (result.outcome.kind !== 'BASELINE-DID-NOT-REPRODUCE') throw new Error('expected BASELINE-DID-NOT-REPRODUCE');
    expect(result.outcome.baseline.assertions).toHaveLength(1);
    expect(result.outcome.baseline.assertions[0]).toMatchObject({ id: 'noname', status: 'pass' });
  }, 60_000);
});

describe('GATE-SET-INCOMPLETE — undecidable spec, not a reproduction failure', () => {
  it('fires when the composed gates omit the gate a rule assertion needs', async () => {
    const { createAriaSnapshotGate, createCdpAxTreeGate, createDomGate, createBehaviorGate } =
      await import('@wcag-bot/a11y-verify');
    const result = await run(
      baseInput({
        classification: { key: 'act:5f99a7', params: {} },
        selectors: {},
        targetSelector: 'body',
        ticket: {
          key: 'TEST-RULE',
          url: 'https://example.test/browse/TEST-RULE',
          title: 'ARIA attribute is defined',
          body: '',
          wcagSc: '4.1.2',
        },
      }),
      {
        // The pre-fix runner wiring: four gates, no G1. This is the defect.
        composeGates: (s, reset) => [
          createAriaSnapshotGate(s),
          createCdpAxTreeGate(s),
          createDomGate(s),
          createBehaviorGate(s, { reset }),
        ],
      },
    );
    if (result.outcome.kind !== 'GATE-SET-INCOMPLETE') {
      throw new Error(`expected GATE-SET-INCOMPLETE, got ${result.outcome.kind}: ${summaryOf(result)}`);
    }
    expect(result.outcome.gaps.some((g) => g.missingGate === 'G1' && g.assertionKind === 'rule')).toBe(
      true,
    );
    expect(result.outcome.action).toContain('BASELINE-DID-NOT-REPRODUCE');
    expect(result.outcome.kind).not.toBe('BASELINE-DID-NOT-REPRODUCE');
  }, 60_000);
});

describe('FIX-REFUSED — step 7, the load-bearing refusal', () => {
  /**
   * All three advice sentences, spelled out rather than imported.
   *
   * A test that imports the constant it asserts cannot detect the constant being
   * rewritten, which is exactly the failure mode for a sentence a triager routes
   * on. Two `toContain` calls on the infrastructure branch had the same hole: they
   * pinned two fragments and left the rest of the paragraph free.
   */
  const TICKET_REFUSAL_ACTION =
    'A refusal is the product working. The baseline reproduced, so this ticket comes back ' +
    'with a verified defect and a stated reason no bounded transform covers it — that is ' +
    'a human fix, not a retry.';

  const INFRASTRUCTURE_REFUSAL_ACTION =
    'This refusal is infrastructure, not a ticket finding. No fix attempt completed against the code ' +
    'under test: fix the environment/provider issue named in the refusal reason, then retry this ticket.';

  const UNCLASSIFIED_REFUSAL_ACTION =
    'The refusal reason names no cause this build can classify, so who owns it is unknown: it may ' +
    'be an environment problem that never reached the code, or a considered no about this ticket. ' +
    'Read the reason below before routing it — and if it came from a fixer you own, render its ' +
    'cause as a leading [cause] so the next run classifies itself.';

  it('uses infrastructure advice when the refusal cause is infrastructure', async () => {
    const reason = '[model-unavailable] cursor-agent was not found on PATH';
    const result = await run(baseInput(), { fix: () => ({ ok: false, reason }) });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    expect(result.outcome.reason).toBe(reason);
    expect(result.outcome.disposition).toBe('infrastructure');
    expect(result.outcome.baseline.verdict).toBe('FAIL');
    expect(result.outcome.action).toBe(INFRASTRUCTURE_REFUSAL_ACTION);
  }, 60_000);

  it('keeps the existing ticket advice text for a ticket-disposition refusal', async () => {
    const reason = '[patch-empty] the model declined to propose a patch';
    const result = await run(baseInput(), { fix: () => ({ ok: false, reason }) });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    expect(result.outcome.disposition).toBe('ticket');
    expect(result.outcome.action).toBe(TICKET_REFUSAL_ACTION);
  }, 60_000);

  it("classifies codemod's namespace too, so a transform that read the source is a ticket finding", async () => {
    // Was `disposition: null` and got the ticket sentence by accident. codemod
    // renders `[kind] reason` into the same field fix-agent writes, and this kind
    // means the transform read the source and declined: a finding about DMSMVR-5192.
    const reason = '[existing-behaviour] #t5192-nav already binds keydown';
    const result = await run(baseInput(), { fix: () => ({ ok: false, reason }) });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    expect(result.outcome.disposition).toBe('ticket');
    expect(result.outcome.action).toBe(TICKET_REFUSAL_ACTION);
  }, 60_000);

  it("routes codemod's own host faults to the infrastructure sentence", async () => {
    const reason = '[io-error] could not read containers/react/src/App.tsx';
    const result = await run(baseInput(), { fix: () => ({ ok: false, reason }) });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    expect(result.outcome.disposition).toBe('infrastructure');
    expect(result.outcome.action).toBe(INFRASTRUCTURE_REFUSAL_ACTION);
  }, 60_000);

  it('does not claim a human code fix when the cause is unclassified', async () => {
    // `eval/phase5/fixer.mjs` renders `kind: reason` with no bracket, so this is
    // the shape the real DMSMVR-5192 escalation arrives in. Unknown author, and
    // the advice must say so instead of asserting the defect needs a human fix.
    const reason =
      'existing-behaviour: #t5192-nav already binds keydown. This transform only ADDS behaviour.';
    const result = await run(baseInput(), { fix: () => ({ ok: false, reason }) });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    expect(result.outcome.disposition).toBeNull();
    expect(result.outcome.action).toBe(UNCLASSIFIED_REFUSAL_ACTION);
    expect(result.outcome.action).not.toBe(TICKET_REFUSAL_ACTION);
    expect(result.outcome.action).not.toBe(INFRASTRUCTURE_REFUSAL_ACTION);
  }, 60_000);

  it('cannot be handed a non-string disposition by a bracketed prototype key', async () => {
    // Reproduced through this same path before the fix: `candidate in RECORD`
    // matched `constructor`, so a field typed `'infrastructure' | 'ticket' | null`
    // held `function Object() { [native code] }` and `JSON.stringify` dropped the
    // key entirely — an evidence block byte-identical to a pre-split runner.
    const reason = '[constructor] a refusal whose bracket is an Object.prototype member';
    const result = await run(baseInput(), { fix: () => ({ ok: false, reason }) });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    expect(result.outcome.disposition).toBeNull();
    expect(typeof result.outcome.disposition).not.toBe('function');
    expect(result.outcome.action).toBe(UNCLASSIFIED_REFUSAL_ACTION);
    // The field must survive serialisation, because that is where it vanished.
    const serialised = JSON.parse(JSON.stringify(result.outcome)) as Record<string, unknown>;
    expect('disposition' in serialised).toBe(true);
    expect(serialised['disposition']).toBeNull();
  }, 60_000);

  it('carries a structured cause across the colon-join shape that has no bracket to parse', async () => {
    // The end-to-end seam, not a unit on `dispositionOfCause`: a fixer whose
    // rendered `reason` is a colon-join (`eval/phase5/fixer.mjs`'s real shape,
    // and DMSMVR-5192's real escalation) publishes no bracket for
    // `dispositionOfRenderedRefusal` to find. Before Bug 1's fix this reached
    // `disposition: null`; the fixer now also attaches `cause`, and this test
    // fails on the pre-fix runner because `FixOutcome` carried no such field
    // for it to read.
    const reason = 'existing-behaviour: #t5192-nav already binds keydown. This transform only ADDS behaviour.';
    const result = await run(baseInput(), {
      fix: () => ({ ok: false, cause: 'existing-behaviour', reason }),
    });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    expect(result.outcome.disposition).toBe('ticket');
    expect(result.outcome.action).toBe(TICKET_REFUSAL_ACTION);
    // The reason a human reads is untouched — no bracket was invented.
    expect(result.outcome.reason).toContain(reason);
  }, 60_000);

  it('prefers the structured cause over the rendered reason when the two disagree', async () => {
    // Named failure mode: two sources of truth that drift. A fixer that sets
    // `cause` to one disposition while its `reason` brackets a DIFFERENT one —
    // a bug in that fixer, not something this runner should resolve by
    // guessing — must still come out on the `cause` side, deterministically.
    const result = await run(baseInput(), {
      fix: () => ({
        ok: false,
        cause: 'model-unavailable', // → infrastructure
        reason: '[patch-empty] the model declined to propose a patch', // → ticket, if parsed
      }),
    });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    expect(result.outcome.disposition).toBe('infrastructure');
    expect(result.outcome.action).toBe(INFRASTRUCTURE_REFUSAL_ACTION);
  }, 60_000);

  it('reports null, not a guess, when a structured cause names no token either map publishes', async () => {
    // A `cause` present but unmapped must not silently fall back to parsing
    // `reason` — that would let a typo'd or made-up cause borrow whatever
    // disposition the prose happens to bracket. It also must not grow the
    // vocabulary by inventing a disposition for it.
    const result = await run(baseInput(), {
      // @ts-expect-error deliberate malformed refusal from an untyped producer.
      fix: () => ({
        ok: false,
        cause: 'not-a-real-cause',
        reason: '[patch-empty] a reason that WOULD parse as ticket if `cause` were ignored',
      }),
    });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    expect(result.outcome.disposition).toBeNull();
    expect(result.outcome.action).toBe(UNCLASSIFIED_REFUSAL_ACTION);
  }, 60_000);

  it('treats a patch that changes nothing as a refusal, not a fix', async () => {
    // A transform reporting success while changing nothing is how DMSMVR-4196
    // shipped a false-PASS the first time.
    const result = await run(baseInput(), {
      fix: () => ({ ok: true, patch: { files: [], changes: [] } }),
    });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    // The runner wrote this reason itself, so it knows the owner: a fixer that
    // claims a change it did not make taught nobody anything about the ticket.
    expect(result.outcome.disposition).toBe('infrastructure');
    expect(result.outcome.reason).toContain('0 file(s) and 0 change(s)');
    expect(result.outcome.action).toContain('A fixer bug, not a ticket outcome');
  }, 60_000);

  it('reports a fixer that threw as a fixer bug rather than as a refusal', async () => {
    const result = await run(baseInput(), {
      fix: () => {
        throw new TypeError('cannot read properties of undefined');
      },
    });
    if (result.outcome.kind !== 'FIX-REFUSED') throw new Error('expected FIX-REFUSED');
    // Also runner-authored, and also not a question the parser should be asked:
    // a fixer that throws is "this run could not happen".
    expect(result.outcome.disposition).toBe('infrastructure');
    expect(result.outcome.action).toBe(INFRASTRUCTURE_REFUSAL_ACTION);
    expect(result.outcome.reason).toContain('the fixer threw rather than refusing');
  }, 60_000);
});

describe('OUT-OF-SCOPE and PATCH-NOT-APPLIED — step 8, the write boundary', () => {
  it('fires on a path the spec does not admit, and nothing is written', async () => {
    let applied = 0;
    const result = await run(baseInput(), {
      fix: fixerServing(FIXED, [{ path: 'docs/notes.md', linesChanged: 1 }]),
      applyPatch: () => {
        applied += 1;
        return { ok: true, written: [] };
      },
    });
    if (result.outcome.kind !== 'OUT-OF-SCOPE') throw new Error('expected OUT-OF-SCOPE');
    expect(applied).toBe(0);
    expect(result.outcome.scope.violations).toEqual([{ kind: 'path-not-allowed', path: 'docs/notes.md' }]);
    expect(result.outcome.scope.allowedWritePaths).toEqual(['containers/**']);
  }, 60_000);

  it('fires on a patch that exceeds the line ceiling', async () => {
    const result = await run(baseInput(), {
      fix: fixerServing(FIXED, [{ path: 'containers/app/x.html', linesChanged: 500 }]),
    });
    if (result.outcome.kind !== 'OUT-OF-SCOPE') throw new Error('expected OUT-OF-SCOPE');
    expect(result.outcome.scope.violations).toEqual([
      { kind: 'too-many-lines', changed: 500, limit: 100 },
    ]);
  }, 60_000);

  it('separates "the disk said no" from "the boundary said no"', async () => {
    const result = await run(baseInput(), {
      applyPatch: () => ({
        ok: false,
        kind: 'stale-patch',
        reason: 'x.html has changed since the codemod read it',
      }),
    });
    if (result.outcome.kind !== 'PATCH-NOT-APPLIED') throw new Error('expected PATCH-NOT-APPLIED');
    expect(result.outcome.detail).toBe('stale-patch');
    expect(result.outcome.reason).toContain('changed since the codemod read it');
  }, 60_000);

  it('applies the patch only after the boundary passes, and verifies what it applied', async () => {
    const order: string[] = [];
    const result = await run(baseInput(), {
      fix: (req) => {
        order.push('fix');
        return fixerServing(FIXED)(req);
      },
      applyPatch: () => {
        order.push('apply');
        return { ok: true, patchedSubstrateUrl: url(FIXED), written: ['containers/app/x.html'] };
      },
    });
    expect(order).toEqual(['fix', 'apply']);
    expect(result.outcome.kind).toBe('PR-READY');
  }, 120_000);
});

describe('FIX-DID-NOT-VERIFY — step 9', () => {
  it('fires when the patched substrate still fails the spec', async () => {
    const result = await run(baseInput(), { fix: fixerServing(BROKEN) });
    if (result.outcome.kind !== 'FIX-DID-NOT-VERIFY') throw new Error('expected FIX-DID-NOT-VERIFY');
    expect(result.outcome.fixed.verdict).toBe('FAIL');
    expect(result.outcome.baseline.verdict).toBe('FAIL');
  }, 60_000);

  it('carries both verdicts so a reader can see nothing moved', async () => {
    const result = await run(baseInput(), { fix: fixerServing(BROKEN) });
    if (result.outcome.kind !== 'FIX-DID-NOT-VERIFY') throw new Error('expected FIX-DID-NOT-VERIFY');
    expect(result.outcome.fixed.assertions[0]).toMatchObject({ id: 'noname', status: 'fail' });
    expect(result.outcome.patch.changes).toHaveLength(1);
  }, 60_000);

  it('does not fire when the patch does satisfy the spec', async () => {
    const result = await run(baseInput());
    expect(result.outcome.kind).toBe('PR-READY');
  }, 120_000);
});

describe('VACUOUS-PASS — step 10', () => {
  /**
   * The declaration for a fixer that wrote in place.
   *
   * Accurate rather than borrowed: this fixer really does put the patched bytes
   * on disk at the substrate's own URL, so there is nothing for a `PatchApplier`
   * to do — and the vacuity guard is what catches that it wrote them over the
   * BASELINE. D6's declaration is about who materialised the patch; it is not a
   * claim that doing so was correct, and step 10 is unaffected by it.
   */
  const WROTE_IN_PLACE = {
    alreadyApplied: 'the fixer writes the patched bytes at the substrate URL itself',
  } as const;

  /** A fixer that edits the baseline itself — the shape the guard exists for. */
  const overwriteBaseline = (file: string): Fixer => () => {
    writeFileSync(file, readFileSync(FIXED, 'utf8'));
    return {
      ok: true,
      patch: {
        files: [{ path: 'containers/app/x.html', linesChanged: 1 }],
        changes: ['removed the aria-label'],
      },
    };
  };

  it('fires when the unpatched substrate stops failing', async () => {
    const file = join(scratch, 'vacuous.html');
    copyFileSync(BROKEN, file);
    const result = await run(
      baseInput({
        substrate: { kind: 'component', harnessUrl: url(file), component: 'Fixture', fixture: 'default' },
      }),
      { fix: overwriteBaseline(file), applyPatch: WROTE_IN_PLACE },
    );
    if (result.outcome.kind !== 'VACUOUS-PASS') throw new Error(`expected VACUOUS-PASS, got ${result.outcome.kind}`);
    expect(result.outcome.fixed.verdict).toBe('PASS');
    expect(result.outcome.vacuity.verdict).toBe('PASS');
    expect(result.outcome.action).toContain('Do not ship');
  }, 120_000);

  it('re-runs the guard rather than reusing the step-5 verdict', async () => {
    // The step-5 verdict was FAIL for this very file. Only a re-run after the
    // fix can see that the fixer edited the baseline out from under it.
    const file = join(scratch, 'vacuous2.html');
    copyFileSync(BROKEN, file);
    const result = await run(
      baseInput({
        substrate: { kind: 'component', harnessUrl: url(file), component: 'Fixture', fixture: 'default' },
      }),
      { fix: overwriteBaseline(file), applyPatch: WROTE_IN_PLACE },
    );
    if (result.outcome.kind !== 'VACUOUS-PASS') throw new Error('expected VACUOUS-PASS');
    expect(stepOf(result, 'baseline')?.detail).toContain('FAIL reproduced');
    expect(stepOf(result, 'vacuity')?.status).toBe('escalated');
  }, 120_000);

  it('does not fire when the patch is a separate file', async () => {
    const result = await run(baseInput());
    if (result.outcome.kind !== 'PR-READY') throw new Error(summaryOf(result));
    expect(result.outcome.vacuity.verdict).toBe('FAIL');
  }, 120_000);
});

describe('REGRESSION-DETECTED and REGRESSION-NOT-MEASURED — step 11', () => {
  it('fires when the patch adds a violation outside the intended change', async () => {
    const result = await run(baseInput(), { fix: fixerServing(REGRESSED) });
    if (result.outcome.kind !== 'REGRESSION-DETECTED') throw new Error(`expected REGRESSION-DETECTED, got ${result.outcome.kind}`);
    // The fix itself worked. That is the point of the outcome: correct about its
    // own subtree, and it broke something the target assertions cannot see.
    expect(result.outcome.fixed.verdict).toBe('PASS');
    expect(result.outcome.regression.measured).toBe(true);
    expect(result.outcome.regression.status).toBe('fail');
    expect(result.outcome.regression.regression?.newViolations.length).toBeGreaterThan(0);
    expect(JSON.stringify(result.outcome.regression)).toContain('image-alt');
  }, 120_000);

  it('does not fire for the same patch without the collateral', async () => {
    const result = await run(baseInput());
    if (result.outcome.kind !== 'PR-READY') throw new Error(summaryOf(result));
    expect(result.outcome.regression.status).toBe('pass');
    expect(result.outcome.regression.regression?.newViolations).toHaveLength(0);
  }, 120_000);

  it('compares a full-document intended scope and detects the regression', async () => {
    // R1 compares all findings, so a body-sized changed surface remains a real
    // comparison rather than an empty outside-only partition.
    const result = await run(baseInput({ intendedScope: 'body' }), { fix: fixerServing(REGRESSED) });
    if (result.outcome.kind !== 'REGRESSION-DETECTED') throw new Error(`expected REGRESSION-DETECTED, got ${result.outcome.kind}`);
    expect(result.outcome.regression.measured).toBe(true);
    expect(result.outcome.fixed.verdict).toBe('PASS');
  }, 120_000);

  it('classifies a gradient-only result as unresolved coverage, not an introduced violation', async () => {
    const result = await run(baseInput(), { fix: fixerServing(INCOMPLETE) });
    if (result.outcome.kind !== 'REGRESSION-NOT-MEASURED') {
      throw new Error(
        `expected REGRESSION-NOT-MEASURED, got ${result.outcome.kind}: ${JSON.stringify(result.outcome)}`,
      );
    }
    expect(result.outcome.regression.status).toBe('inconclusive');
    expect(result.outcome.regression.regression?.newViolations).toHaveLength(0);
    expect(result.outcome.regression.regression?.unresolvedIncomplete).toMatchObject([
      { reason: 'axe-incomplete', ruleId: 'color-contrast' },
    ]);
    expect(summaryOf(result)).toMatch(/remain unresolved/);
    expect(summaryOf(result)).not.toMatch(/introduced .* violation/);
    expect(result.outcome.action).toMatch(/not a proven violation/i);
  }, 120_000);
});

/**
 * Run-level accounting, through the real pipeline.
 *
 * The unit tests in `telemetry.test.ts` prove the aggregator; these prove
 * `run.ts` hands it the right facts — which is the half that turned an absent
 * measurement into `costUsd: {status:'measured', value:0}` on a real run.
 */
describe('run telemetry — every result carries it, and none of it is guessed', () => {
  it('refuses to total a fixer that published nothing, on a run that SUCCEEDED', async () => {
    // PR-READY is the dangerous case: the outcome is good news, and a confident
    // zero attached to good news is what a §9 cost row would be read off.
    const result = await run(baseInput());
    expect(result.outcome.kind).toBe('PR-READY');
    expect(result.telemetry.costUsd.status).toBe('unavailable');
    expect(result.telemetry.tokens.status).toBe('unavailable');
    expect(result.telemetry.unmeasuredSegments).toBeGreaterThan(0);
    expect(result.telemetry.unmeasuredReasons.join(' ')).toContain('the fixer published no telemetry');
  }, 120_000);

  /*
   * The two directions of the classifier's new `accounting` field, and they are
   * one test each because either alone is vacuous.
   *
   * Before this field existed, step 1 pushed an unconditional unmeasured
   * segment, so EVERY run that classified with a model was INCOMPLETE and the
   * only reachable answer was the pessimistic one. The obvious way to get the
   * dollar the field exists for is a zero-valued `RawTokenUsage` threaded
   * through as if it were an observation — which would make every row read
   * `measured`, drop the INCOMPLETE flag on runs that never reached a model,
   * and be strictly worse than the standing gap, because today the run at least
   * says it does not know. So: the unmeasured direction proves the flag can
   * still be raised, and the measured direction proves it can still be lowered.
   */
  const classifyingRun = (accounting: ClassifierAccounting): Promise<RunResult> => {
    const input = { ...baseInput() };
    delete (input as { classification?: unknown }).classification;
    return run(input as RunTicketInput, {
      classify: () => ({ ok: false, reason: 'no key covers this', code: 'no-key', accounting }),
    });
  };

  it('still reports INCOMPLETE when the classifier says its model call went unaccounted', async () => {
    const result = await classifyingRun({
      kind: 'model-calls',
      model: 'model:cursor-agent',
      invocations: 1,
      telemetry: unavailableInvocationTelemetry('the invoker published no telemetry for this call'),
    });

    expect(result.outcome.kind).toBe('NO-KEY');
    expect(result.telemetry.costUsd.status).toBe('unavailable');
    expect(result.telemetry.tokens.status).toBe('unavailable');
    expect(result.telemetry.unmeasuredSegments).toBe(1);
    expect(result.telemetry.unmeasuredReasons.join(' ')).toContain(
      'the invoker published no telemetry for this call',
    );
  }, 60_000);

  it('totals a classifier that DID publish, and the run stops being INCOMPLETE', async () => {
    const result = await classifyingRun({
      kind: 'model-calls',
      model: 'model:cursor-agent',
      invocations: 1,
      telemetry: measuredInvocationTelemetry(
        { inputTokens: 1_200, outputTokens: 40, cacheReadTokens: 300, cacheWriteTokens: 8 },
        0.0125,
      ),
    });

    expect(result.outcome.kind).toBe('NO-KEY');
    expect(result.telemetry.costUsd).toEqual({ status: 'measured', value: 0.0125 });
    expect(result.telemetry.tokensIn).toEqual({ status: 'measured', value: 1_200 });
    expect(result.telemetry.tokensOut).toEqual({ status: 'measured', value: 40 });
    expect(result.telemetry.tokens).toEqual({ status: 'measured', value: 1_548 });
    expect(result.telemetry.unmeasuredSegments).toBe(0);
    expect(result.telemetry.unmeasuredReasons).toEqual([]);
    expect(result.telemetry.iterations).toHaveLength(1);
    expect(result.telemetry.iterations[0]?.phase).toContain('classify (1 call(s)');
  }, 60_000);

  it('keeps the segment when the classifier THROWS before it can account for anything', async () => {
    // The pre-call ordering, still load-bearing: a throw carries no
    // `accounting` field to read, and the tokens it spent before throwing are
    // exactly as unaccounted as the ones it spent before returning.
    const input = { ...baseInput() };
    delete (input as { classification?: unknown }).classification;
    const result = await run(input as RunTicketInput, {
      classify: () => {
        throw new TypeError('classifier blew up mid-answer');
      },
    });

    expect(result.outcome.kind).toBe('RUNNER-FAULT');
    expect(result.telemetry.costUsd.status).toBe('unavailable');
    expect(result.telemetry.unmeasuredReasons.join(' ')).toContain('did not return');
  }, 60_000);

  /*
   * Round-18 finding, and the reason the read now precedes the removal.
   *
   * `accounting` is required on both arms of `ClassifierResult`, so TypeScript
   * cannot express this call — but TypeScript is not the whole caller set.
   * `Classifier` is an exported contract and this repo's own eval harnesses are
   * plain JavaScript (`eval/phase5/run.mjs`, `eval/variance/run.mjs`,
   * `eval/phase5/live-ticket.mjs` all call `runTicket`), so a producer that
   * simply does not have the field is reachable from outside the type system.
   *
   * The wrong answer is a confident zero: the classifier was called, it may
   * have spent real money, and nobody read a number. Each case below asserts
   * the same two things — the run is `unavailable`, and it says why.
   */
  /** A well-formed answer with one telemetry value swapped for the case under test. */
  const withCostUsd = (costUsd: unknown): unknown => ({
    ok: true,
    classification: { key: KEY, params: {} },
    accounting: {
      kind: 'model-calls',
      model: 'm',
      invocations: 1,
      telemetry: {
        rawTokens: {
          status: 'measured',
          value: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        },
        costUsd,
      },
    },
  });

  const brokenAnswers: readonly (readonly [string, unknown])[] = [
    // The four that made the ordering defect visible: `accounting` unreadable.
    ['omits `accounting` entirely', { ok: true, classification: { key: KEY, params: {} } }],
    ['returns `accounting: null`', { ok: true, classification: { key: KEY, params: {} }, accounting: null }],
    [
      'returns an `accounting` with no arms filled in',
      { ok: true, classification: { key: KEY, params: {} }, accounting: {} },
    ],
    [
      'returns a `model-calls` arm with no telemetry',
      {
        ok: true,
        classification: { key: KEY, params: {} },
        accounting: { kind: 'model-calls', model: 'm', invocations: 1 },
      },
    ],
    // Round 18, finding 1: `accounting` READS FINE and the rest of the answer
    // does not. The old check looked only at the field it was about to use, so
    // the marker came out, `classification.key` threw four lines later, and the
    // fault reported a measured zero.
    ['claims ok with no `classification` at all', { ok: true, accounting: { kind: 'no-model-call' } }],
    [
      'claims ok with a blank key',
      { ok: true, classification: { key: '   ', params: {} }, accounting: { kind: 'no-model-call' } },
    ],
    // Round 18b, found by refutation and then executed: a telemetry value whose
    // `status` is a word but whose payload is absent. `{status:'measured'}` with
    // no `value` used to pass the shape check, throw nothing, and come out as
    // `{status:'measured', value:null}` beside `unmeasuredSegments: 0` — a
    // measurement label on nothing, and `null` sums as `0`. The `rawTokens` twin
    // happened to throw one level down; the `costUsd` twin did not, which is
    // exactly why a second layer is not a substitute for the first.
    [
      'says costUsd is `measured` and carries no value',
      {
        ok: true,
        classification: { key: KEY, params: {} },
        accounting: {
          kind: 'model-calls',
          model: 'm',
          invocations: 1,
          telemetry: {
            rawTokens: {
              status: 'measured',
              value: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
            },
            costUsd: { status: 'measured' },
          },
        },
      },
    ],
    [
      'says rawTokens is `measured` and carries no value',
      {
        ok: true,
        classification: { key: KEY, params: {} },
        accounting: {
          kind: 'model-calls',
          model: 'm',
          invocations: 1,
          telemetry: { rawTokens: { status: 'measured' }, costUsd: { status: 'measured', value: 1 } },
        },
      },
    ],
    [
      'says costUsd is `unavailable` with no partial total behind it',
      {
        ok: true,
        classification: { key: KEY, params: {} },
        accounting: {
          kind: 'model-calls',
          model: 'm',
          invocations: 1,
          telemetry: {
            rawTokens: {
              status: 'measured',
              value: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
            },
            costUsd: { status: 'unavailable', unmeasuredSegments: 1, reasons: ['x'] },
          },
        },
      },
    ],
    [
      'speaks a status word this runner does not have',
      {
        ok: true,
        classification: { key: KEY, params: {} },
        accounting: {
          kind: 'model-calls',
          model: 'm',
          invocations: 1,
          telemetry: {
            rawTokens: { status: 'probably-fine', value: 3 },
            costUsd: { status: 'measured', value: 1 },
          },
        },
      },
    ],
    // Round 18c: every guard added that round, one case each. Measured first —
    // all four of these survived mutation before they were written, which is the
    // whole reason they exist. A guard with no failing test behind it is a guard
    // nobody is holding.
    [
      'reports a NEGATIVE cost, which would subtract from the batch total',
      withCostUsd({ status: 'measured', value: -1 }),
    ],
    [
      'reports a negative token counter',
      {
        ok: true,
        classification: { key: KEY, params: {} },
        accounting: {
          kind: 'model-calls',
          model: 'm',
          invocations: 1,
          telemetry: {
            rawTokens: {
              status: 'measured',
              value: { inputTokens: -5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
            },
            costUsd: { status: 'measured', value: 1 },
          },
        },
      },
    ],
    [
      'says unavailable while counting zero unmeasured segments',
      withCostUsd({ status: 'unavailable', measuredValue: 1, unmeasuredSegments: 0, reasons: ['x'] }),
    ],
    [
      'says unavailable and carries no `reasons` array',
      withCostUsd({ status: 'unavailable', measuredValue: 1, unmeasuredSegments: 1 }),
    ],
    [
      'says unavailable with an empty `reasons` array',
      withCostUsd({ status: 'unavailable', measuredValue: 1, unmeasuredSegments: 1, reasons: [] }),
    ],
    [
      'says unavailable with a blank reason in the array',
      withCostUsd({ status: 'unavailable', measuredValue: 1, unmeasuredSegments: 1, reasons: ['  '] }),
    ],
    // Round 18, finding 3: the legacy pre-B4 shape a JavaScript caller still
    // has. It used to throw a bare TypeError into the top-level handler.
    ['returns the legacy pre-accounting shape', { ok: false, reason: 'no key covers this', code: 'no-key' }],
    ['abstains with no reason', { ok: false, code: 'no-key', accounting: { kind: 'no-model-call' } }],
    ['is not an object at all', 'a string, somehow'],
  ];

  for (const [label, answer] of brokenAnswers) {
    it(`reports unavailable — never a measured zero — when the classifier ${label}`, async () => {
      const input = { ...baseInput() };
      delete (input as { classification?: unknown }).classification;
      const result = await run(input as RunTicketInput, {
        // The whole point: a caller TypeScript never saw.
        classify: (() => answer) as unknown as NonNullable<RunTicketDeps['classify']>,
      });

      // Cost: unknown, and said so. These are the assertions that fail if the
      // marker is removed before the answer is checked — measured `0` is what
      // every one of these produced before round 18.
      expect(result.telemetry.costUsd.status).toBe('unavailable');
      expect(result.telemetry.tokens.status).toBe('unavailable');
      expect(result.telemetry.unmeasuredSegments).toBe(1);

      // And it says which absence this is: the classifier answered, and the
      // answer was unreadable. Not the same fact as "it never answered".
      const reasons = result.telemetry.unmeasuredReasons.join(' ');
      expect(reasons).toContain('did not honour the ClassifierResult');
      expect(reasons).not.toContain('did not return, so');

      // The run does not pretend it produced a verdict, and it names the caller
      // rather than handing back a stack trace.
      expect(result.outcome.kind).toBe('RUNNER-FAULT');
      if (result.outcome.kind !== 'RUNNER-FAULT') throw new Error('unreachable');
      expect(result.outcome.errorName).toBe('ClassifierContractViolation');
      expect(summaryOf(result)).toContain('broke the ClassifierResult contract');
    }, 60_000);
  }

  it('accounts from the SNAPSHOT, so a value that changes after the check cannot move the total', async () => {
    /*
     * Round 18c, and it replaces a test that tightening layer 1 made unreachable.
     *
     * The refutation named the class: a validator that inspects the caller's
     * object and then lets someone else re-read that same object is checking a
     * *different read* from the one that counts. `Classifier` is exported and
     * this repo's eval harnesses are plain JavaScript, so a caller really can
     * hang a getter on any of these fields, pass validation with a good number,
     * and serve a different one a microsecond later. Neither the validator nor
     * the read-before-remove ordering can catch that on its own, because both
     * are reads of a value the producer still controls.
     *
     * The fix is structural: read each field once, into a plain object, and
     * account from that. This test is what holds it. Point the runner back at
     * `answer.accounting` instead of the snapshot and the total becomes 999_999.
     *
     * Stated plainly, because it matters more than a green tick: after the
     * snapshot landed, the read-before-remove ordering has **no known reachable
     * failure** — `telemetryInputFromClassifier` now only ever sees a shape the
     * validator built. The ordering stays as insurance and is documented as
     * insurance. It is not covered by a test, because writing one would mean
     * inventing a hole rather than finding one, and a check that cannot fail is
     * worse than no check.
     */
    let reads = 0;
    const shifty = {
      status: 'measured',
      get value(): number {
        reads += 1;
        return reads === 1 ? 5 : 999_999;
      },
    };

    const input = { ...baseInput() };
    delete (input as { classification?: unknown }).classification;
    const result = await run(input as RunTicketInput, {
      // `ok: false` so the run stops at step 1 and the total is classify's own,
      // with no fixer telemetry merged into it.
      classify: (() => ({
        ok: false,
        reason: 'no key covers this',
        code: 'no-key',
        accounting: {
          kind: 'model-calls',
          model: 'model:cursor-agent',
          invocations: 1,
          telemetry: {
            rawTokens: {
              status: 'measured',
              value: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
            },
            costUsd: shifty,
          },
        },
      })) as unknown as NonNullable<RunTicketDeps['classify']>,
    });

    expect(result.outcome.kind).toBe('NO-KEY');
    expect(result.telemetry.costUsd).toEqual({ status: 'measured', value: 5 });
    expect(reads).toBe(1);
  }, 60_000);

  it('compiles the SNAPSHOT key, so a key that changes after the check cannot be compiled', async () => {
    /*
     * Round 18d. The accounting was snapshotted; `classification.key` was still
     * being re-read from the caller's object one branch later. A getter that
     * passes validation with a real key and then serves another means the run
     * compiles a key nobody checked — and a wrong key is a confident fix to the
     * wrong problem, which is the worst output this system produces.
     *
     * Point the branch back at `answer.classification` and `result.compileKey`
     * becomes the second key.
     */
    let reads = 0;
    const shiftyClassification = {
      get key(): string {
        reads += 1;
        return reads === 1 ? KEY : 'pattern:dialog-focus-management';
      },
      params: {},
    };

    const input = { ...baseInput() };
    delete (input as { classification?: unknown }).classification;
    const result = await run(input as RunTicketInput, {
      classify: (() => ({
        ok: true,
        classification: shiftyClassification,
        accounting: { kind: 'no-model-call' },
      })) as unknown as NonNullable<RunTicketDeps['classify']>,
    });

    expect(result.compileKey).toBe(KEY);
    expect(reads).toBe(1);
  }, 60_000);

  it('still claims a real zero when no classifier was injected at all', async () => {
    // Path 2 of the four `classifyTelemetry === null` paths, and the one the
    // round-18 comment finding said was missing: nothing ran, so zero is a claim
    // the runner is entitled to make.
    const input = { ...baseInput() };
    delete (input as { classification?: unknown }).classification;
    const result = await run(input as RunTicketInput, {});

    expect(result.outcome.kind).toBe('NO-KEY');
    expect(result.telemetry.costUsd).toEqual({ status: 'measured', value: 0 });
    expect(result.telemetry.unmeasuredSegments).toBe(0);
  }, 60_000);

  it('claims a real zero when the runner never called a fixer and classified nothing', async () => {
    // Classification supplied, escalation before step 7: the runner knows it
    // asked no model, and that is a claim it is entitled to make.
    const result = await run(baseInput({ classification: { key: 'pattern:not-a-key', params: {} } }));
    expect(result.outcome.kind).toBe('GATE0-REFUSED');
    expect(result.telemetry.costUsd).toEqual({ status: 'measured', value: 0 });
    expect(result.telemetry.tokens).toEqual({ status: 'measured', value: 0 });
    expect(result.telemetry.unmeasuredSegments).toBe(0);
    expect(result.telemetry.unmeasuredReasons).toEqual([]);
  }, 60_000);

  it('records a fixer that THREW as unmeasured, never as a zero', async () => {
    const result = await run(baseInput(), {
      fix: () => {
        throw new TypeError('cannot read properties of undefined');
      },
    });
    expect(result.outcome.kind).toBe('FIX-REFUSED');
    expect(result.telemetry.costUsd.status).toBe('unavailable');
    expect(result.telemetry.unmeasuredReasons.join(' ')).toContain('the fixer threw at step 7');
  }, 60_000);

  it('totals a fixer that DID publish, and says the run is complete', async () => {
    const measuredFix: Fixer = (req) => {
      const served = fixerServing(FIXED)(req) as Extract<FixOutcome, { ok: true }>;
      return {
        ...served,
        telemetry: {
          model: 'model:cursor-agent',
          invocations: 1,
          calls: [
            {
              model: 'model:cursor-agent',
              phase: 'fix',
              rawTokens: {
                status: 'measured',
                value: { inputTokens: 12, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 5 },
              },
              costUsd: { status: 'measured', value: 0.031 },
            },
          ],
          rawTokens: {
            status: 'measured',
            value: { inputTokens: 12, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 5 },
          },
          costUsd: { status: 'measured', value: 0.031 },
        },
      };
    };
    const result = await run(baseInput(), { fix: measuredFix });
    expect(result.outcome.kind).toBe('PR-READY');
    expect(result.telemetry.tokens).toEqual({ status: 'measured', value: 20 });
    expect(result.telemetry.costUsd).toEqual({ status: 'measured', value: 0.031 });
    expect(result.telemetry.unmeasuredSegments).toBe(0);
    expect(result.telemetry.iterations).toHaveLength(1);
    expect(result.telemetry.iterations[0]?.phase).toBe('fix');
  }, 120_000);
});
