"""Locate Node for the macOS Herdr app, which may lack the shell's PATH."""

import os
from pathlib import Path
import shutil
import sys


def main():
    script = Path(__file__).resolve().with_name("cli.mjs")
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
            # Replace this process. Never retry a possibly successful decision.
            os.execv(candidate, [str(candidate), str(script), *sys.argv[1:]])
    raise SystemExit("Node not found for Clay Inbox")


if __name__ == "__main__":
    main()
