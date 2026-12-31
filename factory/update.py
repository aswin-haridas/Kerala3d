import io
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

import publish

root = publish.root
game = root.parent / 'Kerala3d'
units = Path.home() / '.config/systemd/user'
SKIPPED = ('results/', 'benchmark/', 'architecture.')
CHECKS = ['publish.py', 'worker.py', 'agents/runner.py', 'update.py', 'dashboard.py', 'attractions.py', 'monitor_heat.py']


def destination(name):
    if name.startswith(SKIPPED):
        return None
    if name.endswith(('.service', '.timer')):
        return units / name
    if name == 'hermes/SKILL.md':
        return Path.home() / '.hermes/skills/devops/kerala-factory/SKILL.md'
    if name in ('agents/play.mjs', 'agents/view.mjs'):
        return root / 'agents/kit' / Path(name).name
    return root / name


def export_main(folder):
    archive = subprocess.run(['git', *publish.CREDENTIALS, 'archive', 'origin/main:factory'], cwd=publish.clone, capture_output=True, check=True)
    with tarfile.open(fileobj=io.BytesIO(archive.stdout)) as files:
        files.extractall(folder, filter='data')


def check(folder):
    for script in CHECKS:
        publish.run(sys.executable, '-B', script, '--demo', cwd=folder, timeout=60)


def install(folder):
    changed = []
    for path in sorted(folder.rglob('*')):
        name = path.relative_to(folder).as_posix()
        target = destination(name) if path.is_file() else None
        if not target or (target.exists() and target.read_bytes() == path.read_bytes()):
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        fresh = target.with_name(target.name + '.new')
        fresh.write_bytes(path.read_bytes())
        fresh.chmod(path.stat().st_mode & 0o777)
        fresh.replace(target)
        changed.append(name)
    return changed


def reload_units(changed):
    if any(name.endswith(('.service', '.timer')) for name in changed):
        publish.run('systemctl', '--user', 'daemon-reload', cwd=root)
    restart = [name for name in changed if name.endswith('.timer')]
    for name, script in (('monitor', 'monitor_heat.py'), ('dashboard', 'dashboard.py')):
        if script in changed or f'kerala-{name}.service' in changed:
            restart.append(f'kerala-{name}.service')
    if restart:
        publish.run('systemctl', '--user', 'try-restart', *restart, cwd=root)


def pull_game():
    if (game / '.git').exists():
        publish.run('git', *publish.CREDENTIALS, 'pull', '--quiet', '--ff-only', cwd=game)


def main():
    publish.prepare_clone()
    with tempfile.TemporaryDirectory() as name:
        folder = Path(name)
        export_main(folder)
        check(folder)
        changed = install(folder)
    reload_units(changed)
    if changed:
        print('Updated from main: ' + ', '.join(changed))
    pull_game()


def demo():
    assert destination('worker.py') == root / 'worker.py'
    assert destination('agents/play.mjs') == root / 'agents/kit/play.mjs'
    assert destination('kerala-agents.timer') == units / 'kerala-agents.timer'
    assert destination('benchmark/compare.py') is None
    assert destination('hermes/SKILL.md').parent.name == 'kerala-factory'


if __name__ == '__main__':
    demo() if sys.argv[1:] == ['--demo'] else main()
