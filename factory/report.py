from pathlib import Path
import csv,collections,json
groups=collections.defaultdict(list)
for f in sorted(Path('logs').glob('*.csv'))[-2:]:
    with f.open(errors='replace') as stream:
        for r in csv.DictReader(line.replace('\0','') for line in stream):
            if r.get('boot'): groups[r['phase']].append(r)
for phase,rows in groups.items():
    print(phase,len(rows),'samples',[(k,round(max(float(r[k]) for r in rows),2)) for k in ('watts','gpu_c','used_gib','model_gib','ctx')], 'boots',len(set(r['boot'] for r in rows)))
for name,file in (('tiles','map/src/world/shopfronts.json'),('areas','map/public/kerala/styles.json')):
    if Path(file).exists(): print('Finished',name,len(json.load(open(file))))
agents=Path('agents')
history=[]
for workspace,phase in [(agents,'phase'),(Path('agents-parallel'),'phase-parallel')]:
    if (workspace/'turn.json').exists() and Path(phase).exists():
        print(workspace, json.loads((workspace/'turn.json').read_text()), Path(phase).read_text().strip())
    if (workspace/'history.json').exists():
        history.extend(json.loads((workspace/'history.json').read_text()))
for item in sorted(history,key=lambda item:item['at'])[-8:]:
    print(item['at'],item['role'],item['result'],item['task'][:80],item['url'] or '')
if (agents/'bugs.json').exists():
    for bug in json.load(open(agents/'bugs.json')):
        if bug['status']!='gone': print('Bug',bug['status'],'seen',bug['seen'],bug['place'],bug['detail'][:140])
print('Paused' if Path('paused').exists() else 'Unpaused')
