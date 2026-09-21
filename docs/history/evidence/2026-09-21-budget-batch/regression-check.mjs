import {readFileSync,writeFileSync} from 'node:fs';
import {createDefaultDeps,decideRegression} from '../../../../eval/mosaic/lib.mjs';
import {withSpecId} from '../../../../packages/assertion-spec/dist/index.js';
const root=new URL('./MOS-1904/',import.meta.url);
const deps=createDefaultDeps({log:()=>{}}),results={};
for(const [arm,port] of [['baseline',10063],['candidate',10062]]) {
 const input=JSON.parse(readFileSync(new URL('spec.json',root)));delete input.specId;
 input.substrate.harnessUrl=input.substrate.harnessUrl.replace(':10021',':'+port);
 results[arm]=await deps.runGate(withSpecId(input));
 writeFileSync(new URL(`regression-${arm}.json`,root),JSON.stringify(results[arm],null,2)+'\n');
 console.log(arm,results[arm].verdict,JSON.stringify(results[arm].regressionScan.findings));
}
const delta=await decideRegression({baseline:results.baseline,fix:results.candidate});
writeFileSync(new URL('regression-delta.json',root),JSON.stringify(delta,null,2)+'\n');console.log(delta);
