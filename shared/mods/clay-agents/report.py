"""Publish explicit, fixed-vocabulary progress for a unique live local child."""
import json
import os
from pathlib import Path
import re
import stat
import sys
import time

from children import children

# Reviewed public labels only. No shell commands, chat, arbitrary text or paths.
def topics():
    path = Path(__file__).with_name("topics.json")
    data = json.loads(path.read_text(encoding="utf8"))
    if not isinstance(data, dict):
        raise ValueError()
    return {key: item for key, item in data.items() if re.fullmatch(r"[a-z][-a-z0-9]{0,31}", key)
            and isinstance(item, list) and len(item) == 2 and all(isinstance(v, str) for v in item)
            and re.fullmatch(r"[A-Za-z0-9 +,.-]{1,80}", item[0])
            and (not item[1] or re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,48}\.(?:py|js|ts|mjs|tsx|md|css)", item[1]))}


STAGES = {"started": "Started", "building": "In progress", "checking": "Verifying",
          "done": "Completed", "blocked": "Blocked"}


def folder(home):
    return Path(home or Path.home()) / ".local/state/clay-agents"


def private(path):
    info = path.lstat()
    return stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and not info.st_mode & 0o077


def publish(name, stage, topic, tests=None, home=None):
    if stage not in STAGES or topic not in topics() or (tests is not None and
            (type(tests) is not int or not 0 <= tests <= 1000000)):
        raise ValueError()
    matches = [row for row in children(home) if row["name"] == name and name != "agent"]
    if len(matches) != 1:
        raise ValueError()
    root = folder(home)
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not private(root):
        raise ValueError()
    row, = matches
    path = root / (row["id"] + ".jsonl")
    fd = os.open(path, os.O_APPEND | os.O_CREAT | os.O_WRONLY | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    with os.fdopen(fd, "a") as stream:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or
                info.st_nlink != 1 or info.st_mode & 0o077 or info.st_size > 1024 * 1024):
            raise ValueError()
        entry = dict(at=int(time.time() * 1000), stage=stage, topic=topic, tests=tests)
        stream.write(json.dumps(entry) + "\n")


def reports(row, home=None):
    result = []
    try:
        catalog = topics()
        root = folder(home)
        if not private(root):
            return result
        fd = os.open(root / (row["id"] + ".jsonl"), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                    or info.st_nlink != 1 or info.st_mode & 0o077):
                return result
            stream.seek(max(0, info.st_size - 8192))
            for line in stream.read(8192).splitlines()[-12:]:
                try:
                    entry = json.loads(line)
                    at, tests = entry["at"], entry.get("tests")
                    if type(at) is not int or not row["created_ms"] <= at <= time.time() * 1000:
                        continue
                    title, file = catalog[entry["topic"]]
                    result.append(dict(at=at, title=title, file=file, stage=STAGES[entry["stage"]],
                        tests=tests if type(tests) is int and 0 <= tests <= 1000000 else None))
                except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
                    continue
    except (OSError, ValueError, RecursionError):
        pass
    return result


if __name__ == "__main__":
    try:
        args = sys.argv[1:]
        if len(args) == 5 and args[3] == "--tests":
            publish(*args[:3], tests=int(args[4]))
        elif len(args) == 3:
            publish(*args)
        else:
            raise ValueError()
        print("Public work update saved locally.")
    except (ValueError, OSError):
        sys.exit("No update saved. Check the unique live name, allowed progress labels and local file permissions.")
