// Review instrument: prints observations, including known false passes. Exit 0 means
// the instrument completed, not that these accessibility checks are correct.
// Run after pnpm build. Requires the installed Playwright Chromium binary.
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const pkg = (p) => import(pathToFileURL(resolve(root, `packages/${p}/dist/index.js`)));
const { withSpecId } = await pkg('assertion-spec');
const oracle = await pkg('a11y-verify');
const compiler = await pkg('gate0');
const corpus = await pkg('aria-at-data');
const { decideRegression, decideOutcome } = await import(pathToFileURL(resolve(root, 'eval/mosaic/lib.mjs')));
const require = createRequire(resolve(root, 'packages/a11y-verify/package.json'));
const { chromium } = require('playwright');
const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
const session = { page, engine: 'chromium', supportsCdp: true };
const results = { metadata: { revision: execFileSync('git', ['rev-parse', 'HEAD'], {cwd:root,encoding:'utf8'}).trim(), verifierVersion: oracle.VERIFIER_VERSION, browser: browser.version(), node: process.version, measuredAt: new Date().toISOString(), scope: 'Synthetic browser fixtures through shipped compiler/gates and acceptance decision helpers; no live ticket, real assistive technology, or model call.' } };
const documentFor = (content) => `<!doctype html><html lang="en"><head><title>Review fixture</title></head><body><h1>Review fixture</h1><main>${content}</main></body></html>`;
const specFor = (selector, assertions) => withSpecId({
  specVersion: 1,
  ticket: { key: 'REVIEW-1', url: 'https://example.com/REVIEW-1', title: 'Review fixture', body: '' },
  criterion: { wcagSc: '4.1.2', level: 'A' },
  substrate: { kind: 'component', harnessUrl: 'https://example.com/', component: 'Review', fixture: 'default' },
  target: { selector }, assertions,
  scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
});
async function simulator(content, phrases, steps = []) {
  const html = documentFor(content);
  const reset = async () => { await page.goto('about:blank'); await page.setContent(html); };
  const result = await oracle.verify({
    spec: specFor('#target', [{ kind: 'announcement', id: 'speech', steps, expectPhrases: phrases }]),
    run: 'unpatched', gates: [oracle.createSimulatorGate(session, { reset })],
  });
  return { verdict: result.verdict, target: result.target };
}
try {
  results.crossNode = await simulator('<section id="target"><label><input type="checkbox">Lettuce</label><label><input type="checkbox" checked>Tomato</label></section>', ['Lettuce', 'checked']);
  results.wrapOrder = await simulator('<section id="target"><a href="#alpha">Alpha</a><a href="#beta">Beta</a></section>', ['Beta', 'Alpha']);
  results.correctOrder = await simulator('<section id="target"><a href="#alpha">Alpha</a><a href="#beta">Beta</a></section>', ['Alpha', 'Beta']);
  results.duplicateSpeech = await simulator('<section id="target"><p>Saved</p><p>Saved</p></section>', ['Saved']);
  results.noLiveRegion = await simulator('<section id="target"><button id="save" onclick="document.getElementById(\'message\').textContent=\'Saved\'">Save</button><div id="message"></div></section>', ['Saved'], [{ do: 'click', selector: '#save' }]);
  const disclosure = documentFor('<button id="target" aria-expanded="false" onclick="this.setAttribute(\'aria-expanded\',\'true\')">Details</button>');
  const disclosureResult = await oracle.verify({ spec: specFor('#target', [{kind:'behavior', id:'expand',scenario:'expanded-state-flips'}]), run:'unpatched', gates:[oracle.createBehaviorGate(session, {reset: async () => {await page.setContent(disclosure);}})] });
  results.phantomExpansion = {verdict:disclosureResult.verdict,target:disclosureResult.target};
  const base = specFor('#target', []);
  const compiled = compiler.compileFromKey({ key:'act:97a4e1', ticket:base.ticket, substrate:base.substrate, targetSelector:'#target' });
  if (!compiled.ok) throw new Error(compiled.reason);
  const targetSpec = compiled.spec;
  const capture = async html => {
    await page.setContent(documentFor(html));
    const verdict = await oracle.verify({spec:targetSpec,run:'unpatched',gates:oracle.createStandardGates(session, {reset:async()=>{await page.setContent(documentFor(html));}})});
    const scan = await oracle.scanForRegression(session,'#target');
    return { verdict:verdict.verdict, regressionScan:scan };
  };
  const before = await capture('<button id="target"><span aria-hidden="true">+</span></button>');
  const after = await capture('<button id="target" aria-label="Add" style="color:#ccc;background:#fff">Add</button>');
  results.inTargetRegression = {before,after,decision:await decideRegression({baseline:before,fix:after}), outcome:decideOutcome({baseline:{ok:true,...before},fix:{ok:true,...after}})};
  await page.setContent(documentFor('<button id="ok">Okay</button><p style="color:#ccc;background:linear-gradient(white,white)">Unreadable text</p>'));
  const rawAxe = await new (require('@axe-core/playwright').default)({page}).analyze();
  const scan = await oracle.scanForRegression(session,null);
  results.incompleteDropped = {rawIncomplete:rawAxe.incomplete.map(x=>x.id),scan};
  const gradientAfter=await capture('<button id="target" aria-label="Add">Add</button><p style="color:#ccc;background:linear-gradient(white,white)">Unreadable text</p>');
  results.incompleteAcceptance={verdict:gradientAfter.verdict,decision:await decideRegression({baseline:before,fix:gradientAfter})};

  const validContrast = compiler.compileFromKey({key:'act:afw4f7', ticket:base.ticket, substrate:base.substrate, targetSelector:'#large'});
  if (!validContrast.ok) throw new Error(validContrast.reason);
  await page.setContent(documentFor('<p id="large" style="font-size:24px;color:#888;background:white">Large text</p>'));
  const contrastResult=await oracle.verify({spec:validContrast.spec,run:'unpatched',gates:oracle.createStandardGates(session,{reset:async()=>{}})});
  const contrastAxe=await new (require('@axe-core/playwright').default)({page}).withRules(['color-contrast']).analyze();
  results.largeTextFalseFail={verdict:contrastResult.verdict,target:contrastResult.target,axeViolations:contrastAxe.violations.map(x=>x.id),axePassed:contrastAxe.passes.map(x=>x.id)};
  const cleanAfter = await capture('<button id="target" aria-label="Add">Add</button>');
  const outsideAfter = await capture('<button id="target" aria-label="Add">Add</button><button id="new-defect"></button>');
  results.regressionControls={clean:await decideRegression({baseline:before,fix:cleanAfter}),outside:await decideRegression({baseline:before,fix:outsideAfter})};
  const templates=compiler.listTemplates();
  const patterns=compiler.listPatterns();
  const emitted=[...templates.flatMap(t=>t.build('#target')),...patterns.flatMap(t=>t.build(Object.fromEntries(t.params.map(p=>[p.name,p.kind==='count'?1:'#target']))))];
  const p1=corpus.listPatterns().flatMap(p=>corpus.getAssertions(p,{priority:1}));
  results.coverage={templates:templates.length,patterns:patterns.length,emittedKinds:Object.fromEntries([...new Set(emitted.map(a=>a.kind))].map(k=>[k,emitted.filter(a=>a.kind===k).length])),priority1:p1.length,derivable:p1.filter(a=>a.bucket!=='UNSAT'&&a.bucket!=='VSR'&&oracle.toExpectation(a)).length,buckets:Object.fromEntries([...new Set(p1.map(a=>a.bucket))].map(k=>[k,p1.filter(a=>a.bucket===k).length]))};
  console.log(JSON.stringify(results,null,2));
} finally { await browser.close(); }
