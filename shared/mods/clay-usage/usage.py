"""Print one Codex quota snapshot. No session text, tokens or credentials leave this process."""

import heapq
import json
import re
import time
from datetime import datetime
from pathlib import Path

TAIL_BYTES = 256 * 1024
SESSION_LIMIT = 12
WEEK = 7 * 24 * 3600


def empty():
    return dict(used=None, reset=None, minutes=None, credits=None, unlimited=False, observed=None)


def recent_files(root, now):
    # A resumed thread may still live under its original creation date.
    for path in root.glob("????/??/??/*.jsonl"):
        try:
            modified = path.stat().st_mtime
            if modified >= now - WEEK and path.is_file() and not path.is_symlink():
                yield modified, path
        except OSError:
            continue


def tail_events(path):
    with path.open("rb") as stream:
        end = stream.seek(0, 2)
        stream.seek(max(0, end - TAIL_BYTES))
        lines = stream.read(TAIL_BYTES).splitlines()
    for line in reversed(lines):
        if b'"token_count"' in line and b'"rate_limits"' in line:
            try:
                yield json.loads(line)
            except (ValueError, RecursionError):
                continue  # Partial write or a line crossing the tail boundary.


def snapshot(event, now):
    if not isinstance(event, dict) or event.get("type") != "event_msg":
        return None
    payload = event.get("payload")
    if not isinstance(payload, dict) or payload.get("type") != "token_count":
        return None
    limits = payload.get("rate_limits")
    if not isinstance(limits, dict) or limits.get("limit_id") not in (None, "codex"):
        return None

    try:
        timestamp = datetime.fromisoformat(event["timestamp"].replace("Z", "+00:00"))
        if timestamp.tzinfo is None:
            return None
        observed = int(timestamp.timestamp())
    except (AttributeError, KeyError, ValueError, OverflowError, OSError):
        return None
    if not now - WEEK < observed <= now:
        return None

    result = empty()
    result["observed"] = observed
    windows = [limits.get("primary"), limits.get("secondary")]
    for minutes in (300, 10080):
        for window in windows:
            if not isinstance(window, dict) or window.get("window_minutes") != minutes:
                continue
            reset = window.get("resets_at")
            used = window.get("used_percent")
            if type(reset) is not int or not now < reset <= observed + minutes * 60 + 1:
                continue
            if type(used) not in (float, int) or not 0 <= used <= 100:
                continue
            result.update(used=used, reset=reset, minutes=minutes)
            break
        if result["minutes"] is not None:
            break

    # Keep a credits-only snapshot, but never outlive an expired rate window.
    if result["minutes"] is None and any(w is not None for w in windows):
        return None
    credits = limits.get("credits")
    if isinstance(credits, dict):
        result["unlimited"] = credits.get("unlimited") is True
        balance = credits.get("balance")
        if type(balance) in (int, float, str) and re.fullmatch(r"-?[0-9]+(?:\.[0-9]+)?", str(balance)):
            result["credits"] = str(balance)
    if result["minutes"] or result["unlimited"] or result["credits"] is not None:
        return result
    return None


def read_usage(root, now):
    latest = empty()
    for _, path in heapq.nlargest(SESSION_LIMIT, recent_files(root, now)):
        try:
            for event in tail_events(path):
                record = snapshot(event, now)
                if record and record["observed"] > (latest["observed"] or 0):
                    latest = record
        except OSError:
            continue
    return latest


if __name__ == "__main__":
    print(json.dumps(read_usage(Path.home() / ".codex/sessions", int(time.time()))))
