"""Read local Codex child lifecycle metadata for live Herdr terminals."""

from collections import deque
from contextlib import closing
from hashlib import blake2s
import json
from pathlib import Path
import re
import sqlite3


UUID = re.compile(r"[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}")
STATUS = {b"task_started": "working", b"task_complete": "done", b"turn_aborted": "idle"}
# Match only lifecycle headers, never strings inside a transcript or tool result.
EVENT = re.compile(
    rb'^\s*\{\s*(?:"timestamp"\s*:\s*"[^"]+"\s*,\s*)?(?:"ordinal"\s*:\s*\d+\s*,\s*)?'
    rb'"type"\s*:\s*"event_msg"\s*,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"(\w+)"'
)


def _roots(home):
    registry = home / ".local/state/herdr-core/default/terminals.json"
    data = json.loads(registry.read_bytes())
    roots = {}
    for terminal in data["terminals"].values():
        address = terminal.get("address", "")
        if terminal.get("state") != "live" or not re.fullmatch(r"t[0-9]+", address):
            continue
        matches = set()
        for word in (terminal.get("resume") or {}).get("words", {}).values():
            record = word.get("record") or {}
            argv = record.get("argv") or []
            if (record.get("gone_since") is None and len(argv) == 3
                    and Path(argv[0]).name == "codex" and argv[1] == "resume"
                    and UUID.fullmatch(argv[2])):
                matches.add(argv[2])
        # A stale or ambiguous association should never reveal another session.
        if len(matches) == 1:
            roots[address] = matches.pop()
    return roots


def _rollout(home, path, thread):
    if not path or not UUID.fullmatch(thread):
        return None
    candidate = Path(path).resolve()
    for folder in ("sessions", "archived_sessions"):
        if (candidate.is_relative_to(home / ".codex" / folder)
                and candidate.name.endswith(thread + ".jsonl") and candidate.is_file()):
            return candidate
    return None


def _status(path):
    if not path:
        return "unknown"
    try:
        with path.open("rb") as stream:
            end = stream.seek(0, 2)
            # Work backwards in bounded blocks. Ignore incomplete appends and
            # never decode tool output, conversation text or terminal titles.
            remainder = b""
            for _ in range(32):
                start = max(0, end - 65536)
                stream.seek(start)
                lines = (stream.read(end - start) + remainder).split(b"\n")
                remainder = lines.pop(0) if start else b""
                for line in reversed(lines):
                    match = EVENT.match(line[:256])
                    if match and match[1] in STATUS and line.rstrip().endswith(b"}"):
                        return STATUS[match[1]]
                if not start:
                    break
                end = start
    except OSError:
        pass
    return "unknown"


def _opaque(owner, thread):
    return blake2s(f"{owner}/{thread}".encode(), digest_size=12).hexdigest()


def _read(home, roots_only, inspect=None):
    home = Path(home or Path.home()).resolve()
    roots = _roots(home)
    results = {} if roots_only else []
    if not roots:
        return results
    uri = (home / ".codex/state_5.sqlite").as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=0.1)) as db:
        for owner, root in roots.items():
            if roots_only:
                row = db.execute("SELECT rollout_path FROM threads WHERE id = ?", (root,)).fetchone()
                path = _rollout(home, row[0], root) if row else None
                if path:
                    results[owner] = path
                continue
            queue = deque([root])
            seen = set(roots.values())
            while queue:
                parent = queue.popleft()
                for child, name, created, path in db.execute("""
                    SELECT t.id, t.agent_path, t.created_at_ms, t.rollout_path
                    FROM thread_spawn_edges e JOIN threads t ON t.id = e.child_thread_id
                    WHERE e.parent_thread_id = ? ORDER BY t.created_at_ms, t.id
                """, (parent,)):
                    if child in seen or not UUID.fullmatch(child):
                        continue
                    seen.add(child)
                    queue.append(child)
                    label = (name or "").rsplit("/", 1)[-1]
                    location = _rollout(home, path, child)
                    row = {
                        "owner": owner, "id": _opaque(owner, child),
                        "parent": None if parent == root else _opaque(owner, parent),
                        "name": label if re.fullmatch(r"[A-Za-z0-9_-]{1,64}", label) else "agent",
                        "created_ms": created or 0, "kind": "agent",
                        "status": _status(location) if inspect is None else "unknown",
                    }
                    if inspect is not None:
                        inspect(row, location)
                    results.append(row)
    return results


def root_rollouts(home=None):
    """Return live local Herdr addresses mapped to their Codex rollout Paths."""
    try:
        return _read(home, True)
    except (OSError, sqlite3.Error, ValueError, TypeError, KeyError, AttributeError):
        return {}


def children(home=None):
    """Degrade to an empty list if the local registry or database is unavailable."""
    try:
        return _read(home, False)
    except (OSError, sqlite3.Error, ValueError, TypeError, KeyError, AttributeError):
        return []


if __name__ == "__main__":
    print(json.dumps(children()))
