import {readFileSync,writeFileSync} from 'node:fs';
import {PlaywrightSubstrate,createStandardGates,applySetup,verify} from '../../../../packages/a11y-verify/dist/index.js';
const p=new URL('./',import.meta.url);
const substrate=new PlaywrightSubstrate();
const output={};
try {
 for(const arm of ['baseline','candidate']) {
  const {spec}=JSON.parse(readFileSync(new URL(`${arm}-primary-scan.json`,p),'utf8'));
  const session=await substrate.open(spec,{engine:'webkit'});
  try {
   const reset=async()=>{await session.page.goto(spec.substrate.harnessUrl);await applySetup(session.page,spec.substrate.setup);};
   output[arm]=await verify({spec,run:'unpatched',gates:createStandardGates(session,{reset})});
   console.log(arm,output[arm].verdict);
  } finally {await session.close();}
 }
} finally {await substrate.dispose();writeFileSync(new URL('webkit-result.json',p),JSON.stringify(output,null,2)+'\n');}
