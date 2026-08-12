\
import json

# freq (1-5, 5=most common in real-world audits) and ease (1-5, 5=easiest to implement)
# for the 35 CODEMOD rules, based on general accessibility-audit domain knowledge.
FE = {
 'e086e5': (5,3), 'afw4f7': (5,3), 'b5c3f8': (4,4), 'ye5d6e': (5,4), 'cf77f2': (5,4),
 '09o5cg': (2,4), '3ea0c8': (4,3), '5f99a7': (3,5), '5c01ea': (4,4), '6a7281': (3,4),
 '674b10': (3,5), 'e6952f': (2,5), 'de46e4': (3,4), 'bf051a': (3,4), 'ucwvc8': (2,3),
 'off6ek': (2,3), '5b7ae0': (2,5), 'oj04fd': (4,5), '2ee8b8': (3,5), '46ca7f': (2,4),
 '6cfa84': (4,4), '307n5z': (3,4), 'a25f45': (2,5), 'd0f69e': (3,3), '24afc2': (2,5),
 '78fd32': (2,5), '9e45ec': (2,5), '59br37': (3,3), 'b4f0c3': (3,5), 'bc659a': (1,5),
 'bisz58': (1,5), '0ssw9k': (3,4), '4c31df': (2,3), 'aaa1bf': (1,3), '80f0bf': (2,3),
}

FREQ_LABEL = {5:'Very High', 4:'High', 3:'Medium', 2:'Low', 1:'Very Low'}
EASE_LABEL = {5:'Trivial', 4:'Easy', 3:'Moderate', 2:'Involved', 1:'Hard'}

R = json.load(open('/private/tmp/claude-502/-Users-Shared-sv-kubernetes/82710327-17e8-4242-9ad7-258db3e98b9b/scratchpad/wcag/classify/partial.json'))
M = json.load(open('/private/tmp/claude-502/-Users-Shared-sv-kubernetes/82710327-17e8-4242-9ad7-258db3e98b9b/scratchpad/wcag/rules_merged.json'))
byid = {m['ruleId']: m for m in M}

def sc_display(rid):
    m = byid[rid]
    if m['wcagSC']:
        # convert 'wcag20:1.4.6' -> '1.4.6'
        out = []
        for s in m['wcagSC']:
            out.append(s.split(':')[1])
        return ', '.join(sorted(set(out)))
    elif m['scFromPage']:
        return ', '.join(sorted(set(s['sc'] for s in m['scFromPage'])))
    else:
        return 'n/a (not required for conformance)'

codemod_rows = []
for rid, freqease in FE.items():
    freq, ease = freqease
    score = freq*ease
    d = R[rid]
    m = byid[rid]
    codemod_rows.append(dict(
        ruleId=rid, ruleName=m['ruleName'], sc=sc_display(rid), scope=d['scope'],
        transform=d['detail'], webaim=d['webaim'], freq=freq, ease=ease, score=score,
        freqLabel=FREQ_LABEL[freq], easeLabel=EASE_LABEL[ease], notes=d.get('notes')
    ))

codemod_rows.sort(key=lambda r: (-r['score'], -r['freq'], r['ruleId']))

for i,r in enumerate(codemod_rows,1):
    print(i, r['ruleId'], r['ruleName'], '| score', r['score'], '| freq', r['freqLabel'], '| ease', r['easeLabel'], '| webaim', r['webaim'])

json.dump(codemod_rows, open('/private/tmp/claude-502/-Users-Shared-sv-kubernetes/82710327-17e8-4242-9ad7-258db3e98b9b/scratchpad/wcag/classify/codemod_ranked.json','w'), indent=2)
print()
print('total codemod rows:', len(codemod_rows))
assert len(codemod_rows) == 35, len(codemod_rows)
assert set(r['ruleId'] for r in codemod_rows) == set(k for k,v in R.items() if v['fix']=='CODEMOD')
print('OK - matches CODEMOD set exactly')
