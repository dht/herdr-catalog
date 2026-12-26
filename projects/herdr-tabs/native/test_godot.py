import io
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import godot


class Request:
    def __init__(self, path, host):
        self.input = io.BytesIO(f"GET {path} HTTP/1.0\r\nHost: {host}\r\n\r\n".encode())
        self.output = io.BytesIO()

    def makefile(self, *args):
        return self.input

    def sendall(self, data):
        self.output.write(data)


class GodotPane(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.work = self.root / "work"
        self.work.mkdir()
        self.project = self.root / "game"
        self.project.mkdir()

    def request(self, path, host="127.0.0.1:1234"):
        (self.work / "index.wasm").write_bytes(b"wasm test")
        (self.work / "other").write_bytes(b"hidden")
        server = SimpleNamespace(host="127.0.0.1:1234", files={"index.wasm"}, prefix="/game/")
        req = Request(path, host)
        godot.Game(req, ("127.0.0.1", 1235), server, directory=str(self.work))
        return req.output.getvalue()

    def test_webassembly(self):
        result = self.request("/game/index.wasm?fresh")
        self.assertIn(b"200 OK", result)
        self.assertIn(b"application/wasm", result)
        self.assertIn(b"Cache-Control: no-store", result)
        self.assertTrue(result.endswith(b"wasm test"))

    def test_reject_unlisted_and_wrong_host(self):
        for path in ("/game/other", "/index.wasm", "/game/", "/game/../index.wasm",
                     "/game/%2e%2e/other", "/game/project.godot", "/game//index.wasm"):
            self.assertIn(b"404", self.request(path))
        self.assertIn(b"404", self.request("/game/index.wasm", "example.test"))

    def test_no_implicit_project(self):
        with self.assertRaises(ValueError):
            godot.export(self.project / "missing", self.work)

    def test_copy_leaves_user_files_untouched(self):
        for name in ("project.godot", "export_presets.cfg", ".env", "scene.tscn"):
            (self.project / name).write_text("original")
        (self.project / "link").symlink_to(self.project / ".env")
        with patch.object(godot, "ENGINE", "/usr/bin/false"):
            with self.assertRaisesRegex(ValueError, "export failed"):
                godot.export(self.project / "project.godot", self.work)
        copied = self.work / "project"
        self.assertEqual((self.project / "project.godot").read_text(), "original")
        self.assertFalse(list(self.project.glob("HerdrFPS_*.gd")))
        monitor, = copied.glob("HerdrFPS_*.gd")
        self.assertIn(f'{monitor.stem}="res://{monitor.name}"', (copied / "project.godot").read_text())
        self.assertEqual((self.project / "export_presets.cfg").read_text(), "original")
        self.assertEqual((copied / "export_presets.cfg").read_text(), godot.PRESET)
        self.assertEqual((copied / "scene.tscn").read_text(), "original")
        self.assertFalse((copied / "link").exists())
        self.assertFalse((copied / ".env").exists())

    @unittest.skipUnless(Path(godot.ENGINE).is_file(), "Requires Godot 4")
    def test_engine_fps_with_existing_autoload(self):
        (self.project / "project.godot").write_text(
            'config_version=5\n[autoload]\nExisting="*res://existing.gd"\n')
        (self.project / "existing.gd").write_text("extends Node\n")
        godot.add_fps_monitor(self.project)
        monitor, = self.project.glob("HerdrFPS_*.gd")
        # In the headless engine substitute a dictionary for the browser window.
        (self.project / "check.gd").write_text(f"""extends SceneTree

func _initialize() -> void:
    check.call_deferred()

func check() -> void:
    var meter = root.get_node("{monitor.stem}")
    if not root.has_node("Existing") or not meter:
        quit(1)
        return
    meter.browser = {{}}
    meter.set_process(true)
    paused = true
    await create_timer(2.5).timeout
    var fps = meter.browser.get("__herdrGameFPS", 0)
    print("Engine FPS: ", fps)
    quit(0 if fps > 0 and fps < 35 else 1)
""")
        result = subprocess.run(
            [godot.ENGINE, "--headless", "--path", str(self.project), "--max-fps", "20",
             "--script", "res://check.gd"], env=dict(HOME=str(self.work), PATH="/usr/bin:/bin",
                                                     TMPDIR=str(self.work)),
            cwd=self.project, timeout=15, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Engine FPS:", result.stdout)
        self.assertNotIn("SCRIPT ERROR", result.stderr)


if __name__ == "__main__":
    unittest.main()
