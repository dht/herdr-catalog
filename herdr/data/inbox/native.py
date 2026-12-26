import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from node_path import find_node


def main():
    script = Path(__file__).resolve().with_name("cli.mjs")
    try:
        node = find_node()
    except FileNotFoundError:
        raise SystemExit("Node not found for Clay Inbox")
    # Replace this process. Never retry a possibly successful decision.
    os.execv(node, [node, str(script), *sys.argv[1:]])


if __name__ == "__main__":
    main()
