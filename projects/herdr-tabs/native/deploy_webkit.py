"""Install only the signed local WebKit client, with a recoverable previous bundle."""
import argparse
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import webkit_profile as profile

NAME = 'Herdr WebKit.app'
BUNDLE = HERE / 'dist' / NAME
APP_ID = 'local.herdr.webkit'


def verify(bundle):
    if bundle.resolve() != bundle or not bundle.is_dir():
        raise ValueError('Missing or redirected WebKit package. Run ./build-webkit.sh first.')
    contents = bundle / 'Contents'
    info = plistlib.loads((contents / 'Info.plist').read_bytes())
    if info.get('CFBundleIdentifier') != APP_ID or info.get('CFBundleExecutable') != 'Herdr WebKit':
        raise ValueError('A different application occupies the destination. Stopping.')
    launcher = (contents / 'Resources/run-webkit').read_text()
    if 'HC_SESSION=webkit-lab' not in launcher or 'HERDR_APP_ID=local.herdr.webkit' not in launcher:
        raise ValueError('Expected the isolated WebKit launcher.')
    subprocess.run(['/usr/bin/codesign', '--verify', '--strict', '--deep', str(bundle)], check=True)
    for f in ['MacOS/Herdr WebKit','MacOS/herdr-app','Resources/run-webkit']:
        if not os.access(contents / f, os.X_OK):
            raise ValueError('Incomplete WebKit app')
    return profile.digest((contents / 'MacOS/herdr-app').read_bytes())


def deploy(home, check=False):
    app_dir = home / 'Applications'
    dest = app_dir / NAME
    root = home / '.local/share/herdr-webkit-lab'
    if app_dir.resolve() != app_dir or dest.is_symlink() or root.resolve() != root:
        raise ValueError('Refusing redirected installation paths.')
    current = verify(dest) if dest.exists() else None
    build = verify(BUNDLE)
    same = current == build and all(
        (dest / 'Contents' / f).read_bytes() == (BUNDLE / 'Contents' / f).read_bytes()
        for f in ['Info.plist','MacOS/Herdr WebKit','Resources/run-webkit','Resources/Clay.icns',
                  'Resources/godot.py','Resources/unity.py'])
    print('Custom app:', 'matches the package' if same else 'update pending')
    matched = profile.update(root)
    if check:
        return same and matched
    if same:
        return profile.update(root, apply=True)
    app_dir.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.webkit-stage-', dir=app_dir) as temp:
        staged = Path(temp) / NAME
        shutil.copytree(BUNDLE, staged, symlinks=True)
        if verify(staged) != build:
            raise ValueError('Staged app differs from signed package.')
        if current != (verify(dest) if dest.exists() else None) or dest.is_symlink():
            raise RuntimeError('Application changed during staging.')
        previous = None
        if current:
            backup = Path(tempfile.mkdtemp(prefix='.previous-webkit-', dir=app_dir))
            previous = backup / 'Herdr WebKit.backup'
            dest.rename(previous)
            print('Previous custom app:', previous)
        try:
            staged.rename(dest)
            if verify(dest) != build:
                raise RuntimeError('Verification failed after copying the app.')
            profile.update(root, apply=True)
        except BaseException:
            if dest.exists() and not staged.exists():
                dest.rename(staged)
            if previous and not dest.exists():
                previous.rename(dest)
            raise
    print('Installed', dest)
    print('Reopen Herdr WebKit from Applications when ready. No sessions were stopped.')
    return True


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Compare only, without writing')
    try:
        raise SystemExit(0 if deploy(Path.home(), parser.parse_args().check) else 1)
    except (OSError, RuntimeError, ValueError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error))
