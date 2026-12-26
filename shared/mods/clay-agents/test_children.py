import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

from children import children, root_rollouts
from details import details
from report import folder, publish


def terminal(address, thread, state="live", command="codex"):
    argv = [command, "resume", thread]
    return {"address": address, "state": state, "title": "private",
            "resume": {"token": "private", "words": {"1": {"record": {"argv": argv}}}}}


def event(kind):
    return json.dumps({"timestamp": "2026-12-24T07:00:00Z", "ordinal": 2, "type": "event_msg",
                       "payload": {"type": kind, "last_agent_message": "private"}}) + "\n"


class ChildrenTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.registry = self.home / ".local/state/herdr-core/default/terminals.json"
        self.registry.parent.mkdir(parents=True)
        self.sessions = self.home / ".codex/sessions/2026/12/24"
        self.sessions.mkdir(parents=True)
        self.db = sqlite3.connect(self.home / ".codex/state_5.sqlite")
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE threads (id, agent_path, created_at_ms, rollout_path);
            CREATE TABLE thread_spawn_edges (parent_thread_id, child_thread_id);
        """)
        self.root, self.root_path = self.thread(None, "root")
        self.register(terminal("t2", self.root))

    def register(self, *terms):
        self.registry.write_text(json.dumps({"terminals": dict(enumerate(terms))}))

    def thread(self, parent, name, log="", created=1):
        key = str(uuid4())
        path = self.sessions / f"rollout-{key}.jsonl"
        path.write_text(log)
        self.db.execute("INSERT INTO threads VALUES (?,?,?,?)", (key, name, created, str(path)))
        if parent:
            self.db.execute("INSERT INTO thread_spawn_edges VALUES (?,?)", (parent, key))
        self.db.commit()
        return key, path

    def test_children_and_nested_agents(self):
        child, _ = self.thread(self.root, "/root/scene", event("task_started") + event("task_complete"))
        self.thread(child, "/root/scene/check", event("turn_aborted"))
        self.thread(self.root, "/root/editor", event("task_complete") + event("task_started"), 2)
        self.db.execute("INSERT INTO thread_spawn_edges VALUES (?,?)", (child, self.root))
        self.db.commit()
        self.assertEqual(root_rollouts(self.home), {"t2": self.root_path})
        rows = children(self.home)
        self.assertEqual([(r["name"], r["status"]) for r in rows],
                         [("scene", "done"), ("editor", "working"), ("check", "idle")])
        self.assertEqual(rows[2]["parent"], rows[0]["id"])
        self.assertIsNone(rows[0]["parent"])
        self.assertTrue(all(r["owner"] == "t2" and r["kind"] == "agent" for r in rows))
        self.assertEqual(rows, children(self.home))
        for private in (self.root, child, "private", str(self.sessions)):
            self.assertNotIn(private, json.dumps(rows))

    def test_only_an_explicit_live_local_codex_mapping(self):
        self.thread(self.root, "/root/scene", event("task_started"))
        self.register(terminal("t1", self.root, "finished"), terminal("t2", self.root + "x"),
                      terminal("t3", self.root, command="other"), terminal("server/t4", self.root))
        self.assertEqual(root_rollouts(self.home), {})
        self.assertEqual(children(self.home), [])

    def test_ignore_partial_events_and_mentions_inside_output(self):
        log = event("task_complete") + json.dumps({"type": "response_item", "body": event("task_started"),
                                                   "output": "x" * 100000}) + '\n{"type":'
        self.thread(self.root, "/root/planning", log)
        self.assertEqual(children(self.home)[0]["status"], "done")

    def test_missing_rollout_or_registry(self):
        _, path = self.thread(self.root, "/root/private title")
        path.unlink()
        row, = children(self.home)
        self.assertEqual((row["name"], row["status"]), ("agent", "unknown"))
        self.registry.unlink()
        self.assertEqual(children(self.home), [])
        self.assertEqual(root_rollouts(self.home), {})

    def test_usage_is_latest_child_snapshot_and_never_includes_other_fields(self):
        def usage(total, output):
            return json.dumps({"timestamp": "2026-12-24T07:04:00Z", "type": "event_msg",
                "payload": {"type": "token_count", "info": {"total_token_usage": {
                    "total_tokens": total, "output_tokens": output, "private": "private"}}}}) + "\n"
        from datetime import datetime
        created = int(datetime.fromisoformat("2026-12-24T07:01:00+00:00").timestamp()*1000)
        log = event("task_complete") + usage(100, 1) + usage(280, 20)
        log += usage(0, 9) + usage(True, 0) + usage("private", 5) + usage(900, 4)[:-1]
        self.thread(self.root, "/root/usage", log, created)
        row, = children(self.home)
        data = details("codex:t2:" + row["id"], created, self.home)
        self.assertEqual(data["tokens"], {"total": 280, "output": 20})
        self.assertEqual(data["timeline"], [])
        self.assertNotIn("private", json.dumps(data))

    def test_activity_headers_are_bounded_and_ignore_private_data(self):
        def request(kind, name):
            return json.dumps({"timestamp": "2026-12-24T07:04:00Z", "type": "response_item",
                "payload": {"type": kind, "call_id": "private", "name": name, "arguments": "private",
                            "input": "private", "output": event("task_complete")}}) + "\n"
        log = event("task_complete") + "x" * 2200000 + "\n" + event("task_started")
        log += request("function_call", "send_message") * 2 + request("custom_tool_call", "private_value")
        log += request("message", "exec") + request("function_call_output", "exec") + event("agent_message")
        log += event("task_complete")[:-1]
        thread, _ = self.thread(self.root, "/root/scene", log)
        row, = children(self.home)
        address = "codex:t2:" + row["id"]
        data = details(address, row["created_ms"], self.home)
        self.assertEqual((data["status"], data["runs"], data["tools"]), ("working", 1, 3))
        self.assertEqual([(e["label"], e["count"]) for e in data["timeline"]],
                         [("Run started", 1), ("Agent update", 2), ("Tool requested", 1)])
        for private in (thread, self.root, "private", str(self.sessions), address):
            self.assertNotIn(private, json.dumps(data))
        self.assertIsNone(details(address, 2, self.home))
        self.assertIsNone(details("../../path", 1, self.home))
        self.register()
        self.assertIsNone(details(address, 1, self.home))

    def test_public_reports_are_fixed_private_scoped_and_fail_closed(self):
        self.thread(self.root, "/root/scene", event("task_complete"))
        row, = children(self.home)
        address = "codex:t2:" + row["id"]
        publish("scene", "done", "activity", 4, self.home)
        path, = folder(self.home).glob("*.jsonl")
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(path.parent.stat().st_mode & 0o777, 0o700)
        with path.open("a") as stream:
            stream.write('{"stage":"done","topic":"private","at":1,"tests":1}\n')
            stream.write('{"stage":"done","topic":"activity","at":1,"tests":"private","extra":"private"}\n')
        data = details(address, 1, self.home)
        self.assertEqual(data["updates"][0]["tests"], 4)
        self.assertEqual(data["updates"][0]["stage"], "Completed")
        self.assertNotIn("private", json.dumps(data))
        self.assertRaises(ValueError, publish, "scene", "done", "unapproved", 3, self.home)
        path.chmod(0o644)
        self.assertEqual(details(address, 1, self.home)["updates"], [])
        path.chmod(0o600)
        self.thread(self.root, "/root/scene", event("task_started"))
        self.assertRaises(ValueError, publish, "scene", "done", "activity", 4, self.home)

    def test_active_commands_require_current_owner_and_exact_creation(self):
        def checkpoint(state):
            return json.dumps({"timestamp": "2026-12-24T07:04:00Z", "type": "world_state",
                "payload": {"full": True, "state": {"command_sessions": {"sessions": {
                    "7": {"status": state, "command": "private", "output": "private"}}}}}}) + "\n"
        self.root_path.write_text(checkpoint("Running"))
        created = 1798095840000
        data = details("codex:t2:job-7", created, self.home)
        self.assertEqual(data["name"], "Command 7")
        self.assertNotIn("private", json.dumps(data))
        self.assertIsNone(details("codex:t2:job-7", created + 1, self.home))
        self.root_path.write_text(checkpoint("Exited"))
        self.assertIsNone(details("codex:t2:job-7", created, self.home))

    def test_foreground_binding_matches_only_this_live_parent_and_process(self):
        import os
        from children import bind_current
        from unittest.mock import patch
        row = dict(address="t2",state="live",created_ms=51,program_started_ms=55,
                   foreground={"name":"codex","pid":7})
        self.register(row)
        child, _ = self.thread(self.root, "/root/scene", event("task_started"))
        self.assertEqual(children(self.home), [])
        with patch.dict(os.environ,HC_TERMINAL_ID="t2",HC_SESSION="default",CODEX_THREAD_ID=self.root):
            bind_current(self.home)
            self.assertEqual([item["name"] for item in children(self.home)], ["scene"])
            os.environ["CODEX_THREAD_ID"]=child
            self.assertRaises(ValueError,bind_current,self.home)
        row["foreground"]["pid"]=8
        self.register(row)
        self.assertEqual(children(self.home),[])
