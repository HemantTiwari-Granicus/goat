import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../..');
const { withSpecId } = await import(
  pathToFileURL(join(repo, 'packages/assertion-spec/dist/index.js')).href
);
const { PlaywrightSubstrate, createSimulatorGate, verify } = await import(
  pathToFileURL(join(repo, 'packages/a11y-verify/dist/index.js')).href
);

const url = pathToFileURL(join(here, 'simulator-final-drain-regression.html')).href;
const spec = withSpecId({
  specVersion: 1,
  ticket: {
    key: 'R3-FINAL-DRAIN',
    url: 'https://example.test/R3',
    title: 'final observer drain probe',
    body: '',
  },
  criterion: { wcagSc: '4.1.2', level: 'A' },
  substrate: { kind: 'component', harnessUrl: url, component: 'Probe', fixture: 'default' },
  target: { selector: '#root' },
  assertions: [
    {
      kind: 'announcement',
      id: 'walk',
      steps: [{ do: 'click', selector: '#arm' }],
      expectPhrases: ['Alpha', 'Beta'],
    },
  ],
  scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 1, maxLinesChanged: 1 },
});

const substrate = new PlaywrightSubstrate();
const session = await substrate.open(spec);
const reset = async () => session.page.goto(url, { waitUntil: 'load' });
const result = await verify({
  spec,
  run: 'unpatched',
  gates: [createSimulatorGate(session, { reset })],
});
const state = await session.page.locator('#root').evaluate((root) => ({
  mutated: root.dataset.mutated,
  order: [...root.querySelectorAll('a')].map((node) => node.textContent),
}));
console.log(JSON.stringify({ verdict: result.verdict, target: result.target, state }, null, 2));
await session.close();
await substrate.dispose();
