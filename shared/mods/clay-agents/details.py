"""Bounded event headers and aggregate usage only. No messages or tool content."""
from datetime import datetime
import json
import re
import sqlite3
import sys

from activity import commands
from children import _read, root_rollouts, STATUS
from report import reports

ADDRESS = re.compile(r"codex:(t[0-9]{1,12}):([a-f0-9]{24}|job-[0-9]{1,24})")
# All matches start at the outer record header. Only lifecycle or tool-call
# metadata can match. Stop before any message, arguments or tool input fields.
HEADER = re.compile(
    rb'^\s*\{\s*"timestamp"\s*:\s*"([0-9TZ.+:-]{16,40})"\s*,\s*'
    rb'(?:"ordinal"\s*:\s*\d+\s*,\s*)?"type"\s*:\s*'
    rb'(?:"event_msg"\s*,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"(task_started|task_complete|turn_aborted|token_count)"'
    rb'|"response_item"\s*,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"(?:function_call|custom_tool_call)"\s*,\s*'
    rb'(?:"(?:namespace|call_id|status|id)"\s*:\s*"[-.\w:/]{1,96}"\s*,\s*){0,4}'
    rb'"name"\s*:\s*"([.\w]{1,64})")'
)
EVENTS = {b"task_started": "Run started", b"task_complete": "Run completed", b"turn_aborted": "Run stopped"}
TOOLS = {b"exec": "Tool run", b"exec_command": "Command requested", b"wait": "Wait for tool",
         b"apply_patch": "Edit requested", b"send_message": "Agent update", b"spawn_agent": "Delegation",
         b"wait_agent": "Wait for agent", b"followup_task": "Follow-up requested"}


def usage(line):
    """Allow only cumulative counters. Each snapshot replaces the prior one."""
    try:
        data = json.loads(line)["payload"]["info"]["total_token_usage"]
        total, output = data["total_tokens"], data["output_tokens"]
        if type(total) is int and type(output) is int and 0 <= output <= total < 2**53:
            return {"total": total, "output": output}
    except (KeyError, TypeError, ValueError, RecursionError):
        pass
    return None


def recent(path, created=0):
    result = {"timeline": [], "runs": 0, "tools": 0, "status": "unknown"}
    if not path:
        return result
    with path.open("rb") as source:
        start = max(0, source.seek(0, 2) - 2097152)
        source.seek(max(0, start - 1))
        tail = source.read(2097153)
        # Skip the first partial line and an append in progress.
        offset = tail.find(b"\n") + 1 if start else 0
        while True:
            end = tail.find(b"\n", offset)
            if end == -1:
                break
            start_line = offset
            header = HEADER.match(tail[offset:min(end, offset + 320)])
            offset = end + 1
            if not header or tail[max(0, end - 2):end].rstrip()[-1:] != b"}":
                continue
            try:
                date = datetime.fromisoformat(header[1].decode().replace("Z", "+00:00"))
                if not date.tzinfo:
                    continue
                at = int(date.timestamp() * 1000)
            except (ValueError, OSError, OverflowError):
                continue
            # Forks may include lifecycle events from before the child existed.
            if at < created:
                continue
            event = header[2]
            if event == b"token_count":
                if end - start_line <= 16384:
                    counts = usage(tail[start_line:end])
                    if counts is not None:
                        result["tokens"] = counts
                continue
            if event:
                label = EVENTS[event]
                result["status"] = STATUS[event]
                result["runs"] += int(event == b"task_started")
            else:
                label = TOOLS.get(header[3], "Tool requested")
                result["tools"] += 1
            history = result["timeline"]
            if not event and history and history[-1]["label"] == label:
                history[-1].update(at=at, count=history[-1]["count"] + 1)
            else:
                history.append(dict(at=at, label=label, count=1))
                del history[:-128]
    return result


def details(address, created, home=None):
    match = ADDRESS.fullmatch(address)
    if not match:
        return None
    owner, key = match.groups()
    if key.startswith("job-"):
        path = root_rollouts(home).get(owner)
        for row in commands(owner, path) if path else ():
            if row["id"] == key and row["created_ms"] == created:
                return dict(kind="task", name=row["name"], created=created, status="working",
                            timeline=[dict(at=created, label="First observed", count=1)])
        return None

    result = None

    def inspect(row, path):
        nonlocal result
        if row["owner"] == owner and row["id"] == key and row["created_ms"] == created:
            result = dict(kind="agent", name=row["name"], created=created,
                          updates=reports(row, home), **recent(path, created))

    _read(home, False, inspect)
    return result


if __name__ == "__main__":
    try:
        print(json.dumps(details(sys.argv[1], int(sys.argv[2]))))
    except (IndexError, ValueError, TypeError, OSError, KeyError, AttributeError, sqlite3.Error):
        print("null")
