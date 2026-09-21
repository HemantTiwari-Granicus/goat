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


port=sys.argv[2]
observations=[]
def observe(step):
    observations.append({'step':step,**evaluate("() => { const p=document.querySelector('.MuiDrawer-paper.open');const a=document.activeElement;return {heading:p?.querySelector('h1,h2')?.textContent,headingFocused:!!p && a===p.querySelector('h1,h2'),activeTag:a?.tagName,activeLabel:a?.getAttribute('aria-label'),role:p?.getAttribute('role'),modal:p?.getAttribute('aria-modal'),count:document.querySelectorAll('.MuiDrawer-paper').length}; }")})
try:
    call('open','http://localhost:'+port+'/iframe.html?id=formfields-formfieldmatrix--playground&viewMode=story');pause(1600)
    click('Add');pause();observe('pointer-open')
    call('press','Tab');observe('keyboard-progression')
    click('Cancel');pause();observe('cancel-returns-to-add')
    call('press','Enter');pause();observe('keyboard-open')
    click('Cancel');pause();observe('final-close')
    out.write_text(json.dumps({'observations':observations},indent=2)+'\n')
finally:
    out.with_suffix('.raw.json').write_text(json.dumps(log,indent=2)+'\n')
