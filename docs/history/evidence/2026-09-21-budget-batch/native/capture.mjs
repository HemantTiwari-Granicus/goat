import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {launchCapture,assessNativeVoiceOverReceipt} from '/Users/shrinivas.shah/goat/eval/mosaic/native-voiceover.mjs';
const root='/Users/shrinivas.shah/goat/docs/history/evidence/2026-09-21-budget-batch';
const key=process.argv[2], port=process.argv[3];
const config=JSON.parse(readFileSync(`${root}/${key}/config.json`));
const repo=`/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/${key}-budget`;
const hash=data=>createHash('sha256').update(data).digest('hex');
const component=key==='MOS-1911'?'SideNav/SideNav':key==='MOS-1904'?'Checkbox/CheckboxIcon':'Drawers/Drawers';
const url=`http://localhost:${port}/iframe.html?id=${config.story}&viewMode=story${config.args?'&args='+encodeURIComponent(config.args):''}`;
const request={sessionId:'budget-batch-2026-09-21',captureId:key+'-candidate-native-v3',sequence:1,action:'move-right',cursorToken:key==='MOS-1911'?'Form sections':key==='MOS-1904'?'Example':'Add Form',identity:{url,fixture:config.story,candidateCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim(),buildFingerprint:hash(readFileSync(`${repo}/packages/mosaic/dist/esm/components/${component}.js`)),requirementHash:hash(readFileSync(`${root}/${key}/ticket.txt`)),inputSource:'Safari with native AppleScript VoiceOver action'}};
const out=`${root}/${key}/native`;
mkdirSync(out,{recursive:true});writeFileSync(out+'/request.json',JSON.stringify(request,null,2)+'\n');
try {
 execFileSync('osascript',['-e',`tell application "Safari"\n activate\n set URL of front document to ${JSON.stringify(url)}\n delay 3\nend tell`],{timeout:12000});
 const result=launchCapture(request,out);
 const assessment=assessNativeVoiceOverReceipt(result.receipt,request);
 writeFileSync(out+'/assessment.json',JSON.stringify(assessment,null,2)+'\n');
 console.log(key,assessment);
} catch(error) {const result={disposition:'unmeasured',error:String(error),claim:'No native reader verification achieved'};writeFileSync(out+'/launch-error.json',JSON.stringify(result,null,2)+'\n');console.log(key,result);}
