"""Report local Codex child activity without exposing command text or session IDs."""
import json
import re
from datetime import datetime

# Deltas can update only in_use. A full event replaces the command session set.
WORLD = re.compile(rb'^\s*\{\s*"timestamp"\s*:\s*"[^"]+"\s*,\s*(?:"ordinal"\s*:\s*\d+\s*,\s*)?"type"\s*:\s*"world_state"')
MAX_BYTES = 32 * 1024 * 1024


def commands(owner, path):
    running = {}
    with path.open("rb") as stream:
        end = stream.seek(0, 2)
        stream.seek(max(0, end - MAX_BYTES))
        for line in stream:
            if not WORLD.match(line[:160]) or len(line) > 2 * 1024 * 1024:
                continue
            try:
                event = json.loads(line)
                payload = event["payload"]
                changes = payload["state"].get("command_sessions") or {}
                sessions = changes.get("sessions") or {}
                timestamp = datetime.fromisoformat(event["timestamp"].replace("Z", "+00:00"))
                if payload.get("full"):
                    running.clear()
                for key, delta in sessions.items():
                    if not key.isdigit():
                        continue
                    if delta is None or delta.get("status") == "Exited":
                        running.pop(key, None)
                    elif delta.get("status") == "Running":
                        running.setdefault(key, int(timestamp.timestamp() * 1000))
            except (ValueError, KeyError, TypeError, AttributeError, OverflowError, RecursionError):
                continue
    return [dict(owner=owner, id="job-" + key, parent=None, name="Command " + key,
                 created_ms=created, status="working", kind="task")
            for key, created in running.items()]


def activity(home=None):
    """Join live lifecycle rows with the latest reviewed display labels only."""
    from children import children, root_rollouts
    from report import reports
    rows = children(home)
    for row in rows:
        updates = reports(row, home)
        if updates:
            latest = updates[-1]
            row["assignment"] = latest["title"]
            row["stage"] = latest["stage"]
    for owner, path in root_rollouts(home).items():
        try:
            rows.extend(commands(owner, path))
        except OSError:
            continue
    return rows


if __name__ == "__main__":
    print(json.dumps(activity()))
