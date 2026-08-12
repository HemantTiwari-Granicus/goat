\
import json, re

R = json.load(open('/private/tmp/claude-502/-Users-Shared-sv-kubernetes/82710327-17e8-4242-9ad7-258db3e98b9b/scratchpad/wcag/classify/partial.json'))
M = json.load(open('/private/tmp/claude-502/-Users-Shared-sv-kubernetes/82710327-17e8-4242-9ad7-258db3e98b9b/scratchpad/wcag/rules_merged.json'))
CM = json.load(open('/private/tmp/claude-502/-Users-Shared-sv-kubernetes/82710327-17e8-4242-9ad7-258db3e98b9b/scratchpad/wcag/classify/codemod_ranked.json'))
byid = {m['ruleId']: m for m in M}

def cell(s):
    if s is None:
        return ''
    return s.replace('|', '/').replace('\n', ' ').strip()

def sc_display(rid):
    m = byid[rid]
    if m['wcagSC']:
        out = [s.split(':')[1] for s in m['wcagSC']]
        return ', '.join(sorted(set(out)))
    elif m['scFromPage']:
        return ', '.join(sorted(set(s['sc'] for s in m['scFromPage'])))
    else:
        return '—'

# ---------- CODEMOD TABLE ----------
lines = []
lines.append('| # | ruleId | Rule | WCAG SC | Scope | Transform (input -> output) | WebAIM Top-6 |')
lines.append('|---|---|---|---|---|---|---|')
for i, r in enumerate(CM, 1):
    webaim = 'YES' if r['webaim'] else ''
    lines.append(f"| {i} | `{r['ruleId']}` | {cell(r['ruleName'])} | {r['sc']} | {r['scope']} | {cell(r['transform'])} | {webaim} |")
open('codemod_table.md','w').write('\n'.join(lines))
print('CODEMOD table rows:', len(CM))

# ---------- LLM TABLE ----------
llm = [(rid,v) for rid,v in R.items() if v['fix']=='LLM']
llm.sort(key=lambda x: byid[x[0]]['ruleName'].lower())
lines = []
lines.append('| ruleId | Rule | WCAG SC | Scope | Judgment required | Deterministic verifier |')
lines.append('|---|---|---|---|---|---|')
for rid, v in llm:
    lines.append(f"| `{rid}` | {cell(byid[rid]['ruleName'])} | {sc_display(rid)} | {v['scope']} | {cell(v['detail'])} | {cell(v['verifier'] or '')} |")
open('llm_table.md','w').write('\n'.join(lines))
print('LLM table rows:', len(llm))

# ---------- HUMAN LIST ----------
human = [(rid,v) for rid,v in R.items() if v['fix']=='HUMAN']
human.sort(key=lambda x: byid[x[0]]['ruleName'].lower())
lines = []
for rid, v in human:
    tag = ''
    if v['deprecated']: tag += ' [DEPRECATED]'
    if v['composite']: tag += ' [composite]'
    lines.append(f"- `{rid}` **{byid[rid]['ruleName']}**{tag} (SC {sc_display(rid)}) — {cell(v['detail'])}")
open('human_list.md','w').write('\n'.join(lines))
print('HUMAN list rows:', len(human))

# ---------- DETECT_ONLY ----------
detect = [(rid,v) for rid,v in R.items() if v['fix']=='DETECT_ONLY']
lines = []
for rid, v in detect:
    lines.append(f"- `{rid}` **{byid[rid]['ruleName']}** (SC {sc_display(rid)}) — {cell(v['detail'])}")
open('detect_list.md','w').write('\n'.join(lines))
print('DETECT_ONLY rows:', len(detect))

print()
print(open('codemod_table.md').read())
