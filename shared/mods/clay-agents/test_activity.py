import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from activity import commands, activity


class ActivityTest(unittest.TestCase):
    def test_only_latest_public_assignment_and_stage_enter_the_tree(self):
        rows = [{"name": "scene"}, {"name": "docs"}]
        updates = [{"title": "First", "stage": "Started"},
                   {"title": "Next", "stage": "Verifying", "file": "scope.py", "tests": 4}]
        with patch("children.children", return_value=rows), patch("children.root_rollouts", return_value={}), \
             patch("report.reports", side_effect=[updates, []]):
            self.assertEqual(activity(), [{"name": "scene", "assignment": "Next", "stage": "Verifying"},
                                          {"name": "docs"}])

    def test_deltas_and_checkpoints(self):
        def event(changes, full=False):
            return json.dumps({"timestamp": "2026-12-20T03:00:00Z", "ordinal": 5, "type": "world_state",
                               "payload": {"full": full, "state": {"command_sessions": {"sessions": changes}}}})
        start = {"status": "Running", "command": "omit private data"}
        with TemporaryDirectory() as d:
            path = Path(d) / "session.jsonl"
            path.write_text("\n".join([event({"1": start}), event({"2": start, "3": start}, True),
                        event({"2": {"in_use": True}, "3": {"status": "Exited"}, "4": start}),
                        event({"4": None}), '{"partial":']))
            result = commands("t5", path)
            self.assertEqual([(r["owner"], r["id"], r["kind"]) for r in result], [("t5", "job-2", "task")])
            self.assertNotIn("private", json.dumps(result))
