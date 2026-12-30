import csv
import datetime
import json
import re
import subprocess
import sys
import time
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

root = Path(__file__).resolve().parent
PORT = 8765
HISTORY_HOURS = 6
BUCKET_MINUTES = 5
WORKERS = [
    ('Game dev', 'Tester, fixer, buildings, profiler', 'kerala-agents', 'phase', 'agents'),
    ('Sound and roads', 'Sound, vehicles, roads', 'kerala-parallel', 'phase-parallel', 'agents-parallel'),
    ('Map', 'Streetscapes and areas', 'kerala-factory', 'phase-map', None),
]
SERVICES = [('Publisher', 'kerala-publish.timer'), ('Model server', 'kerala-model.service'), ('Monitor', 'kerala-monitor.service')]
STARTED = re.compile(r'^(\S+ \S+) (\S+) starts: (.*)$')


def run(*args):
    done = subprocess.run(args, text=True, capture_output=True, timeout=10)
    return done.stdout.strip()


def read_json(name, fallback):
    try:
        return json.loads((root / name).read_text())
    except (OSError, ValueError):
        return fallback


def read_text(name):
    path = root / name
    return path.read_text(errors='replace').strip() if path.exists() else ''


def unit_state(unit):
    return run('systemctl', '--user', 'is-active', unit)


def current_tasks():
    logs = sorted((root / 'logs').glob('agents-*.log'))[-2:]
    lines = [line for log in logs for line in log.read_text(errors='replace').splitlines()]
    return {found[2]: {'since': found[1], 'task': found[3]} for found in map(STARTED.match, lines) if found}


def worker_status(tasks, worker):
    name, about, unit, phase, folder = worker
    timer = unit_state(f'{unit}.timer')
    working = unit_state(f'{unit}.service') == 'activating'
    step = read_text(phase)
    role = read_json(f'{folder}/turn.json', '') if folder else ''
    if working and step != 'idle':
        state = 'working'
    else:
        state = 'waiting' if timer == 'active' else 'stopped'
    return {'name': name, 'about': about, 'state': state, 'step': step, 'role': role,
            **(tasks.get(role, {}) if state == 'working' else {})}


def readings():
    since = datetime.datetime.now() - datetime.timedelta(hours=HISTORY_HOURS)
    for path in sorted((root / 'logs').glob('????-??-??.csv'))[-2:]:
        with path.open(errors='replace') as file:
            for row in csv.DictReader(line.replace('\0', '') for line in file):
                try:
                    moment = datetime.datetime.fromisoformat(row['time'])
                    if moment >= since:
                        yield moment, float(row['watts']), float(row['gpu_c']), float(row['used_gib'])
                except (KeyError, TypeError, ValueError):
                    continue


def bucketed(samples, now):
    width = BUCKET_MINUTES * 60
    count = HISTORY_HOURS * 3600 // width
    first = int(now.timestamp()) // width - count + 1
    groups = {}
    for moment, watts, celsius, _ in samples:
        groups.setdefault(int(moment.timestamp()) // width - first, []).append((watts, celsius))
    points = []
    for index in range(count):
        group = groups.get(index)
        clock = datetime.datetime.fromtimestamp((first + index) * width).strftime('%H:%M')
        points.append({'time': clock,
                       'watts': round(sum(item[0] for item in group) / len(group), 1) if group else None,
                       'celsius': max(item[1] for item in group) if group else None})
    return points


@lru_cache(maxsize=1)
def history(minute):
    return bucketed(readings(), datetime.datetime.now())


def latest_reading():
    logs = sorted((root / 'logs').glob('????-??-??.csv'))
    if not logs:
        return None
    with logs[-1].open('rb') as file:
        file.seek(max(0, logs[-1].stat().st_size - 2000))
        fields = file.read().decode(errors='replace').replace('\0', '').strip().splitlines()[-1].split(',')
    try:
        age = (datetime.datetime.now() - datetime.datetime.fromisoformat(fields[0])).total_seconds()
        return {'watts': float(fields[2]), 'celsius': float(fields[3]), 'memory': float(fields[4]), 'age': round(age)}
    except (IndexError, ValueError):
        return None


def commits():
    lines = run('git', '-C', str(root / 'publish'), 'log', 'origin/main', '-8', '--date=format:%H:%M', '--format=%ad%x09%an%x09%s').splitlines()
    return [dict(zip(('time', 'author', 'title'), line.split('\t', 2))) for line in lines]


def status():
    tasks = current_tasks()
    return {
        'workers': [worker_status(tasks, worker) for worker in WORKERS],
        'services': [{'name': name, 'on': unit_state(unit) == 'active'} for name, unit in SERVICES],
        'paused': read_text('paused') if (root / 'paused').exists() else None,
        'reading': latest_reading(),
        'history': history(int(time.time() // 60)),
        'streetscapes': len(read_json('map/src/world/shopfronts.json', {})),
        'areas': len(read_json('map/public/kerala/styles.json', {})),
        'bugs': [bug for bug in read_json('agents/bugs.json', []) if bug['status'] != 'gone'],
        'commits': commits(),
    }


def status_text(data):
    reading = data['reading']
    lines = ['Paused: ' + (data['paused'] if data['paused'] is not None else 'no')]
    for worker in data['workers']:
        detail = f" | {worker['role']} {worker['step']} | {worker.get('task', '')}" if worker['state'] == 'working' else ''
        lines.append(f"{worker['name']}: {worker['state']}{detail}")
    lines += [f"{service['name']}: {'on' if service['on'] else 'OFF'}" for service in data['services']]
    lines.append(f"GPU: {reading['celsius']:.0f} °C, {reading['watts']:.0f} W. Memory used: {reading['memory']:.0f} GB. Read {reading['age']} s ago" if reading else 'GPU: no reading')
    lines.append(f"Finished: {data['streetscapes']} streetscapes, {data['areas']} areas")
    lines += [f"Bug: {bug['place']}: {bug['detail']}" for bug in data['bugs']]
    lines += [f"Commit: {commit['time']} {commit['author']}: {commit['title']}" for commit in data['commits']]
    return '\n'.join(lines)


@lru_cache(maxsize=1)
def status_body(moment):
    return json.dumps(status()).encode()


class Handler(BaseHTTPRequestHandler):
    timeout = 10

    def do_GET(self):
        if self.path == '/status':
            self.reply('application/json', status_body(int(time.time() // 3)))
        elif self.path == '/':
            self.reply('text/html; charset=utf-8', (root / 'dashboard.html').read_bytes())
        else:
            self.send_error(404)

    def reply(self, kind, body):
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def demo():
    now = datetime.datetime(2026, 12, 30, 12, 2)
    points = bucketed([(now, 10, 50, 1), (now, 20, 60, 1)], now)
    assert len(points) == HISTORY_HOURS * 60 // BUCKET_MINUTES
    assert points[-1] == {'time': '12:00', 'watts': 15.0, 'celsius': 60} and points[0]['watts'] is None
    empty = {'paused': None, 'workers': [{'name': 'Map', 'state': 'stopped'}], 'services': [], 'reading': None, 'streetscapes': 1, 'areas': 2, 'bugs': [], 'commits': []}
    assert status_text(empty).splitlines()[:3] == ['Paused: no', 'Map: stopped', 'GPU: no reading']
    assert STARTED.match('2026-12-30 17:40:44 profiler starts: Reduce triangles')[2] == 'profiler'


def main(option=None):
    if option == '--demo':
        demo()
    elif option == '--status':
        print(status_text(status()))
    else:
        ThreadingHTTPServer(('0.0.0.0', PORT), Handler).serve_forever()


if __name__ == '__main__':
    main(*sys.argv[1:2])
