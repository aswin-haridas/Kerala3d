import json
import os
import subprocess
import sys
import time
from pathlib import Path

REPO = 'aswin-haridas/Kerala3d'
BRANCH = 'spark/streetscapes'
STYLES = {'src/shopfronts.json': 'Detail streetscape in', 'public/kerala/styles.json': 'Detail Kerala area'}
FIXES = 'public/kerala/fixes.json'
MERGE_EVERY_SECONDS = 3600
CREDENTIALS = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
AUTHOR = ['-c', 'user.name=Spark', '-c', 'user.email=spark@localhost']
TITLE = 'Map details and fixes from Spark'
BODY = '''Designs and map fixes from the Spark worker, one tile, area or fix per commit:

- **Streetscape:** awnings, trim and fixtures for a 260 m tile around Kochi and Aluva.
- **Kerala area:** wall, roof and trim colours and palm density for a 4 km area anywhere in Kerala.
- **Fix:** buildings that block roads or repeat are removed, and walls right beside narrow roads stop blocking the car.

Before a design gets here, Spark checks its values, runs the tests and build, and renders one view to confirm it is not blank. The model's visual notes are advisory, so placement and colours may still need a human look.

This pull request holds only design and fix data, so Spark merges it once the build passes, at most once an hour.

New work is added to this pull request while it is open. After it is merged, the next update opens a new one.
'''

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


def open_pull_request():
    found = json.loads(run('gh', 'pr', 'list', '-R', REPO, '--head', BRANCH, '--state', 'open', '--json', 'url'))
    return found[0]['url'] if found else None


def check_out(has_pull_request):
    start = f'origin/{BRANCH}' if has_pull_request else 'origin/main'
    run('git', *CREDENTIALS, 'checkout', '--force', '-B', BRANCH, start)
    if has_pull_request:
        run('git', *CREDENTIALS, *AUTHOR, 'merge', '--no-edit', 'origin/main')


def is_ready_to_merge(pull_request):
    files = {file['path'] for file in pull_request['files']}
    builds = [check.get('conclusion') for check in pull_request['statusCheckRollup'] if check.get('name') == 'build']
    return bool(files) and files <= {*STYLES, FIXES} and not pull_request['isCrossRepository'] and builds == ['SUCCESS'] and pull_request['mergeable'] == 'MERGEABLE'


def merge_when_ready():
    stamp = root / 'last-merge'
    if (root / 'auto-merge-paused').exists() or (stamp.exists() and time.time() - stamp.stat().st_mtime < MERGE_EVERY_SECONDS):
        return
    found = json.loads(run('gh', 'pr', 'list', '-R', REPO, '--head', BRANCH, '--state', 'open', '--json', 'url,isCrossRepository,files,statusCheckRollup,mergeable,headRefOid', cwd=root))
    ready = [pull_request for pull_request in found if is_ready_to_merge(pull_request)]
    if ready:
        run('gh', 'pr', 'merge', ready[0]['url'], '--merge', '--match-head-commit', ready[0]['headRefOid'], cwd=root)
        stamp.touch()
        print(f"Merged {ready[0]['url']}")


def new_tiles(published, finished):
    return [key for key in finished if key not in published]


def finished_file(name):
    done = subprocess.run(['git', 'show', f'HEAD:{name}'], cwd=source, text=True, capture_output=True)
    return done.stdout if done.returncode == 0 else None


def commit_designs(name, title):
    path = clone / name
    finished = finished_file(name)
    if finished is None or not path.exists():
        return 0
    finished = json.loads(finished)
    published = json.loads(path.read_text())
    added = new_tiles(published, finished)
    for key in added:
        published[key] = finished[key]
        path.write_text(json.dumps(published, indent=2) + '\n')
        run('git', *AUTHOR, 'commit', '-qm', f'{title} {key}', '--', name)
    return len(added)


def commit_fixes():
    path = clone / FIXES
    finished = finished_file(FIXES)
    if finished is None or not path.exists() or path.read_text() == finished:
        return 0
    source_map = json.loads((clone / 'src/kerala.json').read_text())['sourceSHA256']
    if json.loads(finished)['source'] != source_map:
        return 0
    path.write_text(finished)
    run('git', *AUTHOR, 'commit', '-qm', 'Fix buildings that block roads', '--', FIXES)
    return 1


def main():
    if (root / 'publish-paused').exists():
        return print('Publishing is paused')
    if not signed_in():
        return print('Waiting for a GitHub sign-in: run gh auth login')
    merge_when_ready()
    prepare_clone()
    pull_request = open_pull_request()
    check_out(bool(pull_request))
    added = commit_fixes() + sum(commit_designs(name, title) for name, title in STYLES.items())
    if not added:
        return print('Nothing new to publish')
    run('node', '--test')
    run('git', *CREDENTIALS, 'push', '--force-with-lease', 'origin', BRANCH)
    if not pull_request:
        pull_request = run('gh', 'pr', 'create', '-R', REPO, '--base', 'main', '--head', BRANCH, '--title', TITLE, '--body', BODY)
    print(f'Published {added} updates to {pull_request}')


def demo():
    assert new_tiles({'a': 1}, {'a': 9, 'c': 3}) == ['c']
    data = {'isCrossRepository': False, 'files': [{'path': FIXES}], 'statusCheckRollup': [{'name': 'build', 'conclusion': 'SUCCESS'}], 'mergeable': 'MERGEABLE'}
    assert is_ready_to_merge(data)
    assert not is_ready_to_merge({**data, 'files': [{'path': FIXES}, {'path': 'src/main.js'}]})
    assert not is_ready_to_merge({**data, 'isCrossRepository': True})
    assert not is_ready_to_merge({**data, 'statusCheckRollup': []})
    assert new_tiles({'a': 1, 'c': 3}, {'a': 9}) == []


if __name__ == '__main__':
    demo() if sys.argv[1:] == ['--demo'] else main()
