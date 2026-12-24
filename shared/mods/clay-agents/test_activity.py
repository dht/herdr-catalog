import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from activity import commands


class ActivityTest(unittest.TestCase):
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
