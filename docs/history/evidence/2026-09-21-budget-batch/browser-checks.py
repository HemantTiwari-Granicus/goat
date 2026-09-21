import json, os, re, subprocess, sys
from pathlib import Path
key, port, arm = sys.argv[1:]
root = Path(__file__).resolve().parent / key
base = 'http://localhost:' + port
env = dict(os.environ, CHROME_DEVTOOLS_AXI_SESSION='budget-batch')
log, observations = [], []
def call(*args):
    r = subprocess.run(['npx','-y','chrome-devtools-axi',*args], capture_output=True,text=True,env=env,timeout=45)
    log.append(dict(args=args,stdout=r.stdout,stderr=r.stderr,exit=r.returncode))
    if r.returncode: raise RuntimeError(r.stdout+r.stderr)
    return r.stdout
def evaluate(js):
    raw = call('eval',js)
    line = next(line[8:] for line in raw.splitlines() if line.startswith('result: '))
    value = json.loads(line)
    return json.loads(value) if isinstance(value,str) and value.startswith(('{','[')) else value
def pause():
    evaluate('async () => { await new Promise(r=>setTimeout(r,900)); return true; }')
def load(story,args=''):
    call('open',base+'/iframe.html?id='+story+'&viewMode=story'+('&args='+args if args else ''));pause()
def click(label):
    snapshot=call('snapshot')
    refs=re.findall(r'uid=(\S+) button "'+re.escape(label)+r'"',snapshot)
    if not refs:raise RuntimeError('No button '+label)
    call('click','@'+refs[-1]);pause()
def observe(step):
    value=evaluate('''() => ({url:location.href,
      navs:[...document.querySelectorAll('nav')].map(n=>({name:n.getAttribute('aria-label'),text:n.textContent})),
      checkboxes:[...document.querySelectorAll('input[type=checkbox]')].map(n=>({checked:n.checked,disabled:n.disabled,indeterminate:n.getAttribute('data-indeterminate'),hidden:n.closest('[aria-hidden="true"]')!==null,iconHidden:n.nextElementSibling?.getAttribute('aria-hidden')})),
      drawers:document.querySelectorAll('.MuiDrawer-paper').length,
      activeTag:document.activeElement?.tagName,activeText:document.activeElement?.textContent?.trim().slice(0,80),activeLabel:document.activeElement?.getAttribute('aria-label')})''')
    observations.append(dict(step=step,**value))
try:
    if key=='MOS-1911':
        load('components-form--playground','showSections:3');observe('three-sections')
        evaluate("() => {document.querySelector('nav button').focus();return true}");call('press','Enter');pause();observe('section-activation')
        load('components-form--playground','showSections:1');observe('single-section-no-nav')
        load('components-sidenav--playground');observe('standalone-omitted-label')
    elif key=='MOS-1904':
        load('components-checkbox--playground','controlled:false');observe('unchecked')
        snapshot=call('snapshot');ref=re.search(r'uid=(\S+) checkbox "Example"',snapshot).group(1)
        call('click','@'+ref);pause();observe('pointer-checked')
        call('press','Space');pause();observe('keyboard-unchecked')
        load('components-checkbox--playground','checked:true');observe('controlled-checked')
        load('components-checkbox--playground','indeterminate:true');observe('indeterminate')
        load('components-checkbox--playground','disabled:true');observe('disabled')
    else:
        load('components-drawers--playground');click('Add Form');observe('outer-open')
        click('Open new form');observe('nested-open')
        call('press','Escape');pause();observe('nested-escape')
        call('press','Escape');pause();observe('outer-escape')
        call('press','Enter');pause();observe('keyboard-reopen')
        call('press','Escape');pause();observe('reopen-escape')
        load('formfields-formfieldmatrix--playground');click('Add');observe('matrix-open')
        call('press','Escape');pause();observe('matrix-escape')
    (root/f'browser-{arm}.json').write_text(json.dumps(dict(observations=observations),indent=2)+'\n')
    print(json.dumps(dict(observations=observations)))
finally:
    (root/f'browser-{arm}.raw.json').write_text(json.dumps(log,indent=2)+'\n')
