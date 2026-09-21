import subprocess, json, re, sys
from pathlib import Path
root=Path(__file__).resolve().parent
out=root/sys.argv[1]
log=[]
def call(*args):
    r=subprocess.run(['chrome-devtools-axi',*args],capture_output=True,text=True,timeout=45)
    log.append({'args':args,'stdout':r.stdout,'stderr':r.stderr,'exit':r.returncode})
    if r.returncode: raise RuntimeError(r.stdout+r.stderr)
    return r.stdout

def evaluate(js):
    s=call('eval',js)
    line=next(x[8:] for x in s.splitlines() if x.startswith('result: '))
    value=json.loads(line)
    return json.loads(value) if isinstance(value,str) and value.startswith(('{','[')) else value

def pause(ms=600):
    evaluate(f'async () => {{ await new Promise(r=>setTimeout(r,{ms})); return true; }}')

def click(label):
    snap=call('snapshot')
    ids=re.findall(r'uid=(\S+) button "'+re.escape(label)+r'"',snap)
    if not ids: raise RuntimeError('No button '+label+' in '+snap)
    call('click','@'+ids[-1])


import hashlib
port = sys.argv[2] if len(sys.argv)>2 else '10051'
repo_name = 'MOS-1908-baseline-2026-09-21' if port == '10052' else 'MOS-1908-focus-on-open'
built=Path('/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees')/repo_name/'packages/mosaic/dist/esm/components/Drawers/Drawers.js'
start=hashlib.sha256(built.read_bytes()).hexdigest()
observations=[]
try:
    call('open','http://localhost:'+port+'/iframe.html?id=components-drawers--playground&viewMode=story')
    pause(1200)
    identity=evaluate((root/'mount-controls.js').read_text())
    for mode in ['heading','control','empty','hidden-heading','disabled-fieldset','disabled-tabindex','deliberate-autofocus','async']:
        evaluate('() => { window.__drawerControls.mode('+json.dumps(mode)+'); return true; }')
        pause(150)
        click('Open control drawer'); pause()
        active=evaluate("() => { const p=document.querySelector('.MuiDrawer-paper.open'); const a=document.activeElement; return {tag:a?.tagName,control:a?.getAttribute('data-control'),paper:a===p,inside:p?.contains(a),text:a?.textContent?.slice(0,80),role:p?.getAttribute('role'),modal:p?.getAttribute('aria-modal')}; }")
        observations.append({'mode':mode,**active})
        evaluate('() => { window.__drawerControls.close(); return true; }'); pause()
    out.write_text(json.dumps({'buildSha256':start,'buildSha256After':hashlib.sha256(built.read_bytes()).hexdigest(),'identity':identity,'observations':observations},indent=2)+'\n')
finally:
    out.with_suffix('.raw.json').write_text(json.dumps(log,indent=2)+'\n')
