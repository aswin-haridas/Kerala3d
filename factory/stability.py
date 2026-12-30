"""Summarize telemetry from the 16K rollout across reboots."""
import csv
import collections
from pathlib import Path

root = Path(__file__).resolve().parent
start = (root / 'stability-start').read_text().strip()
phases = collections.defaultdict(list)
boots = {}
for file in sorted((root / 'logs').glob('????-??-??.csv')):
    if file.stem < start[:10]:
        continue
    with file.open(errors='replace') as f:
        for row in csv.DictReader(line.replace('\0', '') for line in f):
            if row['time'] < start or not row.get('boot'):
                continue
            try:
                values = [float(row[k]) for k in ('watts','gpu_c','used_gib','ctx')]
            except (ValueError,TypeError):
                continue
            phases[row['phase']].append(values)
            boots[row['boot']] = row['time']
print('Since',start,'boot IDs',len(boots),'last sample per boot',list(boots.values()))
for phase, rows in phases.items():
    print(phase,len(rows),'samples, peak W / GPU °C / used GiB / context', *map(max,zip(*rows)))
