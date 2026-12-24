"""Copy a reviewed set of committed Scratchpad files into this checkout."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
RELOCATE = {
    'herdr/layouts/clay.json': 'layouts/clay/layout.json',
    'herdr/shortcuts.json': 'layouts/clay/shortcuts.json',
    'herdr/mods/': 'shared/mods/',
    'herdr/themes/': 'shared/themes/',
    'herdr/toggle/': 'shared/toggle/',
}
SECRET = re.compile(r'-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:sk-(?:proj-)?|ghp_|xox[baprs]-)[A-Za-z0-9_-]{18,}|/Users/[^/\s]+/|/home/[^/\s]+/')


def git(repo, *args):
    return subprocess.check_output(['git', '-C', str(repo), *args])


def destination(name):
    for old, new in RELOCATE.items():
        if name == old or old.endswith('/') and name.startswith(old):
            return new + name[len(old):]
    return name


def adapt(name, text):
    if SECRET.search(text.replace('/Users/example/', '/mock/')) or '\0' in text:
        raise ValueError('Review possible private content in ' + name)
    for old, new in RELOCATE.items():
        text = text.replace(old, new)
    text = text.replace(r'herdr\/mods\/', r'shared\/mods\/')
    if name == 'tests/native-board.test.mjs':
        text = text.replace("'../herdr/' + path", "(path.startsWith('mods/') ? '../shared/' : '../herdr/') + path")
    if name == 'herdr/data/README.md':
        text = text.replace('Git-backed **sample** workspace','local copy of the [example board](state.example.json)')
        text = text.replace('[discussion](../../planning/clay-discussion.md)', '[catalog guide](../../README.md)')
        text = text.replace('[Brain](../../brain/README.md)', 'Your own private notes')
        text = text.replace('git diff -- herdr/data/state.json', 'diff -u herdr/data/state.example.json herdr/data/state.json')
        text = text.replace('Review and commit the diff separately.', 'Review the local diff and keep this file private.')
    if name == 'projects/scene/README.md':
        text = text.replace('From the Scratchpad root', 'From the catalog root')
        text = text.replace('pnpm install --frozen-lockfile', 'pnpm install --frozen-lockfile\npnpm prepare:clay')
        text = text.replace('review the Git diff', 'compare the local board with state.example.json')
        text = text.replace(' The original Balance sculpture is preserved in commit `4a02580`.', '')
    if name == 'herdr/NOTICE.md':
        text = text.replace('layouts/clay.json', 'layouts/clay/layout.json')
    return text


def plan(source, root, names):
    if source == root or not (source / '.git').exists():
        raise ValueError('Choose a separate Scratchpad Git checkout')
    commit = git(source, 'rev-parse', '--verify', 'HEAD').decode().strip()
    tracked = {}
    for entry in git(source, 'ls-tree', '-rz', commit).decode().split('\0'):
        if entry:
            info, name = entry.split('\t', 1)
            tracked[name] = info.split()
    changes = []
    seen = set()
    for name in names:
        parts = name.split('/')
        if (not re.fullmatch(r'[a-zA-Z0-9._/-]+', name)
                or any(p in ('', '..', '.', '.git', 'records', 'private', 'node_modules', 'dist')
                       or p.startswith('.env') or '.local.' in p for p in parts)
                or name == 'herdr/data/state.json' or name.endswith(('.local', '.pem', '.key', '.log'))):
            raise ValueError('Excluded source path: ' + name)
        mode, kind, oid = tracked.get(name, ('', '', ''))
        if kind != 'blob' or mode not in ('100644', '100755'):
            raise ValueError('Expected a committed regular file: ' + name)
        target = root / destination(name)
        if target in seen or target.resolve() != target or target.is_symlink():
            raise ValueError('Duplicate or redirected destination: ' + str(target))
        seen.add(target)
        text = adapt(name, git(source, 'cat-file', 'blob', oid).decode())
        if target.exists():
            if not target.is_file():
                raise ValueError('Expected a regular file: ' + str(target))
            if target.read_bytes() == text.encode() and (target.stat().st_mode & 0o111 != 0) == (mode == '100755'):
                continue
        path = str(target.relative_to(root))
        status = git(root, 'status', '--porcelain', '--ignored', '--', path)
        if status or (target.exists() and not git(root, 'ls-files', '--', path)):
            raise ValueError('Preserve local changes before syncing ' + path)
        changes.append((target, text, int(mode[-3:], 8)))
    return changes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--from', dest='source', type=Path, default=ROOT.parent / 'scratchpad')
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--write', action='store_true', help='apply the previewed copies')
    group.add_argument('--check', action='store_true', help='exit 1 for drift')
    args = parser.parse_args()
    changes = plan(args.source.resolve(), ROOT, json.loads((ROOT / 'sources.json').read_text()))
    for target, text, mode in changes:
        print('Copy' if args.write else 'Would copy', target.relative_to(ROOT))
        if args.write:
            target.parent.mkdir(exist_ok=True, parents=True)
            with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as f:
                f.write(text.encode())
            tmp = Path(f.name)
            tmp.chmod(mode)
            tmp.replace(target)
    print(len(changes), 'changed files')
    return int(args.check and bool(changes))


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        raise SystemExit(str(exc))
