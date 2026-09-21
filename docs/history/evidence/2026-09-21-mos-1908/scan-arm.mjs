import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const {createDefaultDeps} = await import(pathToFileURL(resolve('eval/mosaic/lib.mjs')).href);
const {withSpecId} = await import(pathToFileURL(resolve('packages/assertion-spec/dist/index.js')).href);
const {readVerifierVersion} = await import(pathToFileURL(resolve('packages/a11y-verify/dist/index.js')).href);
const arm = process.argv[2];
const evidence = resolve('docs/history/evidence/2026-09-21-mos-1908');
const repo = '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/' + (arm === 'baseline' ? 'MOS-1908-baseline-2026-09-21' : 'MOS-1908-focus-on-open');
const port = arm === 'baseline' ? 10052 : 10051;
const original = JSON.parse(readFileSync(resolve(evidence,'spec-scene.json'),'utf8'));
const primary = withSpecId({...original, substrate:{...original.substrate,harnessUrl:`http://localhost:${port}/iframe.html?id=components-drawers--playground&viewMode=story`}});
const open = withSpecId({...primary,target:{selector:'.MuiDrawer-paper'},substrate:{...primary.substrate,setup:[{do:'waitFor',selector:'#storybook-root > .App > button'},{do:'click',selector:'#storybook-root > .App > button'},{do:'waitFor',selector:'.MuiDrawer-paper.open h1'}]},assertions:[{kind:'dom',id:'dialog-semantics',selector:'.MuiDrawer-paper',expect:{count:1,attributePresent:{role:'dialog','aria-modal':'true',tabindex:'-1'}}}]});
const fingerprint = () => ({commit:execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),status:execFileSync('git',['-C',repo,'status','--porcelain'],{encoding:'utf8'}),buildSha256:createHash('sha256').update(readFileSync(resolve(repo,'packages/mosaic/dist/esm/components/Drawers/Drawers.js'))).digest('hex'),verifier:readVerifierVersion()});
const before=fingerprint();
const deps=createDefaultDeps();
for (const [name,spec] of Object.entries({primary,open})) {
  const result=await deps.runGate(spec);
  const after=fingerprint();
  writeFileSync(resolve(evidence,`${arm}-${name}-scan.json`),JSON.stringify({before,after,spec,result},null,2)+'\n');
  console.log(arm,name,result.verdict,result.evidence);
}
