"""Use only the Company process owned by the Herdr Catalog checkout."""
import os
from pathlib import Path
import sys

DATA = Path(__file__).resolve().parent
sys.path.insert(0, str(DATA))
from scenes import control

if __name__ == '__main__':
    if len(sys.argv) != 2 or sys.argv[1] not in ('start', 'stop', 'status'):
        raise SystemExit('Expected start, stop or status')
    try:
        os.chdir(DATA.parents[1] / 'projects/scene')
        print(control(sys.argv[1], company=True))
    except OSError:
        raise SystemExit('Cannot reach Company. Check Node and pnpm in Herdr Catalog.')
