from pathlib import Path
import json
p=Path(__file__).resolve().parent
checks=[]
def check(label, ok):
    checks.append({'check':label,'pass':bool(ok)})
    assert ok,label

def read(name):return json.loads((p/name).read_text())
def steps(name):return {v['step']:v for v in read(name)['observations']}
b=steps('browser-baseline-final.json');c=steps('browser-candidate-final.json')
for step in ['pointer-open','keyboard-reopen','nested-open']:
    check(step+' baseline fails heading',not b[step]['headingFocused'])
    check(step+' candidate focuses heading',c[step]['headingFocused'])
for step in ['outer-close','final-close']:
    check(step+' restores exact invoker',c[step]['triggerFocused'])
check('typing retains field focus',c['edit-does-not-steal-focus']['activeId']=='foo-input')
check('nested close restores child invoker',c['nested-close']['activeLabel']=='Open new form')
check('tab progresses inside dialog',c['tab-after-open']['inside'] and c['tab-after-open']['activeLabel']=='Cancel')
b=steps('matrix-baseline-final.json');c=steps('matrix-candidate-final.json')
for step in ['pointer-open','keyboard-open']:
    check('matrix '+step+' baseline fails heading',not b[step]['headingFocused'])
    check('matrix '+step+' candidate focuses heading',c[step]['headingFocused'])
for step in ['cancel-returns-to-add','final-close']:
    check('matrix '+step+' restores Add',c[step]['activeLabel']=='Add' and c[step]['count']==0)
controls=read('controls-final.json')
check('control build did not change',controls['buildSha256']==controls['buildSha256After'])
for o in controls['observations']:
    mode=o['mode']
    expected='heading' if mode=='heading' else 'input' if mode=='deliberate-autofocus' else None if mode in ['empty','async'] else 'button'
    check('control '+mode,o['inside'] and o['control']==expected and (o['paper'] if expected is None else not o['paper']))
    check('control '+mode+' semantics',o['role']=='dialog' and o['modal']=='true')
for arm,expected in [('baseline','FAIL'),('candidate','PASS')]:
    for name in ['primary','open']:
        d=read(arm+'-'+name+'-scan.json')
        check(arm+' '+name+' immutable source/build',d['before']==d['after'] and d['before']['status']=='')
        check(arm+' '+name+' gate verdict',d['result']['verdict']==(expected if name=='primary' else 'PASS'))
    check(arm+' WebKit exact heading',read('webkit-result.json')[arm]['verdict']==expected)
for name,r in read('regression-comparison.json').items():
    check(name+' compared scans',r['measured'] and not r['regressed'] and not r['newFindings'])
    check(name+' retained uncertainty',bool(r['newIncomplete']))
(p/'evidence-validation.json').write_text(json.dumps({'checks':checks,'passed':len(checks),'readiness':'PARTIAL: regression uncertainty, formal acceptance and native reader remain unresolved'},indent=2)+'\n')
print(len(checks),'evidence checks passed')
