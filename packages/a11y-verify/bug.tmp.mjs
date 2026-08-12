import { pathToFileURL } from 'node:url';
import { withSpecId } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createBehaviorGate, createDomGate, verify } from './dist/index.js';
const F = pathToFileURL('test/fixtures/composites.html').href;
const spec = (as) => withSpecId({ specVersion:1,
  ticket:{key:'B',url:'https://t.example.com/B',title:'b',body:''},
  criterion:{wcagSc:'2.1.1',level:'A'},
  substrate:{kind:'component',harnessUrl:F,component:'C',fixture:'default'},
  target:{selector:'body'}, assertions:as,
  scope:{allowedWritePaths:['src/**'],maxFilesChanged:3,maxLinesChanged:50}});
const sub = new PlaywrightSubstrate(); const s = await sub.open(spec([]));
const reset = async () => { await s.page.goto(F,{waitUntil:'load'}); };
const run = async (a, gate) => {
  const r = await verify({spec:spec([a]), gates:[gate]});
  const o = r.target[0];
  return `${o.status.toUpperCase().padEnd(13)} ${o.actual ?? o.reason ?? ''}`;
};
const G6 = createBehaviorGate(s,{reset}), G8 = createDomGate(s);

console.log('--- SUSPECT 1: does the boundary check pass a composite whose arrows are DEAD? ---');
console.log('nav-dead  traverse:', await run({kind:'behavior',id:'t',scenario:'arrow-keys-traverse-composite',params:{composite:'#nav-dead'}}, G6));
console.log('nav-dead  boundary:', await run({kind:'behavior',id:'t',scenario:'arrow-key-stays-within-composite',params:{composite:'#nav-dead'}}, G6));

console.log('\n--- SUSPECT 2: can G8 ever PASS an assertion of "there are zero of these"? ---');
await s.page.goto(F,{waitUntil:'load'});
console.log('count:0 on absent selector:', await run({kind:'dom',id:'d',selector:'#definitely-not-here',expect:{count:0}}, G8));
