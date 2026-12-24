import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

import usage


NOW = 1798104564


def window(minutes, used=17.5, reset=NOW + 300):
    return dict(window_minutes=minutes, used_percent=used, resets_at=reset)


def event(age=10, **limits):
    timestamp = datetime.fromtimestamp(NOW - age, timezone.utc).isoformat(timespec="milliseconds")
    return {
        "type": "event_msg",
        "timestamp": timestamp.replace("+00:00", "Z"),
        "payload": {"type": "token_count", "rate_limits": limits},
    }


class UsageTest(unittest.TestCase):
    def test_five_hour_preferred_in_either_slot(self):
        for a, b in [(300, 10080), (10080, 300)]:
            record = event(limit_id="codex", primary=window(a), secondary=window(b),
                           credits={"balance": "000.2500", "unlimited": False})
            self.assertEqual(usage.snapshot(record, NOW), dict(
                minutes=300, used=17.5, reset=NOW + 300, credits="000.2500",
                unlimited=False, observed=NOW - 10,
            ))

    def test_weekly_only_and_after_short_window_reset(self):
        for primary in (None, window(300, reset=NOW)):
            record = event(primary=primary, secondary=window(10080, used=0))
            result = usage.snapshot(record, NOW)
            self.assertEqual((result["minutes"], result["used"]), (10080, 0))
        self.assertEqual(usage.snapshot(event(primary=window(10080)), NOW)["minutes"], 10080)

    def test_credits_without_quotas(self):
        self.assertTrue(usage.snapshot(event(credits={"unlimited": True}), NOW)["unlimited"])
        self.assertEqual(usage.snapshot(event(credits={"balance": 0}), NOW)["credits"], "0")
        self.assertIsNone(usage.snapshot(event(credits={"balance": "other text"}), NOW))

    def test_invalid_stale_and_non_codex(self):
        for record in [
            None, {}, event(primary=[]), event(primary=window(60)),
            event(primary=window(300, used=True)), event(primary=window(300, used=101)),
            event(primary=window(300, reset=NOW), credits={"balance": "12"}),
            event(age=usage.WEEK, credits={"balance": "12"}),
            event(age=-1, primary=window(300)), event(limit_id="other", primary=window(300)),
            dict(event(primary=window(300)), timestamp="oops"),
            dict(event(primary=window(300)), type="other"),
        ]:
            with self.subTest(record=record):
                self.assertIsNone(usage.snapshot(record, NOW))

    def test_recent_tails_and_partial_lines(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            self.assertEqual(usage.read_usage(root, NOW), usage.empty())
            folder = root / "2025/03/02"
            folder.mkdir(parents=True)
            first = folder / "a.jsonl"
            first.write_text(json.dumps(event(age=1, primary=window(300))) + "\n"
                             + " " * usage.TAIL_BYTES + "\n"
                             + json.dumps(event(age=20, primary=window(10080))) + "\n")
            second = folder / "b.jsonl"
            second.write_text(json.dumps(event(age=5, primary=window(300))) + "\n"
                              + '{"token_count":"rate_limits"')
            os.utime(first, (NOW, NOW))
            os.utime(second, (NOW - 2, NOW - 2))
            self.assertEqual(usage.read_usage(root, NOW)["observed"], NOW - 5)


if __name__ == "__main__":
    unittest.main()
