"""Locate Node for the macOS Herdr app, which may lack the shell's PATH."""

import os
from pathlib import Path
import shutil


def find_node():
    home = Path.home()
    candidates = [
        shutil.which("node"),
        home / ".local/share/fnm/aliases/default/bin/node",
        home / "Library/Application Support/fnm/aliases/default/bin/node",
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
    ]
    for candidate in candidates:
        if candidate and os.path.isabs(candidate) and os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return str(candidate)
    raise FileNotFoundError("Node not found for Clay")
