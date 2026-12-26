"""Exercise the WebKit child reader with a temporary profile and synthetic threads."""
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
from unittest import TestCase, mock
from uuid import uuid4


SOURCE = Path(__file__).resolve().parents[1] / "webkit/mods/clay-agents/children.py"


class WebKitBindingTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.catalog = self.home / "mock-catalog"
        self.private = self.catalog / "private"
        self.private.mkdir(parents=True, mode=0o700)
        helper = self.catalog / "herdr/data/company.py"
        helper.parent.mkdir(parents=True)
        helper.touch()
        profile = self.home / ".local/share/herdr-webkit-lab"
        link = profile / "app/clay-data/company.py"
        link.parent.mkdir(parents=True)
        link.symlink_to(helper)
        script = profile / "app/mods/clay-agents/children.py"
        script.parent.mkdir(parents=True)
        script.write_bytes(SOURCE.read_bytes())
        spec = importlib.util.spec_from_file_location("isolated_webkit_children", script)
        self.reader = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.reader)

        self.registry = profile / "state/herdr-core/webkit-lab/terminals.json"
        self.registry.parent.mkdir(parents=True)
        self.terminal = dict(address="t7", state="live", created_ms=10, program_started_ms=20,
                             foreground={"name": "codex", "pid": 30})
        self.register()
        sessions = self.home / ".codex/sessions"
        sessions.mkdir(parents=True)
        self.root, self.child = str(uuid4()), str(uuid4())
        self.log = sessions / f"rollout-{self.child}.jsonl"
        db = sqlite3.connect(self.home / ".codex/state_5.sqlite")
        self.addCleanup(db.close)
        db.execute("CREATE TABLE threads (id, agent_path, created_at_ms, rollout_path)")
        db.execute("CREATE TABLE thread_spawn_edges (parent_thread_id, child_thread_id)")
        for thread, name in [(self.root, "/root"), (self.child, "/root/check")]:
            path = sessions / f"rollout-{thread}.jsonl"
            path.touch()
            db.execute("INSERT INTO threads VALUES (?,?,?,?)", (thread, name, 42, str(path)))
        db.execute("INSERT INTO thread_spawn_edges VALUES (?,?)", (self.root, self.child))
        db.commit()

    def register(self):
        self.registry.write_text(json.dumps({"terminals": {"7": self.terminal}}))

    def bind(self, **overrides):
        env = dict(HC_SESSION="webkit-lab", HC_TERMINAL_ID="t7", CODEX_THREAD_ID=self.root)
        with mock.patch.dict(os.environ, {**env, **overrides}, clear=True):
            self.reader.bind_current(self.home)

    def test_private_catalog_binding_and_public_lifecycle(self):
        self.assertEqual(self.reader.children(self.home), [])
        self.bind()
        binding, = (self.private / "webkit-agents").glob("*.root")
        self.assertEqual(binding.read_text(), self.root)
        self.assertEqual(stat.S_IMODE(binding.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(binding.parent.stat().st_mode), 0o700)
        self.assertFalse((self.home / ".local/state/clay-agents").exists())
        for kind, status in [("task_started", "working"), ("turn_aborted", "idle"),
                             ("task_complete", "done")]:
            with self.log.open("a") as stream:
                print(json.dumps({"type": "event_msg", "payload": {
                    "type": kind, "last_agent_message": "synthetic-private"}}), file=stream)
            row, = self.reader.children(self.home)
            self.assertEqual((row["owner"], row["name"], row["status"]), ("t7", "check", status))
            for sensitive in (self.root, self.child, str(self.home), "synthetic-private"):
                self.assertNotIn(sensitive, json.dumps(row))
        binding.chmod(0o644)
        self.assertEqual(self.reader.children(self.home), [])
        binding.chmod(0o600)
        binding.parent.chmod(0o755)
        self.assertEqual(self.reader.children(self.home), [])
        with self.assertRaises(ValueError):
            self.bind()

    def test_no_cross_session_or_recycled_terminal_binding(self):
        for invalid in [dict(HC_SESSION="default"), dict(CODEX_THREAD_ID=self.child),
                        dict(HC_TERMINAL_ID="remote/t7")]:
            with self.assertRaises(ValueError):
                self.bind(**invalid)
        self.assertFalse((self.private / "webkit-agents").exists())
        self.bind()
        for item, key in [(self.terminal, "created_ms"), (self.terminal, "program_started_ms"),
                          (self.terminal["foreground"], "pid")]:
            with mock.patch.dict(item, {key: item[key] + 1}):
                self.register()
                self.assertEqual(self.reader.children(self.home), [])
        self.register()
        self.assertEqual(len(self.reader.children(self.home)), 1)

    def test_no_redirected_or_ambiguous_binding(self):
        self.bind()
        binding, = (self.private / "webkit-agents").glob("*.root")
        fallback = self.home / ".local/state/clay-agents" / binding.name
        fallback.parent.mkdir(parents=True, mode=0o700)
        fallback.write_text(str(uuid4()))
        fallback.chmod(0o600)
        self.assertEqual(self.reader.root_rollouts(self.home), {})
        fallback.unlink()
        other = self.home / "redirected"
        binding.rename(other)
        binding.symlink_to(other)
        self.assertEqual(self.reader.children(self.home), [])
        binding.unlink()
        binding.parent.rmdir()
        binding.parent.symlink_to(self.private)
        with self.assertRaises(ValueError):
            self.bind()
        self.assertFalse((self.private / binding.name).exists())

    def test_sidebar_generation_and_complete_descendant_set(self):
        self.bind()
        db = sqlite3.connect(self.home / ".codex/state_5.sqlite")
        self.addCleanup(db.close)
        for i in range(18):
            thread = str(uuid4())
            db.execute("INSERT INTO threads VALUES (?,?,?,?)", (thread, f"/root/check/helper{i}", 43+i, None))
            db.execute("INSERT INTO thread_spawn_edges VALUES (?,?)", (self.child, thread))
        db.commit()
        data = self.reader.sidebar(self.home, fast=True)
        self.assertEqual(data["owners"], {"t7": 10})
        self.assertEqual(len(data["rows"]), 19)
        self.assertEqual({row["parent"] for row in data["rows"][1:]}, {data["rows"][0]["id"]})
        self.assertNotIn(self.root, json.dumps(data))
        self.terminal["created_ms"] += 1
        self.register()
        self.assertEqual(self.reader.sidebar(self.home, fast=True), {"owners": {}, "rows": []})

    def test_installed_sidebar_helper_preserves_children_and_running_tasks(self):
        self.bind()
        script = Path(self.reader.__file__)
        shared = SOURCE.parents[3] / "shared/mods/clay-agents"
        for name in ("activity.py", "report.py", "topics.json"):
            (script.parent / name).write_bytes((shared / name).read_bytes())
        path = self.home / ".codex/sessions" / f"rollout-{self.root}.jsonl"
        path.write_text(json.dumps({
            "timestamp": "2026-12-25T00:00:00Z", "type": "world_state",
            "payload": {"full": True, "state": {"command_sessions": {
                "sessions": {"1": {"status": "Running", "command": "synthetic-private"}}}}}
        }) + "\n")
        result = subprocess.run([sys.executable, "-B", str(script), "--sidebar"],
            cwd=self.home, env={"HOME": str(self.home)}, capture_output=True, check=True, timeout=5)
        data = json.loads(result.stdout)
        self.assertEqual(data["owners"], {"t7": 10})
        self.assertEqual([item["kind"] for item in data["rows"]], ["agent", "task"])
        self.assertNotIn(b"synthetic-private", result.stdout)
