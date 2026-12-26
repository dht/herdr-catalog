"""Control only this checkout's local Scenes server from the Clay sidebar."""

import os
from pathlib import Path
import socket
import subprocess
import sys
import time

DATA = Path(__file__).resolve().parent
sys.path.insert(0, str(DATA))
from node_path import find_node


def request(stop=False, company=False):
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(1)
        try:
            client.connect('node_modules/.clay-company/control.sock' if company else 'node_modules/.clay-scenes/control.sock')
        except (FileNotFoundError, ConnectionRefusedError):
            return None
        client.sendall(b'!' if stop else b'?')
        with client.makefile('rb') as stream:
            reply = stream.read(16)
        if reply not in (b'running', b'busy', b'stopping'):
            raise OSError('Invalid Scenes response')
        return reply.decode('ascii')


def port_state(company=False):
    try:
        with socket.create_connection(('127.0.0.1', 5186) if company else ('localhost', 5173), timeout=0.5):
            return 'occupied'
    except ConnectionRefusedError:
        return 'stopped'


def control(action, company=False):
    state = request(action == 'stop', company)
    if state is None:
        state = port_state(company)
    child = None
    if action == 'start' and state == 'stopped':
        # Detached Vite has no terminal. CI prevents shutdown on stdin EOF.
        args = [find_node(), 'node_modules/vite/bin/vite.js']
        if company:
            args.extend(['--host', '127.0.0.1', '--port', '5186', '--strictPort'])
        child = subprocess.Popen(args,
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, start_new_session=True,
                                 env={**os.environ, 'CI': 'true'})
    elif state != 'stopping':
        return state

    deadline = time.monotonic() + 7
    while time.monotonic() < deadline:
        if child is not None:
            ready = request(company=company)
            if ready:
                return ready
            if child.poll() is not None:
                break
        elif port_state(company) == 'stopped':
            return 'stopped'
        time.sleep(0.1)
    raise OSError('Scenes transition failed')


if __name__ == '__main__':
    if len(sys.argv) != 2 or sys.argv[1] not in ('start', 'stop', 'status'):
        raise SystemExit('Expected start, stop or status')
    try:
        os.chdir(DATA.parents[1] / 'projects/scene')
        print(control(sys.argv[1]))
    except OSError:
        raise SystemExit('Cannot control Scenes. Check Node and pnpm dev in Scratchpad.')
