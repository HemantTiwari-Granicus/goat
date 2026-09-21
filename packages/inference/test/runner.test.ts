import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, writeFile, rm, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createKeywordBaseline } from '../src/baseline.js';
import { loadTickets, runArm, runFromAnswers, writeRun } from '../src/runner.js';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wcag-infer-'));
  await mkdir(join(dir, 'tickets'), { recursive: true });
  await mkdir(join(dir, 'answers'), { recursive: true });

  await writeFile(
    join(dir, 'tickets', 'DEMO-1.txt'),
    'Arrow keys do nothing in the main navigation, so keyboard users cannot navigate between the items.',
  );
  await writeFile(
    join(dir, 'tickets', 'DEMO-2.json'),
    JSON.stringify({
      key: 'DEMO-2',
      title: 'Toast not announced',
      body: 'The toast is never announced by the screen reader; there is no aria-live region.',
    }),
  );
  // A Jira-export shape, to prove the loader is not tuned to one layout.
  await writeFile(
    join(dir, 'tickets', 'DEMO-3.json'),
    JSON.stringify({ fields: { summary: 'No focus ring', description: 'There is no visible focus indicator on the links in the footer.' } }),
  );
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('loading tickets', () => {
  it('reads text, contract-shaped JSON and Jira-shaped JSON', async () => {
    const tickets = await loadTickets(join(dir, 'tickets'));
    expect(tickets.map((t) => t.ticketKey).sort()).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3']);
    expect(tickets.find((t) => t.ticketKey === 'DEMO-3')!.text).toContain('No focus ring');
  });
});

describe('running an arm', () => {
  it('writes exactly the contract shape, with metadata in a sidecar', async () => {
    const run = await runArm({ client: createKeywordBaseline(), ticketsDir: join(dir, 'tickets'), condition: 'prose' });
    const out = join(dir, 'out', 'baseline.json');
    await writeRun(out, run);

    const written = JSON.parse(await readFile(out, 'utf8')) as Record<string, unknown>;
    // Top-level keys are ticket keys and nothing else — no `_meta` masquerading
    // as a ticket for the scorer to trip over.
    expect(Object.keys(written).sort()).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3']);
    for (const p of Object.values(written) as Record<string, unknown>[]) {
      expect(Object.keys(p)).toEqual(expect.arrayContaining(['key', 'params', 'abstained', 'reason']));
    }
    expect(written['DEMO-1']).toMatchObject({ key: 'pattern:composite-arrow-traversal', abstained: false });
    expect(written['DEMO-2']).toMatchObject({ key: null, requirements: [], abstained: true });

    const meta = JSON.parse(await readFile(join(dir, 'out', 'baseline.meta.json'), 'utf8')) as Record<string, unknown>;
    expect(meta['arm']).toBe('baseline-keyword');
    expect(meta['condition']).toBe('prose');
    expect(meta['ticketCount']).toBe(3);
  });
});

describe('ingesting answers produced elsewhere', () => {
  it('puts a host or subagent answer through the same validator', async () => {
    await writeFile(
      join(dir, 'answers', 'DEMO-1.json'),
      JSON.stringify({ key: 'pattern:composite-arrow-traversal', params: { composite: 'the main navigation' }, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null }),
    );
    // A hallucinated key, and an answer that abstains correctly.
    await writeFile(join(dir, 'answers', 'DEMO-2.json'), JSON.stringify({ key: 'act:9999zz', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null }));
    await writeFile(
      join(dir, 'answers', 'DEMO-3.json'),
      JSON.stringify({ key: 'abstain:no-key', params: {}, requirements: [], abstained: true, reason: 'focus indicator contrast is 1.4.11' }),
    );

    const run = await runFromAnswers({ arm: 'model-subagent', answersDir: join(dir, 'answers'), condition: 'full' });
    expect(run.predictions['DEMO-1']!.key).toBe('pattern:composite-arrow-traversal');
    expect(run.predictions['DEMO-2']!.abstentionCode).toBe('refused');
    expect(run.predictions['DEMO-2']!.key).toBeNull();
    expect(run.predictions['DEMO-3']!.abstainKey).toBe('abstain:no-key');
    expect(run.meta.counts.refused).toBe(1);
  });

  it('records a missing answer as a refusal, never as an abstention the model made', async () => {
    const run = await runFromAnswers({
      arm: 'model-subagent',
      answersDir: join(dir, 'answers'),
      expectedTicketKeys: ['DEMO-1', 'DEMO-2', 'DEMO-3', 'DEMO-4'],
    });
    expect(run.predictions['DEMO-4']!.abstentionCode).toBe('refused');
    expect(run.predictions['DEMO-4']!.abstainKey).toBeNull();
  });
});
