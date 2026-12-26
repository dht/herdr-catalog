"""Read local Codex child lifecycle metadata for live Herdr terminals."""

from collections import deque
from contextlib import closing
from hashlib import blake2s
import json
import os
import stat
import tempfile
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


def _registry(home):
    registry = home / ".local/share/herdr-webkit-lab/state/herdr-core/webkit-lab/terminals.json"
    return registry


def _binding(home, terminal):
    foreground = terminal.get("foreground") or {}
    if foreground.get("name") != "codex":
        return None
    # A fresh Codex shell often has no resume record. Bind only this exact
    # live terminal generation and foreground process in its own Herdr profile.
    generation = [terminal.get("created_ms"), terminal.get("program_started_ms"), foreground.get("pid")]
    if not all(type(v) is int and v > 0 for v in generation):
        return None
    key = json.dumps([str(_registry(home)),terminal["address"],*generation])
    return home / ".local/state/clay-agents" / (blake2s(key.encode()).hexdigest()+".root")


def _workspace_binding(home, original):
    # In the installed profile company.py points into this same catalog.
    here = Path(__file__).resolve()
    catalog = here.parents[3]
    if here.parents[2].name == "app":
        helper = here.parents[2] / "clay-data/company.py"
        if not helper.is_symlink():
            return original
        catalog = helper.resolve().parents[2]
    area = catalog / "private"
    if not area.is_dir() or area.resolve() != area or area.stat().st_uid != os.getuid():
        return original
    return area / "webkit-agents" / original.name


def bind_current(home=None):
    home = Path(home or Path.home()).resolve()
    registry = _registry(home)
    session = os.environ.get("HC_SESSION", "default")
    thread = os.environ.get("CODEX_THREAD_ID", "")
    address = os.environ.get("HC_TERMINAL_ID", "")
    if session != registry.parent.name or not UUID.fullmatch(thread) or not re.fullmatch("t[0-9]+", address):
        raise ValueError()
    rows = json.loads(registry.read_bytes())["terminals"].values()
    terminal, = [t for t in rows if t.get("address") == address and t.get("state") == "live"]
    path = _binding(home, terminal)
    if not path:
        raise ValueError()
    uri = (home / ".codex/state_5.sqlite").as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=0.1)) as db:
        row = db.execute("SELECT rollout_path FROM threads WHERE id=? AND NOT EXISTS (SELECT 1 FROM thread_spawn_edges WHERE child_thread_id=?)", (thread,thread)).fetchone()
        if not row or not _rollout(home,row[0],thread):
            raise ValueError()
    path = _workspace_binding(home, path)
    path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    info = path.parent.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError()
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
        f.write(thread.encode())
    os.replace(f.name,path)


def _roots(home, generations=None):
    data = json.loads(_registry(home).read_bytes())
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
        path = _binding(home, terminal)
        if matches or not path:
            paths = ()
        else:
            paths = {path, _workspace_binding(home, path)}
        for path in paths:
            try:
                folder = path.parent.lstat()
                if not stat.S_ISDIR(folder.st_mode) or folder.st_uid != os.getuid() or folder.st_mode & 0o077:
                    continue
                info = path.lstat()
                if (stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and
                        not info.st_mode & 0o077 and info.st_size == 36):
                    thread = path.read_text()
                    if UUID.fullmatch(thread):
                        matches.add(thread)
            except OSError:
                pass
        # A stale or ambiguous association should never reveal another session.
        if len(matches) == 1:
            roots[address] = matches.pop()
            if generations is not None:
                generations[address] = terminal.get("created_ms")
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


def _read(home, roots_only, inspect=None, roots=None):
    home = Path(home or Path.home()).resolve()
    if roots is None:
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


def sidebar(home=None, fast=False):
    """Keep verified parent generations and children in one coherent snapshot.

    Never treat a registry or SQLite failure as a successful empty result.
    Public reports and root command history are optional and can be slower.
    """
    home = Path(home or Path.home()).resolve()
    generations = {}
    roots = _roots(home, generations)
    rows = _read(home, False, roots=roots)
    if not fast and roots:
        from activity import commands
        from report import reports
        for row in rows:
            updates = reports(row, home)
            if updates:
                row.update(assignment=updates[-1]["title"], stage=updates[-1]["stage"])
        for owner, path in _read(home, True, roots=roots).items():
            try:
                rows.extend(commands(owner, path))
            except OSError:
                continue
    return {"owners": generations, "rows": rows}


if __name__ == "__main__":
    import sys
    if sys.argv[1:] in (["--sidebar"], ["--sidebar-fast"]):
        try:
            print(json.dumps(sidebar(fast=sys.argv[1] == "--sidebar-fast"), separators=(",", ":")))
        except (OSError, sqlite3.Error, ValueError, TypeError, KeyError, AttributeError, ImportError):
            sys.exit("Subagent activity is temporarily unavailable.")
    elif sys.argv[1:] == ["--bind"]:
        try:
            bind_current()
        except (OSError, sqlite3.Error, ValueError, KeyError, TypeError):
            sys.exit("No unique live local Codex parent to bind.")
        print("Linked the current local Herdr terminal.")
    else:
        print(json.dumps(children()))
