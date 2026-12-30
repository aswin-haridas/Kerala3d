from pathlib import Path
import csv,collections,json
groups=collections.defaultdict(list)
for f in sorted(Path('logs').glob('*.csv'))[-2:]:
    for r in csv.DictReader(f.open()): groups[r['phase']].append(r)
for phase,rows in groups.items():
    print(phase,len(rows),'samples',[(k,round(max(float(r[k]) for r in rows),2)) for k in ('watts','gpu_c','used_gib','model_gib','ctx')], 'boots',len(set(r['boot'] for r in rows)))
for name,file in (('tiles','map/src/shopfronts.json'),('areas','map/public/kerala/styles.json')):
    if Path(file).exists(): print('Finished',name,len(json.load(open(file))))
agents=Path('agents')
if (agents/'history.json').exists():
    for item in json.load(open(agents/'history.json'))[-8:]: print(item['at'],item['role'],item['result'],item['task'][:80],item['url'] or '')
if (agents/'bugs.json').exists():
    for bug in json.load(open(agents/'bugs.json')):
        if bug['status']!='gone': print('Bug',bug['status'],'seen',bug['seen'],bug['place'],bug['detail'][:140])
print('Paused' if Path('paused').exists() else 'Unpaused')
