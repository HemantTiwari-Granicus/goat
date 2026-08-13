\
import json, re, os

# See build.py's header comment: these used to be hard-coded into one dead
# session's scratchpad. All three inputs are the other two scripts' real,
# repo-relative output — run build.py then score.py first.
BASE = os.path.dirname(os.path.abspath(__file__))
DATA_RAW = os.path.join(BASE, '..', 'data', 'raw')
DATA_DERIVED = os.path.join(BASE, '..', 'data', 'derived')


def load_or_refuse(path, produced_by):
    if not os.path.exists(path):
        raise SystemExit(f'error: {path} does not exist.\nRun {produced_by} first.')
    with open(path, encoding='utf-8') as f:
        return json.load(f)


R = load_or_refuse(os.path.join(DATA_DERIVED, 'rule-classification.json'), 'build.py')
M = load_or_refuse(os.path.join(DATA_RAW, 'rules-merged.json'), '(ships with the repo)')
CM = load_or_refuse(os.path.join(DATA_DERIVED, 'codemod-backlog.json'), 'score.py')
byid = {m['ruleId']: m for m in M}
os.makedirs(DATA_DERIVED, exist_ok=True)


def out(name):
    return os.path.join(DATA_DERIVED, name)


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
open(out('codemod_table.md'),'w').write('\n'.join(lines))
print('CODEMOD table rows:', len(CM))

# ---------- LLM TABLE ----------
llm = [(rid,v) for rid,v in R.items() if v['fix']=='LLM']
llm.sort(key=lambda x: byid[x[0]]['ruleName'].lower())
lines = []
lines.append('| ruleId | Rule | WCAG SC | Scope | Judgment required | Deterministic verifier |')
lines.append('|---|---|---|---|---|---|')
for rid, v in llm:
    lines.append(f"| `{rid}` | {cell(byid[rid]['ruleName'])} | {sc_display(rid)} | {v['scope']} | {cell(v['detail'])} | {cell(v['verifier'] or '')} |")
open(out('llm_table.md'),'w').write('\n'.join(lines))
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
open(out('human_list.md'),'w').write('\n'.join(lines))
print('HUMAN list rows:', len(human))

# ---------- DETECT_ONLY ----------
detect = [(rid,v) for rid,v in R.items() if v['fix']=='DETECT_ONLY']
lines = []
for rid, v in detect:
    lines.append(f"- `{rid}` **{byid[rid]['ruleName']}** (SC {sc_display(rid)}) — {cell(v['detail'])}")
open(out('detect_list.md'),'w').write('\n'.join(lines))
print('DETECT_ONLY rows:', len(detect))

print()
print(open(out('codemod_table.md')).read())
