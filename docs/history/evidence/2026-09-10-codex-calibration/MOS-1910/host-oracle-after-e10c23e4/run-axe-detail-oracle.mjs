#!/usr/bin/env node
// Campaign-only final diagnostic run. It preserves the production verifier and
// regression result, then takes a non-mutating axe/state snapshot before each
// arm is torn down. It shares the persisted three-run cap with fix-oracle.mjs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { AxeBuilder } from '../../../../../../packages/a11y-verify/node_modules/@axe-core/playwright/dist/index.mjs';
import {
  createStandardGates,
  PlaywrightSubstrate,
  applySetup,
  scanForRegression,
  substrateUrl,
  verify,
} from '../../../../../../packages/a11y-verify/dist/index.js';
import {
  createDefaultDeps,
  formatEvidence,
  parseCliArgs,
  runAcceptance,
} from '../../../../../../eval/mosaic/lib.mjs';
import { readSpent, writeSpent } from '../../../../../../scripts/fix-oracle.mjs';

const runDir = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const maxRuns = 3;
const spent = readSpent(runDir);
if (spent >= maxRuns) throw new Error(`oracle run cap spent: ${spent} of ${maxRuns}`);
const attempt = spent + 1;
writeSpent(runDir, attempt);

const opts = parseCliArgs([
  '--target-repo',
  '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10',
  '--story',
  'components-form--validators',
  '--spec',
  join(process.cwd(), 'docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/spec.json'),
  '--baseline-ref',
  'd088069214f0b70e2fdd34b506132b81d180d401',
  '--port',
  '10021',
]);

const armDiagnostics = [];
async function diagnosticRunGate(spec) {
  const substrate = new PlaywrightSubstrate();
  try {
    const session = await substrate.open(spec);
    try {
      const reset = async () => {
        await session.page.goto(substrateUrl(spec), { waitUntil: 'load' });
        await applySetup(session.page, spec.substrate.setup);
      };
      const result = await verify({
        spec,
        run: 'unpatched',
        gates: createStandardGates(session, { reset }),
      });
      await reset();
      const regressionScan = await scanForRegression(session, spec.target.selector);

      const pageState = await session.page.evaluate(async () => {
        const selectorFor = (element) => {
          if (!(element instanceof Element)) return null;
          if (element.id) return `#${CSS.escape(element.id)}`;
          return `${element.tagName.toLowerCase()}${element.getAttribute('aria-label') ? `[aria-label=${JSON.stringify(element.getAttribute('aria-label'))}]` : ''}`;
        };
        const snapshot = (element) => {
          if (!(element instanceof Element)) return null;
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return {
            selector: selectorFor(element),
            tag: element.tagName.toLowerCase(),
            id: element.id || null,
            outerHTML: element.outerHTML.slice(0, 2000),
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left },
            style: {
              color: style.color,
              backgroundColor: style.backgroundColor,
              backgroundImage: style.backgroundImage,
              opacity: style.opacity,
              visibility: style.visibility,
              display: style.display,
              position: style.position,
              zIndex: style.zIndex,
              transform: style.transform,
              transition: style.transition,
              animation: style.animation,
              fontFamily: style.fontFamily,
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              lineHeight: style.lineHeight,
            },
            animations: element.getAnimations().map((animation) => ({
              playState: animation.playState,
              currentTime: animation.currentTime,
              startTime: animation.startTime,
              effectTiming: animation.effect?.getComputedTiming?.() ?? null,
            })),
          };
        };
        const input = document.querySelector('#email-input');
        const label = document.querySelector('label[for="email-input"]');
        const rect = input?.getBoundingClientRect();
        return {
          href: location.href,
          timeOrigin: performance.timeOrigin,
          now: performance.now(),
          readyState: document.readyState,
          scroll: { x: scrollX, y: scrollY },
          fonts: {
            statusBeforeReady: document.fonts?.status ?? null,
            readyResolved: await Promise.race([
              document.fonts?.ready.then(() => true) ?? Promise.resolve(null),
              new Promise((resolve) => setTimeout(() => resolve(false), 2000)),
            ]),
            statusAfterReady: document.fonts?.status ?? null,
          },
          activeElement: snapshot(document.activeElement),
          emailInput: snapshot(input),
          emailLabel: snapshot(label),
          emailAncestors: input ? Array.from(input.parentElement ? [input.parentElement, input.parentElement.parentElement, input.parentElement.parentElement?.parentElement] : []).filter(Boolean).map(snapshot) : [],
          elementsAtEmailCenter: rect
            ? document.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).map(snapshot)
            : [],
        };
      });
      const axe = await new AxeBuilder({ page: session.page }).options({ ancestry: true }).analyze();
      armDiagnostics.push({
        pageState,
        axe: {
          testEngine: axe.testEngine,
          testEnvironment: axe.testEnvironment,
          timestamp: axe.timestamp,
          url: axe.url,
          incomplete: axe.incomplete,
          violations: axe.violations,
        },
      });
      return {
        verdict: result.verdict,
        evidence: formatEvidence(result),
        raw: result,
        regressionScan,
      };
    } finally {
      await session.close();
    }
  } finally {
    await substrate.dispose();
  }
}

const logs = [];
const deps = createDefaultDeps({ log(message) {
  const line = String(message);
  logs.push(line);
  process.stderr.write(`${line}\n`);
} });
deps.runGate = diagnosticRunGate;

const startedAt = new Date().toISOString();
const result = await runAcceptance(opts, deps);
const completedAt = new Date().toISOString();
const payload = {
  schema: 'wcag.mosaic.axe-detail-acceptance-diagnostic/v1',
  attempt,
  maxRuns,
  startedAt,
  completedAt,
  opts,
  result,
  armDiagnostics: {
    baseline: armDiagnostics[0] ?? null,
    fix: armDiagnostics[1] ?? null,
  },
  logs,
};
const out = join(runDir, `oracle-${String(attempt).padStart(2, '0')}-axe-detail.json`);
writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ attempt, code: result.code, message: result.message, out })}\n`);
process.exitCode = result.code;
