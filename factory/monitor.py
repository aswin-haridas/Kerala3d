import datetime
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HOLD, CONTINUE = 80, 70
STOP, RESUME = 87, 60
REST_MINUTES = 10
MIN_FREE_GIB = 12
HEAT = 'Heat guard'
MODEL = 'kerala-model'
JOBS = ['kerala-agents', 'kerala-parallel', 'kerala-factory', 'kerala-test']
TIMERS = ['kerala-agents.timer', 'kerala-parallel.timer', 'kerala-factory.timer']
PHASES = [('primary/', 'phase'), ('map/', 'phase-map'), ('parallel/', 'phase-parallel')]
paused = Path('paused')


def systemctl(*args):
    subprocess.run(['systemctl', '--user', *args], timeout=180)


def choose(celsius, free, working, held, rested):
    if working and free < MIN_FREE_GIB:
        return 'stop for memory'
    if working and celsius >= STOP:
        return 'stop for heat'
    if rested and celsius <= RESUME:
        return 'resume'
    if not held and celsius >= HOLD:
        return 'hold'
    if held and celsius <= CONTINUE:
        return 'continue'
    return None


def has_rested():
    return paused.exists() and paused.read_text().startswith(HEAT) and time.time() - paused.stat().st_mtime >= REST_MINUTES * 60


def stop_work(reason):
    if not paused.exists() or paused.read_text().startswith(HEAT):
        paused.write_text(f'{reason} {datetime.datetime.now().isoformat()}')
    systemctl('stop', *JOBS, MODEL)
    for _, file in PHASES:
        Path(file).write_text('idle')


def resume_work():
    systemctl('start', MODEL)
    paused.unlink()
    systemctl('try-restart', *TIMERS)


def act(action, held):
    if not action:
        return held
    print(action, flush=True)
    if action == 'hold':
        systemctl('kill', '--signal=SIGSTOP', MODEL)
        return True
    if action == 'continue':
        systemctl('kill', '--signal=SIGCONT', MODEL)
    elif action == 'resume':
        resume_work()
    else:
        stop_work(HEAT if action == 'stop for heat' else 'Memory guard')
    return False


def read_gpu():
    query = ['nvidia-smi', '--query-gpu=power.draw,temperature.gpu', '--format=csv,noheader,nounits']
    return subprocess.check_output(query, text=True, timeout=6).strip().split(', ')


def read_memory():
    lines = Path('/proc/meminfo').read_text().splitlines()
    sizes = {line.split(':')[0]: int(line.split()[1]) / 1048576 for line in lines}
    return sizes['MemTotal'] - sizes['MemAvailable'], sizes['MemAvailable']


def current_phase():
    steps = [(label, Path(file).read_text().strip()) for label, file in PHASES if Path(file).exists()]
    return '+'.join(label + step for label, step in steps if step and step != 'idle') or 'idle'


def loaded_model():
    try:
        return json.load(urllib.request.urlopen('http://127.0.0.1:11439/api/ps', timeout=1))['models'][0]
    except Exception:
        return {}


def record(phase, power, celsius, used, free):
    now = datetime.datetime.now()
    model = loaded_model()
    boot = Path('/proc/sys/kernel/random/boot_id').read_text().strip()
    path = Path(f'logs/{now.date()}.csv')
    if not path.exists():
        path.write_text('time,phase,watts,gpu_c,used_gib,available_gib,model,ctx,model_gib,boot\n')
    with path.open('a') as file:
        print(now.isoformat(), phase, power, celsius, round(used, 2), round(free, 2), model.get('name', ''),
              model.get('context_length', 0), round(model.get('size', 0) / 1073741824, 2), boot, sep=',', file=file)


def main():
    systemctl('kill', '--signal=SIGCONT', MODEL)
    held = False
    while True:
        try:
            power, celsius = read_gpu()
            used, free = read_memory()
            phase = current_phase()
            held = act(choose(float(celsius), free, phase != 'idle', held, has_rested()), held)
            record(phase + ('+cooling' if held else ''), power, celsius, used, free)
        except Exception as error:
            print(error, flush=True)
        time.sleep(2)


def demo():
    global paused, systemctl
    import os
    import tempfile
    assert choose(79, 30, True, False, False) is None
    assert choose(80, 30, True, False, False) == 'hold'
    assert choose(75, 30, True, True, False) is None
    assert choose(70, 30, True, True, False) == 'continue'
    assert choose(87, 30, True, True, False) == 'stop for heat'
    assert choose(90, 11, True, False, False) == 'stop for memory'
    assert choose(50, 11, False, False, False) is None
    assert choose(61, 30, False, False, True) is None
    assert choose(60, 30, False, False, True) == 'resume'
    calls = []
    systemctl = lambda *args: calls.append(args)
    with tempfile.TemporaryDirectory() as folder:
        os.chdir(folder)
        assert act('hold', False) is True and act(None, True) is True and act('continue', True) is False
        act('stop for heat', True)
        assert not has_rested()
        old = time.time() - REST_MINUTES * 60 - 1
        os.utime(paused, (old, old))
        assert has_rested()
        act('resume', False)
        assert not paused.exists() and calls[-1][0] == 'try-restart'
        paused.write_text('Five failures in a row')
        os.utime(paused, (old, old))
        assert not has_rested()
        act('stop for heat', False)
        assert paused.read_text() == 'Five failures in a row'
        os.chdir('/')


if __name__ == '__main__':
    demo() if sys.argv[1:] == ['--demo'] else main()
