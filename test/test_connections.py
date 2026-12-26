"""Isolated profile fixtures. Never launch clients or access personal profiles in tests."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

FILE = Path(__file__).resolve().parents[1] / "shared/mods/clay-library/connections.py"
spec = importlib.util.spec_from_file_location("connections", FILE)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class Connections(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        for ctx in (patch.dict(os.environ, {"HOME": str(self.home)}, clear=True),
                    patch.object(m, "executable", side_effect=lambda home, name: "/demo/"+name),
                    patch.object(m.subprocess, "Popen", side_effect=AssertionError("No real clients")),
                    patch.object(m.subprocess, "run", side_effect=AssertionError("No real clients"))):
            ctx.start()
            self.addCleanup(ctx.stop)

    def put(self, filename, content):
        path = self.home / filename
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content if isinstance(content, str) else json.dumps(content))
        return path

    def rows(self, *args):
        doc = m.main(args)
        self.assertNotIn(str(self.home), json.dumps(doc))
        self.assertNotIn("private", json.dumps(doc))
        return {p["id"]: {v["id"]: v for v in p["services"]} for p in doc["providers"]}

    def setup_bridges(self):
        scripts = "projects/scratchpad/scripts/"
        wa = self.put(scripts+"whatsapp-mcp.mjs", "")
        chat = self.put(scripts+"chatgpt-mcp.mjs", "")
        self.put(scripts+"whatsapp-check.mjs", "")
        self.put(".omp/agent/mcp.json", {"mcpServers": {
            "chatgpt": {"command": "/fake/node", "args": [str(chat), "/demo/codex"]},
            "whatsapp": {"command": "node", "args": [str(wa)]}}})
        self.put(".codex/config.toml", f'[mcp_servers.whatsapp]\ncommand="node"\nargs=["{wa}"]\n')

    def test_local_only_and_redaction(self):
        self.put(".codex/config.toml", '''
[mcp_servers.whatsapp]
command = "node"
[mcp_servers.slack]
url = "https://mcp.slack.com/mcp/"
[mcp_servers.slack.oauth]
client_secret = "private"
[mcp_servers.atlassian]
url = "https://mcp.atlassian.com/v2/mcp?private"
[mcp_servers.private]
command = "/private"
''')
        self.put(".codex/cache/codex_apps_tools/one.json", {"tools": [
            {"tool": {"name": "gmail.search_emails", "description": "private"}}]})
        self.put(".claude.json", {"mcpServers": {"google_calendar": {"url": "private"}},
                                 "projects": {"private": {"mcpServers": {"gmail": {"command": "private"}}}}})
        rows = self.rows()
        self.assertEqual(list(rows), ["codex", "claude", "omp"])
        self.assertEqual(list(rows["codex"]), ["whatsapp", "google-calendar", "gmail", "slack", "atlassian"])
        self.assertEqual(rows["codex"]["gmail"]["status"], "configured")
        self.assertEqual(rows["codex"]["google-calendar"]["status"], "unknown")
        self.assertEqual(rows["codex"]["slack"]["server"], "slack")
        self.assertFalse(rows["codex"]["atlassian"]["oauth"])
        self.assertNotIn("server", rows["codex"]["atlassian"])
        self.assertEqual(rows["claude"]["google-calendar"]["status"], "configured")
        self.assertEqual(rows["claude"]["gmail"]["status"], "missing")

    def test_omp_precedence_and_missing(self):
        self.put(".omp/agent/.mcp.json", {"mcpServers": {"gmail": {"command": "private"}}})
        self.put(".omp/agent/mcp.json", {"mcpServers": {"gmail": {"command": "private", "enabled": False}}})
        self.assertEqual(self.rows()["omp"]["gmail"]["status"], "missing")
        os.environ["OMP_PROFILE"] = "private"
        self.assertEqual(self.rows()["omp"]["gmail"]["status"], "unknown")

    def test_skip_bad_profiles(self):
        self.put(".omp/agent/mcp.json", '{"private":')
        self.put(".codex/config.toml", "x"*(m.LIMIT+1))
        (self.home/".claude.json").symlink_to(self.put("private", {"mcpServers":{"gmail":{"url":"private"}}}))
        for provider in self.rows().values():
            self.assertEqual({v["status"] for v in provider.values()}, {"unknown"})

    def test_subset_and_refresh(self):
        self.setup_bridges()
        with patch.object(m, "google_probe", return_value={"gmail": "connected"}) as apps, \
             patch.object(m, "phone_probe", return_value="needs_auth") as phone:
            self.assertEqual(list(self.rows("--providers", "claude", "--verify")), ["claude"])
            apps.assert_not_called()
            phone.assert_not_called()
            result = self.rows("--verify", "--providers", "codex,omp")
            self.assertEqual(list(result), ["codex", "omp"])
            for row in result.values():
                self.assertEqual(row["gmail"]["status"], "connected")
                self.assertEqual(row["whatsapp"]["status"], "needs_auth")
            apps.assert_called_once()
            phone.assert_called_once()
        for bad in (["--providers", "bad"], ["--providers"], ["--verify=true"]):
            with self.assertRaises(SystemExit):
                m.main(bad)

    def test_unverified_on_timeout_or_unrelated_bridge(self):
        self.setup_bridges()
        with patch.object(m, "google_probe", side_effect=TimeoutError()), \
             patch.object(m, "phone_probe", side_effect=subprocess.TimeoutExpired("private", 5)):
            self.assertEqual(self.rows("--verify")["omp"]["whatsapp"]["status"], "configured")
        self.put(".omp/agent/mcp.json", {"mcpServers":{"chatgpt":{"command":"private"},
                                                     "whatsapp":{"command":"private"}}})
        rows = self.rows("--providers", "omp", "--verify")
        self.assertEqual(rows["omp"]["gmail"]["status"], "missing")

    def test_app_list_no_threads_or_tool_calls(self):
        calls = []

        def request(method, params, notify=False):
            calls.append(method)
            if method == "app/list":
                if params["cursor"]:
                    return {"data": [{"name": "Google Calendar", "isAccessible": False}]}
                return {"nextCursor": "private", "data": [{"name":"Gmail","isAccessible":True},
                                                           {"name":"private","isAccessible":True}]}
        self.assertEqual(m.app_status(request), {"gmail":"connected", "google-calendar":"needs_auth"})
        self.assertEqual(calls, ["initialize", "initialized", "app/list", "app/list"])

    def test_phone_probe_only_existing_script_and_exit_code(self):
        self.setup_bridges()
        with patch.object(m.subprocess, "run") as run:
            for code, expected in ((0, "connected"), (1, "configured"), (2, "needs_auth")):
                run.return_value.returncode = code
                self.assertEqual(m.phone_probe(self.home, self.home/"projects/scratchpad/scripts"), expected)
                args, kwargs = run.call_args
                self.assertEqual(Path(args[0][1]).name, "whatsapp-check.mjs")
                self.assertEqual(kwargs["stdout"], subprocess.DEVNULL)
                self.assertEqual(kwargs["stderr"], subprocess.DEVNULL)
                self.assertLessEqual(kwargs["timeout"], 5)
