import json
import os
import subprocess
import sys
from pathlib import Path

REPO = 'aswin-haridas/Kerala3d'
STYLES = {'src/world/shopfronts.json': 'Detail streetscape in', 'public/kerala/styles.json': 'Detail Kerala area'}
FIXES = 'public/kerala/fixes.json'
CREDENTIALS = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
AUTHOR = ['-c', 'user.name=Spark', '-c', 'user.email=spark@localhost']
root = Path(__file__).resolve().parent
source = Path(os.environ.get('KERALA_MAP', root / 'map'))
clone = Path(os.environ.get('KERALA_PUBLISH', root / 'publish'))


def run(*args, cwd=clone, timeout=600):
    done = subprocess.run(args, cwd=cwd, text=True, capture_output=True, timeout=timeout)
    if done.returncode:
        raise RuntimeError(f"{' '.join(args[:4])}: {(done.stdout + done.stderr)[-1500:]}")
    return done.stdout.strip()


def signed_in():
    return subprocess.run(['gh', 'auth', 'status', '--hostname', 'github.com'], capture_output=True).returncode == 0


def prepare_clone():
    if not (clone / '.git').exists():
        url = f'https://github.com/{REPO}.git'
        run('git', *CREDENTIALS, 'clone', '--filter=blob:none', '--no-checkout', url, str(clone), cwd=root)
    modules = clone / 'node_modules'
    if not modules.exists():
        modules.symlink_to(source / 'node_modules')
    run('git', *CREDENTIALS, 'fetch', '--prune', 'origin')


def new_tiles(published, finished):
    return [key for key in finished if key not in published]


def finished_file(name):
    done = subprocess.run(['git', 'show', f'HEAD:{name}'], cwd=source, text=True, capture_output=True)
    return done.stdout if done.returncode == 0 else None


def copy_designs(name, title):
    path = clone / name
    finished = finished_file(name)
    if finished is None or not path.exists():
        return []
    finished = json.loads(finished)
    published = json.loads(path.read_text())
    added = new_tiles(published, finished)
    for key in added:
        published[key] = finished[key]
    if added:
        path.write_text(json.dumps(published, indent=2) + '\n')
    return [f'{title} {key}' for key in added]


def copy_fixes():
    path = clone / FIXES
    finished = finished_file(FIXES)
    if finished is None or not path.exists() or path.read_text() == finished:
        return []
    source_map = json.loads((clone / 'src/world/kerala.json').read_text())['sourceSHA256']
    if json.loads(finished)['source'] != source_map:
        return []
    path.write_text(finished)
    return ['Fix buildings that block roads']


def commit_message(updates):
    if len(updates) == 1:
        return updates[0]
    return f'Publish {len(updates)} map updates\n\n' + '\n'.join(updates)


def main():
    if (root / 'publish-paused').exists():
        return print('Publishing is paused')
    if not signed_in():
        return print('Waiting for a GitHub sign-in: run gh auth login')
    prepare_clone()
    run('git', *CREDENTIALS, 'checkout', '--force', '--detach', 'origin/main')
    updates = copy_fixes()
    for name, title in STYLES.items():
        updates += copy_designs(name, title)
    if not updates:
        return print('Nothing new to publish')
    run('git', *AUTHOR, 'commit', '-qam', commit_message(updates))
    changed = set(run('git', 'diff', '--name-only', 'origin/main', 'HEAD').splitlines())
    if not changed or not changed <= {*STYLES, FIXES}:
        raise RuntimeError('Unexpected paths in map update')
    run('node', '--test')
    run('node_modules/.bin/vite', 'build', '--base=./')
    if (root / 'publish-paused').exists() or (root / 'paused').exists():
        return print('Publishing is paused')
    revision = run('git', 'rev-parse', 'HEAD')
    run('git', *CREDENTIALS, 'push', 'origin', f'{revision}:refs/heads/main')
    print(f'Published {len(updates)} verified map updates to main at {revision}')


def demo():
    assert new_tiles({'a': 1}, {'a': 9, 'c': 3}) == ['c']
    assert new_tiles({'a': 1, 'c': 3}, {'a': 9}) == []
    assert commit_message(['x']) == 'x'
    assert commit_message(['x', 'y']) == 'Publish 2 map updates\n\nx\ny'


if __name__ == '__main__':
    demo() if sys.argv[1:] == ['--demo'] else main()
