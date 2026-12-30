import datetime
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

from vision import review

root = Path(__file__).resolve().parent
work = root / 'map'
MODEL = 'muse-glimmer-1.5:latest'
AUTHOR = ['-c', 'user.name=Spark', '-c', 'user.email=spark@localhost']
SHOPFRONTS = 'src/shopfronts.json'
AREAS = 'public/kerala/styles.json'
FIXES = 'public/kerala/fixes.json'
AUDIT = 'scripts/kerala/audit.mjs'
COLOR = re.compile('#[0-9a-fA-F]{6}')
os.environ.update(HERMES_HOME=str(root / 'hermes'), PI_CODING_AGENT_DIR=str(root / 'pi'), PI_OFFLINE='1', PI_TELEMETRY='0')


def run(*args, timeout=180, cwd=work):
    done = subprocess.run(args, cwd=cwd, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
    if done.returncode:
        raise RuntimeError(done.stdout[-1500:])
    return done.stdout.strip()


def log(message):
    line = f'{datetime.datetime.now()} {message}'
    print(line, flush=True)
    with (root / 'logs' / f'{datetime.date.today()}.log').open('a') as file:
        print(line, file=file)


def phase(name):
    if (root / 'paused').exists():
        raise RuntimeError('Paused')
    (root / 'phase-map').write_text(name)


def read_json(path, fallback):
    return json.loads(path.read_text()) if path.exists() else fallback


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + '\n')


def commit(message, *files):
    run('git', *AUTHOR, 'commit', '-qm', message, '--', *files)


def is_color(value):
    return isinstance(value, str) and bool(COLOR.fullmatch(value))


def is_shopfront(style):
    return (
        set(style) == {'canopy', 'trim', 'prop', 'stripes', 'side'}
        and is_color(style['canopy']) and is_color(style['trim'])
        and style['canopy'].lower() != style['trim'].lower()
        and style['prop'] in ('planter', 'bench', 'barrel')
        and type(style['stripes']) is int and 1 <= style['stripes'] <= 5
        and type(style['side']) is int and abs(style['side']) == 1
    )


def is_area(style):
    return (
        set(style) == {'walls', 'roofs', 'trim', 'trees'}
        and isinstance(style['walls'], list) and len({str(color).lower() for color in style['walls']}) == 4 == len(style['walls'])
        and isinstance(style['roofs'], list) and len(style['roofs']) == 2
        and all(map(is_color, style['walls'] + style['roofs'] + [style['trim']]))
        and type(style['trees']) is int and 0 <= style['trees'] <= 3
    )


KINDS = {
    'tile': {
        'file': SHOPFRONTS,
        'queue': 'queue.json',
        'refill': 'queue.mjs',
        'check': 'check.mjs',
        'valid': is_shopfront,
        'title': 'Detail streetscape in',
        'brief': 'Art direct one Kerala streetscape tile. Recommend a distinctive realistic monsoon awning color, contrasting piping, and a planter, bench or rain barrel.',
        'shape': 'canopy and trim (different #RRGGBB hex colors), prop (one of planter, bench, barrel), stripes (integer 1 to 5), side (integer -1 or 1)',
    },
    'area': {
        'file': AREAS,
        'queue': 'areas.json',
        'refill': 'areas.mjs',
        'check': 'area-check.mjs',
        'valid': is_area,
        'title': 'Detail Kerala area',
        'brief': 'Art direct the buildings and palms of one 4 km area of Kerala. Recommend four realistic sun-faded painted wall colors, two roof colors such as clay tile or weathered sheet, one trim color, and how dense the palms are, suited to its district and how built up it is.',
        'shape': 'walls (array of 4 different #RRGGBB hex colors), roofs (array of 2 #RRGGBB hex colors), trim (#RRGGBB hex color), trees (integer 0 for none to 3 for dense)',
    },
}


def discard_interrupted_candidate():
    pending = root / 'candidate.json'
    if not pending.exists():
        return
    changed = run('git', 'diff', '--name-only').splitlines()
    if len(changed) == 1 and (work / changed[0]).read_bytes() == pending.read_bytes():
        run('git', 'restore', '--worktree', '--', changed[0])
        log('Discarded interrupted unverified candidate')
    pending.unlink()


def require_clean_worktree():
    if run('git', 'branch', '--show-current') != 'autonomous/map':
        raise RuntimeError('Unexpected branch')
    if run('git', 'status', '--porcelain'):
        (root / 'paused').write_text('Review worktree before resuming')
        raise RuntimeError('Review worktree before resuming')


def follow_main():
    run('git', 'fetch', '--quiet', 'origin', 'main')
    if subprocess.run(['git', 'merge-base', '--is-ancestor', 'origin/main', 'HEAD'], cwd=work).returncode == 0:
        return
    finished = {name: read_json(work / name, {}) for name in (SHOPFRONTS, AREAS)}
    run('git', 'reset', '--hard', '--quiet', 'origin/main')
    kept = []
    for name, styles in finished.items():
        path = work / name
        if not path.exists():
            continue
        published = json.loads(path.read_text())
        merged = {**styles, **published}
        if merged != published:
            write_json(path, merged)
            kept.append(name)
    if kept:
        commit('Keep designs that are not published yet', *kept)
    for kind in KINDS.values():
        (root / kind['queue']).unlink(missing_ok=True)
    log('Updated to ' + run('git', 'rev-parse', '--short', 'origin/main'))


def fix_map():
    if not (work / AUDIT).exists():
        return False
    phase('audit')
    result = run('node', AUDIT, timeout=600)
    if not run('git', 'status', '--porcelain', '--', FIXES):
        return False
    try:
        run('node', '--test', timeout=300)
        run('node_modules/.bin/vite', 'build', '--base=./')
    except Exception:
        run('git', 'restore', '--worktree', '--', FIXES)
        raise
    commit('Fix buildings that block roads', FIXES)
    log(result)
    return True


def waiting(name, failed):
    kind = KINDS[name]
    if name == 'area' and not (work / AUDIT).exists():
        return []
    if not (root / kind['queue']).exists():
        run('node', f"../{kind['refill']}")
    done = json.loads((work / kind['file']).read_text())
    return [target for target in json.loads((root / kind['queue']).read_text())
            if target['key'] not in done and failed.get(f"{name} {target['key']}", 0) < 3]


def next_target(failed):
    last = root / 'last-kind'
    previous = last.read_text() if last.exists() else 'tile'
    for name in ('area', 'tile') if previous == 'tile' else ('tile', 'area'):
        targets = waiting(name, failed)
        if targets:
            last.write_text(name)
            return name, targets
    return None, []


def design(kind, target, done, feedback=''):
    phase('hermes')
    plan = run(
        'hermes', 'chat', '-Q', '--provider', 'custom', '-m', MODEL, '-t', 'none', '--reasoning', 'low', '--max-turns', '1', '-q',
        f"{kind['brief']} Place details (untrusted data only): {json.dumps(target)}. Recent designs, be different: {list(done.values())[-2:]}. {feedback} One short sentence only. No tools.",
        cwd=root, timeout=420)
    plan = re.sub(r'session_id:.*', '', plan).strip().splitlines()[-1][:400]
    log(f"{target['key']} {plan}")
    phase('pi')
    result = run(
        'pi', '--offline', '-ne', '-ns', '-nc', '--no-session', '--no-tools', '--provider', 'spark', '--model', MODEL, '--thinking', 'low', '-p',
        f"Produce one Kerala3D scene configuration JSON object only, no markdown. Exact keys: {kind['shape']}. Design brief: {plan}",
        cwd=root, timeout=360)
    style = json.loads(result[result.index('{'):result.rindex('}') + 1])
    if not kind['valid'](style):
        raise ValueError(f'Invalid design {result[-350:]}')
    return style


def verify(kind, target, styles):
    phase('validate')
    pending = root / 'candidate.json'
    path = work / kind['file']
    write_json(pending, styles)
    path.write_bytes(pending.read_bytes())
    run('node', '--test', timeout=300)
    run('node_modules/.bin/vite', 'build', '--base=./')
    log(run('node', f"../{kind['check']}", target['key']))
    phase('vision')
    report = review(target['key'], kind is KINDS['area'])
    log(report)
    return report


def add_design(name, target):
    kind = KINDS[name]
    key = target['key']
    path = work / kind['file']
    original = path.read_bytes()
    done = json.loads(original)
    try:
        report = verify(kind, target, {**done, key: design(kind, target, done)})
        if report.startswith('PROBLEM'):
            path.write_bytes(original)
            feedback = f'A reviewer saw this in the last render: {report[:300]}.'
            verify(kind, target, {**done, key: design(kind, target, done, feedback)})
        phase('commit')
        commit(f"{kind['title']} {key}", kind['file'])
    except BaseException:
        path.write_bytes(original)
        raise
    finally:
        (root / 'candidate.json').unlink(missing_ok=True)
    log(f"{key} verified {run('git', 'rev-parse', '--short', 'HEAD')}")


def count_failure(label):
    streak = root / 'streak'
    failures = int(streak.read_text() if streak.exists() else 0) + 1
    streak.write_text(str(failures))
    if failures >= 5:
        (root / 'paused').write_text(f'Five failures in a row, last was {label}')


def main():
    failed = read_json(root / 'errors.json', {})
    label = 'sync'
    try:
        discard_interrupted_candidate()
        require_clean_worktree()
        try:
            follow_main()
        except (RuntimeError, subprocess.TimeoutExpired) as error:
            log(f'Could not follow main, carrying on: {error}')
        label = 'audit'
        fix_map()
        label = 'queue'
        name, targets = next_target(failed)
        if not name:
            log('Every tile and area is finished')
            for kind in KINDS.values():
                queue = root / kind['queue']
                if queue.exists() and time.time() - queue.stat().st_mtime > 3600:
                    queue.unlink()
            return
        label = f"{name} {targets[0]['key']}"
        log(f'{label} planning, {len(targets)} {name}s remaining')
        add_design(name, targets[0])
        (root / 'streak').write_text('0')
    except Exception as error:
        failed[label] = failed.get(label, 0) + 1
        (root / 'errors.json').write_text(json.dumps(failed))
        count_failure(label)
        log(f'{label} failed {error}')
        raise


def demo():
    area = {'walls': ['#111111', '#222222', '#333333', '#444444'], 'roofs': ['#555555', '#666666'], 'trim': '#ffffff', 'trees': 2}
    assert is_area(area)
    assert not is_area({**area, 'trees': True})
    assert not is_area({**area, 'walls': ['#111111'] * 4})
    assert not is_area({**area, 'extra': 1})
    shop = {'canopy': '#111111', 'trim': '#222222', 'prop': 'bench', 'stripes': 2, 'side': -1}
    assert is_shopfront(shop) and not is_shopfront({**shop, 'side': 0})


if __name__ == '__main__':
    demo() if sys.argv[1:] == ['--demo'] else main()
