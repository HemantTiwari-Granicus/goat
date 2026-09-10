import { withSpecId } from '../../../../../packages/assertion-spec/dist/index.js';
import {
  PlaywrightSubstrate,
  createRegressionGate,
  scanForRegression,
  toRegression,
} from '../../../../../packages/a11y-verify/dist/index.js';
import { decideRegression } from '../../../../../eval/mosaic/lib.mjs';

const baselineHtml = '<!doctype html><html lang="en"><head><title>baseline</title></head><body><main id="target"><button aria-label="Add">+</button></main></body></html>';
const candidateHtml = '<!doctype html><html lang="en"><head><title>candidate</title></head><body><main id="target"><button aria-label="Add">+</button><iframe sandbox title="unscannable" srcdoc="<!doctype html><img src=x><button></button>"></iframe></main></body></html>';
const spec = withSpecId({
  specVersion: 1,
  ticket: { key: 'FRAME-G5', url: 'https://example.test/frame-g5', title: 'frame G5 probe', body: '' },
  criterion: { wcagSc: '4.1.2', level: 'A' },
  substrate: { kind: 'component', harnessUrl: 'data:text/html,' + encodeURIComponent(baselineHtml), component: 'probe', fixture: 'frame' },
  target: { selector: '#target' },
  assertions: [],
  scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 1, maxLinesChanged: 1 },
});

async function within(label, promise, ms = 45_000) {
  const started = Date.now();
  let timer;
  try {
    const value = await Promise.race([
      promise(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} observation bound exceeded`)), ms); }),
    ]);
    return { completed: true, elapsedMs: Date.now() - started, value };
  } catch (error) {
    return { completed: false, elapsedMs: Date.now() - started, error: String(error) };
  } finally {
    clearTimeout(timer);
  }
}

const substrate = new PlaywrightSubstrate();
const session = await substrate.open(spec);
try {
  await session.page.setContent(baselineHtml);
  const before = await within('baseline scan', () => scanForRegression(session, '#target'));
  if (!before.completed) throw new Error(before.error);

  await session.page.setContent(candidateHtml);
  const after = await within('candidate scan', () => scanForRegression(session, '#target'));
  if (!after.completed) {
    console.log(JSON.stringify({ candidate: after, interpretation: 'unmeasured timeout; never PASS' }, null, 2));
    process.exitCode = 124;
  } else {
    await session.page.setContent(candidateHtml);
    const g5 = await within('G5 candidate scan', () =>
      createRegressionGate(session, { baseline: before.value, intendedScope: '#target' }).run({ spec }),
    );
    const mosaic = await decideRegression({
      baseline: { regressionScan: before.value },
      fix: { regressionScan: after.value },
    });
    console.log(JSON.stringify({ baseline: before, candidate: after, g5: g5.completed ? { ...g5, regression: toRegression(g5.value) } : g5, mosaic }, null, 2));
  }
} finally {
  await session.close().catch(() => {});
  await substrate.dispose().catch(() => {});
}
