"""Export a trusted local Godot project for one Herdr pane. EOF closes the server."""
import functools
import http.server
import os
from pathlib import Path
import secrets
import select
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit

PRESET = """[preset.0]
name="Web"
platform="Web"
runnable=true
export_filter="all_resources"
include_filter=""
exclude_filter=""

[preset.0.options]
variant/extensions_support=false
variant/thread_support=false
html/canvas_resize_policy=2
html/focus_canvas_on_start=true
"""
ENGINE = "/Applications/Godot.app/Contents/MacOS/Godot"

# This runs only in the temporary game. Reading the engine's frame count avoids
# reporting the browser's refresh rate when a game caps its own frame rate.
FPS_SCRIPT = """extends Node

var browser
var next_sample := 0

func _ready() -> void:
    process_mode = Node.PROCESS_MODE_ALWAYS
    if OS.has_feature("web"):
        browser = JavaScriptBridge.get_interface("window")
    set_process(browser != null)
    next_sample = Time.get_ticks_msec() + 1000

func _process(_delta: float) -> void:
    var now := Time.get_ticks_msec()
    if now >= next_sample:
        browser.__herdrGameFPS = Engine.get_frames_per_second()
        next_sample = now + 1000
"""


def add_fps_monitor(game):
    # Append a non-singleton autoload, leaving any game autoloads and order intact.
    name = "HerdrFPS_" + secrets.token_hex(8)
    with (game / (name + ".gd")).open("x", encoding="utf-8") as script:
        script.write(FPS_SCRIPT)
    with (game / "project.godot").open("a", encoding="utf-8") as config:
        config.write(f'\n[autoload]\n{name}="res://{name}.gd"\n')


def disconnected():
    return bool(select.select([sys.stdin], [], [], 0)[0]) and not os.read(0, 1)


def export(project, work, cancelled=lambda: False):
    if project.name != "project.godot" or not project.is_file() or project.is_symlink():
        raise ValueError("Choose the project's project.godot file.")
    if not Path(ENGINE).is_file():
        raise ValueError("Install Godot 4 in Applications.")
    source = project.parent.resolve()
    if source in work.resolve().parents:
        raise ValueError("Choose a project outside the export folder.")
    game, out = work / "project", work / "web"
    def ignored(folder, names):
        return [n for n in names if n.startswith(".") and n != ".gdignore"
                or n in {"node_modules", "export_presets.cfg", "export_credentials.cfg"}
                or (Path(folder) / n).is_symlink()]

    shutil.copytree(source, game, ignore=ignored, copy_function=shutil.copyfile)
    add_fps_monitor(game)
    (game / "export_presets.cfg").write_text(PRESET)
    out.mkdir()
    # Keep imports, settings, and logs disposable. Only the installed templates are shared.
    data = work / "Library/Application Support/Godot"
    data.mkdir(parents=True)
    (data / "export_templates").symlink_to(Path.home() / "Library/Application Support/Godot/export_templates")
    log = work / "export.log"
    args = [ENGINE, "--headless", "--log-file", str(work / "engine.log"),
            "--path", str(game), "--export-debug", "Web", str(out / "index.html")]
    with log.open("wb") as output, subprocess.Popen(
            args, cwd=game, env=dict(HOME=str(work), PATH="/usr/bin:/bin", TMPDIR=str(work)),
            stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.STDOUT) as child:
        deadline = time.monotonic() + 300
        while child.poll() is None:
            if cancelled() or time.monotonic() > deadline:
                child.kill()
                raise ValueError("Export cancelled or timed out.")
            time.sleep(0.1)
    if child.returncode or not all((out / ("index." + ext)).is_file()
                                   for ext in ("html", "wasm", "js", "pck")):
        errors = log.read_text(errors="replace")
        if "No export template" in errors:
            raise ValueError("In Godot, install Web Single-Threaded under Editor → Manage Export Templates.")
        reason = next((s for s in errors.splitlines() if "ERROR:" in s and "noErr" not in s), "")
        raise ValueError("Web export failed. " + (reason[:240] or "Check the project in Godot."))
    return out


class Game(http.server.SimpleHTTPRequestHandler):
    extensions_map = {".wasm": "application/wasm", ".pck": "application/octet-stream",
                      ".js": "text/javascript"}

    def send_head(self):
        path = urlsplit(self.path).path
        name = path.rsplit("/", 1)[-1]
        if (self.headers.get("Host") != self.server.host or
                path != self.server.prefix + name or name not in self.server.files):
            return self.send_error(404)
        self.path = "/" + name
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        super().end_headers()

    def log_message(self, *args):
        pass


def serve(out):
    handler = functools.partial(Game, directory=str(out))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        server.host = "127.0.0.1:%d" % server.server_port
        server.files = {p.name for p in out.glob("index.*") if p.is_file() and not p.is_symlink()}
        server.prefix = "/" + secrets.token_urlsafe(24) + "/"
        server.timeout = 0.25
        print("http://" + server.host + server.prefix + "index.html", flush=True)
        while not disconnected():
            server.handle_request()


if __name__ == "__main__":
    try:
        with tempfile.TemporaryDirectory(prefix="herdr-game-") as directory:
            serve(export(Path(sys.argv[1]), Path(directory), disconnected))
    except (OSError, ValueError) as error:
        print(" ".join(str(error).split())[:320], flush=True)
        sys.exit(1)
