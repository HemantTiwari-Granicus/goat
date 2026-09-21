import json
from pathlib import Path
root=Path(__file__).resolve().parent
read=lambda p:json.loads((root/p).read_text())
nav=read('MOS-1911/browser-candidate.json')['observations']
assert nav[0]['navs'][0]['name']=='Form sections'
assert nav[2]['navs']==[]
box=read('MOS-1904/browser-candidate.json')['observations']
assert [x['checkboxes'][0]['checked'] for x in box[:4]]==[False,True,False,True]
assert all(x['checkboxes'][0]['iconHidden']=='true' and not x['checkboxes'][0]['hidden'] for x in box)
assert box[4]['checkboxes'][0]['indeterminate']=='true'
assert box[5]['checkboxes'][0]['disabled']
drawers=read('MOS-1905/browser-candidate.json')['observations']
assert [x['drawers']for x in drawers]==[1,2,1,0,1,0,1,0]
assert drawers[2]['activeText']=='Open new form'
assert drawers[3]['activeText']=='Add Form'
assert drawers[7]['activeText']=='Add'
nav_before=read('MOS-1911/native/tour-baseline.json')['samples']
nav_after=read('MOS-1911/native/tour-candidate.json')['samples']
assert any(s['phrase']=='navigation' and s['cursor']=='navigation' for s in nav_before)
assert any(s['phrase']=='Form sections navigation' and s['cursor']=='Form sections navigation' for s in nav_after)
for arm in ['baseline','candidate']:
 samples=read(f'MOS-1904/native/tour-{arm}.json')['samples']
 assert any(s['phrase']=='ticked Example tickbox' for s in samples)
 assert any(s['phrase']=='unticked Example tickbox' for s in samples)
assert read('MOS-1905/native-tour-baseline-escape.json')['samples'][-1]['cursor']=='New Form web dialogue'
assert read('MOS-1905/native-tour-candidate-escape.json')['samples'][-1]['cursor']=='Add Form button'
print('Browser and sampled native observations match the stated checks; no whole-ticket readiness inferred.')
